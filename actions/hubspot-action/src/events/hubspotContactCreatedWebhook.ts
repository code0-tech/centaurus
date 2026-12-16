import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotContactCreatedWebhookPayloadSchema } from "../data_types/hubspotContactCreatedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotContactCreatedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot contact created" })
@Description({ code: "en-US", content: "Triggered when a new contact is created in HubSpot (subscription type contact.creation)." })
@DisplayMessage({ code: "en-US", content: "HubSpot contact created on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_CONTACT_CREATED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotContactCreatedWebhookPayloadSchema)
export class HubSpotContactCreatedWebhook extends Rest {}
