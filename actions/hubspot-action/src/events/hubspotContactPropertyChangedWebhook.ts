import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotContactPropertyChangedWebhookPayloadSchema } from "../data_types/hubspotContactPropertyChangedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotContactPropertyChangedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot contact property changed" })
@Description({ code: "en-US", content: "Triggered when a watched contact property changes in HubSpot (subscription type contact.propertyChange). The watched property is chosen on the HubSpot webhook subscription; the changed property name and new value are in the payload (propertyName / propertyValue)." })
@DisplayMessage({ code: "en-US", content: "HubSpot contact property changed on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_CONTACT_PROPERTY_CHANGED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotContactPropertyChangedWebhookPayloadSchema)
export class HubSpotContactPropertyChangedWebhook extends Rest {}
