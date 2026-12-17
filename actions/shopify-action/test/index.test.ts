import { inferSchemaFromExamplePayload, schemaForWebhook } from "shopify-webhook-schemas";
import { expect, it } from "vitest";
import { z } from "zod";

it("validates the browser IP from the bundled order webhook schema", () => {
    const schema = schemaForWebhook("2026-04", "orders/create");
    const browserIp = z.fromJSONSchema(schema.properties.browser_ip);
    expect(browserIp.parse("192.0.2.1")).toBe("192.0.2.1");
    expect(browserIp.safeParse("not-an-ip").success).toBe(false);
});

it("infers IPv4, IPv6 and UUID formats with the overridden JSON Hero dependencies", () => {
    // schemaForWebhook reads precomputed JSON. Only example inference calls
    // JSON Hero's ip-address and uuid format detectors.
    const { schema, errors } = inferSchemaFromExamplePayload("2026-04", {
        client_ip: "192.0.2.1",
        proxy_ip: "2001:db8::1",
        request_id: "550e8400-e29b-41d4-a716-446655440000",
    }, { name: "orders/create" });

    expect(errors).toEqual([]);
    expect(schema.properties).toMatchObject({
        client_ip: { type: "string", format: "ipv4" },
        proxy_ip: { type: "string", format: "ipv6" },
        request_id: { type: "string", format: "uuid" },
    });
});
