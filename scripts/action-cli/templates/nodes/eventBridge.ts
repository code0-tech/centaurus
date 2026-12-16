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

type Stop = () => void | Promise<void>;

export function startEventBridge(action: Action, listen = startListener): void {
    const listeners = new Map<string, Stop>();
    const updating = new Set<string>();
    let wanted = new Set<string>();
    let revision = 0;
    let syncTimer: NodeJS.Timeout | undefined;

    // Serialize work per credential. A flow can disappear during startup or
    // return during shutdown, so check the latest snapshot after each await.
    async function reconcile(credential: string): Promise<void> {
        if (updating.has(credential)) return;
        while (wanted.has(credential) !== listeners.has(credential)) {
            const startedAtRevision = revision;
            updating.add(credential);
            try {
                const stop = listeners.get(credential);
                if (stop) {
                    await stop();
                    listeners.delete(credential);
                } else {
                    listeners.set(credential, await listen(action, credential));
                }
            } catch {
                console.error("__Vendor__ listener update failed.");
                // Retry only if another sync arrived while this operation was pending.
                if (startedAtRevision === revision) return;
            } finally {
                updating.delete(credential);
            }
        }
    }

    const scheduleSync = () => {
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            try {
                wanted = wantedCredentials(action);
                revision++;
                for (const credential of new Set([...listeners.keys(), ...wanted])) {
                    void reconcile(credential);
                }
            } catch {
                console.error("__Vendor__ event bridge sync failed.");
            }
        }, SYNC_DEBOUNCE_MS);
    };

    action.on(CodeZeroEvent.connected, scheduleSync);
    action.on(CodeZeroEvent.flowUpdated, scheduleSync);
    action.on(CodeZeroEvent.flowDeleted, scheduleSync);
}

function wantedCredentials(action: Action): Set<string> {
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

    return wanted;
}

/**
 * TODO: connect to __Vendor__ for this credential (gateway, webhook, polling) and,
 * for every update, call
 *   fireEvent(action, "<EventIdentifier>", credential, toEventPayload(map…(update)), { <setting>: <value> })
 * Never throw out of a vendor callback (EVT-04); ignore the action's own output
 * where it could start the same flow again (EVT-03). Return a function that
 * stops the listener.
 */
async function startListener(_action: Action, _credential: string): Promise<Stop> {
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

    const results = await Promise.allSettled(flows.map(async (flow) => action.fire(flow.flowId, payload)));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            console.error(`Flow ${flows[index].flowId} failed.`);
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
