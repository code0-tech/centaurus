import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, createCompany, PropertiesInput } from "../helpers.js";
import { HubSpotCompany } from "../data_types/hubspotCompany.js";

@Identifier("hubspotCreateCompany")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, name: string, properties?: OBJECT<{ [key: string]: string | number | boolean }>): HUBSPOT_COMPANY")
@Name({ code: "en-US", content: "Create company" })
@DisplayMessage({ code: "en-US", content: "Create HubSpot company ${name}" })
@Documentation({ code: "en-US", content: "Creates a new HubSpot company. Pass additional properties (e.g. domain, industry) as key/value pairs (internal property name -> value)." })
@Description({ code: "en-US", content: "Creates a new HubSpot company." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "name", name: [{ code: "en-US", content: "Name" }], description: [{ code: "en-US", content: "The company name." }] })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Optional additional company properties as key/value pairs: internal property name -> value (e.g. domain -> example.com)." }], optional: true })
export class HubSpotCreateCompanyFunction {
    async run(_context: FunctionContext, accessToken: string, name: string, properties?: PropertiesInput): Promise<HubSpotCompany> {
        try {
            return await createCompany(name, properties, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_COMPANY");
        }
    }
}
