import "reflect-metadata";
import { EventEmitter, once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Action, CodeZeroEvent, RuntimeError } from "@code0-tech/hercules";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Deliveries } from "../src/delivery.js";
import { EventBridge } from "../src/eventBridge.js";
import { ActionFlow, deriveSecret, SECRET_HEADER, webhookPath } from "../src/webhook.js";

const token = "123:fixture";
const flow = (id: bigint, chat = "7"): ActionFlow => ({
    flowId: id,
    type: "TelegramMessageReceived",
    settings: Object.entries({ botToken: token, chatId: chat }).map(([flowSettingId, stringValue]) => ({
        flowSettingId,
        value: { kind: { oneofKind: "stringValue", stringValue } },
    })),
} as ActionFlow);

function runtime(...flows: ActionFlow[]) {
    const fire = vi.fn(async (_id: bigint): Promise<unknown> => null);
    const action = Object.assign(new EventEmitter(), { flows: { values: () => flows }, fire }) as unknown as Action;
    return { action, flows, fire };
}

describe("Telegram delivery receipts", () => {
    it("coalesces concurrent retries, handles out-of-order IDs and scopes IDs to the bot", async () => {
        const { action, fire, flows } = runtime(flow(1n));
        const store = new Deliveries();
        try {
            const deliver = (event: string) => store.deliver(action, event, flows, null);
            await Promise.all([deliver("a/7"), deliver("a/7"), deliver("a/6"), deliver("b/7")]);
            await deliver("a/7");
            expect(fire).toHaveBeenCalledTimes(3);
        } finally {
            store.close();
        }
    });

    it("keeps successful targets across restarts and retries only a rejected handoff", async () => {
        const directory = mkdtempSync(join(tmpdir(), "telegram-test-"));
        const { action, fire, flows } = runtime(flow(1n), flow(2n));
        let store = new Deliveries(directory);
        try {
            expect(() => new Deliveries(directory)).toThrow(/one action/);
            fire.mockRejectedValueOnce(new RuntimeError("A-FLOW-EXECUTION-000001", "rejected"));
            await expect(store.deliver(action, "a/8", flows, null)).rejects.toThrow();
            store.close();
            store = new Deliveries(directory);
            await store.deliver(action, "a/8", flows, null);
            await store.deliver(action, "a/8", flows, null);
            expect(fire.mock.calls.map(([id]) => id)).toEqual([1n, 2n, 1n]);
        } finally {
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it("does not repeat side effects on a runtime error, and expires receipts after a day", async () => {
        const { action, fire, flows } = runtime(flow(1n));
        const store = new Deliveries();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const now = vi.spyOn(Date, "now").mockReturnValue(1000);
        try {
            fire.mockRejectedValueOnce(new RuntimeError("T-STD-00001", "failed inside flow"));
            await store.deliver(action, "a/9", flows, null);
            await store.deliver(action, "a/9", flows, null);
            expect(fire).toHaveBeenCalledOnce();
            now.mockReturnValue(1000 + 86_400_000);
            await store.deliver(action, "a/9", flows, null);
            expect(fire).toHaveBeenCalledTimes(2);
        } finally {
            store.close();
            vi.restoreAllMocks();
        }
    });
});

describe("webhook HTTP server", () => {
    let server: Server;

    async function listen() {
        const { action, fire, flows } = runtime(flow(1n));
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const bridge = new EventBridge(action, { host: "127.0.0.1", port: 0 });
        server = bridge.start();
        await once(server, "listening");
        await bridge.sync();
        return { bridge, action, fire, flows };
    }

    function post(id: number, path = webhookPath(token)): Promise<number> {
        return new Promise((resolve, reject) => {
            const req = request({
                host: "127.0.0.1",
                port: (server.address() as AddressInfo).port,
                path,
                method: "POST",
                headers: { [SECRET_HEADER]: deriveSecret(token) },
            }, (response) => {
                response.resume();
                resolve(response.statusCode!);
            });
            req.on("error", reject);
            req.end(JSON.stringify({
                update_id: id,
                message: { message_id: 1, chat: { id: 7, type: "private" }, date: 1700000000, text: "hi" },
            }));
        });
    }

    afterEach(async () => {
        vi.restoreAllMocks();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it("survives a malformed request target and refuses updates while disconnected", async () => {
        const { bridge, fire } = await listen();
        expect(await post(1, "//")).toBe(400);
        expect(await post(1)).toBe(200);
        bridge.offline();
        expect(await post(2)).toBe(503);
        await bridge.sync();
        expect(await post(2)).toBe(200);
        expect(fire).toHaveBeenCalledTimes(2);
    });

    it("never acknowledges a rejected dispatch and lets the same ID retry", async () => {
        const { fire } = await listen();
        fire.mockRejectedValueOnce(new Error("stream closed"));
        expect(await post(3)).toBe(503);
        expect(await post(3)).toBe(200);
        expect(await post(3)).toBe(200);
        expect(fire).toHaveBeenCalledTimes(2);
    });

    it("applies changed chat filters immediately and drops deleted routes", async () => {
        const { action, fire, flows } = await listen();
        flows[0] = flow(1n, "88");
        action.emit(CodeZeroEvent.flowUpdated, flows[0]);
        expect(await post(4)).toBe(200);
        flows.length = 0;
        action.emit(CodeZeroEvent.flowDeleted, 1n);
        expect(await post(5)).toBe(404);
        expect(fire).not.toHaveBeenCalled();
    });
});
