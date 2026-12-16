import "reflect-metadata";
import { EventEmitter } from "node:events";
import { Action, CodeZeroEvent } from "@code0-tech/hercules";
import type { ActionFlow } from "@code0-tech/tucana/aquila";
import { constructValue } from "@code0-tech/tucana/helpers";
import { WebAPIPlatformError } from "@slack/web-api";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    matchesFilters,
    normalizeCommand,
    normalizeMessageTs,
    routeDelivery,
    SlackSocketClient,
    SlackSocketDelivery,
    SlackSocketManager,
    toFlowPayload,
} from "../src/socketMode.js";

const flow = (
    flowId: number,
    appToken: string | undefined,
    type: string,
    channelId?: string,
    messageId?: string,
    command?: string
): ActionFlow =>
    ({
        flowId: BigInt(flowId),
        projectId: 1n,
        type,
        settings: [
            ...(appToken === undefined
                ? []
                : [{ flowSettingId: "appToken", value: constructValue(appToken) }]),
            ...(channelId === undefined ? [] : [{ flowSettingId: "channelId", value: constructValue(channelId) }]),
            ...(messageId === undefined ? [] : [{ flowSettingId: "messageId", value: constructValue(messageId) }]),
            ...(command === undefined ? [] : [{ flowSettingId: "command", value: constructValue(command) }]),
        ],
    }) as unknown as ActionFlow;

/** Just enough of an Action: flows, events and fire. */
function fakeAction(flows: ActionFlow[] = []) {
    const emitter = new EventEmitter();
    const action = {
        flows: new Map(flows.map((entry) => [entry.flowId, entry])),
        on: emitter.on.bind(emitter),
        off: emitter.off.bind(emitter),
        emit: emitter.emit.bind(emitter),
        fire: vi.fn(async (_flowId: bigint, _payload?: unknown) => null),
    };
    return action as typeof action & Action;
}

/** A fake SocketModeClient that records its token and lets tests push deliveries. */
function fakeClients(start = async (_token: string): Promise<unknown> => undefined) {
    const created: { appToken: string; client: EventEmitter & SlackSocketClient; deliver: (delivery: SlackSocketDelivery) => void }[] = [];
    const createClient = (appToken: string) => {
        const client = Object.assign(new EventEmitter(), {
            start: vi.fn(() => start(appToken)),
            disconnect: vi.fn(async () => undefined),
        });
        created.push({ appToken, client, deliver: (delivery) => client.emit("slack_event", delivery) });
        return client;
    };
    return { created, createClient };
}

const eventsApi = (event: Record<string, unknown>) => ({
    ack: vi.fn(async () => undefined),
    type: "events_api",
    body: { type: "event_callback", team_id: "T1", event },
});

describe("routeDelivery", () => {
    it("maps each Slack event to its trigger and channel", () => {
        expect(routeDelivery("events_api", { event: { type: "message", channel: "C1", text: "hi" } })).toEqual({
            flowType: "SlackMessagePosted",
            channel: "C1",
        });
        expect(routeDelivery("events_api", { event: { type: "app_mention", channel: "C2" } })).toEqual({
            flowType: "SlackAppMentioned",
            channel: "C2",
        });
        expect(
            routeDelivery("events_api", { event: { type: "reaction_added", item: { channel: "C3", ts: "1712345678.123456" } } })
        ).toEqual({
            flowType: "SlackReactionAdded",
            channel: "C3",
            messageTs: "1712345678.123456",
        });
        expect(routeDelivery("events_api", { event: { type: "channel_created", channel: { id: "C4" } } })).toEqual({
            flowType: "SlackChannelCreated",
            channel: "C4",
        });
        expect(routeDelivery("slash_commands", { command: "/Deploy", channel_id: "C5" })).toEqual({
            flowType: "SlackSlashCommand",
            channel: "C5",
            command: "/deploy",
        });
    });

    it.each(["me_message", "thread_broadcast"])("routes human %s messages but skips bots", (subtype) => {
        const event = { type: "message", channel: "C1", user: "U1", subtype };
        expect(routeDelivery("events_api", { event })).toEqual({ flowType: "SlackMessagePosted", channel: "C1" });
        expect(routeDelivery("events_api", { event: { ...event, bot_id: "B1" } })).toBeUndefined();
    });

    it("skips bot messages, system events and unknown deliveries", () => {
        expect(routeDelivery("events_api", { event: { type: "message", channel: "C1", bot_id: "B1" } })).toBeUndefined();
        expect(routeDelivery("events_api", { event: { type: "message", channel: "C1", subtype: "message_changed" } })).toBeUndefined();
        expect(routeDelivery("events_api", { event: { type: "team_join" } })).toBeUndefined();
        expect(routeDelivery("interactive", { type: "block_actions" })).toBeUndefined();
    });
});

