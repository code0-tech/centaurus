import { RuntimeError } from "@code0-tech/hercules";
import axios, { AxiosInstance } from "axios";
import { JWT } from "google-auth-library";
import { z } from "zod";

export const DEFAULT_SCOPES = "https://www.googleapis.com/auth/spreadsheets";

const serviceAccount = z.object({
    client_email: z.string().trim().min(1),
    private_key: z.string().trim().min(1),
});

// One function invocation or active watch owns each client. Only repeated
// polls of that watch reuse a Google access token.
export class SheetsClient {
    readonly #account: z.infer<typeof serviceAccount>;
    readonly #scopes: string[];
    #jwt?: JWT;

    constructor(serviceAccountKey: unknown, scopes?: string) {
        if (typeof serviceAccountKey !== "string" || !serviceAccountKey.trim()) {
            throw new RuntimeError("MISSING_GOOGLE_CREDENTIALS", "Pass the service-account key as serviceAccountKey.");
        }
        try {
            this.#account = serviceAccount.parse(JSON.parse(serviceAccountKey));
        } catch {
            throw new RuntimeError(
                "INVALID_GOOGLE_CREDENTIALS",
                "serviceAccountKey must be JSON containing client_email and private_key."
            );
        }
        const requested = (scopes ?? "").split(/[\s,]+/).filter(Boolean);
        this.#scopes = requested.length ? requested : [DEFAULT_SCOPES];
    }

    sameCredentials(other: SheetsClient): boolean {
        return this.#account.client_email === other.#account.client_email &&
            this.#account.private_key === other.#account.private_key &&
            this.#scopes.join(" ") === other.#scopes.join(" ");
    }

    async http(): Promise<AxiosInstance> {
        let accessToken;
        try {
            this.#jwt ??= new JWT({
                email: this.#account.client_email,
                key: this.#account.private_key,
                scopes: this.#scopes,
            });
            accessToken = (await this.#jwt.getAccessToken()).token;
            if (!accessToken) throw new Error();
        } catch {
            this.#jwt = undefined;
            throw new RuntimeError("GOOGLE_AUTH_FAILED", "Could not obtain an access token. Check the service account and scopes.");
        }
        return axios.create({
            baseURL: "https://sheets.googleapis.com/v4/spreadsheets",
            headers: { Authorization: `Bearer ${accessToken}` },
            timeout: 20_000,
            maxContentLength: 8 * 1024 * 1024,
        });
    }
}

export function handleSheetsError(error: unknown, code: string, message: string): never {
    if (error instanceof RuntimeError) throw error;
    // Google errors may echo a cell value, the request body or a signed JWT.
    const status = axios.isAxiosError(error) && error.response?.status;
    throw new RuntimeError(code, status ? `${message} Google Sheets returned HTTP ${status}.` : message);
}
