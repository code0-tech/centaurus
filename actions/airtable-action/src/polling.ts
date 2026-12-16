import { Action, CodeZeroEvent, PlainValue, type ProjectConfiguration, RuntimeError } from "@code0-tech/hercules";
import type { ActionFlow } from "@code0-tech/tucana/aquila";
import { toAllowedValue } from "@code0-tech/tucana/helpers";
import { accountFor } from "./client.js";
import { writeObservers } from "./writes.js";
import { checkedResult, toEventPayload } from "./helpers.js";
import { ListRecordsFn, OVERLAP_MS, parseWatchedFields, TableWatcher, WatchKind, watchKey, WatchTarget } from "./watcher.js";

/** The triggers of this action and what each of them watches a table for. */
export const EVENT_KINDS: Record<string, WatchKind> = {
    AirtableRecordCreated: "created",
    AirtableRecordUpdated: "updated",
};

export const DEFAULT_POLL_INTERVAL_MS = 60 * 1000;
export const MIN_POLL_INTERVAL_MS = 10 * 1000;

/** The poll interval from `AIRTABLE_POLL_INTERVAL_SECONDS`, at least {@link MIN_POLL_INTERVAL_MS}. */
export function pollIntervalMs(value = process.env.AIRTABLE_POLL_INTERVAL_SECONDS): number {
    const seconds = Number(value);
    if (!value || !Number.isFinite(seconds)) return DEFAULT_POLL_INTERVAL_MS;
    return Math.min(2_147_483_647, Math.max(seconds * 1000, MIN_POLL_INTERVAL_MS));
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

/**
 * What a trigger flow watches, or `undefined` if it is no Airtable trigger or
 * lacks the token, base or table.
 */
export function targetOf(flow: ActionFlow, config?: ProjectConfiguration): WatchTarget | undefined {
    const kind = EVENT_KINDS[flow.type];
    if (!kind) return undefined;

    const baseId = textSetting(flow, "baseId");
    const tableId = textSetting(flow, "tableId");
    if (!baseId || !tableId) return undefined;
    let account;
    try {
        account = accountFor(textSetting(flow, "apiToken"), config);
    } catch {
        return undefined;
    }

    return {
        kind,
        ...account,
        baseId,
        tableId,
        watchedFields: kind === "updated" ? parseWatchedFields(textSetting(flow, "watchedFields")) : [],
    };
}

interface Subscription {
    startedAt: number;
    writes: Map<string, { signature: string; at: number }>;
}

interface Poller {
    flows: Map<bigint, Subscription>;
    target: WatchTarget;
    watcher: TableWatcher;
    timer?: NodeJS.Timeout;
    stopped: boolean;
}

export interface AirtablePollingOptions {
    intervalMs?: number;
    /** How a watcher reads the table; swapped out by tests. */
    listRecords?: ListRecordsFn;
    reportError?: (message: string, error?: unknown) => void;
}

/**
 * Polls Airtable tables and fires the matching flows.
 *
 * Every trigger flow names the token, base and table it watches in its
 * settings, so one poller is kept per distinct combination in use - flows that
 * watch the same table the same way share it. The pollers follow the flows
 * Aquila sends: they are started and stopped whenever a flow changes. A poll
 * waits for the previous one, so a slow table is never polled twice at once.
 */
export class AirtablePollingManager {
    private readonly pollers = new Map<string, Poller>();
    private readonly pending = new Map<string, NodeJS.Timeout>();
    private readonly intervalMs: number;
    private readonly listRecords?: ListRecordsFn;
    private readonly reportError: (message: string, error?: unknown) => void;
    private started = false;
    private readonly waiting = new Set<bigint>();

    constructor(
        private readonly action: Action,
        options: AirtablePollingOptions = {}
    ) {
        this.intervalMs = options.intervalMs ?? pollIntervalMs();
        this.listRecords = options.listRecords;
        this.reportError =
            options.reportError ??
            ((message, error) =>
                console.error(`Airtable polling: ${message}`, error instanceof RuntimeError ? error.code : ""));
    }

    start(): void {
        if (this.started) {
            return;
        }
        this.started = true;
        this.action.on(CodeZeroEvent.moduleUpdated, this.sync);
        this.action.on(CodeZeroEvent.flowUpdated, this.sync);
        this.action.on(CodeZeroEvent.flowDeleted, this.sync);
        this.sync();
    }

    stop(): void {
        this.started = false;
        this.action.off(CodeZeroEvent.moduleUpdated, this.sync);
        this.action.off(CodeZeroEvent.flowUpdated, this.sync);
        this.action.off(CodeZeroEvent.flowDeleted, this.sync);
        for (const poller of this.pollers.values()) {
            this.halt(poller);
        }
        this.pollers.clear();
        this.waiting.clear();
        for (const id of this.pending.keys()) this.cancel(id);
    }

    /** The tables currently polled, by {@link watchKey}. */
    get activeKeys(): string[] {
        return [...this.pollers.keys()];
    }

    /** Starts and stops pollers to match the tables the trigger flows watch. */
    readonly sync = (): void => {
        for (const id of this.waiting) if (!this.action.flows.has(id)) this.waiting.delete(id);
        const wanted = new Map<string, { target: WatchTarget; flows: Map<bigint, Subscription> }>();
        for (const flow of this.action.flows.values()) {
            if (!EVENT_KINDS[flow.type]) {
                continue;
            }
            const target = targetOf(flow, this.action.configs.get(flow.projectId));
            if (target) {
                this.waiting.delete(flow.flowId);
                const key = watchKey(target);
                const group = wanted.get(key) ?? { target, flows: new Map<bigint, Subscription>() };
                const current = this.pollers.get(key)?.flows.get(flow.flowId);
                group.flows.set(flow.flowId, current ?? { startedAt: Date.now(), writes: new Map() });
                wanted.set(key, group);
            } else if (!this.waiting.has(flow.flowId)) {
                this.waiting.add(flow.flowId);
                this.reportError(`flow ${flow.flowId} is waiting for a valid account, base and table.`);
            }
        }

        for (const [key, poller] of this.pollers) {
            if (!wanted.has(key)) {
                this.pollers.delete(key);
                this.halt(poller);
            }
        }

        for (const [key, { target, flows }] of wanted) {
            const current = this.pollers.get(key);
            if (current) {
                current.flows = flows;
                continue;
            }
            const poller: Poller = { target, flows, watcher: new TableWatcher(target, this.listRecords), stopped: false };
            this.pollers.set(key, poller);
            this.schedule(key, poller);
        }
    };

    /** Polls one table and fires every flow watching it for each reported record. */
    async poll(key: string): Promise<void> {
        const poller = this.pollers.get(key);
        if (!poller) {
            return;
        }

        const subscriptions = new Map(poller.flows);
        const pollStarted = Date.now();
        let result;
        try {
            result = await poller.watcher.pollForFlows([...subscriptions.values()].map((flow) => flow.startedAt));
        } catch (error) {
            this.reportError(`could not check table ${poller.target.tableId} of base ${poller.target.baseId}.`, error);
            return;
        }

        if (poller.stopped) return;
        for (const [flowId, subscription] of subscriptions) {
            if (poller.flows.get(flowId) !== subscription) continue;
            const eligible = result.eligibleSince.get(subscription.startedAt);
            for (const record of result.records) {
                if (eligible && !eligible.has(record.id)) continue;
                if (poller.target.kind === "created" && Date.parse(record.createdTime) < subscription.startedAt) continue;
                const own = subscription.writes.get(record.id);
                if (own) {
                    subscription.writes.delete(record.id);
                    if (own.signature === poller.watcher.signature(record)) continue;
                }
                void this.dispatch(flowId, subscription, poller, toEventPayload(record));
            }
            // Keep writes made during this read for the next successful poll.
            for (const [id, write] of subscription.writes) {
                if (write.at < pollStarted - OVERLAP_MS) subscription.writes.delete(id);
            }
        }
    }

    private async dispatch(flowId: bigint, subscription: Subscription, poller: Poller, payload: PlainValue) {
        const id = this.action.reserveExecutionId();
        writeObservers.set(id, (baseId, record) => {
            if (baseId === poller.target.baseId) {
                subscription.writes.set(record.id, { signature: poller.watcher.signature(record), at: Date.now() });
            }
        });
        // A lost stream cannot deliver the replies that Hercules is awaiting.
        this.pending.set(id, setTimeout(() => this.cancel(id), 10 * 60_000).unref());
        try {
            await this.action.executeFlowWithId(id, flowId, checkedResult(payload));
        } catch (error) {
            if (!poller.stopped) this.reportError(`flow ${flowId} failed.`, error);
        } finally {
            clearTimeout(this.pending.get(id));
            this.pending.delete(id);
            writeObservers.delete(id);
        }
    }

    private cancel(id: string) {
        clearTimeout(this.pending.get(id));
        this.pending.delete(id);
        writeObservers.delete(id);
        this.action.resolveExecutionResponse(id, { oneofKind: undefined });
    }

    private schedule(key: string, poller: Poller): void {
        if (poller.stopped) {
            return;
        }
        poller.timer = setTimeout(() => {
            void this.poll(key).finally(() => this.schedule(key, poller));
        }, this.intervalMs);
        poller.timer.unref?.();
    }

    private halt(poller: Poller): void {
        poller.stopped = true;
        if (poller.timer) {
            clearTimeout(poller.timer);
        }
    }
}
