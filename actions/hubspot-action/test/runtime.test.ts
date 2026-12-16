import "reflect-metadata";
import { readFileSync } from "node:fs";
import { Action } from "@code0-tech/hercules";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.resetModules();
});

describe("Aquila connection", () => {
    it("uses the documented environment and reconnects once after clean EOF and rejection", async () => {
        vi.useFakeTimers();
        vi.stubEnv("HERCULES_ACTION_ID", "hubspot-review");
        vi.stubEnv("HERCULES_SDK_VERSION", "1.9.42");
        vi.stubEnv("HERCULES_AQUILA_URL", "localhost:35444");
        vi.stubEnv("HERCULES_AUTH_TOKEN", "local-test");
        vi.stubEnv("HERCULES_EXPORT", "0");
        const connect = vi.spyOn(Action.prototype, "connect")
            .mockResolvedValueOnce()
            .mockRejectedValueOnce(new Error("offline"))
            .mockImplementation(() => new Promise(() => {}));
        const { action } = await import("../src/index.js");
        expect(action.identifier).toBe("hubspot-review");
        expect(action.version).toBe("1.9.42");
        expect(connect).toHaveBeenCalledWith("local-test", "localhost:35444");
        await vi.advanceTimersByTimeAsync(5000);
        expect(connect).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(5000);
        expect(connect).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(5000);
        expect(connect).toHaveBeenCalledTimes(3);
    });

    it("advertises the locked Hercules version by default", async () => {
        vi.stubEnv("HERCULES_EXPORT", "1");
        vi.stubEnv("HERCULES_SDK_VERSION", undefined);
        vi.stubEnv("VERSION", undefined);
        const { action } = await import("../src/index.js");
        const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
        expect(action.version).toBe(lock.packages["node_modules/@code0-tech/hercules"].version);
    });

    it("exports all webhook routes with sender verification and a concrete body schema", async () => {
        vi.stubEnv("HERCULES_EXPORT", "1");
        const connect = vi.spyOn(Action.prototype, "connect").mockResolvedValue();
        const { action } = await import("../src/index.js");
        expect(connect).not.toHaveBeenCalled();
        const events = action.events.values();
        expect(events).toHaveLength(6);
        for (const event of events) {
            const setting = (id: string) => event.settings?.find((s) => s.identifier === id);
            expect(event.runtimeIdentifier).toBe("REST");
            expect(setting("http_auth")).toMatchObject({ hidden: true, defaultValue: "HubSpot" });
            expect(setting("http_auth_value")?.optional).toBe(false);
            expect(setting("input_schema")?.defaultValue).toMatchObject({
                type: event.identifier === "HubSpotFormSubmittedWebhook" ? "object" : "array",
            });
        }
    });
});
