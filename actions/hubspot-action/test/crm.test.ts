import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createContact, getContactByEmail, createCompany, createDeal, addNote, searchObjects, parseProperties } from "../src/helpers.js";
import { HubSpotCreateSearchFilterFunction } from "../src/functions/utils/hubspotCreateSearchFilterFunction.js";
import { HubSpotCreateContactFunction } from "../src/functions/hubspotCreateContactFunction.js";

const { create, link, search, getById } = vi.hoisted(() => ({
    create: vi.fn(), link: vi.fn(), search: vi.fn(), getById: vi.fn(),
}));

vi.mock("@hubspot/api-client", () => ({
    Client: class {
        crm = {
            contacts: { basicApi: { create, getById }, searchApi: { doSearch: search } },
            companies: { basicApi: { create } },
            deals: { basicApi: { create } },
            objects: { notes: { basicApi: { create } }, searchApi: { doSearch: search } },
            associations: { v4: { basicApi: { createDefault: link } } },
        };
    },
}));

afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

describe("contact lookup", () => {
    it("rejects a contact without properties instead of returning a fabricated empty map", async () => {
        getById.mockResolvedValue({ id: "42" });
        await expect(getContactByEmail("lead@example.org", "local")).rejects.toMatchObject({
            code: "ERROR_SEARCHING_HUBSPOT_CONTACT",
        });
    });

    it("reads by email even while the search index is empty", async () => {
        const email = "new+lead@example.org";
        search.mockResolvedValue({ total: 0, results: [] });
        getById.mockResolvedValue({ id: "42", properties: { email } });
        await expect(getContactByEmail(email, "local")).resolves.toMatchObject({ id: "42" });
        expect(getById).toHaveBeenCalledWith(email, expect.any(Array), undefined, undefined, false, "email");
        expect(search).not.toHaveBeenCalled();
    });

    it("preserves the missing-contact error on a 404", async () => {
        getById.mockRejectedValue({ code: 404 });
        await expect(getContactByEmail("missing@example.org", "local")).rejects.toMatchObject({
            code: "HUBSPOT_CONTACT_NOT_FOUND",
        });
    });
});

describe("CRM search responses", () => {
    it.each([{ total: 3 }, { results: [] }, { total: 2, results: null }])(
        "rejects an incomplete page %j instead of reporting an empty search",
        async (page) => {
            search.mockResolvedValue(page);
            await expect(searchObjects("contacts", [], "lead", undefined, undefined, "local"))
                .rejects.toMatchObject({ code: "ERROR_SEARCHING_HUBSPOT_OBJECTS" });
        },
    );

    it("distinguishes a valid empty result from a failed response", async () => {
        search.mockResolvedValue({ total: 0, results: [] });
        await expect(searchObjects("contacts", [], "lead", undefined, undefined, "local"))
            .resolves.toEqual({ total: 0, results: [] });
    });

    it("rejects an empty search and more than six AND filters before making a request", async () => {
        const filter = { propertyName: "email", operator: "HAS_PROPERTY" } as const;
        const options = [undefined, undefined, "local"] as const;
        await expect(searchObjects("contacts", [], "   ", ...options))
            .rejects.toMatchObject({ code: "HUBSPOT_INVALID_SEARCH_FILTER" });
        await expect(searchObjects("contacts", Array(7).fill(filter), undefined, ...options))
            .rejects.toMatchObject({ code: "HUBSPOT_INVALID_SEARCH_FILTER" });
        expect(search).not.toHaveBeenCalled();
        search.mockResolvedValue({ total: 0, results: [] });
        await searchObjects("contacts", Array(6).fill(filter), undefined, ...options);
        expect(search).toHaveBeenCalledTimes(1);
    });
});

describe("HubSpot CRM writes", () => {
    it("keeps explicit fields when a mapped property bag contains the same keys", async () => {
        create.mockImplementation(async ({ properties }) => ({ id: "42", properties }));
        const contact = await createContact("new@example.org", { email: "old@example.org", rank: 0 }, "local");
        expect(contact.properties).toEqual({ email: "new@example.org", rank: "0" });
        const company = await createCompany("New", { name: "Old" }, "local");
        expect(company.properties.name).toBe("New");
        const deal = await createDeal("Sale", "default", "open", "0", {
            dealname: "Old", pipeline: "sales", dealstage: "lost", amount: "200",
        }, "local");
        expect(deal.properties).toEqual({ dealname: "Sale", pipeline: "default", dealstage: "open", amount: "0" });
        const note = await addNote("deals", deal.id, "Correct", { hs_note_body: "Wrong" }, "local");
        expect(note.properties.hs_note_body).toBe("Correct");
        expect(link).toHaveBeenCalledWith("notes", note.id, "deals", deal.id);
    });

    it("does not turn a nested property into the literal text [object Object]", () => {
        expect(() => parseProperties('{"name":{"first":"Ada"}}')).toThrow();
    });

    it("keeps SDK error bodies out of both flow errors and logs", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const detail = "private@example.org";
        create.mockRejectedValue({ code: 400, message: detail, body: { message: detail } });
        const fn = new HubSpotCreateContactFunction();
        const result = fn.run({} as Parameters<typeof fn.run>[0], "local", detail);
        await expect(result).rejects.toMatchObject({ code: "HUBSPOT_INVALID_INPUT" });
        await expect(result).rejects.not.toThrow(detail);
        expect(JSON.stringify(log.mock.calls)).not.toContain(detail);
    });

    it("reports a partial note write without losing its ID or disclosing the SDK body", async () => {
        create.mockResolvedValue({ id: "99", properties: {} });
        link.mockRejectedValue({ code: 403, body: { message: "private details" } });
        const result = addNote("contacts", "4", "Call back", {}, "local");
        await expect(result).rejects.toMatchObject({ code: "ERROR_ASSOCIATING_HUBSPOT_NOTE" });
        await expect(result).rejects.toThrow("99");
        await expect(result).rejects.not.toThrow("private details");
    });
});

describe("filter operands", () => {
    it("rejects incomplete filters before search, whether built or supplied directly", async () => {
        const builder = new HubSpotCreateSearchFilterFunction();
        await expect(builder.run(undefined, "email", "EQ")).rejects.toThrow();
        await expect(builder.run(undefined, "amount", "BETWEEN", "1")).rejects.toThrow();
        expect(await builder.run(undefined, "email", "HAS_PROPERTY")).toEqual({ propertyName: "email", operator: "HAS_PROPERTY" });
        await expect(searchObjects("contacts", [{ propertyName: "email", operator: "EQ" }],
            undefined, undefined, undefined, "local")).rejects.toMatchObject({ code: "HUBSPOT_INVALID_SEARCH_FILTER" });
        expect(search).not.toHaveBeenCalled();
    });
});
