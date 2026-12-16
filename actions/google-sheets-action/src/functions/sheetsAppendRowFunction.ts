import { SheetsClient, handleSheetsError } from "../client.js";
import { serviceAccountParameter, scopesParameter } from "../credentials.js";
import {
    Description,
    DisplayIcon,
    DisplayMessage,
    Documentation,
    FunctionContext,
    Identifier,
    Name,
    Parameter,
    Signature,
} from "@code0-tech/hercules";
import { appendRow } from "../helpers.js";
import { SheetsUpdateResult } from "../data_types/sheetsUpdateResult.js";

@Identifier("sheetsAppendRow")
@DisplayIcon("simple:googlesheets")
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, sheetName: string, values: LIST<TEXT>, scopes?: string): SHEETS_UPDATE_RESULT"
)
@Name({ code: "en-US", content: "Append row" })
@DisplayMessage({ code: "en-US", content: "Append row to ${sheetName}" })
@Documentation({
    code: "en-US",
    content:
        "Appends a single row of values to the first table found in the given sheet, after the last row with data.",
})
@Description({ code: "en-US", content: "Appends a row of values to a sheet." })
@Parameter(serviceAccountParameter)
@Parameter({
    runtimeName: "spreadsheetId",
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet (from its URL)." }],
})
@Parameter({
    runtimeName: "sheetName",
    name: [{ code: "en-US", content: "Sheet name" }],
    description: [{ code: "en-US", content: "The name of the sheet (tab) to append to, e.g. Sheet1." }],
})
@Parameter({
    runtimeName: "values",
    name: [{ code: "en-US", content: "Values" }],
    description: [{ code: "en-US", content: "The cell values of the row to append, left to right." }],
})
@Parameter(scopesParameter)
export class SheetsAppendRowFunction {
    async run(
        _context: FunctionContext,
        serviceAccountKey: string,
        spreadsheetId: string,
        sheetName: string,
        values: string[],
        scopes?: string
    ): Promise<SheetsUpdateResult> {
        try {
            const client = new SheetsClient(serviceAccountKey, scopes);
            return await appendRow(spreadsheetId, sheetName, values ?? [], client);
        } catch (error) {
            handleSheetsError(error, "ERROR_APPENDING_SHEETS_ROW", "An error occurred while appending the row.");
        }
    }
}
