import "reflect-metadata";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HubSpotVerifyWebhookSignatureFunction } from "../src/functions/hubspotVerifyWebhookSignatureFunction.js";
import { HubSpotDealStageChangedWebhookPayloadSchema } from "../src/data_types/hubspotDealStageChangedWebhookPayload.js";
import { HubSpotContactCreatedWebhookPayloadSchema } from "../src/data_types/hubspotContactCreatedWebhookPayload.js";
import { HubSpotFormSubmittedWebhookPayloadSchema } from "../src/data_types/hubspotFormSubmittedWebhookPayload.js";

describe("webhook delivery", () => {
    it("keeps arbitrary CRM property names and checks their values", () => {
        const properties = { email: "lead@example.org", custom_score: "10", last_touch: null };
        expect(HubSpotFormSubmittedWebhookPayloadSchema.parse({ properties })).toEqual({ properties });
        expect(HubSpotFormSubmittedWebhookPayloadSchema.safeParse({ properties: { email: {} } }).success).toBe(false);
    });

    it("checks the original bytes even when the REST adapter reorders the parsed object", async () => {
        const raw_body = '[{"objectId": 42,"subscriptionType":"contact.creation"}]';
        const signature = createHash("sha256").update("secret" + raw_body).digest("hex");
        const headers = { "x-hubspot-signature": signature };
        const payload = [{ subscriptionType: "contact.creation", objectId: 42 }];
        const verify = new HubSpotVerifyWebhookSignatureFunction();
        const input = { headers, payload, raw_body };
        const context = {} as Parameters<typeof verify.run>[0];
        await expect(verify.run(context, "", input)).rejects.toMatchObject({ code: "HUBSPOT_MISSING_CLIENT_SECRET" });
        expect(await verify.run(context, "secret", input)).toBe(true);
        expect(await verify.run(context, "secret", { ...input, payload: [] })).toBe(false);
        expect(await verify.run(context, "secret", { ...input, raw_body: raw_body + " " })).toBe(false);
    });

    it("rejects empty or unrelated batches and unrelated deal properties", () => {
        const stage = { subscriptionType: "deal.propertyChange", objectId: 42, propertyName: "dealstage", propertyValue: "won" };
        expect(HubSpotDealStageChangedWebhookPayloadSchema.safeParse([{ ...stage, propertyName: "amount" }]).success).toBe(false);
        expect(HubSpotDealStageChangedWebhookPayloadSchema.safeParse([{ ...stage, subscriptionType: "contact.propertyChange" }]).success).toBe(false);
        expect(HubSpotContactCreatedWebhookPayloadSchema.safeParse([stage]).success).toBe(false);
        expect(HubSpotContactCreatedWebhookPayloadSchema.safeParse([]).success).toBe(false);
    });
});
