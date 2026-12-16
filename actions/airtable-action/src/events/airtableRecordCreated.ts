import { Description, DisplayIcon, DisplayMessage, EventSetting, Identifier, Name, Signature } from "@code0-tech/hercules";

@Identifier("AirtableRecordCreated")
@DisplayIcon("simple:airtable")
@Name({ code: "en-US", content: "Airtable record created" })
@Description({
    code: "en-US",
    content: "Triggered when a record is created in a table. Ignores records created by this flow. The table is checked once a minute by default.",
})
@DisplayMessage({ code: "en-US", content: "Airtable record created" })
@Signature("(apiToken: string, baseId: string, tableId: string): AIRTABLE_RECORD")
@EventSetting({
    identifier: "apiToken",
    defaultValue: "",
    name: [{ code: "en-US", content: "Personal access token" }],
    description: [
        { code: "en-US", content: "Empty uses the project token and endpoint. A personal token here reads the table directly from Airtable." },
    ],
})
@EventSetting({
    identifier: "baseId",
    name: [{ code: "en-US", content: "Base ID" }],
    description: [{ code: "en-US", content: "The ID of the base, starts with `app`." }],
})
@EventSetting({
    identifier: "tableId",
    name: [{ code: "en-US", content: "Table" }],
    description: [{ code: "en-US", content: "The ID (starts with `tbl`) or the name of the table to watch." }],
})
export class AirtableRecordCreated {}
