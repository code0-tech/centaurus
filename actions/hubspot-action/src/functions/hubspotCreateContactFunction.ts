import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, createContact, PropertiesInput } from "../helpers.js";
import { HubSpotContact } from "../data_types/hubspotContact.js";

@Identifier("hubspotCreateContact")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, email: string, properties?: OBJECT<{ [key: string]: string | number | boolean }>): HUBSPOT_CONTACT")
@Name({ code: "en-US", content: "Create contact" })
@DisplayMessage({ code: "en-US", content: "Create HubSpot contact ${email}" })
@Documentation({ code: "en-US", content: "Creates a new contact in HubSpot with the given email. Pass additional properties as key/value pairs (e.g. firstname -> Ada)." })
@Description({ code: "en-US", content: "Creates a new HubSpot contact." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "email", name: [{ code: "en-US", content: "Email" }], description: [{ code: "en-US", content: "The email address of the contact (used as the primary identifier)." }] })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Optional additional contact properties as key/value pairs: internal property name -> value (e.g. firstname -> Ada)." }], optional: true })
export class HubSpotCreateContactFunction {
    async run(_context: FunctionContext, accessToken: string, email: string, properties?: PropertiesInput): Promise<HubSpotContact> {
        try {
            return await createContact(email, properties, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_CONTACT");
        }
    }
}
