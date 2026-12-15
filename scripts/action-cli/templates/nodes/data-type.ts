import { DisplayMessage, Identifier, Name, Schema } from "@code0-tech/hercules";
import { z } from "zod";

/*
 * TODO: add the fields a flow needs, not the whole vendor response (DATA-03).
 * camelCase names, string ids, ISO timestamps; optional fields are .nullish()
 * (DATA-02, DATA-04). Fill every field in __MAPPER__ in helpers.ts.
 */
export const __SCHEMA__ = z.object({
    id: z.string(),
});
export type __TYPE__ = z.infer<typeof __SCHEMA__>;

@Identifier("__DATA_TYPE_ID__")
@Name({ code: "en-US", content: "__NAME__" })
@DisplayMessage({ code: "en-US", content: "__NAME__: ${id}" })
@Schema(__SCHEMA__)
export class __CLASS__ {}
