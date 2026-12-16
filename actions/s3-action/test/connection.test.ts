import { inspect } from "node:util";
import { Action, CodeZeroEvent } from "@code0-tech/hercules";
import { constructValue } from "@code0-tech/tucana/helpers";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
});

it("uses the documented identity and reconnects once per ended stream", async () => {
    vi.useFakeTimers();
    vi.stubEnv("HERCULES_ACTION_ID", "review-s3");
    vi.stubEnv("HERCULES_AUTH_TOKEN", "test-token");
    vi.stubEnv("HERCULES_EXPORT", undefined);
    const connect = vi.spyOn(Action.prototype, "connect")
        .mockResolvedValueOnce()
        .mockRejectedValueOnce(new Error("offline"))
        .mockImplementation(() => new Promise(() => {}));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const dump = vi.spyOn(console, "dir").mockImplementation(() => {});
    const { action } = await import("../src/index.js");
    expect(action.identifier).toBe("review-s3");
    const moduleConfigurations = [{
        projectId: 1n,
        moduleConfigurations: [{ identifier: "secret_access_key", value: constructValue("test-secret") }],
    }];
    action.configs.update(moduleConfigurations);
    action.emit(CodeZeroEvent.moduleUpdated, { moduleIdentifier: action.identifier, moduleConfigurations });
    const output = inspect([dump.mock.calls, log.mock.calls, error.mock.calls], { depth: null });
    expect(output).not.toContain("test-secret");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(connect.mock.calls).toEqual([["test-token"], ["test-token"], ["test-token"]]);
    action.emit(CodeZeroEvent.error, new Error("unrelated execution"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(connect).toHaveBeenCalledTimes(3);
});

it("never opens a stream or schedules a retry during module export", async () => {
    vi.stubEnv("HERCULES_EXPORT", "1");
    const connect = vi.spyOn(Action.prototype, "connect").mockResolvedValue();
    await import("../src/index.js");
    expect(connect).not.toHaveBeenCalled();
});
