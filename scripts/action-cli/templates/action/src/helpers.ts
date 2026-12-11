import { RuntimeError } from "@code0-tech/hercules";
// @codezero:imports

/**
 * Turns any error into a RuntimeError (ERR-01). Errors a user can fix get
 * their own code (ERR-02); everything else falls back to `fallbackCode`.
 */
export function handle__Vendor__Error(
    error: unknown,
    fallbackCode = "__VENDOR___ERROR",
    fallbackMessage = "A __Vendor__ API error occurred."
): never {
    if (error instanceof RuntimeError) throw error;

    // TODO: map vendor errors a user can fix to their own codes, e.g.
    // if (isNotFound(error)) throw new RuntimeError("__VENDOR___NOT_FOUND", message);

    const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    throw new RuntimeError(fallbackCode, message || fallbackMessage);
}

/** Trims a value from a flow; empty means "not set" (FUNC-03). */
export function cleanString(value: unknown): string | undefined {
    if (value === null || value === undefined) return undefined;
    const text = String(value).trim();
    return text.length > 0 ? text : undefined;
}

// Mappers: one per data type. Every schema field is present, `null` for what
// __Vendor__ did not send (DATA-01).
// @codezero:mappers
