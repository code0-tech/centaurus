import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, addNote, PropertiesInput } from "../helpers.js";
import { HubSpotNote } from "../data_types/hubspotNote.js";

@Identifier("hubspotAddNote")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, objectType: string, objectId: string, body: string, properties?: OBJECT<{ [key: string]: string | number | boolean }>): HUBSPOT_NOTE")
@Name({ code: "en-US", content: "Add note" })
@DisplayMessage({ code: "en-US", content: "Add HubSpot note to ${objectType} ${objectId}" })
@Documentation({ code: "en-US", content: "Creates a HubSpot note with the given body and attaches it to a CRM object (e.g. a contact, deal or company) using the default note association. The note timestamp defaults to now. Extra note properties may be passed as key/value pairs (internal property name -> value)." })
@Description({ code: "en-US", content: "Adds a note to a HubSpot CRM object." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "objectType", name: [{ code: "en-US", content: "Object type" }], description: [{ code: "en-US", content: "The type of the object to attach the note to (e.g. contacts, deals, companies)." }] })
@Parameter({ runtimeName: "objectId", name: [{ code: "en-US", content: "Object id" }], description: [{ code: "en-US", content: "The id of the object to attach the note to." }] })
@Parameter({ runtimeName: "body", name: [{ code: "en-US", content: "Body" }], description: [{ code: "en-US", content: "The note text (hs_note_body)." }] })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Optional additional note properties as key/value pairs: internal property name -> value." }], optional: true })
export class HubSpotAddNoteFunction {
    async run(_context: FunctionContext, accessToken: string, objectType: string, objectId: string, body: string, properties?: PropertiesInput): Promise<HubSpotNote> {
        try {
            return await addNote(objectType, objectId, body, properties, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_NOTE");
        }
    }
}
