import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const script = fileURLToPath(new URL("../examples/prepare-flow.mjs", import.meta.url));

it("fills both trigger and function credentials in a private copy without printing the key", () => {
    const dir = mkdtempSync(join(tmpdir(), "sheets-test-"));
    const run = (input: string) => spawnSync(process.execPath, [script, "demo-sheet"], {
        encoding: "utf8", input, env: { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir },
    });
    try {
        const input = JSON.stringify({ client_email: "test@example.invalid", private_key: "test-canary\nsecond line" });
        const result = run(input);
        expect(result.status).toBe(0);
        expect(result.stdout + result.stderr).not.toContain("test-canary");
        const path = result.stdout.trim();
        if (process.platform !== "win32") expect(statSync(path).mode & 0o077).toBe(0);
        const { flows } = JSON.parse(readFileSync(path, "utf8"));
        expect(flows).toHaveLength(2);
        for (const flow of flows) {
            expect(flow.settings[0]).toMatchObject({ flowSettingId: "serviceAccountKey", value: { stringValue: input } });
            expect(flow.settings[1].value.stringValue).toBe("demo-sheet");
            const args = flow.nodeFunctions[0].parameters;
            expect(args[0].runtimeParameterId).toBe("serviceAccountKey");
            expect(args[0].value.literalValue.value.stringValue).toBe(input);
            expect(args[1].value.literalValue.value.stringValue).toBe("demo-sheet");
        }
        const invalid = run("test-canary{");
        expect(invalid.status).not.toBe(0);
        expect(invalid.stdout + invalid.stderr).not.toContain("test-canary");
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
