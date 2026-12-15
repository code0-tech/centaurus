import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { createAction, diskVfs } from "../action-cli/generate.mjs";

test("CI --no-install requires a successful local export and checks the exported contract", (t) => {
    const root = mkdtempSync(join(process.cwd(), ".lint-test-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const action = join(root, "actions", "acme-action");
    const bin = join(action, "node_modules", ".bin");
    writeFileSync(join(root, ".gitlab-ci.yml"), ".node-actions:\n  - example-action\n");
    const vfs = diskVfs(root);
    createAction(vfs, { vendor: "acme" });
    for (const { path, content } of vfs.changes()) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
    }
    mkdirSync(bin, { recursive: true });
    mkdirSync(join(root, "scripts", "lint"), { recursive: true });
    cpSync(join(import.meta.dirname, "../lint-actions.mjs"), join(root, "scripts", "lint-actions.mjs"));
    cpSync(join(import.meta.dirname, "rules.mjs"), join(root, "scripts", "lint", "rules.mjs"));
    function run(status, ...args) {
        const result = spawnSync(process.execPath, ["scripts/lint-actions.mjs", "--json", ...args], {
            cwd: root, encoding: "utf8", env: { ...process.env, CI: "true", TMP: root, TEMP: root, TMPDIR: root },
        });
        assert.equal(result.status, status, result.stderr + result.stdout);
        return JSON.parse(result.stdout)[0].findings.map((f) => f.rule);
    }
    assert.ok(run(1, "--no-install").includes("PKG-06"));
    assert.ok(run(1).includes("PKG-06")); // No lockfile. Never fall back to npm install.

    // A fake CLI copies the fixture to the path following -o.
    if (process.platform === "win32") {
        writeFileSync(join(bin, "hercules.cmd"), '@copy /Y fixture.json "%~4" >nul\r\n');
    } else {
        writeFileSync(join(bin, "hercules"), '#!/bin/sh\ncp fixture.json "$4"\n', { mode: 0o755 });
    }
    const fixture = join(action, "fixture.json");
    writeFileSync(join(action, "package-lock.json"), "{}");
    const contract = {
        runtimeFunctionDefinitions: [], runtimeFlowTypes: [], definitionDataTypes: [], documentation: "Acme integration.",
    };
    writeFileSync(fixture, JSON.stringify(contract));
    assert.deepEqual(run(0, "--no-install"), []);

    writeFileSync(join(action, "src/index.ts"), "action.registerRuntimeFunction(BadPrefix);");
    for (const invalid of ["invalid", "{}", "null", '{"runtimeFunctionDefinitions":[]}']) {
        writeFileSync(fixture, invalid);
        assert.ok(run(0, "--no-install", "--report").includes("PKG-06"));
    }
    writeFileSync(fixture, JSON.stringify({
        ...contract, runtimeFunctionDefinitions: [{ runtimeName: "badPrefix", signature: "(): void" }],
    }));
    const findings = run(1, "--no-install");
    assert.ok(findings.includes("NAME-01"));
    assert.ok(!findings.includes("PKG-06"));
});
