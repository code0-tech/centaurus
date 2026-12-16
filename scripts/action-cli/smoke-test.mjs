#!/usr/bin/env node
/**
 * End-to-end check of the action templates: creates a throwaway action with
 * `npm run create`, adds a data type, a function, a list function and an
 * event with `npm run add`, and runs typecheck, tests, build and the linter on
 * it. Fails if the generated code doesn't pass every check.
 *
 * Runs in a private copy of the tooling and CI file inside the worktree.
 *
 * Usage: node scripts/action-cli/smoke-test.mjs [--keep]
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const rootDir = mkdtempSync(join(repo, ".action-smoke-"));
const VENDOR = "smoketest";
const actionDir = join(rootDir, "actions", `${VENDOR}-action`);
const ciFile = join(rootDir, ".gitlab-ci.yml");
const keep = process.argv.includes("--keep");

function run(command, args, cwd = rootDir) {
    console.log(`\n> ${command} ${args.join(" ")}`);
    const shell = process.platform === "win32";
    const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const result = shell
        ? spawnSync([command, ...args].map(quote).join(" "), { cwd, stdio: "inherit", shell: true })
        : spawnSync(command, args, { cwd, stdio: "inherit" });
    if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

let ok = false;
try {
    cpSync(join(repo, "scripts"), join(rootDir, "scripts"), { recursive: true });
    cpSync(join(repo, ".gitlab-ci.yml"), ciFile);
    const reference = "actions/discord-action/package.json";
    cpSync(join(repo, reference), join(rootDir, reference));
    if (keep) console.log(`Keeping ${rootDir}`);
    const cli = (...args) => run("node", ["scripts/action-cli.mjs", ...args]);
    cli("create", VENDOR, "--yes", "--no-install");
    cli("add", "data-type", "message", "--action", VENDOR, "--no-install");
    cli("add", "function", "sendMessage", "--action", VENDOR, "--group", "messaging", "--no-install");
    cli("add", "function", "getMessages", "--action", VENDOR, "--group", "messaging", "--no-install");
    cli("add", "function", "deleteChannel", "--action", VENDOR, "--returns", "void", "--no-install");
    cli("add", "event", "messageCreated", "--action", VENDOR, "--no-install");
    // Creates its data type on the fly.
    cli("add", "event", "memberJoined", "--action", VENDOR, "--no-install");

    run("npm", ["install"], actionDir);
    run("npm", ["run", "typecheck"], actionDir);
    run("npm", ["test"], actionDir);
    run("npm", ["run", "build"], actionDir);
    run("npm", ["exec", "--offline", "--", "hercules", "export", "src/index.ts", "-o", "module.json"], actionDir);
    const contract = JSON.parse(readFileSync(join(actionDir, "module.json"), "utf8"));
    const functions = contract.runtimeFunctionDefinitions ?? contract.functionDefinitions;
    const events = contract.runtimeFlowTypes ?? contract.flowTypes;
    assert.deepEqual(functions.map((f) => f.runtimeName).sort(), ["smoketestDeleteChannel", "smoketestGetMessages", "smoketestSendMessage"]);
    assert.deepEqual(events.map((e) => e.identifier).sort(), ["SmoketestMemberJoined", "SmoketestMessageCreated"]);
    assert.deepEqual(contract.definitionDataTypes.map((d) => d.identifier).sort(), ["SMOKETEST_MEMBER", "SMOKETEST_MESSAGE"]);
    run("node", ["scripts/lint-actions.mjs", `${VENDOR}-action`, "--no-install"]);
    ok = true;
} catch (error) {
    console.error(`\n✖ ${error.message}`);
} finally {
    if (!keep) {
        rmSync(rootDir, { recursive: true, force: true });
    }
}

console.log(ok ? "\n✔ Generated action passes typecheck, tests, build and lint." : "\n✖ Smoke test failed.");
process.exit(ok ? 0 : 1);
