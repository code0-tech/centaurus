import { createHash } from "node:crypto";
import { Action, CodeZeroEvent, PlainValue, RuntimeError } from "@code0-tech/hercules";
import type { ActionFlow } from "@code0-tech/tucana/aquila";
import { toAllowedValue } from "@code0-tech/tucana/helpers";
import { rowRange, sheetReference } from "./a1.js";
import { SheetsClient } from "./client.js";
import { getRange } from "./helpers.js";
import { boundedResult } from "./result.js";

interface Watch {
    projectId: bigint;
    client: SheetsClient;
    spreadsheetId: string;
    sheetName?: string;
    range: string;
    interval: number;
    rowCount?: number;
    digest?: string;
    timer?: NodeJS.Timeout;
}

function setting(flow: ActionFlow, name: string) {
    const value = flow.settings.find(s => s.flowSettingId === name)?.value;
    return value && toAllowedValue(value);
}

function watchFor(flow: ActionFlow): Watch | undefined {
    const added = flow.type === "GoogleSheetsRowAdded";
    if (!added && flow.type !== "GoogleSheetsRowUpdated") return;
    const id = setting(flow, "spreadsheetId");
    const target = setting(flow, added ? "sheetName" : "range");
    if (typeof id !== "string" || !id.trim() || typeof target !== "string" || !target.trim()) return;
    const scopes = setting(flow, "scopes");
    const seconds = Number(setting(flow, "pollIntervalSeconds"));
    const interval = Number.isFinite(seconds) && seconds > 0 ? Math.max(10, Math.min(86400, seconds)) : 60;
    return {
        projectId: flow.projectId,
        client: new SheetsClient(setting(flow, "serviceAccountKey"), typeof scopes === "string" ? scopes : undefined),
        spreadsheetId: id.trim(),
        sheetName: added ? target : undefined,
        range: added ? sheetReference(target) : target,
        interval: interval * 1000,
    };
}

function sameWatch(a: Watch, b: Watch) {
    return a.projectId === b.projectId && a.spreadsheetId === b.spreadsheetId &&
        a.sheetName === b.sheetName && a.range === b.range && a.interval === b.interval &&
        a.client.sameCredentials(b.client);
}

export class SheetsPoller {
    private readonly watches = new Map<bigint, Watch>();
    private readonly pending = new Set<string>();

    constructor(private readonly action: Action) {}

    start() {
        this.action.on(CodeZeroEvent.flowUpdated, this.update);
        this.action.on(CodeZeroEvent.flowDeleted, this.remove);
        for (const flow of this.action.flows.values()) this.update(flow);
    }

    stop() {
        this.action.off(CodeZeroEvent.flowUpdated, this.update);
        this.action.off(CodeZeroEvent.flowDeleted, this.remove);
        for (const id of this.watches.keys()) this.remove(id);
        for (const id of this.pending) this.expire(id);
    }

    private readonly remove = (id: bigint) => {
        clearTimeout(this.watches.get(id)?.timer);
        this.watches.delete(id);
    };

    private readonly update = (flow: ActionFlow) => {
        let next: Watch | undefined;
        try {
            next = watchFor(flow);
        } catch (error) {
            // Removing or replacing a key must also stop the previous watch.
            this.remove(flow.flowId);
            console.error(`Invalid Google Sheets inputs for flow ${flow.flowId}.`, error instanceof RuntimeError ? error.code : "");
            return;
        }
        const current = this.watches.get(flow.flowId);
        if (current && next && sameWatch(current, next)) return;
        this.remove(flow.flowId);
        if (!next) return;
        this.watches.set(flow.flowId, next);
        void this.poll(flow.flowId, next);
    };

    private async poll(id: bigint, watch: Watch) {
        const current = () => this.watches.get(id) === watch;
        try {
            const range = await getRange(watch.spreadsheetId, watch.range, watch.client);
            if (!current()) return;
            if (watch.sheetName === undefined) {
                const digest = createHash("sha256").update(JSON.stringify(range.values)).digest("hex");
                if (watch.digest !== undefined && watch.digest !== digest) await this.fire(id, range);
                watch.digest = digest;
            } else {
                const rows = range.values;
                // The first read and a truncated sheet establish a new end.
                const start = Math.min(watch.rowCount ?? rows.length, rows.length);
                watch.rowCount = start;
                for (let i = start; i < rows.length && current(); i++) {
                    const values = rows[i];
                    const rowNumber = i + 1;
                    if (values.some(cell => cell !== "")) {
                        await this.fire(id, {
                            spreadsheetId: watch.spreadsheetId,
                            range: rowRange(watch.sheetName, rowNumber, values.length),
                            rowNumber,
                            matched: true,
                            values,
                        });
                    }
                    watch.rowCount = rowNumber;
                }
            }
        } catch (error) {
            if (current()) console.error(`Google Sheets poll failed for flow ${id}.`, error instanceof RuntimeError ? error.code : "");
        } finally {
            // A replacement or deleted flow must never receive a late response.
            if (current()) watch.timer = setTimeout(() => void this.poll(id, watch), watch.interval);
        }
    }

    private expire(id: string) {
        if (this.pending.delete(id)) this.action.resolveExecutionResponse(id, { oneofKind: undefined });
    }

    private async fire(flowId: bigint, payload: PlainValue) {
        boundedResult(payload);
        const id = this.action.reserveExecutionId();
        this.pending.add(id);
        // Static Aquila does not return execution results. Release pending
        // SDK calls without replaying a write that may already have run.
        const timer = setTimeout(() => this.expire(id), 60_000);
        try {
            await this.action.executeFlowWithId(id, flowId, payload);
        } catch (error) {
            if (!this.pending.has(id)) return;
            if (!(error instanceof RuntimeError) || error.code === "A-FLOW-EXECUTION-000001") throw error;
            console.error(`Google Sheets flow ${flowId} failed after dispatch.`);
        } finally {
            clearTimeout(timer);
            this.pending.delete(id);
        }
    }
}
