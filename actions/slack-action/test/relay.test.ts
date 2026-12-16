import "reflect-metadata";
import { EventEmitter } from "node:events";
import type { NatsConnection } from "@nats-io/transport-node";
import { expect, it, vi } from "vitest";
import { slackRelay } from "../src/relay.js";

it("relays to all live replicas of the same Slack app without exposing the token or payload", async () => {
    const bus = new EventEmitter();
    const publish = vi.fn((subject: string, data: Uint8Array) => bus.emit(subject, null, { data }));
    const connection = {
        publish,
        flush: vi.fn(async () => undefined),
        subscribe(subject: string, { callback }: { callback: () => void }) {
            bus.on(subject, callback);
            return { unsubscribe: () => bus.off(subject, callback) };
        },
    } as unknown as NatsConnection;

    const subscribe = slackRelay(connection, "slack-action");
    const local = vi.fn(), remote = vi.fn(), unrelated = vi.fn();
    const sender = subscribe("xapp-one", local);
    const otherReplica = subscribe("xapp-one", remote);
    subscribe("xapp-two", unrelated);
    slackRelay(connection, "other-action")("xapp-one", unrelated);
    const event = { type: "slash_commands", body: { response_url: "private-url" } };
    await sender.publish(event);

    expect(local).toHaveBeenCalledExactlyOnceWith(event);
    expect(remote).toHaveBeenCalledExactlyOnceWith(event);
    expect(unrelated).not.toHaveBeenCalled();
    const [subject, data] = publish.mock.calls[0];
    expect(subject).not.toContain("xapp-one");
    expect(Buffer.from(data).toString()).not.toContain("private-url");

    otherReplica.close();
    await sender.publish(event);
    expect(remote).toHaveBeenCalledOnce();
    expect(local).toHaveBeenCalledTimes(2);
    expect(publish.mock.calls[1][1]).not.toEqual(data);
});
