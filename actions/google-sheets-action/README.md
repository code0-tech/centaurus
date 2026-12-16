# Google Sheets

Google Sheets integration: append, read, update, look up, and clear spreadsheet rows via the Google Sheets API using service-account authentication.

## Setup

1. Enable the Google Sheets API in your Google Cloud project and create a service account.
2. Share a test spreadsheet with its email. Grant Viewer access for reads or Editor access for writes.
3. Pass the service-account key JSON as the first input, `serviceAccountKey`, on each Google API function and trigger.
   Supply the full JSON text containing `client_email` and `private_key`. The two range builders need no credentials.

Each call or trigger selects its own account. The action has no project configuration. A trigger can read with one
account and a downstream function can write with another. Set the optional last input `scopes` to a space- or
comma-separated list of OAuth scopes. It defaults to `https://www.googleapis.com/auth/spreadsheets`.

Use a secret reference where available. A literal key becomes part of the flow definition, including any export.
Keep filled-in exports private and out of source control. The action never includes the key in event payloads.

Use the ID between `/d/` and `/edit` in the spreadsheet URL.
Supply tab names as plain text, including any spaces or apostrophes.
For a `range` input, use [A1 notation](https://developers.google.com/workspace/sheets/api/guides/concepts#cell)
or the range builder.

## ENV

| Variable | Purpose |
| --- | --- |
| `HERCULES_AUTH_TOKEN` | Required. Aquila service token for this action. |
| `HERCULES_AQUILA_URL` | Aquila host and port. Defaults to `127.0.0.1:8081`. |
| `HERCULES_ACTION_ID` | Registered action identifier. Defaults to `google-sheets-action`. |
| `HERCULES_SDK_VERSION` | Version advertised to Aquila. Defaults to `1.0.0`. |

Run `corepack npm ci`, `corepack npm run build` and `corepack npm start` in this directory.

## Functions

| Function | Result |
| --- | --- |
| `sheetsAppendRow` | Appends one list of cells to a tab and returns the write counts. |
| `sheetsUpdateRange` | Writes a list of rows to an A1 range and returns the write counts. |
| `sheetsGetRange` | Reads the displayed values as rows of text. |
| `sheetsLookupRow` | Finds the first exact match in a column (B or 2). A miss returns `matched: false` and a null row number. |
| `sheetsClearRange` | Clears cell values, keeps formatting and returns true. |
| `sheetsCreateSheet` | Creates a tab and returns its grid properties. |
| `sheetsBatchUpdate` | Sends a list of Sheets API request objects and returns their replies in order. |
| `sheetsCreateValueRange` | Combines an A1 range, rows and an optional dimension into a value range. |
| `sheetsCreateA1Range` | Builds an A1 reference from a tab name, column letters and 1-based row numbers. |

Append and update use `USER_ENTERED`. Sheets interprets formulas and can convert text to numbers or dates.
Use trusted input or escape text that should remain literal.
Keep ranges small. Reads are capped at 8 MiB of HTTP response data and encoded results at 960 KiB.

## Events

| Trigger | Required inputs | Payload |
| --- | --- | --- |
| `GoogleSheetsRowAdded` | `serviceAccountKey`, `spreadsheetId`, `sheetName` | One `SHEETS_ROW` per nonempty row beyond the previous end of the tab. |
| `GoogleSheetsRowUpdated` | `serviceAccountKey`, `spreadsheetId`, `range` | The current `SHEETS_VALUE_RANGE` when its displayed values change, including clears. |

Each flow reads once on activation to establish a baseline. Set `pollIntervalSeconds` to change the delay between
polls (default 60 seconds, minimum 10, maximum 86400). Each watch makes one read per poll.
Check [Sheets quotas](https://developers.google.com/workspace/sheets/api/limits) before adding many watches.

Checkpoints live in memory. Restarting or reconnecting, changing the watch or rotating the key starts a fresh baseline.
Changes that revert between polls are invisible. Inserting a row in the middle or deleting and appending between
polls can change which row appears at the end. Use an append-only tab for the added-row trigger.

### Example flows

[flowExport.json](examples/flowExport.json) contains two flows for static Aquila. In a separate test spreadsheet
create tabs named `Inbox`, `Archive` and `Mirror`. Put headers in `Inbox!A1:B1` and a test row in `Inbox!A2:B2`.

Prepare a private copy for project 1. The helper reads the key from standard input and prints only the path to
the generated file. It fills in both trigger inputs and both function arguments.

```sh
node examples/prepare-flow.mjs YOUR_SPREADSHEET_ID < /path/to/service-account.json
```

Load that file as the static flow export in an isolated runtime with Aquila, Taurus and this action.
The file contains the key in plain text. Delete the generated copy when the test ends.
After the first poll, try these changes.

- Append `["T-87", "Open"]` to `Inbox`. Flow 871 passes the new row's `values` to `sheetsAppendRow` on `Archive`.
- Edit `Inbox!B2`. Flow 872 copies the displayed values of `Inbox!A1:B2` to `Mirror!A1:B2`.

Keep the destinations separate from the watched cells to avoid a loop. A trigger waits up to 60 seconds for
each flow result before continuing. Static Aquila may omit results, so further rows can take an extra minute each.

## Data types

| Identifier | Contents |
| --- | --- |
| `SHEETS_VALUE_RANGE` | A1 range, major dimension and nested lists of cell text. |
| `SHEETS_UPDATE_RESULT` | Updated range and counts of rows, columns and cells. |
| `SHEETS_BATCH_RESULT` | Spreadsheet ID and batch replies. |
| `SHEETS_ROW` | Spreadsheet ID, range, row number, match flag and cell values. |
| `SHEETS_SHEET` | Tab ID, title, index, type and grid dimensions. |
| `SHEETS_SPREADSHEET_META` | Spreadsheet metadata and its tabs. |
