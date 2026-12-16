import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Action, CodeZeroEvent, RuntimeError } from "@code0-tech/hercules";
import { ActionFlow } from "@code0-tech/tucana/aquila";
import { SheetsClient } from "../src/client.js";
import { constructValue } from "@code0-tech/tucana/helpers";
import { getRange } from "../src/helpers.js";
import { SheetsPoller } from "../src/polling.js";

vi.mock("../src/helpers.js", () => ({ getRange: vi.fn() }));
const read = vi.mocked(getRange);
const range = (values: string[][]) => ({ range: "Inbox!A1:C100", majorDimension: "ROWS" as const, values });

function credentials(key: string) {
    return JSON.stringify({ client_email: "test@example.invalid", private_key: key });
}

function flow(id: bigint, type = "GoogleSheetsRowAdded", tab = "Inbox", key = "test-key", scopes = "") {
    const target = type === "GoogleSheetsRowAdded" ? { sheetName: tab } : { range: tab + "!A1:C100" };
    const settings = {
        serviceAccountKey: credentials(key), spreadsheetId: "doc", ...target, pollIntervalSeconds: 10, scopes,
    };
    return ActionFlow.create({
        flowId: id, projectId: 1n, type,
        settings: Object.entries(settings).map(([flowSettingId, value]) => ({ flowSettingId, value: constructValue(value) })),
    });
}

function setup() {
    const action = new Action("sheets", "1.0", "127.0.0.1:8081", "test", "simple:googlesheets", "", []);
    const fire = vi.spyOn(action, "executeFlowWithId").mockResolvedValue(null);
    const poller = new SheetsPoller(action);
    const upsert = (watch: ActionFlow) => {
        action.flows.set(watch.flowId, watch);
        action.emit(CodeZeroEvent.flowUpdated, watch);
    };
    const remove = (id: bigint) => {
        action.flows.delete(id);
        action.emit(CodeZeroEvent.flowDeleted, id);
    };
    poller.start();
    return { action, upsert, remove, fire, poller };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    read.mockReset();
    vi.useRealTimers();
});

const tick = (ms = 10_000) => vi.advanceTimersByTimeAsync(ms);

describe("Sheets polling", () => {
    it("polls without project configuration, skips blank gaps and numbers multiple appends after a clear", async () => {
        const { upsert, fire, poller } = setup();
        const rows = [["old"], [], ["first", "new"], ["second"]];
        read.mockResolvedValueOnce(range([["old"]])).mockResolvedValueOnce(range(rows))
            .mockResolvedValueOnce(range(rows)).mockResolvedValueOnce(range([])).mockResolvedValue(range([["after clear"]]));
        upsert(flow(1n));
        await tick(9999);
        expect(read).toHaveBeenCalledWith("doc", "'Inbox'", expect.any(SheetsClient));
        expect(fire).not.toHaveBeenCalled();
        upsert(flow(1n));
        await tick(1);
        expect(fire.mock.calls.map(([, id, payload]) => [id, payload])).toEqual([
            [1n, { spreadsheetId: "doc", range: "'Inbox'!A3:B3", matched: true, rowNumber: 3, values: rows[2] }],
            [1n, { spreadsheetId: "doc", range: "'Inbox'!A4:A4", matched: true, rowNumber: 4, values: rows[3] }],
        ]);
        await tick(30_000);
        expect(fire).toHaveBeenCalledTimes(3);
        expect(fire.mock.calls[2][2]).toMatchObject({ rowNumber: 1, values: ["after clear"] });
        poller.stop();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("sends a changed range or clear only to the matching flow, preserving a baseline across a failed read", async () => {
        const { upsert, fire, poller } = setup();
        let data = [["old"]];
        const other = new SheetsClient(credentials("other-key"));
        read.mockImplementation(async (_id, _range, client) => {
            if (client.sameCredentials(other)) throw new Error("account problem");
            return range(data);
        });
        upsert(flow(1n, "GoogleSheetsRowUpdated"));
        upsert(flow(2n, "GoogleSheetsRowUpdated", "Inbox", "other-key"));
        upsert(flow(3n, "another-event"));
        await tick();
        expect(read).toHaveBeenCalledTimes(4);
        expect(fire).not.toHaveBeenCalled();
        read.mockRejectedValueOnce(new Error("network"));
        data = [["new"]];
        await tick(20_000);
        data = [];
        await tick(20_000);
        expect(fire.mock.calls.map(([, id, payload]) => [id, payload])).toEqual([
            [1n, range([["new"]])], [1n, range([])],
        ]);
        poller.stop();
    });

    it("discards late reads after retargeting, credential rotation, deletion or disconnect", async () => {
        const { upsert, remove, fire, poller } = setup();
        const late: Array<() => void> = [];
        read.mockImplementation(async () => range([]));
        upsert(flow(1n));
        await tick(0);
        for (const change of [
            () => upsert(flow(1n, "GoogleSheetsRowAdded", "Other")),
            () => upsert(flow(1n, "GoogleSheetsRowAdded", "Other", "new-key")),
            () => upsert(flow(1n, "GoogleSheetsRowAdded", "Other", "new-key", "readonly")),
            () => { remove(1n); upsert(flow(1n)); },
            () => poller.stop(),
        ]) {
            read.mockImplementationOnce(() => new Promise(resolve => late.push(() => resolve(range([["stale"]])))));
            await tick(30_000);
            expect(late).toHaveLength(1);
            change();
            late.pop()!();
            await tick(0);
        }
        expect(fire).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("stops a watch when the key is removed or invalid and never logs the input", async () => {
        const { upsert, fire, poller } = setup();
        read.mockResolvedValue(range([["initial"]]));
        upsert(flow(1n));
        await tick(0);
        const invalid = flow(1n);
        invalid.settings[0].value = constructValue("secret-canary");
        upsert(invalid);
        const missing = flow(2n);
        missing.settings.shift();
        upsert(missing);
        await tick(20_000);
        expect(read).toHaveBeenCalledTimes(1);
        expect(fire).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalledWith(expect.any(String), "INVALID_GOOGLE_CREDENTIALS");
        expect(console.error).toHaveBeenCalledWith(expect.any(String), "MISSING_GOOGLE_CREDENTIALS");
        expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret-canary");
        poller.stop();
    });

    it("retries an unaccepted row without duplicating an already accepted row", async () => {
        const { upsert, fire, poller } = setup();
        read.mockResolvedValueOnce(range([])).mockResolvedValue(range([["A"], ["B"]]));
        fire.mockResolvedValueOnce(null).mockRejectedValueOnce(new RuntimeError("A-FLOW-EXECUTION-000001", "rejected"));
        upsert(flow(7n));
        await tick(30_000);
        expect(fire.mock.calls.map(([, , payload]) => payload)).toMatchObject([
            { rowNumber: 1 }, { rowNumber: 2 }, { rowNumber: 2 },
        ]);
        poller.stop();
    });

    it("expires unanswered executions without replaying writes and resumes polling", async () => {
        const { action, upsert, fire, poller } = setup();
        read.mockResolvedValueOnce(range([])).mockResolvedValue(range([["one"]]));
        let reject: (error: Error) => void;
        fire.mockImplementationOnce(() => new Promise((_, no) => { reject = no; }));
        const expire = vi.spyOn(action, "resolveExecutionResponse").mockImplementation(() => reject(new Error("no reply")));
        upsert(flow(1n));
        await tick(80_000);
        expect(expire).toHaveBeenCalledWith(fire.mock.calls[0][0], { oneofKind: undefined });
        expect(fire).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledTimes(3);
        poller.stop();
    });
});
