import {
    Description, DisplayIcon, DisplayMessage, Documentation, FunctionContext,
    Identifier, Name, Parameter, RuntimeError, Signature,
} from "@code0-tech/hercules";
import { handleHubSpotError, verifyWebhookSignature } from "../helpers.js";
import { isDeepStrictEqual } from "node:util";

interface RestAdapterInput {
    raw_body?: string;
    payload?: unknown;
    headers?: Record<string, unknown>;
}

@Identifier("hubspotVerifyWebhookSignature")
@DisplayIcon("simple:hubspot")
@Signature("<T>(ClientSecret: string, Input: REST_ADAPTER_INPUT<T>, RequestUrl?: string): BOOLEAN")
@Name({ code: "en-US", content: "Verify webhook signature" })
@DisplayMessage({ code: "en-US", content: "Verify HubSpot webhook signature" })
@Documentation({ code: "en-US", content: "Checks the X-HubSpot-Signature(-v3) header of an incoming HubSpot webhook against the client secret of the HubSpot app. Pass the trigger input unchanged. v3 and v2 signatures also cover the request URL, so RequestUrl must be the exact public URL HubSpot called. v3 requests older than 5 minutes are rejected. The REST action supplies the original signed bytes in raw_body." })
@Description({ code: "en-US", content: "Returns true if a HubSpot webhook request carries a valid signature." })
@Parameter({ runtimeName: "ClientSecret", name: [{ code: "en-US", content: "Client secret" }], description: [{ code: "en-US", content: "The client secret of the HubSpot app that sends the webhooks." }] })
@Parameter({ runtimeName: "Input", name: [{ code: "en-US", content: "Webhook input" }], description: [{ code: "en-US", content: "The input of the HubSpot webhook trigger (payload and headers)." }] })
@Parameter({ runtimeName: "RequestUrl", name: [{ code: "en-US", content: "Request URL" }], description: [{ code: "en-US", content: "The full public URL HubSpot sent the webhook to. Required for v2/v3 signatures." }], optional: true })
export class HubSpotVerifyWebhookSignatureFunction {
    run(_context: FunctionContext, ClientSecret: string, Input: RestAdapterInput, RequestUrl?: string): boolean {
        const clientSecret = ClientSecret?.trim();
        if (!clientSecret) {
            throw new RuntimeError("HUBSPOT_MISSING_CLIENT_SECRET", "No HubSpot client secret was given.");
        }
        const raw = Input?.raw_body;
        if (typeof raw !== "string") return false;
        try {
            // A flow may have modified its copy of the parsed payload.
            if (!isDeepStrictEqual(JSON.parse(raw), Input.payload)) return false;
            return verifyWebhookSignature(clientSecret, Input.headers, raw, "POST", RequestUrl);
        } catch (error) {
            if (error instanceof SyntaxError) return false;
            handleHubSpotError(error, "HUBSPOT_INVALID_SIGNATURE_INPUT");
        }
    }
}
