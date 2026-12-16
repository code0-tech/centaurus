import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, searchObjects } from "../helpers.js";
import { HubSpotSearchResult } from "../data_types/hubspotSearchResult.js";
import { HubSpotSearchFilter } from "../data_types/hubspotSearchFilter.js";

@Identifier("hubspotSearchObjects")
@DisplayIcon("simple:hubspot")
@Signature("(accessToken: string, objectType: string, filters: LIST<HUBSPOT_SEARCH_FILTER>, query?: string, properties?: LIST<TEXT>, limit?: number): HUBSPOT_SEARCH_RESULT")
@Name({ code: "en-US", content: "Search objects" })
@DisplayMessage({ code: "en-US", content: "Search HubSpot ${objectType}" })
@Documentation({ code: "en-US", content: "Searches a HubSpot CRM object type (e.g. contacts, deals, companies) with the CRM search API. All filters must match (AND); build them with Create search filter. An optional free-text query narrows the result further. Returns up to Limit matches (default 25, max 200)." })
@Description({ code: "en-US", content: "Searches HubSpot CRM objects." })
@Parameter({ runtimeName: "accessToken", name: [{ code: "en-US", content: "Access token" }], description: [{ code: "en-US", content: "Private-app access token (Bearer) of the HubSpot account to use." }] })
@Parameter({ runtimeName: "objectType", name: [{ code: "en-US", content: "Object type" }], description: [{ code: "en-US", content: "The CRM object type to search (e.g. contacts, deals, companies)." }] })
@Parameter({ runtimeName: "filters", name: [{ code: "en-US", content: "Filters" }], description: [{ code: "en-US", content: "Up to six filters that an object must all match. May be empty if a query is given." }] })
@Parameter({ runtimeName: "query", name: [{ code: "en-US", content: "Query" }], description: [{ code: "en-US", content: "Optional free-text search query." }], optional: true })
@Parameter({ runtimeName: "properties", name: [{ code: "en-US", content: "Properties" }], description: [{ code: "en-US", content: "Optional list of properties to return for each object. Defaults to the standard HubSpot set." }], optional: true })
@Parameter({ runtimeName: "limit", name: [{ code: "en-US", content: "Limit" }], description: [{ code: "en-US", content: "Optional maximum number of results (1-200, default 25)." }], optional: true })
export class HubSpotSearchObjectsFunction {
    async run(_context: FunctionContext, accessToken: string, objectType: string, filters: HubSpotSearchFilter[], query?: string, properties?: string[], limit?: number): Promise<HubSpotSearchResult> {
        try {
            return await searchObjects(objectType, filters, query, properties, limit, accessToken);
        } catch (error) {
            handleHubSpotError(error, "ERROR_SEARCHING_HUBSPOT_OBJECTS");
        }
    }
}
