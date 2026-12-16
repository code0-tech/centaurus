import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [spreadsheetId] = process.argv.slice(2);
if (!spreadsheetId || !/^[\w-]+$/.test(spreadsheetId) || process.stdin.isTTY) {
    throw new Error("Provide a test spreadsheet ID and pipe the service-account JSON to stdin.");
}

const serviceAccountKey = readFileSync(0, "utf8").trim();
try {
    const { client_email, private_key } = JSON.parse(serviceAccountKey);
    if (!client_email?.trim() || !private_key?.trim()) throw new Error();
} catch {
    throw new Error("Expected service-account JSON with client_email and private_key.");
}

const template = readFileSync(new URL("./flowExport.json", import.meta.url), "utf8");
const flow = JSON.parse(template, (_, value) => {
    if (value === "TEST_SERVICE_ACCOUNT_JSON") return serviceAccountKey;
    if (value === "TEST_SPREADSHEET_ID") return spreadsheetId;
    return value;
});
const path = join(mkdtempSync(join(tmpdir(), "sheets-example-")), "flowExport.json");
writeFileSync(path, JSON.stringify(flow), { flag: "wx", mode: 0o600 });
console.log(path);
