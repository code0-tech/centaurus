import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, createDeal, PropertiesInput } from "../helpers.js";
import { HubSpotDeal } from "../data_types/hubspotDeal.js";

@Identifier("hubspotCreateDeal")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, name: string, pipeline: string, stage: string, amount?: string, properties?: OBJECT<{ [key: string]: string | number | boolean }>): HUBSPOT_DEAL")
@Name({ code: "en-US", content: "Create deal" })
@DisplayMessage({ code: "en-US", content: "Create HubSpot deal ${name}" })
@Documentation({ code: "en-US", content: "Creates a new HubSpot deal in the given pipeline and stage. Amount and extra properties are optional." })
@Description({ code: "en-US", content: "Creates a new HubSpot deal." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "name", name: [{ code: "en-US", content: "Name" }], description: [{ code: "en-US", content: "The deal name (dealname)." }] })
@Parameter({ runtimeName: "pipeline", name: [{ code: "en-US", content: "Pipeline" }], description: [{ code: "en-US", content: "The pipeline id the deal belongs to." }] })
@Parameter({ runtimeName: "stage", name: [{ code: "en-US", content: "Stage" }], description: [{ code: "en-US", content: "The deal stage id (dealstage)." }] })
@Parameter({ runtimeName: "amount", name: [{ code: "en-US", content: "Amount" }], description: [{ code: "en-US", content: "Optional deal amount." }], optional: true })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Optional additional deal properties as key/value pairs: internal property name -> value (e.g. closedate -> 2026-12-31)." }], optional: true })
export class HubSpotCreateDealFunction {
    async run(_context: FunctionContext, accessToken: string, name: string, pipeline: string, stage: string, amount?: string, properties?: PropertiesInput): Promise<HubSpotDeal> {
        try {
            return await createDeal(name, pipeline, stage, amount, properties, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_DEAL");
        }
    }
}
