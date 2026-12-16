import "reflect-metadata";
import { Action, CodeZeroEvent, isExportMode } from "@code0-tech/hercules";

import { SheetsValueRangeDataType } from "./data_types/sheetsValueRange.js";
import { SheetsUpdateResultDataType } from "./data_types/sheetsUpdateResult.js";
import { SheetsBatchResultDataType } from "./data_types/sheetsBatchResult.js";
import { SheetsRowDataType } from "./data_types/sheetsRow.js";
import { SheetsSheetDataType } from "./data_types/sheetsSheet.js";
import { SheetsSpreadsheetMetaDataType } from "./data_types/sheetsSpreadsheetMeta.js";

import { SheetsAppendRowFunction } from "./functions/sheetsAppendRowFunction.js";
import { SheetsUpdateRangeFunction } from "./functions/sheetsUpdateRangeFunction.js";
import { SheetsGetRangeFunction } from "./functions/sheetsGetRangeFunction.js";
import { SheetsLookupRowFunction } from "./functions/sheetsLookupRowFunction.js";
import { SheetsClearRangeFunction } from "./functions/sheetsClearRangeFunction.js";
import { SheetsCreateSheetFunction } from "./functions/sheetsCreateSheetFunction.js";
import { SheetsBatchUpdateFunction } from "./functions/sheetsBatchUpdateFunction.js";
import { SheetsCreateValueRangeFunction } from "./functions/utils/sheetsCreateValueRangeFunction.js";
import { SheetsCreateA1RangeFunction } from "./functions/utils/sheetsCreateA1RangeFunction.js";

import { GoogleSheetsRowAdded } from "./events/googleSheetsRowAdded.js";
import { GoogleSheetsRowUpdated } from "./events/googleSheetsRowUpdated.js";

import { SheetsPoller } from "./polling.js";
import { setTimeout as delay } from "node:timers/promises";

export const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "google-sheets-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "127.0.0.1:8081",
    "code0-tech",
    "simple:googlesheets",
    "Google Sheets integration: append, read, update, look up, and clear spreadsheet rows via the Google Sheets API using service-account authentication.",
    [{ code: "en-US", content: "Google Sheets" }],
    []
);

action.registerDataTypeClass(SheetsValueRangeDataType);
action.registerDataTypeClass(SheetsUpdateResultDataType);
action.registerDataTypeClass(SheetsBatchResultDataType);
action.registerDataTypeClass(SheetsRowDataType);
action.registerDataTypeClass(SheetsSheetDataType);
action.registerDataTypeClass(SheetsSpreadsheetMetaDataType);

action.registerRuntimeFunction(SheetsAppendRowFunction);
action.registerRuntimeFunction(SheetsUpdateRangeFunction);
action.registerRuntimeFunction(SheetsGetRangeFunction);
action.registerRuntimeFunction(SheetsLookupRowFunction);
action.registerRuntimeFunction(SheetsClearRangeFunction);
action.registerRuntimeFunction(SheetsCreateSheetFunction);
action.registerRuntimeFunction(SheetsBatchUpdateFunction);
action.registerRuntimeFunction(SheetsCreateValueRangeFunction);
action.registerRuntimeFunction(SheetsCreateA1RangeFunction);

action.registerRuntimeEventClass(GoogleSheetsRowAdded);
action.registerRuntimeEventClass(GoogleSheetsRowUpdated);

async function connect(token: string): Promise<never> {
    const poller = new SheetsPoller(action);
    // Only the stream ending should reconnect. Hercules also emits errors
    // for individual executions, and connect() resolves on a clean EOF.
    action.on(CodeZeroEvent.error, () => console.error("Google Sheets action stream error."));
    for (;;) {
        poller.start();
        try {
            await action.connect(token);
        } catch {
            console.error("Google Sheets lost the Aquila connection. Retrying in 5 seconds.");
        } finally {
            poller.stop();
            action.flows.clear();
        }
        await delay(5000);
    }
}

if (!isExportMode()) {
    const token = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN;
    if (!token) throw new Error("Set HERCULES_AUTH_TOKEN to the Aquila service token for this action.");
    void connect(token);
}
