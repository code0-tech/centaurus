import "reflect-metadata"
import { setTimeout as wait } from "node:timers/promises"
import { configuration } from "./client.js"
import { Action, CodeZeroEvent, isExportMode } from "@code0-tech/hercules"

import { AirtablePollingManager } from "./polling.js"

import { AirtableFieldMap } from "./data_types/airtableFieldMap.js"
import { AirtableRecord } from "./data_types/airtableRecord.js"
import { AirtableRecordList } from "./data_types/airtableRecordList.js"
import { AirtableSort } from "./data_types/airtableSort.js"
import { AirtableAttachment } from "./data_types/airtableAttachment.js"
import { AirtableField } from "./data_types/airtableField.js"
import { AirtableView } from "./data_types/airtableView.js"
import { AirtableTable } from "./data_types/airtableTable.js"
import { AirtableBase } from "./data_types/airtableBase.js"

import { AirtableCreateRecordFunction } from "./functions/records/airtableCreateRecord.js"
import { AirtableCreateRecordsFunction } from "./functions/records/airtableCreateRecords.js"
import { AirtableGetRecordFunction } from "./functions/records/airtableGetRecord.js"
import { AirtableUpdateRecordFunction } from "./functions/records/airtableUpdateRecord.js"
import { AirtableDeleteRecordFunction } from "./functions/records/airtableDeleteRecord.js"
import { AirtableListRecordsFunction } from "./functions/records/airtableListRecords.js"
import { AirtableFindRecordFunction } from "./functions/records/airtableFindRecord.js"
import { AirtableUpsertRecordFunction } from "./functions/records/airtableUpsertRecord.js"
import { AirtableListBasesFunction } from "./functions/meta/airtableListBases.js"
import { AirtableGetTablesFunction } from "./functions/meta/airtableGetTables.js"
import { AirtableCreateFieldMapFunction } from "./functions/utils/airtableCreateFieldMap.js"
import { AirtableCreateSortFunction } from "./functions/utils/airtableCreateSort.js"
import { AirtableAddAttachmentFunction } from "./functions/utils/airtableAddAttachment.js"

import { AirtableRecordCreated } from "./events/airtableRecordCreated.js"
import { AirtableRecordUpdated } from "./events/airtableRecordUpdated.js"

const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "airtable-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "localhost:50051",
    "code0-tech",
    "simple:airtable",
    "Airtable integration: create, read, update and search records, and react to new and changed records.",
    [{ code: "en-US", content: "Airtable" }],
    configuration
)

// Registered before the types that reference them, so those reference the
// identifier instead of inlining the schema.
action.registerDataTypeClass(AirtableFieldMap)
action.registerDataTypeClass(AirtableRecord)
action.registerDataTypeClass(AirtableRecordList)
action.registerDataTypeClass(AirtableSort)
action.registerDataTypeClass(AirtableAttachment)
action.registerDataTypeClass(AirtableField)
action.registerDataTypeClass(AirtableView)
action.registerDataTypeClass(AirtableTable)
action.registerDataTypeClass(AirtableBase)

action.registerRuntimeFunction(AirtableCreateRecordFunction)
action.registerRuntimeFunction(AirtableCreateRecordsFunction)
action.registerRuntimeFunction(AirtableGetRecordFunction)
action.registerRuntimeFunction(AirtableUpdateRecordFunction)
action.registerRuntimeFunction(AirtableDeleteRecordFunction)
action.registerRuntimeFunction(AirtableListRecordsFunction)
action.registerRuntimeFunction(AirtableFindRecordFunction)
action.registerRuntimeFunction(AirtableUpsertRecordFunction)
action.registerRuntimeFunction(AirtableListBasesFunction)
action.registerRuntimeFunction(AirtableGetTablesFunction)
action.registerRuntimeFunction(AirtableCreateFieldMapFunction)
action.registerRuntimeFunction(AirtableCreateSortFunction)
action.registerRuntimeFunction(AirtableAddAttachmentFunction)

action.registerRuntimeEventClass(AirtableRecordCreated)
action.registerRuntimeEventClass(AirtableRecordUpdated)

if (!isExportMode()) {
    const polling = new AirtablePollingManager(action)
    const token = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN ?? ""

    // Hercules also emits errors for individual executions. Only the end of
    // connect() signals that the stream needs to be replaced.
    action.on(CodeZeroEvent.error, () => console.error("Aquila reported an action error."))
    action.on(CodeZeroEvent.connected, () => polling.start())
    async function connect() {
        for (;;) {
            try {
                await action.connect(token)
            } catch {
                console.error("Aquila connection failed.")
            }
            // Aquila replays the current snapshot without offline deletions.
            polling.stop()
            action.flows.clear()
            action.configs.clear()
            await wait(5000)
        }
    }

    for (const signal of ["SIGTERM", "SIGINT"] as const) {
        process.once(signal, () => {
            polling.stop()
            process.exit(0)
        })
    }
    void connect()
}

export { action }
