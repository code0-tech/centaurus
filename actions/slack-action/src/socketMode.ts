import { Action, CodeZeroEvent, PlainValue } from "@code0-tech/hercules";
import type { ActionFlow } from "@code0-tech/tucana/aquila";
import { toAllowedValue } from "@code0-tech/tucana/helpers";
import { SocketModeClient, UnrecoverableSocketModeStartError } from "@slack/socket-mode";
import { WebAPIPlatformError } from "@slack/web-api";
import type { SlackRelay, SlackSubscription } from "./relay.js";
import { fromSlackTs, fromUnixSeconds, normalizeMessageTs, slackLogger } from "./helpers.js";
import { SlackAppMentionEventPayloadSchema } from "./data_types/slackAppMentionEventPayload.js";
import { SlackChannelCreatedEventPayloadSchema } from "./data_types/slackChannelCreatedEventPayload.js";
import { SlackMessagePostedEventPayloadSchema } from "./data_types/slackMessagePostedEventPayload.js";
import { SlackReactionAddedEventPayloadSchema } from "./data_types/slackReactionAddedEventPayload.js";
import { SlackSlashCommandPayloadSchema } from "./data_types/slackSlashCommandPayload.js";

export { normalizeMessageTs };

export interface SlackEvent {
    envelope_id?: string;
    type: string;
    // Slack payloads are open-ended JSON; routeDelivery only reads a few fields.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: any;
}

export interface SlackSocketDelivery extends SlackEvent {
    ack: (response?: Record<string, unknown>) => Promise<void>;
}

/** The part of `SocketModeClient` the manager uses, so tests can fake it. */
export interface SlackSocketClient {
    on(event: "slack_event", listener: (delivery: SlackSocketDelivery) => void): unknown;
    once(event: "disconnected", listener: () => void): unknown;
    start(): Promise<unknown>;
    disconnect(): Promise<void>;
}

/** The triggers of this action; only their flows need a Socket Mode connection. */
export const EVENT_IDENTIFIERS = new Set([
    "SlackMessagePosted",
    "SlackAppMentioned",
    "SlackReactionAdded",
    "SlackChannelCreated",
    "SlackSlashCommand",
]);

/** Delivery types Slack expects an acknowledgement for within three seconds. */
const ACKNOWLEDGED_TYPES = new Set(["events_api", "slash_commands", "interactive"]);

/** Where a delivery happened; matched against the optional filter settings of a flow. */
export interface SlackDeliveryRoute {
    flowType: string;
    channel?: string;
    /** The timestamp of the message a reaction was added to. */
    messageTs?: string;
    /** The invoked slash command, normalized by {@link normalizeCommand}. */
    command?: string;
}

/** Lowercases a slash command and adds the leading slash, so `Deploy` matches `/deploy`. */
export function normalizeCommand(value: string): string {
    const command = value.trim().toLowerCase();
    return command.startsWith("/") ? command : `/${command}`;
}

/**
 * Maps a Socket Mode delivery to the flow type it triggers and where it
 * happened, or `undefined` if no Slack event of this action handles it.
 */
export function routeDelivery(type: string, body: SlackSocketDelivery["body"]): SlackDeliveryRoute | undefined {
    if (type === "slash_commands") {
        return {
            flowType: "SlackSlashCommand",
            channel: body?.channel_id,
            command: typeof body?.command === "string" ? normalizeCommand(body.command) : undefined,
        };
    }
    if (type !== "events_api") {
        return undefined;
    }

    const event = body?.event;
    switch (event?.type) {
        case "message":
            // /me and broadcast replies are new user messages. Skip system
            // subtypes and bots, including messages posted by this action.
            if (event.bot_id || (event.subtype && !["me_message", "thread_broadcast"].includes(event.subtype))) {
                return undefined;
            }
            return { flowType: "SlackMessagePosted", channel: event.channel };
        case "app_mention":
            return { flowType: "SlackAppMentioned", channel: event.channel };
        case "reaction_added":
            return { flowType: "SlackReactionAdded", channel: event.item?.channel, messageTs: event.item?.ts };
        case "channel_created":
            return { flowType: "SlackChannelCreated", channel: event.channel?.id };
        default:
            return undefined;
    }
}

/**
 * Converts the points in time of a delivery into `DATE` values. Message IDs
 * (`ts`, `thread_ts`, `item.ts`) stay text, so they can be passed straight into
 * the message ID parameters of the functions.
 */
