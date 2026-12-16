import { Description, DisplayIcon, DisplayMessage, Documentation, Identifier, Name, Parameter, RuntimeError, Signature } from "@code0-tech/hercules";
import { get__Vendor__Client } from "../../client.js";
import { handle__Vendor__Error } from "../../helpers.js";
__RETURN_IMPORT__
/*
 * TODO:
 * - Add one @Parameter per further input, in signature order, and the same
 *   arguments to run() after `__credential__` (FUNC-01). Optional ones last,
 *   `?` in both places.
 * - Write @Documentation: what it does, its limits, what it returns.
 * - Replace the body: call __Vendor__ with `client` and return the result through
 *   its mapper so every field is present (DATA-01).
 */
@Identifier("__FUNCTION_ID__")
@Signature("(__credential__: string): __SIGNATURE_RETURN__")
@Name({ code: "en-US", content: "__NAME__" })
@DisplayIcon("__ICON__")
@DisplayMessage({ code: "en-US", content: "__NAME__" })
@Documentation({ code: "en-US", content: "__NAME__." })
@Description({ code: "en-US", content: "__NAME__." })
@Parameter({
    runtimeName: "__credential__",
    name: [{ code: "en-US", content: "__CredentialLabel__" }],
    description: [{ code: "en-US", content: "The __credentialLabel__ of the __Vendor__ account to use." }],
})
export class __CLASS__ {
    async run(_context: unknown, __credential__: string): Promise<__TS_RETURN__> {
        try {
            const client = await get__Vendor__Client(__credential__);
            void client;
            throw new RuntimeError("__VENDOR___NOT_IMPLEMENTED", "__FUNCTION_ID__ is not implemented yet.");
        } catch (error) {
            return handle__Vendor__Error(error, "__FALLBACK_CODE__", "__FALLBACK_MESSAGE__");
        }
    }
}
