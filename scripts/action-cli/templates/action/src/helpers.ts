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

    // Map known vendor codes to fixed, actionable messages. Raw errors can contain credentials.
    // if (isNotFound(error)) throw new RuntimeError("__VENDOR___NOT_FOUND", "Check the resource ID.");
    throw new RuntimeError(fallbackCode, fallbackMessage);
}

/** For optional identifiers and filters only. Empty means "not set" (FUNC-03). */
export function cleanString(value: unknown): string | undefined {
    if (value === null || value === undefined) return undefined;
    const text = String(value).trim();
    return text.length > 0 ? text : undefined;
}

// Mappers: one per data type. Every schema field is present, `null` for what
// __Vendor__ did not send (DATA-01).
// @codezero:mappers
