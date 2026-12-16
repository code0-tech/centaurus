import type { FunctionContext } from "@code0-tech/hercules";
import type { AirtableRecordType } from "./data_types/airtableRecord.js";

// Taurus passes the triggering execution ID to each action node. Report writes
// only to the flow that made them, even if other flows share its table watcher.
type WriteObserver = (baseId: string, record: AirtableRecordType) => void;
export const writeObservers = new Map<string, WriteObserver>();

export function written(context: FunctionContext | undefined, baseId: string, record: AirtableRecordType): AirtableRecordType {
    if (context) writeObservers.get(context.executionId)?.(baseId.trim(), record);
    return record;
}
