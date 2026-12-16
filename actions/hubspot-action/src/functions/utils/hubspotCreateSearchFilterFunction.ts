import { handleHubSpotError } from "../../helpers.js";
import {
    Description, DisplayIcon, DisplayMessage, Documentation,
    Identifier, Name, Parameter, Signature,
} from "@code0-tech/hercules";
import {
    HUBSPOT_FILTER_OPERATORS, HubSpotSearchFilter, HubSpotSearchFilterSchema,
} from "../../data_types/hubspotSearchFilter.js";

@Identifier("hubspotCreateSearchFilter")
@DisplayIcon("simple:hubspot")
@Signature("(propertyName: string, operator: HUBSPOT_SEARCH_OPERATOR, value?: string, values?: LIST<TEXT>, highValue?: string): HUBSPOT_SEARCH_FILTER")
@Name({ code: "en-US", content: "Create search filter" })
@DisplayMessage({ code: "en-US", content: "Create HubSpot filter ${propertyName} ${operator}" })
@Documentation({ code: "en-US", content: `Builds a filter for Search objects. Operators: ${HUBSPOT_FILTER_OPERATORS.join(", ")}. Comparison operators use value, IN / NOT_IN use values, BETWEEN uses value and highValue, HAS_PROPERTY / NOT_HAS_PROPERTY need no value.` })
@Description({ code: "en-US", content: "Creates a HubSpot search filter." })
@Parameter({ runtimeName: "propertyName", name: [{ code: "en-US", content: "Property name" }], description: [{ code: "en-US", content: "The internal name of the property to filter on." }] })
@Parameter({ runtimeName: "operator", name: [{ code: "en-US", content: "Operator" }], description: [{ code: "en-US", content: "The comparison operator: EQ / NEQ (equal / not equal), LT / LTE / GT / GTE (less / greater than), BETWEEN, IN / NOT_IN, HAS_PROPERTY / NOT_HAS_PROPERTY, CONTAINS_TOKEN / NOT_CONTAINS_TOKEN." }] })
@Parameter({ runtimeName: "value", name: [{ code: "en-US", content: "Value" }], description: [{ code: "en-US", content: "The value to compare against (also the lower bound for BETWEEN)." }], optional: true })
@Parameter({ runtimeName: "values", name: [{ code: "en-US", content: "Values" }], description: [{ code: "en-US", content: "The values for IN / NOT_IN." }], optional: true })
@Parameter({ runtimeName: "highValue", name: [{ code: "en-US", content: "High value" }], description: [{ code: "en-US", content: "The upper bound for BETWEEN." }], optional: true })
export class HubSpotCreateSearchFilterFunction {
    async run(_context: unknown, propertyName: string, operator: string, value?: string, values?: string[], highValue?: string): Promise<HubSpotSearchFilter> {
        try {
            return HubSpotSearchFilterSchema.parse({
                propertyName,
                operator: operator?.toUpperCase(),
                ...(value != null ? { value } : {}),
                ...(values?.length ? { values } : {}),
                ...(highValue != null ? { highValue } : {}),
            });
        } catch (error) {
            handleHubSpotError(error, "HUBSPOT_INVALID_SEARCH_FILTER",
                "Check the property and operator. Use values for IN or NOT_IN, value and highValue for BETWEEN, and value for other comparisons."
            );
        }
    }
}
