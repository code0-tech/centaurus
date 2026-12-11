import { Action, CodeZeroEvent, PlainValue } from "@code0-tech/hercules";
import { CREDENTIAL } from "./client.js";

/**
 * Bridges __Vendor__ to the event flows that listen for it.
 *
 * Every event flow names the credential it listens with as its first setting,
 * so the bridge keeps one listener per credential in use and fires the flows
 * with that credential whose other settings match (EVT-05).
 */
type ActionFlow = ReturnType<Action["flows"]["values"]>[number];

const EVENT_IDENTIFIERS = new Set<string>([
    // @codezero:event-identifiers
]);

/** Aquila reports flows one message at a time, so a burst is coalesced. */
const SYNC_DEBOUNCE_MS = 250;

/** Running listeners by credential, each with the function that stops it. */
const listeners = new Map<string, () => void>();
let syncTimer: NodeJS.Timeout | undefined;

export function startEventBridge(action: Action): void {
    const scheduleSync = () => {
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            sync(action).catch((error: unknown) => {
                console.error("__Vendor__ event bridge sync failed:", error instanceof Error ? error.message : error);
            });
        }, SYNC_DEBOUNCE_MS);
    };

    action.on(CodeZeroEvent.connected, scheduleSync);
    action.on(CodeZeroEvent.flowUpdated, scheduleSync);
    action.on(CodeZeroEvent.flowDeleted, scheduleSync);
}

async function sync(action: Action): Promise<void> {
    const wanted = new Set<string>();
    for (const flow of action.flows.values()) {
        if (!EVENT_IDENTIFIERS.has(flow.type)) continue;
        const credential = readSetting(flow, CREDENTIAL);
        if (!credential) {
            console.warn(`Flow ${flow.flowId} listens for ${flow.type} without a ${CREDENTIAL} - skipping it.`);
            continue;
        }
        wanted.add(credential);
    }

    for (const credential of wanted) {
        if (!listeners.has(credential)) listeners.set(credential, await startListener(action, credential));
    }
    for (const [credential, stop] of listeners) {
        if (wanted.has(credential)) continue;
        stop();
        listeners.delete(credential);
    }
}

/**
 * TODO: connect to __Vendor__ for this credential (gateway, webhook, polling) and,
 * for every update, call
 *   fireEvent(action, "<EventIdentifier>", credential, toEventPayload(map…(update)), { <setting>: <value> })
 * Never throw out of a vendor callback (EVT-04); ignore the action's own output
 * where it could start the same flow again (EVT-03). Return a function that
 * stops the listener.
 */
async function startListener(_action: Action, _credential: string): Promise<() => void> {
    return () => {};
}

/**
 * Fires every flow of `identifier` that listens with `credential` and whose
 * filter settings match. Empty settings match everything (EVT-01); one failing
 * flow doesn't stop the others (EVT-04).
 */
export async function fireEvent(
    action: Action,
    identifier: string,
    credential: string,
    payload: PlainValue,
    filters: Record<string, string | undefined> = {}
): Promise<void> {
    const flows = action.flows.filter(
        (flow) =>
            flow.type === identifier &&
            readSetting(flow, CREDENTIAL) === credential &&
            Object.entries(filters).every(([setting, value]) => settingMatches(flow, setting, value))
    );

    const results = await Promise.allSettled(flows.map((flow) => action.fire(flow.flowId, payload)));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            const reason: any = result.reason;
            console.error(`Flow ${flows[index].flowId} failed: ${reason?.message ?? String(reason)}`);
        }
    });
}

/** Turns undefined into null and dates into ISO strings, so the payload is plain. */
export function toEventPayload<T>(value: T): PlainValue {
    if (value === undefined || value === null) return null;
    if (Array.isArray(value)) return value.map((entry) => toEventPayload(entry));
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, toEventPayload(entry)])
        );
    }
    return value as PlainValue;
}

/** A setting the flow left empty is a wildcard, not a filter for "". */
export function settingMatches(flow: ActionFlow, identifier: string, value: string | undefined): boolean {
    const setting = readSetting(flow, identifier);
    return !setting || setting === value;
}

export function readSetting(flow: ActionFlow, identifier: string): string | undefined {
    const setting = flow.settings.find((candidate) => candidate.flowSettingId === identifier);
    if (setting?.value?.kind.oneofKind !== "stringValue") return undefined;

    const value = setting.value.kind.stringValue.trim();
    return value.length > 0 ? value : undefined;
}
