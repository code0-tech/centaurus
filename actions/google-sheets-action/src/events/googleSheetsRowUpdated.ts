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

@Identifier("GoogleSheetsRowUpdated")
@DisplayIcon("simple:googlesheets")
@Name({ code: "en-US", content: "Google Sheets row updated" })
@Description({
    code: "en-US",
    content:
        "Triggered when a cell or row in a watched range changes. The first poll establishes a baseline.",
})
@DisplayMessage({ code: "en-US", content: "Row updated in ${range}" })
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, range: string, pollIntervalSeconds?: number, scopes?: string): SHEETS_VALUE_RANGE"
)
@EventSetting(serviceAccountSetting)
@EventSetting({
    identifier: "spreadsheetId",
    linkedDataTypeIdentifiers: ["TEXT"],
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet to watch (from its URL)." }],
})
@EventSetting({
    identifier: "range",
    linkedDataTypeIdentifiers: ["TEXT"],
    name: [{ code: "en-US", content: "Range" }],
    description: [{ code: "en-US", content: "The range to watch, in A1 notation, e.g. Sheet1!A1:C100." }],
})
@EventSetting(pollIntervalSetting)
@EventSetting(scopesSetting)
export class GoogleSheetsRowUpdated {}
