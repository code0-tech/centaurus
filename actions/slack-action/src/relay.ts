import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { connect, type NatsConnection } from "@nats-io/transport-node";
import type { SlackEvent } from "./socketMode.js";

export interface SlackSubscription {
    publish(event: SlackEvent): Promise<void>;
    close(): void;
}

export type SlackRelay = (appToken: string, receive: (event: SlackEvent) => void) => SlackSubscription;

export function connectRelay(address: string): Promise<NatsConnection> {
    const url = new URL(address);
    if (!["nats:", "tls:"].includes(url.protocol)) throw new Error("Expected a nats:// or tls:// server.");
    const username = decodeURIComponent(url.username);
    return connect({
        servers: url.host,
        tls: url.protocol === "tls:" ? {} : undefined,
        ...(url.password
            ? { user: username, pass: decodeURIComponent(url.password) }
            : { token: username || undefined }),
        // Close sockets while disconnected so we never acknowledge a local-only delivery.
        reconnect: false,
    });
}

/**
 * Slack chooses one socket, while Aquila splits flows by project. Each interested
 * replica, including the publisher, consumes the event once on its own subscription.
 * Keep app tokens out of subjects and authenticate and encrypt the payload (which
 * can contain a slash command response URL) even on a shared NATS server.
 */
export function slackRelay(nats: NatsConnection, actionId: string): SlackRelay {
    return (appToken, receive) => {
        const key = createHmac("sha256", appToken).update(`slack.events.v1.${actionId}`).digest();
        const subject = `slack.events.${createHash("sha256").update(key).digest("hex")}`;
        const subscription = nats.subscribe(subject, {
            callback(error, message) {
                if (error) {
                    console.error("Slack event subscription failed", error.message);
                    return;
                }
                // Wire format: 12-byte nonce, 16-byte authentication tag, ciphertext.
                const data = message.data;
                let event: SlackEvent;
                try {
                    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
                    decipher.setAuthTag(data.subarray(12, 28));
                    const plaintext = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
                    event = JSON.parse(plaintext.toString("utf8"));
                } catch {
                    console.error("Could not read a Slack relay event.");
                    return;
                }
                try {
                    receive(event);
                } catch {
                    console.error("Could not dispatch a Slack relay event.");
                }
            },
        });
        return {
            async publish(event) {
                const nonce = randomBytes(12);
                const cipher = createCipheriv("aes-256-gcm", key, nonce);
                const bytes = cipher.update(JSON.stringify(event));
                const end = cipher.final();
                nats.publish(subject, Buffer.concat([nonce, cipher.getAuthTag(), bytes, end]));
                await nats.flush();
            },
            close: () => subscription.unsubscribe(),
        };
    };
}
