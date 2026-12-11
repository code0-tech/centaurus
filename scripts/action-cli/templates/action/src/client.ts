import { RuntimeError } from "@code0-tech/hercules";

/**
 * Name of the credential: the first, required parameter of every function and
 * the first setting of every event (CRED-01). `npm run add` reads it from here.
 */
export const CREDENTIAL = "__credential__";

/**
 * The client the functions and the event bridge talk to __Vendor__ with.
 * TODO: replace with the vendor SDK client__SDK_HINT__.
 */
export interface __Vendor__Client {
    credential: string;
}

/** One client per credential, so one running action serves any number of accounts (CRED-04). */
const clients = new Map<string, Promise<__Vendor__Client>>();

/** Returns the cached client for a credential, creating it on first use. */
export async function get__Vendor__Client(credential: string): Promise<__Vendor__Client> {
    const trimmed = credential?.trim();
    if (!trimmed) {
        // CRED-05: fail clearly before any network call.
        throw new RuntimeError("__VENDOR___MISSING___CREDENTIAL_SNAKE__", "No __Vendor__ __credentialLabel__ was given.");
    }

    const existing = clients.get(trimmed);
    if (existing) return existing;

    const created = createClient(trimmed).catch((error: unknown) => {
        // A failed login is not cached, so the next call tries again.
        clients.delete(trimmed);
        throw error;
    });
    clients.set(trimmed, created);
    return created;
}

async function createClient(credential: string): Promise<__Vendor__Client> {
    // TODO: create (and, if the SDK allows, verify) the vendor client here.
    // Drop idle clients again if the SDK holds connections open.
    return { credential };
}
