import { ProjectConfiguration, RuntimeError } from "@code0-tech/hercules";
import { getSheetsHttpClient } from "./client.js";
import { columnIndex, rowRange, sheetReference } from "./a1.js";
import { SheetsUpdateResult, SheetsUpdateResultSchema } from "./data_types/sheetsUpdateResult.js";
import { SheetsValueRange, SheetsValueRangeSchema } from "./data_types/sheetsValueRange.js";
import { SheetsRow, SheetsRowSchema } from "./data_types/sheetsRow.js";
import { SheetsSheet, SheetsSheetSchema } from "./data_types/sheetsSheet.js";
import { SheetsBatchResult, SheetsBatchResultSchema } from "./data_types/sheetsBatchResult.js";

/**
 * Appends a single row to the first table found in the given sheet.
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/append
 */
export async function appendRow(
    spreadsheetId: string,
    sheetName: string,
    values: string[],
    config: ProjectConfiguration
): Promise<SheetsUpdateResult> {
    const http = await getSheetsHttpClient(config);
    const response = await http.post(
        `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(sheetReference(sheetName))}:append`,
        { values: [values] },
        { params: { valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS" } }
    );
    const updates = response.data?.updates ?? {};
    return SheetsUpdateResultSchema.parse({
        spreadsheetId: response.data?.spreadsheetId ?? spreadsheetId,
        updatedRange: updates.updatedRange ?? "",
        updatedRows: updates.updatedRows ?? 0,
        updatedColumns: updates.updatedColumns ?? 0,
        updatedCells: updates.updatedCells ?? 0,
    });
}

/**
 * Overwrites the values of a range in A1 notation.
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/update
 */
export async function updateRange(
    spreadsheetId: string,
    range: string,
    values: string[][],
    config: ProjectConfiguration
): Promise<SheetsUpdateResult> {
    const http = await getSheetsHttpClient(config);
    const response = await http.put(
        `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        { range, values },
        { params: { valueInputOption: "USER_ENTERED" } }
    );
    return SheetsUpdateResultSchema.parse({
        spreadsheetId: response.data?.spreadsheetId ?? spreadsheetId,
        updatedRange: response.data?.updatedRange ?? range,
        updatedRows: response.data?.updatedRows ?? 0,
        updatedColumns: response.data?.updatedColumns ?? 0,
        updatedCells: response.data?.updatedCells ?? 0,
    });
}

/**
 * Reads the values of a range in A1 notation.
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/get
 */
export async function getRange(
    spreadsheetId: string,
    range: string,
    config: ProjectConfiguration
): Promise<SheetsValueRange> {
    const http = await getSheetsHttpClient(config);
    const response = await http.get(
        `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`
    );
    return SheetsValueRangeSchema.parse({
        range: response.data?.range ?? range,
        majorDimension: response.data?.majorDimension ?? "ROWS",
        values: (response.data?.values ?? []).map((row: unknown[]) => row.map((cell) => String(cell ?? ""))),
    });
}

/**
 * Finds the first row in a sheet whose cell in the given column matches `value`.
 * `column` may be given as an A1 column letter (e.g. "B") or a 1-based index.
 */
export async function lookupRow(
    spreadsheetId: string,
    sheetName: string,
    column: string,
    value: string,
    config: ProjectConfiguration
): Promise<SheetsRow> {
    const index = columnIndex(column);
    const target = sheetReference(sheetName);
    const valueRange = await getRange(spreadsheetId, target, config);
    for (let rowOffset = 0; rowOffset < valueRange.values.length; rowOffset++) {
        const row = valueRange.values[rowOffset];
        if ((row[index - 1] ?? "") === value) {
            const rowNumber = rowOffset + 1;
            return SheetsRowSchema.parse({
                spreadsheetId,
                range: rowRange(sheetName, rowNumber, row.length),
                rowNumber,
                matched: true,
                values: row,
            });
        }
    }

    return SheetsRowSchema.parse({
        spreadsheetId,
        range: target,
        rowNumber: null,
        matched: false,
        values: [],
    });
}

/**
 * Clears the values of a range in A1 notation, keeping formatting.
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/clear
 */
export async function clearRange(
    spreadsheetId: string,
    range: string,
    config: ProjectConfiguration
): Promise<boolean> {
    const http = await getSheetsHttpClient(config);
    await http.post(`/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:clear`, {});
    return true;
}

/**
 * Sends a batchUpdate request to the spreadsheet.
 * https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets/batchUpdate
 */
export async function batchUpdate(
    spreadsheetId: string,
    requests: Record<string, unknown>[],
    config: ProjectConfiguration
): Promise<SheetsBatchResult> {
    const http = await getSheetsHttpClient(config);
    const response = await http.post(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests });
    return SheetsBatchResultSchema.parse({
        spreadsheetId: response.data?.spreadsheetId ?? spreadsheetId,
        replies: (response.data?.replies ?? []).map((reply: unknown) =>
            reply && typeof reply === "object" ? (reply as Record<string, unknown>) : {}
        ),
    });
}

/**
 * Adds a new sheet (tab) to the spreadsheet via a batchUpdate addSheet request.
 */
export async function createSheet(
    spreadsheetId: string,
    title: string,
    config: ProjectConfiguration
): Promise<SheetsSheet> {
    const result = await batchUpdate(spreadsheetId, [{ addSheet: { properties: { title } } }], config);
    const properties = (result.replies[0]?.addSheet as { properties?: Record<string, any> } | undefined)
        ?.properties;
    if (!properties) {
        throw new RuntimeError("ERROR_CREATING_SHEETS_SHEET", "Google Sheets did not return the created sheet.");
    }
    return SheetsSheetSchema.parse({
        sheetId: properties.sheetId,
        title: properties.title,
        index: properties.index ?? null,
        sheetType: properties.sheetType ?? null,
        rowCount: properties.gridProperties?.rowCount ?? null,
        columnCount: properties.gridProperties?.columnCount ?? null,
    });
}
