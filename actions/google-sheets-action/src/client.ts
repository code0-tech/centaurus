import { ConfigManager, ProjectConfiguration, RuntimeError } from "@code0-tech/hercules";
import axios, { AxiosInstance } from "axios";
import { JWT } from "google-auth-library";
import { z } from "zod";

export const DEFAULT_SCOPES = "https://www.googleapis.com/auth/spreadsheets";

const serviceAccount = z.object({
    client_email: z.string().trim().min(1),
    private_key: z.string().trim().min(1),
});

// Aquila can replay unchanged project configurations after every call.
// Keep one client per project only while both credential settings match.
interface Entry {
    json: string;
    scopes: string;
    client: JWT;
}

const clients = new Map<bigint, Entry>();

function scopeSetting(config: ProjectConfiguration): string {
    const value = config.findConfig("scopes");
    return typeof value === "string" ? value : "";
}

export function pruneClients(configs: ConfigManager) {
    for (const [id, entry] of clients) {
        const config = configs.get(id);
        if (!config || config.findConfig("service_account_json") !== entry.json || scopeSetting(config) !== entry.scopes) {
            clients.delete(id);
        }
    }
}

function clientFor(config: ProjectConfiguration): JWT {
    const id = BigInt(config.projectId);
    const raw = config.findConfig("service_account_json");
    const setting = scopeSetting(config);
    const cached = clients.get(id);
    if (cached && raw === cached.json && setting === cached.scopes) return cached.client;
    clients.delete(id);
    if (typeof raw !== "string" || !raw.trim()) {
        throw new RuntimeError("MISSING_GOOGLE_CREDENTIALS", "Configure service_account_json for this project.");
    }
    let account;
    try {
        account = serviceAccount.parse(JSON.parse(raw));
    } catch {
        throw new RuntimeError(
            "INVALID_GOOGLE_CREDENTIALS",
            "The service_account_json must be JSON containing client_email and private_key."
        );
    }

    const scopes = setting.split(/[\s,]+/).filter(Boolean);
    const client = new JWT({
        email: account.client_email,
        key: account.private_key,
        scopes: scopes.length ? scopes : [DEFAULT_SCOPES],
    });
    clients.set(id, { json: raw, scopes: setting, client });
    return client;
}

export async function getSheetsHttpClient(config: ProjectConfiguration): Promise<AxiosInstance> {
    const client = clientFor(config);
    let accessToken;
    try {
        accessToken = (await client.getAccessToken()).token;
        if (!accessToken) throw new Error();
    } catch {
        const id = BigInt(config.projectId);
        if (clients.get(id)?.client === client) clients.delete(id);
        throw new RuntimeError("GOOGLE_AUTH_FAILED", "Could not obtain an access token. Check the service account and scopes.");
    }
    return axios.create({
        baseURL: "https://sheets.googleapis.com/v4/spreadsheets",
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 20_000,
        maxContentLength: 8 * 1024 * 1024,
    });
}

export function handleSheetsError(error: unknown, code: string, message: string): never {
    if (error instanceof RuntimeError) throw error;
    // Google errors may echo a cell value, the request body or a signed JWT.
    const status = axios.isAxiosError(error) && error.response?.status;
    throw new RuntimeError(code, status ? `${message} Google Sheets returned HTTP ${status}.` : message);
}
