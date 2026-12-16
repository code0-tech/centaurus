import { EventSetting } from "@code0-tech/hercules";
import { z } from "zod";

// The REST adapter receives the settings, not the TypeScript payload type.
// Publish the JSON Schema as a hidden default so it runs before flow dispatch.
export function HubSpotWebhook(schema: z.ZodType): ClassDecorator {
    const inputSchema = z.toJSONSchema(schema, { io: "input" });
    return (event) => {
        EventSetting({ identifier: "http_schema", hidden: true, defaultValue: "application/json" })(event);
        EventSetting({ identifier: "http_method", hidden: true, defaultValue: "POST" })(event);
        EventSetting({ identifier: "http_auth", hidden: true, optional: false, defaultValue: "HubSpot" })(event);
        EventSetting({
            identifier: "http_auth_value",
            optional: false,
            name: [{ code: "en-US", content: "HubSpot webhook credentials" }],
            description: [{ code: "en-US", content: "Set clientSecret to the app secret and requestUrl to the exact public webhook URL, including its query string." }],
        })(event);
        EventSetting({
            identifier: "input_schema",
            hidden: true,
            defaultValue: inputSchema as Parameters<typeof EventSetting>[0]["defaultValue"],
        })(event);
    };
}