export function toFlowPayload(type: string, body: SlackSocketDelivery["body"]): PlainValue {
    if (type === "slash_commands") return SlackSlashCommandPayloadSchema.parse(body);

    const event = body.event;
    const envelope = {
        ...body,
        event_time: fromUnixSeconds(body.event_time),
        event: {
            ...event,
            event_ts: fromSlackTs(event.event_ts),
            channel:
                event.channel && typeof event.channel === "object"
                    ? { ...event.channel, created: fromUnixSeconds(event.channel.created) }
                    : event.channel,
        },
    };
    // Only expose the declared fields. Slack also sends internal metadata and
    // a legacy verification token, neither of which belongs in a flow.
    switch (event.type) {
        case "message": return SlackMessagePostedEventPayloadSchema.parse(envelope);
        case "app_mention": return SlackAppMentionEventPayloadSchema.parse(envelope);
        case "reaction_added": return SlackReactionAddedEventPayloadSchema.parse(envelope);
        case "channel_created": return SlackChannelCreatedEventPayloadSchema.parse(envelope);
        default: throw new Error("Unsupported Slack event.");
    }
}

/** A flow's setting as a plain value, or `undefined` if it is not set. */
function setting(flow: ActionFlow, identifier: string): PlainValue | undefined {
    const encoded = flow.settings.find((candidate) => candidate.flowSettingId === identifier)?.value;
    return encoded ? toAllowedValue(encoded) : undefined;
}

