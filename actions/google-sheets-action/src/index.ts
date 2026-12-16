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

import { DEFAULT_SCOPES, pruneClients } from "./client.js";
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
    [
        {
            identifier: "service_account_json",
            type: "TEXT",
            name: [{ code: "en-US", content: "Service account JSON" }],
            description: [
                {
                    code: "en-US",
                    content:
                        "The service-account key JSON used to authenticate with the Google Sheets API. The spreadsheets to operate on must be shared with the service account's email.",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "scopes",
            type: "TEXT",
            optional: true,
            defaultValue: DEFAULT_SCOPES,
            name: [{ code: "en-US", content: "Scopes" }],
            description: [
                {
                    code: "en-US",
                    content:
                        "The OAuth scopes to request, separated by spaces or commas. Defaults to https://www.googleapis.com/auth/spreadsheets.",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
    ]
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
    action.on(CodeZeroEvent.moduleUpdated, () => pruneClients(action.configs));
    for (;;) {
        poller.start();
        try {
            await action.connect(token);
        } catch {
            console.error("Google Sheets lost the Aquila connection. Retrying in 5 seconds.");
        } finally {
            poller.stop();
            action.flows.clear();
            action.configs.clear();
            pruneClients(action.configs);
        }
        await delay(5000);
    }
}

if (!isExportMode()) {
    const token = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN;
    if (!token) throw new Error("Set HERCULES_AUTH_TOKEN to the Aquila service token for this action.");
    void connect(token);
}
