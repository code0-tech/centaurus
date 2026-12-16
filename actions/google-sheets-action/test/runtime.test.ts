import "reflect-metadata";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigManager, FunctionContext } from "@code0-tech/hercules";
import { Flows, Module } from "@code0-tech/tucana/shared";
import axios, { AxiosError, type AxiosResponse } from "axios";
import { DEFAULT_SCOPES, pruneClients } from "../src/client.js";
import { SheetsGetRangeFunction } from "../src/functions/sheetsGetRangeFunction.js";
import { SheetsLookupRowFunction } from "../src/functions/sheetsLookupRowFunction.js";
import { SheetsAppendRowFunction } from "../src/functions/sheetsAppendRowFunction.js";
import { SheetsUpdateRangeFunction } from "../src/functions/sheetsUpdateRangeFunction.js";
import { SheetsCreateSheetFunction } from "../src/functions/sheetsCreateSheetFunction.js";
import { SheetsBatchUpdateFunction } from "../src/functions/sheetsBatchUpdateFunction.js";
import { SheetsClearRangeFunction } from "../src/functions/sheetsClearRangeFunction.js";

const { login, clients } = vi.hoisted(() => ({ login: vi.fn(), clients: vi.fn() }));
vi.mock("google-auth-library", () => ({
    JWT: class {
        constructor(options: unknown) { clients(options); }
        getAccessToken = login;
    },
}));

const adapter = vi.fn();
const originalAdapter = axios.defaults.adapter;
function context(projectId = 1n, key = "test-key", scopes?: string): FunctionContext {
    const raw = JSON.stringify({ client_email: "service@example.invalid", private_key: key });
    return {
        projectId, executionId: "test", executeFlow: vi.fn(),
        matchedConfig: {
            projectId, configValues: [],
            findConfig: name => name === "service_account_json" ? raw : scopes,
        },
    };
}

beforeEach(() => {
    axios.defaults.adapter = adapter;
    adapter.mockResolvedValue({ data: {} });
    login.mockResolvedValue({ token: "fake-access-token" });
});
afterEach(() => {
    axios.defaults.adapter = originalAdapter;
    vi.resetAllMocks();
    vi.unstubAllEnvs();
    pruneClients(new ConfigManager());
});

it("exports every runtime definition and both sample flows without publishing an environment key", async () => {
    vi.stubEnv("HERCULES_EXPORT", "1");
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", "test-key-canary");
    vi.stubEnv("HERCULES_ACTION_ID", "sheets-test");
    vi.stubEnv("HERCULES_SDK_VERSION", "1.2.3");
    const { action } = await import("../src/index.js");
    const mod = action.buildModule();
    expect(mod.identifier).toBe("sheets-test");
    expect(mod.version).toBe("1.2.3");
    expect(JSON.stringify(Module.toJson(mod))).not.toContain("test-key-canary");
    expect(mod.definitionDataTypes).toHaveLength(6);
    expect(mod.runtimeFunctionDefinitions).toHaveLength(9);
    expect(mod.runtimeFlowTypes.map(t => t.identifier)).toEqual(["GoogleSheetsRowAdded", "GoogleSheetsRowUpdated"]);
    const flows = Flows.fromJsonString(readFileSync(new URL("../examples/flowExport.json", import.meta.url), "utf8"));
    for (const flow of flows.flows) {
        const event = mod.runtimeFlowTypes.find(e => e.identifier === flow.type);
        expect(event?.signature).toBe(flow.signature);
        expect(event?.runtimeSettings.map(s => s.identifier)).toEqual(flow.settings.map(s => s.flowSettingId));
        for (const node of flow.nodeFunctions) {
            const fn = mod.runtimeFunctionDefinitions.find(f => f.runtimeName === node.runtimeFunctionId);
            expect(fn?.runtimeParameterDefinitions.map(p => p.runtimeName)).toEqual(node.parameters.map(p => p.runtimeParameterId));
        }
    }
});

describe("project credentials", () => {
    const get = new SheetsGetRangeFunction();
    it("reuses unchanged config replays, isolates projects and honors key and scope rotation", async () => {
        for (const config of [context(), context(), context(2n, "key-2"), context(1n, "new"), context(1n, "new", "one,  two")]) {
            await get.run(config, "doc", "A1");
        }
        expect(clients.mock.calls.map(([c]) => [c.key, c.scopes])).toEqual([
            ["test-key", [DEFAULT_SCOPES]], ["key-2", [DEFAULT_SCOPES]], ["new", [DEFAULT_SCOPES]], ["new", ["one", "two"]],
        ]);
        pruneClients(new ConfigManager());
        await get.run(context(1n, "new", "one,  two"), "doc", "A1");
        expect(clients).toHaveBeenCalledTimes(5);
    });

    it.each(["", "  ", "{", "null", "[]", '{"client_email":true,"private_key":1}'])("rejects invalid JSON credentials %s before I/O", async raw => {
        const ctx = context();
        ctx.matchedConfig.findConfig = () => raw;
        await expect(get.run(ctx, "doc", "A1")).rejects.toMatchObject({
            code: raw.trim() ? "INVALID_GOOGLE_CREDENTIALS" : "MISSING_GOOGLE_CREDENTIALS",
        });
        expect(login).not.toHaveBeenCalled();
        expect(adapter).not.toHaveBeenCalled();
    });

    it("evicts failed clients and keeps vendor responses out of errors", async () => {
        login.mockRejectedValueOnce(new Error("test-key-canary"));
        await expect(get.run(context(), "doc", "A1")).rejects.toMatchObject({
            code: "GOOGLE_AUTH_FAILED", description: expect.not.stringContaining("test-key-canary"),
        });
        adapter.mockRejectedValueOnce(new AxiosError("test-key-canary", "403", undefined, undefined,
            { status: 403, data: { error: { message: "test-key-canary" } } } as AxiosResponse));
        await expect(get.run(context(), "doc", "A1")).rejects.toMatchObject({
            code: "ERROR_READING_SHEETS_RANGE", description: expect.stringMatching(/^[^:]+HTTP 403\.$/),
        });
        expect(clients).toHaveBeenCalledTimes(2);
    });
});

