import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Action, CodeZeroEvent, RuntimeError } from "@code0-tech/hercules";
import { ActionFlow } from "@code0-tech/tucana/aquila";
import { ModuleConfigurations } from "@code0-tech/tucana/shared";
import { constructValue } from "@code0-tech/tucana/helpers";
import { getRange } from "../src/helpers.js";
import { SheetsPoller } from "../src/polling.js";

vi.mock("../src/helpers.js", () => ({ getRange: vi.fn() }));
const read = vi.mocked(getRange);
const range = (values: string[][]) => ({ range: "Inbox!A1:C100", majorDimension: "ROWS" as const, values });

function flow(id: bigint, type = "GoogleSheetsRowAdded", projectId = 1n, tab = "Inbox") {
    const target = type === "GoogleSheetsRowAdded" ? { sheetName: tab } : { range: tab + "!A1:C100" };
    const settings = { spreadsheetId: "doc", ...target, pollIntervalSeconds: 10 };
    return ActionFlow.create({
        flowId: id, projectId, type,
        settings: Object.entries(settings).map(([flowSettingId, value]) => ({ flowSettingId, value: constructValue(value) })),
    });
}

function setup() {
    const action = new Action("sheets", "1.0", "127.0.0.1:8081", "test", "simple:googlesheets", "", []);
    const fire = vi.spyOn(action, "executeFlowWithId").mockResolvedValue(null);
    const poller = new SheetsPoller(action);
    const config = (key = "fake", ids = [1n]) => {
        const message = ModuleConfigurations.create({
            moduleConfigurations: ids.map(projectId => ({
                projectId,
                moduleConfigurations: [{ identifier: "service_account_json", value: constructValue(key) }],
            })),
        });
        action.configs.update(message.moduleConfigurations);
        action.emit(CodeZeroEvent.moduleUpdated, message);
    };
    const upsert = (watch: ActionFlow) => {
        action.flows.set(watch.flowId, watch);
        action.emit(CodeZeroEvent.flowUpdated, watch);
    };
    const remove = (id: bigint) => {
        action.flows.delete(id);
        action.emit(CodeZeroEvent.flowDeleted, id);
    };
    poller.start();
    return { action, config, upsert, remove, fire, poller };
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
    it("waits for config, skips the baseline and blank gaps, and numbers multiple appends after a clear", async () => {
        const { upsert, config, fire, poller } = setup();
        const rows = [["old"], [], ["first", "new"], ["second"]];
        read.mockResolvedValueOnce(range([["old"]])).mockResolvedValueOnce(range(rows))
            .mockResolvedValueOnce(range(rows)).mockResolvedValueOnce(range([])).mockResolvedValue(range([["after clear"]]));
        upsert(flow(1n));
        expect(read).not.toHaveBeenCalled();
        config();
        await tick(9999);
        expect(read).toHaveBeenCalledWith("doc", "'Inbox'", expect.objectContaining({ projectId: 1n }));
        expect(fire).not.toHaveBeenCalled();
        config();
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
        const { upsert, config, fire, poller } = setup();
        let data = [["old"]];
        read.mockImplementation(async (_id, _range, project) => {
            if (project.projectId === 2n) throw new Error("account problem");
            return range(data);
        });
        config("key", [1n, 2n]);
        upsert(flow(1n, "GoogleSheetsRowUpdated"));
        upsert(flow(2n, "GoogleSheetsRowUpdated", 2n));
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
        const { config, upsert, remove, fire, poller } = setup();
        const late: Array<() => void> = [];
        read.mockImplementation(async () => range([]));
        config();
        upsert(flow(1n));
        await tick(0);
        for (const change of [
            () => upsert(flow(1n, "GoogleSheetsRowAdded", 1n, "Other")),
            () => config("new-key"),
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

    it("retries an unaccepted row without duplicating an already accepted row", async () => {
        const { config, upsert, fire, poller } = setup();
        read.mockResolvedValueOnce(range([])).mockResolvedValue(range([["A"], ["B"]]));
        fire.mockResolvedValueOnce(null).mockRejectedValueOnce(new RuntimeError("A-FLOW-EXECUTION-000001", "rejected"));
        config();
        upsert(flow(7n));
        await tick(30_000);
        expect(fire.mock.calls.map(([, , payload]) => payload)).toMatchObject([
            { rowNumber: 1 }, { rowNumber: 2 }, { rowNumber: 2 },
        ]);
        poller.stop();
    });

    it("expires unanswered executions without replaying writes and resumes polling", async () => {
        const { action, config, upsert, fire, poller } = setup();
        read.mockResolvedValueOnce(range([])).mockResolvedValue(range([["one"]]));
        let reject: (error: Error) => void;
        fire.mockImplementationOnce(() => new Promise((_, no) => { reject = no; }));
        const expire = vi.spyOn(action, "resolveExecutionResponse").mockImplementation(() => reject(new Error("no reply")));
        config();
        upsert(flow(1n));
        await tick(80_000);
        expect(expire).toHaveBeenCalledWith(fire.mock.calls[0][0], { oneofKind: undefined });
        expect(fire).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledTimes(3);
        poller.stop();
    });
});
