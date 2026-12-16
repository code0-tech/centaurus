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
import { createSheet } from "../helpers.js";
import { SheetsSheet } from "../data_types/sheetsSheet.js";

@Identifier("sheetsCreateSheet")
@DisplayIcon("simple:googlesheets")
@Signature(
    "(serviceAccountKey: string, spreadsheetId: string, title: string, scopes?: string): SHEETS_SHEET"
)
@Name({ code: "en-US", content: "Create sheet" })
@DisplayMessage({ code: "en-US", content: "Create sheet ${title}" })
@Documentation({
    code: "en-US",
    content: "Adds a new sheet (tab) with the given title to the spreadsheet and returns its properties.",
})
@Description({ code: "en-US", content: "Adds a new sheet (tab) to a spreadsheet." })
@Parameter(serviceAccountParameter)
@Parameter({
    runtimeName: "spreadsheetId",
    name: [{ code: "en-US", content: "Spreadsheet ID" }],
    description: [{ code: "en-US", content: "The id of the spreadsheet (from its URL)." }],
})
@Parameter({
    runtimeName: "title",
    name: [{ code: "en-US", content: "Title" }],
    description: [{ code: "en-US", content: "The title of the new sheet (tab). Must be unique within the spreadsheet." }],
})
@Parameter(scopesParameter)
export class SheetsCreateSheetFunction {
    async run(
        _context: FunctionContext,
        serviceAccountKey: string,
        spreadsheetId: string,
        title: string,
        scopes?: string
    ): Promise<SheetsSheet> {
        try {
            const client = new SheetsClient(serviceAccountKey, scopes);
            return await createSheet(spreadsheetId, title, client);
        } catch (error) {
            handleSheetsError(error, "ERROR_CREATING_SHEETS_SHEET", "An error occurred while creating the sheet.");
        }
    }
}
