import { RuntimeError } from "@code0-tech/hercules";

// A bare tab name can also identify a named range or a cell on another tab.
export function sheetReference(name: string): string {
    if (typeof name !== "string" || !name.trim()) {
        throw new RuntimeError("SHEETS_INVALID_SHEET", "Provide a sheet name.");
    }
    return "'" + name.replace(/'/g, "''") + "'";
}

export function columnIndex(column: string): number {
    const input = String(column ?? "").trim().toUpperCase();
    let index = 0;
    if (/^[A-Z]{1,3}$/.test(input)) {
        for (const char of input) index = index * 26 + char.charCodeAt(0) - 64;
    } else if (/^\d+$/.test(input)) {
        index = Number(input);
    }
    // ZZZ is the last supported Sheets column.
    if (!Number.isSafeInteger(index) || index < 1 || index > 18278) {
        throw new RuntimeError("INVALID_SHEETS_COLUMN", "Use a column from A to ZZZ or 1 to 18278.");
    }
    return index;
}

function columnLetters(index: number): string {
    let letters = "";
    while (index > 0) {
        index--;
        letters = String.fromCharCode(65 + (index % 26)) + letters;
        index = Math.floor(index / 26);
    }
    return letters;
}

export function rowRange(sheetName: string, rowNumber: number, width: number): string {
    return `${sheetReference(sheetName)}!A${rowNumber}:${columnLetters(Math.max(1, width))}${rowNumber}`;
}
