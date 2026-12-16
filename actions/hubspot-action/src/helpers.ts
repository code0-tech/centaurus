import { RuntimeError } from "@code0-tech/hercules";
import { Client } from "@hubspot/api-client";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { HubSpotContact, HubSpotContactSchema } from "./data_types/hubspotContact.js";
import { HubSpotDeal, HubSpotDealSchema } from "./data_types/hubspotDeal.js";
import { HubSpotCompany, HubSpotCompanySchema } from "./data_types/hubspotCompany.js";
import { HubSpotNote, HubSpotNoteSchema } from "./data_types/hubspotNote.js";
import { HubSpotSearchResult, HubSpotSearchResultSchema } from "./data_types/hubspotSearchResult.js";
import { HubSpotAssociation, HubSpotAssociationSchema } from "./data_types/hubspotAssociation.js";
import { HubSpotSearchFilter, HubSpotSearchFilterSchema } from "./data_types/hubspotSearchFilter.js";

/**
 * Extra properties as passed by a flow: normally an `OBJECT` of key/value
 * pairs (internal property name -> value), but a JSON object string is
 * accepted as well.
 */
export type PropertiesInput = Record<string, unknown> | string | null | undefined;

/**
 * Builds an authenticated HubSpot API client from the private-app access
 * token (Bearer) passed to the node. Every node brings its own token, so one
 * action instance can talk to any number of HubSpot accounts.
 */
export function getClient(accessToken: string): Client {
    const token = accessToken?.trim();
    if (!token) {
        throw new RuntimeError(
            "HUBSPOT_MISSING_ACCESS_TOKEN",
            "No HubSpot access token was given."
        );
    }
    return new Client({ accessToken: token });
}

/**
 * Normalises extra properties into a flat HubSpot property map. HubSpot CRM
 * properties are a dynamic bag of key/value pairs, so functions accept them as
 * an `OBJECT<{ [key: string]: string | number | boolean }>` or, for convenience, a JSON object
 * string (e.g. `{"firstname":"Ada"}`). Values are
 * coerced to strings, which is what the HubSpot API expects.
 */
export function parseProperties(
    input: PropertiesInput,
    field = "properties"
): Record<string, string> {
    if (input === null || input === undefined) return {};
    let parsed: unknown = input;
    if (typeof input === "string") {
        if (input.trim() === "") return {};
        try {
            parsed = JSON.parse(input);
        } catch {
            throw new RuntimeError(
                "HUBSPOT_INVALID_PROPERTIES",
                `The ${field} value must be a property map or a valid JSON object string.`
            );
        }
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new RuntimeError(
            "HUBSPOT_INVALID_PROPERTIES",
            `The ${field} value must be an object of property name/value pairs.`
        );
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (value === null || value === undefined) continue;
        if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
            throw new RuntimeError("HUBSPOT_INVALID_PROPERTIES", "Use only text, numbers or booleans as property values.");
        }
        out[key] = String(value);
    }
    return out;
}

/**
 * Normalises the SDK's `SimplePublicObject` (Date timestamps, optional fields)
 * into the plain shape expected by the zod object schemas.
 */
function toPlainObject(obj: {
    id: string;
    properties: { [key: string]: string | null } | Record<string, string>;
    createdAt?: Date;
    updatedAt?: Date;
    archived?: boolean;
}) {
    return {
        id: obj.id,
        properties: obj.properties,
        createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
        updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
        archived: obj.archived ?? null,
    };
}

/** SDK errors may include entire CRM records. Expose only trusted messages. */
export function handleHubSpotError(error: unknown, fallback: string, message = "The HubSpot operation failed."): never {
    if (error instanceof RuntimeError) throw error;
    const status = (error as { code?: unknown } | null)?.code;
    switch (status) {
        case 400:
            throw new RuntimeError("HUBSPOT_INVALID_INPUT", "HubSpot rejected the request. Check the property names and values.");
        case 401:
            throw new RuntimeError("HUBSPOT_UNAUTHORIZED", "Check the HubSpot access token.");
        case 403:
            throw new RuntimeError("HUBSPOT_FORBIDDEN", "The HubSpot app lacks permission for this operation.");
        case 404:
            throw new RuntimeError("HUBSPOT_NOT_FOUND", "The HubSpot record was not found.");
        case 409:
            throw new RuntimeError("HUBSPOT_CONFLICT", "The record conflicts with an existing HubSpot record.");
        case 429:
            throw new RuntimeError("HUBSPOT_RATE_LIMITED", "HubSpot rate limit reached. Retry later.");
        default:
            if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) {
                throw new RuntimeError(`HUBSPOT_API_ERROR_${status}`, `HubSpot returned HTTP ${status}.`);
            }
            throw new RuntimeError(fallback, message);
    }
}

