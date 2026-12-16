import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, updateContact, PropertiesInput } from "../helpers.js";
import { HubSpotContact } from "../data_types/hubspotContact.js";

@Identifier("hubspotUpdateContact")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, contactId: string, properties: OBJECT<{ [key: string]: string | number | boolean }>): HUBSPOT_CONTACT")
@Name({ code: "en-US", content: "Update contact" })
@DisplayMessage({ code: "en-US", content: "Update HubSpot contact ${contactId}" })
@Documentation({ code: "en-US", content: "Updates an existing HubSpot contact. Provide the properties to change as key/value pairs (internal property name -> value)." })
@Description({ code: "en-US", content: "Updates an existing HubSpot contact." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "contactId", name: [{ code: "en-US", content: "Contact id" }], description: [{ code: "en-US", content: "The HubSpot id of the contact to update." }] })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Contact properties to set as key/value pairs: internal property name -> value (e.g. lifecyclestage -> customer)." }] })
export class HubSpotUpdateContactFunction {
    async run(_context: FunctionContext, accessToken: string, contactId: string, properties: PropertiesInput): Promise<HubSpotContact> {
        try {
            return await updateContact(contactId, properties, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_UPDATING_HUBSPOT_CONTACT");
        }
    }
}
