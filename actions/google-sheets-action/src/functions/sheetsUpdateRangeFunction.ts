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
import { updateRange } from "../helpers.js";
import { SheetsUpdateResult } from "../data_types/sheetsUpdateResult.js";

@Identifier("sheetsUpdateRange")
@DisplayIcon("simple:googlesheets")
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, range: string, values: LIST<LIST<TEXT>>, scopes?: string): SHEETS_UPDATE_RESULT"
)
@Name({ code: "en-US", content: "Update range" })
@DisplayMessage({ code: "en-US", content: "Update ${range}" })
@Documentation({
    code: "en-US",
    content:
        "Overwrites the values of a range given in A1 notation (e.g. Sheet1!A1:C3). `values` is a list of rows, each a list of cell values.",
})
@Description({ code: "en-US", content: "Overwrites the values of a range in A1 notation." })
@Parameter(serviceAccountParameter)
@Parameter({
    runtimeName: "spreadsheetId",
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet (from its URL)." }],
})
@Parameter({
    runtimeName: "range",
    name: [{ code: "en-US", content: "Range" }],
    description: [{ code: "en-US", content: "The range to write, in A1 notation, e.g. Sheet1!A1:C3." }],
})
@Parameter({
    runtimeName: "values",
    name: [{ code: "en-US", content: "Values" }],
    description: [{ code: "en-US", content: "The rows to write, each a list of cell values." }],
})
@Parameter(scopesParameter)
export class SheetsUpdateRangeFunction {
    async run(
        _context: FunctionContext,
        serviceAccountKey: string,
        spreadsheetId: string,
        range: string,
        values: string[][],
        scopes?: string
    ): Promise<SheetsUpdateResult> {
        try {
            const client = new SheetsClient(serviceAccountKey, scopes);
            return await updateRange(spreadsheetId, range, values ?? [], client);
        } catch (error) {
            handleSheetsError(error, "ERROR_UPDATING_SHEETS_RANGE", "An error occurred while updating the range.");
        }
    }
}