export async function createContact(
    email: string,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotContact> {
    const client = getClient(accessToken);
    const props = { ...parseProperties(properties), email };
    try {
        const res = await client.crm.contacts.basicApi.create({ properties: props, associations: [] });
        return HubSpotContactSchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_CONTACT");
    }
}

export async function updateContact(
    contactId: string,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotContact> {
    const client = getClient(accessToken);
    const props = parseProperties(properties);
    try {
        const res = await client.crm.contacts.basicApi.update(contactId, { properties: props });
        return HubSpotContactSchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_UPDATING_HUBSPOT_CONTACT");
    }
}

export async function getContactByEmail(
    email: string,
    accessToken: string
): Promise<HubSpotContact> {
    const client = getClient(accessToken);
    try {
        // Search is eventually consistent. Read by the unique email property
        // so a preceding create or update does not depend on index refresh.
        const contact = await client.crm.contacts.basicApi.getById(
            email, ["email", "firstname", "lastname", "lifecyclestage"],
            undefined, undefined, false, "email"
        );
        return HubSpotContactSchema.parse(toPlainObject(contact));
    } catch (error) {
        if ((error as { code?: unknown } | null)?.code === 404) {
            throw new RuntimeError("HUBSPOT_CONTACT_NOT_FOUND", "No HubSpot contact matched the supplied email.");
        }
        handleHubSpotError(error, "ERROR_SEARCHING_HUBSPOT_CONTACT");
    }
}

export async function createDeal(
    name: string,
    pipeline: string,
    stage: string,
    amount: string | undefined,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotDeal> {
    const client = getClient(accessToken);
    const props: Record<string, string> = {
        ...parseProperties(properties),
        dealname: name,
        pipeline,
        dealstage: stage,
        ...(amount ? { amount } : {}),
    };
    try {
        const res = await client.crm.deals.basicApi.create({ properties: props, associations: [] });
        return HubSpotDealSchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_DEAL");
    }
}

export async function updateDeal(
    dealId: string,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotDeal> {
    const client = getClient(accessToken);
    const props = parseProperties(properties);
    try {
        const res = await client.crm.deals.basicApi.update(dealId, { properties: props });
        return HubSpotDealSchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_UPDATING_HUBSPOT_DEAL");
    }
}

export async function createCompany(
    name: string,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotCompany> {
    const client = getClient(accessToken);
    const props = { ...parseProperties(properties), name };
    try {
        const res = await client.crm.companies.basicApi.create({ properties: props, associations: [] });
        return HubSpotCompanySchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_COMPANY");
    }
}

/**
 * Creates a note and attaches it to a CRM object (contact, deal, company, ...)
 * via the default note association for that object type.
 */
export async function addNote(
    objectType: string,
    objectId: string,
    body: string,
    properties: PropertiesInput,
    accessToken: string
): Promise<HubSpotNote> {
    const client = getClient(accessToken);
    const props: Record<string, string> = {
        hs_timestamp: new Date().toISOString(),
        ...parseProperties(properties),
        hs_note_body: body,
    };
    let note: HubSpotNote;
    try {
        const res = await client.crm.objects.notes.basicApi.create({ properties: props, associations: [] });
        note = HubSpotNoteSchema.parse(toPlainObject(res));
    } catch (error) {
        handleHubSpotError(error, "ERROR_CREATING_HUBSPOT_NOTE");
    }
    try {
        await client.crm.associations.v4.basicApi.createDefault("notes", note.id, objectType, objectId);
    } catch {
        throw new RuntimeError(
            "ERROR_ASSOCIATING_HUBSPOT_NOTE",
            `Note ${note.id} was created but could not be attached. Check the target record and association permissions.`
        );
    }
    return note;
}

export async function associate(
    fromObjectType: string,
    fromId: string,
    toObjectType: string,
    toId: string,
    associationType: HubSpotAssociation | null | undefined,
    accessToken: string
): Promise<boolean> {
    const client = getClient(accessToken);
    let spec: HubSpotAssociation | undefined;
    if (associationType) {
        const parsed = HubSpotAssociationSchema.safeParse(associationType);
        if (!parsed.success) {
            throw new RuntimeError(
                "HUBSPOT_INVALID_ASSOCIATION_TYPE",
                "The association type needs an associationCategory and a numeric associationTypeId."
            );
        }
        spec = parsed.data;
    }
    try {
        if (spec) {
            // Explicit association type / label (v4 associations API).
            await client.crm.associations.v4.basicApi.create(
                fromObjectType,
                fromId,
                toObjectType,
                toId,
                [spec] as any
            );
        } else {
            // Default association between the two object types, which avoids
            // hard-coding association type ids.
            await client.crm.associations.v4.basicApi.createDefault(
                fromObjectType,
                fromId,
                toObjectType,
                toId
            );
        }
        return true;
    } catch (error) {
        handleHubSpotError(error, "ERROR_ASSOCIATING_HUBSPOT_OBJECTS");
    }
}

/**
 * Searches a CRM object type via the CRM search API. All filters are combined
 * with AND (one filter group); `query` optionally adds a full-text search.
 */
export async function searchObjects(
    objectType: string,
    filters: HubSpotSearchFilter[] | null | undefined,
    query: string | undefined,
    properties: string[] | undefined,
    limit: number | undefined,
    accessToken: string
): Promise<HubSpotSearchResult> {
    // All filters use AND, so splitting them across groups would change the search.
    if (filters && filters.length > 6) {
        throw new RuntimeError("HUBSPOT_INVALID_SEARCH_FILTER", "Use at most six filters in one HubSpot search group.");
    }
    const parsedFilters: HubSpotSearchFilter[] = [];
    for (const filter of filters ?? []) {
        const parsed = HubSpotSearchFilterSchema.safeParse(filter);
        if (!parsed.success) {
            throw new RuntimeError(
                "HUBSPOT_INVALID_SEARCH_FILTER",
                "Check the filter property, operator and required comparison values."
            );
        }
        parsedFilters.push(parsed.data);
    }
    if (parsedFilters.length === 0 && !query?.trim()) {
        throw new RuntimeError("HUBSPOT_INVALID_SEARCH_FILTER", "Provide at least one filter or a query.");
    }
    const searchRequest: any = {
        filterGroups: parsedFilters.length ? [{ filters: parsedFilters }] : [],
        // The CRM search API returns at most 200 results per page.
        limit: Math.min(Math.max(Math.trunc(limit ?? 25), 1), 200),
    };
    if (query?.trim()) searchRequest.query = query;
    if (properties && properties.length) searchRequest.properties = properties;

    const client = getClient(accessToken);
    try {
        const res = await client.crm.objects.searchApi.doSearch(objectType, searchRequest);
        return HubSpotSearchResultSchema.parse({
            total: res.total,
            results: res.results.map(toPlainObject),
        });
    } catch (error) {
        handleHubSpotError(error, "ERROR_SEARCHING_HUBSPOT_OBJECTS");
    }
}

/** Max age of a v3 signed request before it is rejected (HubSpot uses 5 minutes). */
const MAX_SIGNATURE_AGE_MS = 5 * 60 * 1000;

function safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function headerValue(headers: Record<string, unknown> | null | undefined, name: string): string | undefined {
    if (!headers) return undefined;
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
    const value = key === undefined ? undefined : headers[key];
    if (Array.isArray(value)) return value[0] === undefined ? undefined : String(value[0]);
    return value === undefined || value === null ? undefined : String(value);
}

/** HubSpot decodes these URL-encoded characters before signing a v3 request. */
const V3_DECODED: Record<string, string> = {
    "%3A": ":", "%2F": "/", "%3F": "?", "%40": "@", "%21": "!", "%24": "$",
    "%27": "'", "%28": "(", "%29": ")", "%2A": "*", "%2C": ",", "%3B": ";",
};

function decodeV3Uri(uri: string): string {
    return uri.replace(/%(3A|2F|3F|40|21|24|27|28|29|2A|2C|3B)/gi, (m) => V3_DECODED[m.toUpperCase()]);
}

/**
 * Verifies the signature HubSpot puts on webhook requests, using the app's
 * client secret. Supports v3 (`X-HubSpot-Signature-v3`, preferred) as well as
 * v1/v2 (`X-HubSpot-Signature` + `X-HubSpot-Signature-Version`).
 *
 * Pass the original request body preserved by the REST adapter. The parsed
 * payload may have different key order, whitespace or escape sequences.
 * v2 and v3 also sign the request URL, so `requestUrl` must be the exact public
 * URL HubSpot called (including the query string).
 * See https://developers.hubspot.com/docs/api/webhooks/validating-requests
 */
export function verifyWebhookSignature(
    clientSecret: string,
    headers: Record<string, unknown> | null | undefined,
    body: string,
    method: string | undefined,
    requestUrl: string | undefined,
    now: number = Date.now()
): boolean {
    const httpMethod = (method || "POST").toUpperCase();

    const v3 = headerValue(headers, "x-hubspot-signature-v3");
    if (v3 !== undefined) {
        if (!v3) return false;
        const timestamp = headerValue(headers, "x-hubspot-request-timestamp");
        if (!timestamp || !requestUrl) {
            throw new RuntimeError(
                "HUBSPOT_INVALID_SIGNATURE_INPUT",
                "v3 signatures need the X-HubSpot-Request-Timestamp header and the request URL."
            );
        }
        if (!(Math.abs(now - Number(timestamp)) <= MAX_SIGNATURE_AGE_MS)) return false;
        const expected = createHmac("sha256", clientSecret)
            .update(httpMethod + decodeV3Uri(requestUrl) + body + timestamp, "utf8")
            .digest("base64");
        return safeEqual(expected, v3);
    }

    const signature = headerValue(headers, "x-hubspot-signature");
    if (!signature) return false;
    const version = (headerValue(headers, "x-hubspot-signature-version") ?? "v1").toLowerCase();
    let source: string;
    if (version === "v1") {
        source = clientSecret + body;
    } else if (version === "v2") {
        if (!requestUrl) {
            throw new RuntimeError("HUBSPOT_INVALID_SIGNATURE_INPUT", "v2 signatures need the request URL.");
        }
        source = clientSecret + httpMethod + requestUrl + body;
    } else {
        return false;
    }
    const expected = createHash("sha256").update(source, "utf8").digest("hex");
    return safeEqual(expected, signature.toLowerCase());
}