describe("normalizeMessageTs", () => {
    it("accepts a timestamp, the p… part of a link or a whole message link", () => {
        expect(normalizeMessageTs("1712345678.123456")).toBe("1712345678.123456");
        expect(normalizeMessageTs(" 1712345678123456 ")).toBe("1712345678.123456");
        expect(normalizeMessageTs("p1712345678123456")).toBe("1712345678.123456");
        expect(normalizeMessageTs("https://team.slack.com/archives/C0123ABC/p1712345678123456")).toBe("1712345678.123456");
        expect(
            normalizeMessageTs("https://team.slack.com/archives/C0123ABC/p1712345678123456?thread_ts=1712345600.000100&cid=C0123ABC")
        ).toBe("1712345678.123456");
    });
});

describe("toFlowPayload", () => {
    it("turns the points in time of an Events API delivery into DATE values and keeps message IDs as text", () => {
        expect(
            toFlowPayload("events_api", {
                type: "event_callback",
                event_time: 1712345678,
                event: { type: "message", channel: "C1", ts: "1712345678.123456", event_ts: "1712345678.123456" },
            })
        ).toMatchObject({
            type: "event_callback",
            event_time: 1712345678000000,
            event: { thread_ts: null, type: "message", channel: "C1", ts: "1712345678.123456", event_ts: 1712345678123456 },
        });
    });

    it("keeps the reacted message ID and converts a created channel", () => {
        const reaction = toFlowPayload("events_api", {
            type: "event_callback",
            event: { type: "reaction_added", user: "U1", reaction: "eyes", item: { type: "message", channel: "C1", ts: "1712345678.000001" } },
        }) as { event: { item: { ts: string } } };
        const created = toFlowPayload("events_api", {
            type: "event_callback",
            event: { type: "channel_created", channel: { id: "C1", created: 1712345678 } },
        }) as { event: { channel: { created: number } } };

        expect(reaction.event.item.ts).toBe("1712345678.000001");
        expect(created.event.channel.created).toBe(1712345678000000);
    });

    it("drops legacy verification tokens and undeclared fields from events and commands", () => {
        const command = toFlowPayload("slash_commands", { token: "secret", command: "/deploy" });
        expect(command).toMatchObject({ command: "/deploy", text: null });
        const mention = toFlowPayload("events_api", {
            type: "event_callback", token: "secret",
            event: { type: "app_mention", channel: "C1", ts: "123.456789", internal: "secret" },
        });
        expect(mention).toMatchObject({ event: { channel: "C1", text: null } });
        expect(JSON.stringify([command, mention])).not.toContain("secret");
    });
});

