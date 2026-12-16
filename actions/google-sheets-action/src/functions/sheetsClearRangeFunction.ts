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
import { clearRange } from "../helpers.js";

@Identifier("sheetsClearRange")
@DisplayIcon("simple:googlesheets")
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, range: string, scopes?: string): BOOLEAN"
)
@Name({ code: "en-US", content: "Clear range" })
@DisplayMessage({ code: "en-US", content: "Clear ${range}" })
@Documentation({
    code: "en-US",
    content: "Clears the values of a range given in A1 notation, keeping cell formatting. Returns true on success.",
})
@Description({ code: "en-US", content: "Clears the values of a range in A1 notation." })
@Parameter(serviceAccountParameter)
@Parameter({
    runtimeName: "spreadsheetId",
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet (from its URL)." }],
})
@Parameter({
    runtimeName: "range",
    name: [{ code: "en-US", content: "Range" }],
    description: [{ code: "en-US", content: "The range to clear, in A1 notation, e.g. Sheet1!A1:C10." }],
})
@Parameter(scopesParameter)
export class SheetsClearRangeFunction {
    async run(
        _context: FunctionContext,
        serviceAccountKey: string,
        spreadsheetId: string,
        range: string,
        scopes?: string
    ): Promise<boolean> {
        try {
            const client = new SheetsClient(serviceAccountKey, scopes);
            return await clearRange(spreadsheetId, range, client);
        } catch (error) {
            handleSheetsError(error, "ERROR_CLEARING_SHEETS_RANGE", "An error occurred while clearing the range.");
        }
    }
}
