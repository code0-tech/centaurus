import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotDealCreatedWebhookPayloadSchema } from "../data_types/hubspotDealCreatedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotDealCreatedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot deal created" })
@Description({ code: "en-US", content: "Triggered when a new deal is created in HubSpot (subscription type deal.creation)." })
@DisplayMessage({ code: "en-US", content: "HubSpot deal created on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_DEAL_CREATED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotDealCreatedWebhookPayloadSchema)
export class HubSpotDealCreatedWebhook extends Rest {}