describe("SlackSocketManager", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("closes a pending client even if the same token has already been reused", async () => {
        const action = fakeAction([flow(1, "xapp-one", "SlackMessagePosted")]);
        let finish!: () => void;
        const starting = new Promise<void>((resolve) => { finish = resolve; });
        const { created, createClient } = fakeClients(() => starting);
        const manager = new SlackSocketManager(action, createClient);
        manager.start();

        action.flows.clear();
        action.emit(CodeZeroEvent.flowDeleted, 1n);
        action.flows.set(2n, flow(2, "xapp-one", "SlackMessagePosted"));
        action.emit(CodeZeroEvent.flowUpdated, action.flows.get(2n));
        finish();
        await starting;

        expect(created[0].client.disconnect).toHaveBeenCalledTimes(2);
        expect(created[1].client.disconnect).not.toHaveBeenCalled();
        const delivery = eventsApi({ type: "message", channel: "C1", ts: "1712345678.123456" });
        created[0].deliver(delivery);
        expect(delivery.ack).not.toHaveBeenCalled();
        expect(action.fire).not.toHaveBeenCalled();
        await manager.stop();
    });

    it("isolates a rejected refresh from healthy apps and stops retrying revoked tokens", async () => {
        vi.useFakeTimers();
        const action = fakeAction([flow(1, "xapp-old", "SlackMessagePosted"), flow(2, "xapp-ok", "SlackMessagePosted")]);
        let revoked = false;
        const { created, createClient } = fakeClients(async (token) => {
            if (revoked && token === "xapp-old") throw new WebAPIPlatformError({ ok: false, error: "invalid_auth" });
        });
        const manager = new SlackSocketManager(action, createClient, vi.fn());
        manager.start();
        await vi.advanceTimersByTimeAsync(0);
        revoked = true;
        created[0].client.emit("disconnected");
        await vi.advanceTimersByTimeAsync(90_000);

        expect(created.map(({ appToken }) => appToken)).toEqual(["xapp-old", "xapp-ok", "xapp-old"]);
        created[1].deliver(eventsApi({ type: "message", channel: "C1", ts: "1712345678.123456" }));
        expect(action.fire).toHaveBeenCalledWith(2n, expect.anything());
        await manager.stop();
    });

    it("backs off on transient failures and cancels retries when the last flow disappears", async () => {
        vi.useFakeTimers();
        const action = fakeAction([flow(1, "xapp-one", "SlackMessagePosted")]);
        const { created, createClient } = fakeClients(async () => { throw new Error("offline"); });
        const manager = new SlackSocketManager(action, createClient, vi.fn());
        manager.start();
        await vi.advanceTimersByTimeAsync(2_999);
        expect(created).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(created).toHaveLength(3);
        action.flows.clear();
        action.emit(CodeZeroEvent.flowDeleted, 1n);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(created).toHaveLength(3);
        await manager.stop();
    });

    it("acknowledges retries but only dispatches each event once per flow until expiry", async () => {
        vi.useFakeTimers();
        const action = fakeAction([flow(1, "xapp-one", "SlackMessagePosted")]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        const delivery = eventsApi({ type: "message", channel: "C1", ts: "1712345678.123456" });
        const body = { ...delivery.body, event_id: "EvSame" };
        await manager.handle("xapp-one", { ...delivery, body, envelope_id: "first" });
        action.flows.set(2n, flow(2, "xapp-one", "SlackMessagePosted"));
        await manager.handle("xapp-one", { ...delivery, body, envelope_id: "retry" });
        expect(delivery.ack).toHaveBeenCalledTimes(2);
        expect(action.fire.mock.calls.map(([id]) => id)).toEqual([1n, 2n]);

        vi.advanceTimersByTime(600_001);
        await manager.handle("xapp-one", { ...delivery, body });
        expect(action.fire.mock.calls.map(([id]) => id)).toEqual([1n, 2n, 1n, 2n]);
    });

    it("distinguishes a new slash command from a retry of the same trigger", async () => {
        const action = fakeAction([flow(1, "xapp-one", "SlackSlashCommand")]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        const ack = vi.fn(async () => undefined);
        for (const trigger_id of ["first", "first", "second"]) {
            await manager.handle("xapp-one", { type: "slash_commands", ack, body: { command: "/deploy", trigger_id } });
        }
        expect(ack).toHaveBeenCalledTimes(3);
        expect(action.fire).toHaveBeenCalledTimes(2);
    });

    it("starts all assigned flows before acknowledging, even when a flow is still running", async () => {
        const action = fakeAction([flow(1, "xapp-one", "SlackMessagePosted"), flow(2, "xapp-one", "SlackMessagePosted")]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        let finish!: () => void;
        action.fire.mockImplementationOnce(() => new Promise<null>((resolve) => { finish = () => resolve(null); }));
        const delivery = eventsApi({ type: "message", channel: "C1", ts: "1712345678.123456" });

        await manager.handle("xapp-one", delivery);

        expect(action.fire.mock.calls.map(([id]) => id)).toEqual([1n, 2n]);
        expect(delivery.ack).toHaveBeenCalledOnce();
        expect(action.fire.mock.invocationCallOrder[1]).toBeLessThan(delivery.ack.mock.invocationCallOrder[0]);
        finish();
    });

    it.each(["throw", "reject"])("isolates a flow that fails by %s", async (failure) => {
        const action = fakeAction([flow(1, "xapp-one", "SlackMessagePosted"), flow(2, "xapp-one", "SlackMessagePosted")]);
        action.fire.mockImplementationOnce(() => {
            if (failure === "throw") throw new Error("private");
            return Promise.reject(new Error("private"));
        });
        const report = vi.fn();
        const manager = new SlackSocketManager(action, fakeClients().createClient, report);
        const delivery = eventsApi({ type: "message", channel: "C1", ts: "1712345678.123456" });
        await manager.handle("xapp-one", delivery);

        expect(action.fire.mock.calls.map(([id]) => id)).toEqual([1n, 2n]);
        expect(delivery.ack).toHaveBeenCalledOnce();
        expect(report).toHaveBeenCalledExactlyOnceWith("flow 1 failed.");
    });

    it("opens one connection per app token the trigger flows use", () => {
        const action = fakeAction([
            flow(1, "xapp-one", "SlackMessagePosted"),
            flow(2, "xapp-one", "SlackReactionAdded"),
            flow(3, "xapp-three", "SlackSlashCommand"),
            flow(4, undefined, "SlackMessagePosted"),
            flow(5, "xapp-ignored", "SomeOtherFlow"),
        ]);
        const { created, createClient } = fakeClients();

        new SlackSocketManager(action, createClient, () => undefined).start();

        expect(created.map((entry) => entry.appToken)).toEqual(["xapp-one", "xapp-three"]);
        expect(created.every((entry) => vi.mocked(entry.client.start).mock.calls.length === 1)).toBe(true);
    });

    it("opens and closes connections when the flows change", () => {
        const action = fakeAction([flow(1, "xapp-old", "SlackMessagePosted"), flow(2, "xapp-two", "SlackMessagePosted")]);
        const { created, createClient } = fakeClients();
        new SlackSocketManager(action, createClient).start();

        action.flows.set(1n, flow(1, "xapp-new", "SlackMessagePosted"));
        action.flows.delete(2n);
        action.emit(CodeZeroEvent.flowUpdated, action.flows.get(1n));

        expect(created.map((entry) => entry.appToken)).toEqual(["xapp-old", "xapp-two", "xapp-new"]);
        expect(created[0].client.disconnect).toHaveBeenCalled();
        expect(created[1].client.disconnect).toHaveBeenCalled();
        expect(created[2].client.disconnect).not.toHaveBeenCalled();
    });

    it("acknowledges a delivery and fires the matching flows of that app only", async () => {
        const action = fakeAction([
            flow(10, "xapp-one", "SlackMessagePosted"),
            flow(11, "xapp-one", "SlackMessagePosted", "C1"),
            flow(12, "xapp-one", "SlackMessagePosted", "C9"),
            flow(13, "xapp-one", "SlackAppMentioned"),
            flow(14, "xapp-two", "SlackMessagePosted"),
        ]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        const delivery = eventsApi({ type: "message", channel: "C1", text: "hi", ts: "1712345678.123456" });

        await manager.handle("xapp-one", delivery);

        expect(delivery.ack).toHaveBeenCalledOnce();
        expect(action.fire.mock.calls.map(([flowId]) => flowId)).toEqual([10n, 11n]);
        expect(action.fire).toHaveBeenCalledWith(10n, toFlowPayload(delivery.type, delivery.body));
    });

    it("fires reaction flows only for the selected message", async () => {
        const action = fakeAction([
            flow(10, "xapp-one", "SlackReactionAdded"),
            flow(11, "xapp-one", "SlackReactionAdded", undefined, "https://team.slack.com/archives/C1/p1712345678123456"),
            flow(12, "xapp-one", "SlackReactionAdded", "C1", "1712345678.123456"),
            flow(13, "xapp-one", "SlackReactionAdded", undefined, "1712345678.999999"),
            flow(14, "xapp-one", "SlackReactionAdded", "C9", "1712345678.123456"),
        ]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        const delivery = eventsApi({
            type: "reaction_added",
            user: "U1",
            reaction: "white_check_mark",
            item: { type: "message", channel: "C1", ts: "1712345678.123456" },
        });

        await manager.handle("xapp-one", delivery);

        expect(action.fire.mock.calls.map(([flowId]) => flowId)).toEqual([10n, 11n, 12n]);
    });

    it("scopes a reaction permalink to its channel even without a separate filter", () => {
        const link = "https://team.slack.com/archives/C1/p1712345678123456?thread_ts=1700000000.000100";
        const route = { flowType: "SlackReactionAdded", channel: "C2", messageTs: "1712345678.123456" };
        const linked = flow(1, "xapp", route.flowType, undefined, link);
        expect(matchesFilters(linked, route)).toBe(false);
        expect(matchesFilters(linked, { ...route, channel: "C1" })).toBe(true);
        expect(matchesFilters(flow(2, "xapp", route.flowType, "C2", link), route)).toBe(false);
        expect(matchesFilters(flow(3, "xapp", route.flowType, undefined, route.messageTs), route)).toBe(true);
    });

    it("still acknowledges deliveries no flow is interested in", async () => {
        const action = fakeAction([flow(10, "xapp-one", "SlackMessagePosted")]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);
        const delivery = eventsApi({ type: "message", channel: "C1", bot_id: "B1" });

        await manager.handle("xapp-one", delivery);

        expect(delivery.ack).toHaveBeenCalledOnce();
        expect(action.fire).not.toHaveBeenCalled();
    });

    it("routes deliveries from a connection to the flows of that app token", async () => {
        const action = fakeAction([flow(10, "xapp-one", "SlackSlashCommand"), flow(20, "xapp-two", "SlackSlashCommand")]);
        const { created, createClient } = fakeClients();
        new SlackSocketManager(action, createClient).start();

        created[1].deliver({
            ack: vi.fn(async () => undefined),
            type: "slash_commands",
            body: { command: "/deploy", channel_id: "C1" },
        });

        await vi.waitFor(() => expect(action.fire).toHaveBeenCalledOnce());
        expect(action.fire).toHaveBeenCalledWith(20n, expect.objectContaining({ command: "/deploy", channel_id: "C1" }));
    });
    it("only fires slash command flows whose command setting matches", async () => {
        const action = fakeAction([
            flow(10, "xapp-one", "SlackSlashCommand", undefined, undefined, "deploy"),
            flow(20, "xapp-one", "SlackSlashCommand", undefined, undefined, "/status"),
            flow(30, "xapp-one", "SlackSlashCommand"),
        ]);
        const manager = new SlackSocketManager(action, fakeClients().createClient);

        await manager.handle("xapp-one", {
            ack: vi.fn(async () => undefined),
            type: "slash_commands",
            body: { command: "/deploy", channel_id: "C1" },
        });

        expect(action.fire).toHaveBeenCalledTimes(2);
        expect(action.fire).toHaveBeenCalledWith(10n, expect.anything());
        expect(action.fire).toHaveBeenCalledWith(30n, expect.anything());
    });
});

describe("command filter", () => {
    it("normalizes the leading slash and case", () => {
        expect(normalizeCommand("Deploy")).toBe("/deploy");
        expect(normalizeCommand(" /deploy ")).toBe("/deploy");
    });

    it("lets every command through when no command is set", () => {
        const route = { flowType: "SlackSlashCommand", command: "/deploy" };
        expect(matchesFilters(flow(1, "xapp", "SlackSlashCommand"), route)).toBe(true);
        expect(matchesFilters(flow(1, "xapp", "SlackSlashCommand", undefined, undefined, "/DEPLOY"), route)).toBe(true);
        expect(matchesFilters(flow(1, "xapp", "SlackSlashCommand", undefined, undefined, "/status"), route)).toBe(false);
    });
});