/** A flow's text setting, or `undefined` if it is not set. */
function textSetting(flow: ActionFlow, identifier: string): string | undefined {
    const value = setting(flow, identifier);
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** The `appToken` setting of a flow, or `undefined` if it has none. */
export function appTokenOf(flow: ActionFlow): string | undefined {
    return textSetting(flow, "appToken");
}

/** The optional `channelId` setting of a flow, or `undefined` for "every channel". */
export function channelFilter(flow: ActionFlow): string | undefined {
    return textSetting(flow, "channelId");
}

/** The optional `command` setting of a flow, normalized, or `undefined` for "every command". */
export function commandFilter(flow: ActionFlow): string | undefined {
    const value = textSetting(flow, "command");
    return value === undefined ? undefined : normalizeCommand(value);
}

/** Whether a flow's filter settings let a delivery through. */
export function matchesFilters(flow: ActionFlow, route: SlackDeliveryRoute): boolean {
    const channel = channelFilter(flow);
    if (channel && channel !== route.channel) {
        return false;
    }
    const command = commandFilter(flow);
    if (command && command !== route.command) {
        return false;
    }
    const message = textSetting(flow, "messageId");
    if (!message) return true;
    // A Slack ts is unique only within its channel. Both filters must agree.
    const linkedChannel = /\/archives\/([^/?#]+)\/p\d+/.exec(message)?.[1];
    return (!linkedChannel || linkedChannel === route.channel) && normalizeMessageTs(message) === route.messageTs;
}

interface Connection {
    client?: SlackSocketClient;
    retry?: ReturnType<typeof setTimeout>;
    relay?: SlackSubscription;
}

const AUTH_ERRORS = new Set<string>([...Object.values(UnrecoverableSocketModeStartError), "token_revoked", "token_expired"]);
const RETRY_WINDOW_MS = 10 * 60_000;
const MAX_RECENT_DISPATCHES = 20_000;

/** Owns one Socket Mode client per app token in this replica's current flows. */
export class SlackSocketManager {
    private readonly connections = new Map<string, Connection>();
    private readonly dispatched = new Map<string, number>();
    private started = false;
    private relay?: SlackRelay;

    constructor(
        private readonly action: Action,
        private readonly createClient: (appToken: string) => SlackSocketClient = (appToken) =>
            new SocketModeClient({
                appToken,
                logger: slackLogger,
                // Handle every reconnect here so a rejected refresh stays local to the token.
                autoReconnectEnabled: false,
                clientOptions: { retryConfig: { retries: 0 }, timeout: 15_000 },
            }),
        private readonly reportError: (message: string) => void = (message) => console.error(`Slack Socket Mode: ${message}`)
    ) {}

    start(relay?: SlackRelay): void {
        if (this.started) return;
        this.started = true;
        this.relay = relay;
        this.action.on(CodeZeroEvent.flowUpdated, this.sync);
        this.action.on(CodeZeroEvent.flowDeleted, this.sync);
        this.sync();
    }

    async stop(): Promise<void> {
        this.started = false;
        this.action.off(CodeZeroEvent.flowUpdated, this.sync);
        this.action.off(CodeZeroEvent.flowDeleted, this.sync);
        const connections = [...this.connections.values()];
        this.connections.clear();
        await Promise.all(connections.map((connection) => this.close(connection)));
    }

    private async close(connection: Connection): Promise<void> {
        clearTimeout(connection.retry);
        connection.relay?.close();
        await connection.client?.disconnect().catch(() => this.reportError("disconnect failed."));
    }

    readonly sync = (): void => {
        if (!this.started) return;
        const wanted = new Set<string>();
        for (const flow of this.action.flows.values()) {
            if (!EVENT_IDENTIFIERS.has(flow.type)) continue;
            const token = appTokenOf(flow);
            if (token) wanted.add(token);
            else this.reportError(`flow ${flow.flowId} has no Slack app token and will not trigger.`);
        }

        for (const [token, connection] of this.connections) {
            if (!wanted.has(token)) {
                this.connections.delete(token);
                void this.close(connection);
            }
        }

        for (const token of wanted) {
            if (this.connections.has(token)) continue;
            const connection: Connection = {};
            connection.relay = this.relay?.(token, (event) => {
                if (this.connections.get(token) === connection) this.dispatch(token, event);
            });
            this.connections.set(token, connection);
            this.open(token, connection);
        }
    };

    private open(token: string, connection: Connection, delay = 1_000): void {
        const client = this.createClient(token);
        connection.client = client;
        const current = () => this.connections.get(token) === connection && connection.client === client;
        const retry = (error?: unknown) => {
            if (!current()) return;
            connection.client = undefined;
            if (error instanceof WebAPIPlatformError && AUTH_ERRORS.has(error.data.error)) {
                this.reportError("Slack rejected the app token. Replace it in the affected flows.");
                return;
            }
            if (error) this.reportError("could not connect to Slack. Retrying.");
            connection.retry = setTimeout(() => {
                if (this.connections.get(token) === connection) this.open(token, connection, Math.min(delay * 2, 60_000));
            }, delay);
        };
        client.on("slack_event", (event) => {
            if (current()) void this.handle(token, event).catch(() => this.reportError("delivery failed."));
        });
        client.once("disconnected", () => retry());
        client.start().then(() => {
            if (!current()) return client.disconnect();
            delay = 1_000;
        }).catch(retry);
    }

    /** Hand off before acknowledging, without waiting for long-running flow results. */
    async handle(token: string, { ack, type, body, envelope_id }: SlackSocketDelivery): Promise<void> {
        const relay = this.connections.get(token)?.relay;
        const event = { type, body, envelope_id };
        if (relay && routeDelivery(type, body)) {
            await relay.publish(event);
        } else {
            this.dispatch(token, event);
        }
        if (ACKNOWLEDGED_TYPES.has(type)) {
            await ack().catch(() => this.reportError("could not acknowledge a delivery."));
        }
    }

    private dispatch(token: string, { type, body, envelope_id }: SlackEvent): void {
        const route = routeDelivery(type, body);
        if (!route) return;

        const id = (type === "events_api" ? body?.event_id : body?.trigger_id) ?? envelope_id;
        let payload: PlainValue | undefined;
        for (const flow of this.action.flows.values()) {
            if (flow.type !== route.flowType || appTokenOf(flow) !== token || !matchesFilters(flow, route)) continue;
            payload ??= toFlowPayload(type, body);
            if (!this.isRetry(flow.flowId, id)) void this.fire(flow.flowId, payload);
        }
    }

    private async fire(flowId: bigint, payload: PlainValue): Promise<void> {
        try {
            await this.action.fire(flowId, payload);
        } catch {
            this.reportError(`flow ${flowId} failed.`);
        }
    }

    /** Slack event IDs are globally unique. A retry must still reach other matching flows. */
    private isRetry(flowId: bigint, id?: string): boolean {
        if (!id) return false;
        const key = `${flowId}:${id}`;
        const now = Date.now();
        if ((this.dispatched.get(key) ?? 0) > now) return true;
        // Entries expire in insertion order. Bound memory even during an event burst.
        for (const [oldest, expiry] of this.dispatched) {
            if (expiry > now && this.dispatched.size < MAX_RECENT_DISPATCHES) break;
            this.dispatched.delete(oldest);
        }
        this.dispatched.set(key, now + RETRY_WINDOW_MS);
        return false;
    }
}
