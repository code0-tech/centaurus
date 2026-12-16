import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, associate } from "../helpers.js";
import { HubSpotAssociation } from "../data_types/hubspotAssociation.js";

@Identifier("hubspotAssociate")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, fromObjectType: string, fromId: string, toObjectType: string, toId: string, associationType?: HUBSPOT_ASSOCIATION): BOOLEAN")
@Name({ code: "en-US", content: "Associate objects" })
@DisplayMessage({ code: "en-US", content: "Associate HubSpot ${fromObjectType} ${fromId} with ${toObjectType} ${toId}" })
@Documentation({ code: "en-US", content: "Associates two HubSpot CRM objects (e.g. a contact with a deal or company) using the v4 associations API. Without an association type the default association between the two object types is created; pass one (see Create association type) to use a specific type or custom label." })
@Description({ code: "en-US", content: "Associates two HubSpot CRM objects." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "fromObjectType", name: [{ code: "en-US", content: "From object type" }], description: [{ code: "en-US", content: "The source object type (e.g. contacts, deals, companies)." }] })
@Parameter({ runtimeName: "fromId", name: [{ code: "en-US", content: "From id" }], description: [{ code: "en-US", content: "The source object id." }] })
@Parameter({ runtimeName: "toObjectType", name: [{ code: "en-US", content: "To object type" }], description: [{ code: "en-US", content: "The target object type (e.g. contacts, deals, companies)." }] })
@Parameter({ runtimeName: "toId", name: [{ code: "en-US", content: "To id" }], description: [{ code: "en-US", content: "The target object id." }] })
@Parameter({ runtimeName: "associationType", name: [{ code: "en-US", content: "Association type" }], description: [{ code: "en-US", content: "Optional association type or label. Leave empty for the default association." }], optional: true })
export class HubSpotAssociateFunction {
    async run(_context: FunctionContext, accessToken: string, fromObjectType: string, fromId: string, toObjectType: string, toId: string, associationType?: HubSpotAssociation): Promise<boolean> {
        try {
            return await associate(fromObjectType, fromId, toObjectType, toId, associationType, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_ASSOCIATING_HUBSPOT_OBJECTS");
        }
    }
}
