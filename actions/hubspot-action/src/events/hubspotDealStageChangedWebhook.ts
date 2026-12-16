import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotDealStageChangedWebhookPayloadSchema } from "../data_types/hubspotDealStageChangedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotDealStageChangedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot deal stage changed" })
@Description({ code: "en-US", content: "Triggered when a deal's stage changes in HubSpot (subscription type deal.propertyChange on dealstage)." })
@DisplayMessage({ code: "en-US", content: "HubSpot deal stage changed on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_DEAL_STAGE_CHANGED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotDealStageChangedWebhookPayloadSchema)
export class HubSpotDealStageChangedWebhook extends Rest {}
