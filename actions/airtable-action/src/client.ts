import { RuntimeError, type ConfigurationDefinition, type ProjectConfiguration } from "@code0-tech/hercules";

export const AIRTABLE_API_URL = "https://api.airtable.com/v0";

export const configuration: ConfigurationDefinition[] = [
    {
        identifier: "api_token",
        type: "TEXT",
        linkedDataTypes: ["TEXT"],
        optional: true,
        name: [{ code: "en-US", content: "Personal access token" }],
        description: [{ code: "en-US", content: "Default Airtable token for this project. Empty requires a token on each node." }],
    },
    {
        identifier: "endpoint_url",
        type: "TEXT",
        linkedDataTypes: ["TEXT"],
        optional: true,
        defaultValue: AIRTABLE_API_URL,
        name: [{ code: "en-US", content: "API endpoint" }],
        description: [{ code: "en-US", content: "Trusted Airtable API or proxy URL for the project token, including /v0." }],
    },
];

export interface AirtableAccount {
    apiToken: string;
    endpointUrl?: string;
}

export function accountFor(token?: string, config?: ProjectConfiguration): AirtableAccount {
    // A project proxy must never receive a token supplied by another account.
    if (token?.trim()) return { apiToken: requireToken(token) };
    const configured = config?.findConfig("api_token");
    const apiToken = requireToken(typeof configured === "string" ? configured : undefined);
    const endpoint = config?.findConfig("endpoint_url");
    if (endpoint == null || endpoint === "") return { apiToken };

    const url = typeof endpoint === "string" ? URL.parse(endpoint) : null;
    const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!url || (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
        url.username || url.password || url.search || url.hash) {
        throw new RuntimeError("AIRTABLE_INVALID_ENDPOINT", "Set endpoint_url to a trusted HTTPS API base URL.");
    }
    return { apiToken, endpointUrl: url.href.replace(/\/+$/, "") };
}

/**
 * Airtable answers a burst of more than five requests per second and base with
 * 429 and rejects every request of that token for the next 30 seconds - so a
 * rate limited request waits that long once before it gives up.
 */
export const RATE_LIMIT_PENALTY_MS = 30 * 1000;

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type QueryValue = string | number | boolean | undefined | null;

export interface AirtableRequestOptions {
    method?: HttpMethod;
    query?: Record<string, QueryValue>;
    body?: unknown;
}

/** Swappable for tests, so a rate limit does not make a test wait 30 seconds. */
export const transport = {
    fetch: (input: string, init: RequestInit): Promise<Response> => fetch(input, init),
    sleep: (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
};

export function requireToken(apiToken: string | undefined | null): string {
    const trimmed = typeof apiToken === "string" ? apiToken.trim() : "";
    if (!trimmed || /[^\x21-\x7e]/.test(trimmed)) {
        throw new RuntimeError("AIRTABLE_MISSING_API_TOKEN", "Provide a valid Airtable personal access token.");
    }
    return trimmed;
}

export function requireId(value: string | undefined | null, name: string): string {
    const trimmed = value === undefined || value === null ? "" : String(value).trim();
    if (!trimmed) {
        throw new RuntimeError("AIRTABLE_MISSING_PARAMETER", `No ${name} was given.`);
    }
    return trimmed;
}

/** The path of a table. The table may be given by its id or by its name. */
export function tablePath(baseId: string, tableId: string): string {
    return `/${encodeURIComponent(requireId(baseId, "base id"))}/${encodeURIComponent(requireId(tableId, "table id"))}`;
}

export function recordPath(baseId: string, tableId: string, recordId: string): string {
    return `${tablePath(baseId, tableId)}/${encodeURIComponent(requireId(recordId, "record id"))}`;
}

export async function airtableRequest<T>(
    account: AirtableAccount | string,
    path: string,
    options: AirtableRequestOptions = {}
): Promise<T> {
    const { apiToken, endpointUrl = AIRTABLE_API_URL } = typeof account === "string" ? { apiToken: account } : account;
    const token = requireToken(apiToken);
    const url = buildUrl(endpointUrl, path, options.query);
    const init: RequestInit = {
        redirect: "error",
        method: options.method ?? "GET",
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    };

    let response = await send(url, init);
    if (response.status === 429) {
        await response.body?.cancel();
        await transport.sleep(RATE_LIMIT_PENALTY_MS);
        response = await send(url, init);
    }

    if (!response.ok) {
        await response.body?.cancel();
        throw toRuntimeError(response.status);
    }
    try {
        return await response.json() as T;
    } catch {
        throw new RuntimeError("AIRTABLE_INVALID_RESPONSE", "Airtable did not return valid JSON.");
    }
}

function buildUrl(endpoint: string, path: string, query?: Record<string, QueryValue>): string {
    const url = new URL(`${endpoint}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
        if (value === undefined || value === null || value === "") continue;
        url.searchParams.append(key, String(value));
    }
    return url.toString();
}

async function send(url: string, init: RequestInit): Promise<Response> {
    try {
        return await transport.fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
        // Fetch errors can include the entire Authorization header.
        throw new RuntimeError("AIRTABLE_REQUEST_FAILED", "Could not reach Airtable. Check the API endpoint and connection.");
    }
}

// Never echo vendor messages, which can include cell contents or credentials.
export function toRuntimeError(status: number): RuntimeError {
    const message = `Airtable answered with HTTP ${status}.`;
    switch (status) {
        case 400:
            return new RuntimeError("AIRTABLE_BAD_REQUEST", message);
        case 401:
            return new RuntimeError("AIRTABLE_UNAUTHORIZED", `The personal access token was rejected: ${message}`);
        case 403:
            return new RuntimeError(
                "AIRTABLE_FORBIDDEN",
                `The token has no access to this base or table, or it does not exist: ${message}`
            );
        case 404:
            return new RuntimeError("AIRTABLE_NOT_FOUND", `Not found: ${message}`);
        case 413:
            return new RuntimeError("AIRTABLE_REQUEST_TOO_LARGE", message);
        case 422:
            return new RuntimeError("AIRTABLE_INVALID_REQUEST", message);
        case 429:
            return new RuntimeError(
                "AIRTABLE_RATE_LIMITED",
                "Airtable rate limited the token (more than 5 requests per second and base)."
            );
        default:
            if (status >= 500) return new RuntimeError("AIRTABLE_SERVER_ERROR", message);
            return new RuntimeError(`AIRTABLE_API_ERROR_${status}`, message);
    }
}
