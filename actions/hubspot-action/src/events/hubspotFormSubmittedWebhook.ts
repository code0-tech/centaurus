import { Description, DisplayIcon, DisplayMessage, Identifier, Name, Rest, Signature } from "@code0-tech/hercules";
import { HubSpotFormSubmittedWebhookPayloadSchema } from "../data_types/hubspotFormSubmittedWebhookPayload.js";
import { HubSpotWebhook } from "./webhook.js";

@Identifier("HubSpotFormSubmittedWebhook")
@DisplayIcon("simple:hubspot")
@Name({ code: "en-US", content: "HubSpot form submitted" })
@Description({ code: "en-US", content: "Triggered when a HubSpot form is submitted (lead capture). Sent by a HubSpot workflow with a form-submission trigger and a 'Send a webhook' action." })
@DisplayMessage({ code: "en-US", content: "HubSpot form submitted on ${http_url}" })
@Signature("(http_schema: HTTP_SCHEMA, http_url: HTTP_URL, http_method: HTTP_METHOD, http_auth: 'HubSpot', http_auth_value: REST_AUTH_VALUE<'HubSpot'>, input_schema?: TYPE): REST_ADAPTER_INPUT<HUBSPOT_FORM_SUBMITTED_WEBHOOK_PAYLOAD>")
@HubSpotWebhook(HubSpotFormSubmittedWebhookPayloadSchema)
export class HubSpotFormSubmittedWebhook extends Rest {}