describe("Sheets requests", () => {
    it("quotes ambiguous tab names and writes a single row", async () => {
        adapter.mockResolvedValueOnce({ data: { updates: { updatedRange: "'A1'!A2:B2", updatedRows: 1, updatedCells: 2 } } });
        const result = await new SheetsAppendRowFunction().run(context(), "doc", "A1", ["1", "2"]);
        expect(adapter.mock.calls[0][0]).toMatchObject({
            url: "/doc/values/'A1':append", method: "post", data: '{"values":[["1","2"]]}',
            params: { valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS" },
        });
        expect(adapter.mock.calls[0][0].headers.Authorization).toBe("Bearer fake-access-token");
        expect(result).toEqual({ spreadsheetId: "doc", updatedRange: "'A1'!A2:B2", updatedRows: 1, updatedColumns: 0, updatedCells: 2 });
    });

    it("returns an entire matched row and a reusable range, including apostrophes", async () => {
        adapter.mockResolvedValue({ data: { values: [[], ["ticket", 0, false], ["other", 0]] } });
        const lookup = new SheetsLookupRowFunction();
        const match = await lookup.run(context(), "doc", "Bob's data", "b", "0");
        expect(adapter.mock.calls[0][0].url).toBe("/doc/values/'Bob''s%20data'");
        expect(match).toEqual({
            spreadsheetId: "doc", range: "'Bob''s data'!A2:C2", rowNumber: 2, matched: true, values: ["ticket", "0", "false"],
        });
        expect(await lookup.run(context(), "doc", "Bob's data", "2", "0")).toEqual(match);
        expect(await lookup.run(context(), "doc", "Bob's data", "A", "absent")).toMatchObject({
            matched: false, rowNumber: null, values: [],
        });
    });

    it.each(["A1", "0", "1.5", "ZZZZ", "18279", "9".repeat(310)])("rejects an invalid column before reading", async column => {
        await expect(new SheetsLookupRowFunction().run(context(), "doc", "A1", column, "")).rejects.toMatchObject({
            code: "INVALID_SHEETS_COLUMN",
        });
        expect(adapter).not.toHaveBeenCalled();
    });

    it("writes, reads and clears a range without quoting an already formed A1 reference", async () => {
        const range = "'Sales 1'!A1:B1";
        const values = [["42", "paid"]];
        adapter.mockResolvedValueOnce({ data: { updatedRange: range, updatedCells: 2 } })
            .mockResolvedValueOnce({ data: { range, values } });
        expect((await new SheetsUpdateRangeFunction().run(context(), "doc", range, values)).updatedCells).toBe(2);
        expect(await new SheetsGetRangeFunction().run(context(), "doc", range)).toEqual({ range, values, majorDimension: "ROWS" });
        expect(await new SheetsClearRangeFunction().run(context(), "doc", range)).toBe(true);
        const url = "/doc/values/'Sales%201'!A1%3AB1";
        expect(adapter.mock.calls.map(([c]) => [c.method, c.url])).toEqual([["put", url], ["get", url], ["post", url + ":clear"]]);
        expect(JSON.parse(adapter.mock.calls[0][0].data)).toEqual({ range, values });
    });

    it("preserves arbitrary batch replies and maps addSheet properties", async () => {
        const properties = { sheetId: 0, title: "Test", index: 0, gridProperties: { rowCount: 100 } };
        const replies = [{ addSheet: { properties } }, {}];
        adapter.mockResolvedValue({ data: { replies } });
        const requests = [{ addSheet: { properties: { title: "Test" } } }, { mergeCells: {} }];
        expect(await new SheetsBatchUpdateFunction().run(context(), "doc", requests)).toEqual({ spreadsheetId: "doc", replies });
        expect(JSON.parse(adapter.mock.calls[0][0].data)).toEqual({ requests });
        expect(await new SheetsCreateSheetFunction().run(context(), "doc", "Test")).toEqual({
            sheetId: 0, title: "Test", index: 0, rowCount: 100, columnCount: null, sheetType: null,
        });
        expect(JSON.parse(adapter.mock.calls[1][0].data)).toEqual({ requests: [requests[0]] });
    });

    it("rejects a reply over the transport budget and accepts the next request", async () => {
        adapter.mockResolvedValueOnce({ data: { values: Array.from({ length: 25 }, () => ["x".repeat(40_000)]) } });
        const get = new SheetsGetRangeFunction();
        await expect(get.run(context(), "doc", "A:A")).rejects.toMatchObject({ code: "SHEETS_RESULT_TOO_LARGE" });
        expect((await get.run(context(), "doc", "A1")).values).toEqual([]);
    });
});
