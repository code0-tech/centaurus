import { expect, it } from "vitest";
import { z } from "zod";
import { schemas } from "../generated/notion-schemas.js";

// Registration tests exercise Hercules' embedded exporter. These check that
// the same generated schemas still work with Zod's native exporter.
it("exports a string-keyed property record as JSON Schema", () => {
    const record = schemas.PagePropertiesRequest.unwrap();
    expect(z.toJSONSchema(record)).toMatchObject({
        type: "object",
        propertyNames: { type: "string" },
        additionalProperties: {},
    });
});

it("exports both sides of the generated Notion person intersection", () => {
    const person = schemas.UserObjectResponse.unwrap().options[0];
    expect(z.toJSONSchema(person)).toMatchObject({
        properties: {
            id: { type: "string" },
            object: { const: "user" },
            type: { const: "person" },
            person: { type: "object" },
        },
        required: expect.arrayContaining(["id", "object", "type", "person"]),
    });
});
