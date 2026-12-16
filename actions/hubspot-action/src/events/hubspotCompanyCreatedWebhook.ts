import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotCompanyCreatedWebhookPayloadSchema } from "../data_types/hubspotCompanyCreatedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotCompanyCreatedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot company created" })
@Description({ code: "en-US", content: "Triggered when a new company is created in HubSpot (subscription type company.creation)." })
@DisplayMessage({ code: "en-US", content: "HubSpot company created on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_COMPANY_CREATED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotCompanyCreatedWebhookPayloadSchema)
export class HubSpotCompanyCreatedWebhook extends Rest {}
