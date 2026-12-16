import {
    Description,
    DisplayIcon,
    DisplayMessage,
    EventSetting,
    Identifier,
    Name,
    Signature,
} from "@code0-tech/hercules";

import { serviceAccountSetting, scopesSetting } from "../credentials.js";
import { pollIntervalSetting } from "../pollingSetting.js";

@Identifier("GoogleSheetsRowAdded")
@DisplayIcon("simple:googlesheets")
@Name({ code: "en-US", content: "Google Sheets row added" })
@Description({
    code: "en-US",
    content: "Triggered when a new row is appended to a watched sheet. The first poll skips existing rows.",
})
@DisplayMessage({ code: "en-US", content: "Row added to ${sheetName}" })
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, sheetName: string, pollIntervalSeconds?: number, scopes?: string): SHEETS_ROW"
)
@EventSetting(serviceAccountSetting)
@EventSetting({
    identifier: "spreadsheetId",
    linkedDataTypeIdentifiers: ["TEXT"],
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet to watch (from its URL)." }],
})
@EventSetting({
    identifier: "sheetName",
    linkedDataTypeIdentifiers: ["TEXT"],
    name: [{ code: "en-US", content: "Sheet name" }],
    description: [{ code: "en-US", content: "The name of the sheet (tab) to watch, e.g. Sheet1." }],
})
@EventSetting(pollIntervalSetting)
@EventSetting(scopesSetting)
export class GoogleSheetsRowAdded {}
