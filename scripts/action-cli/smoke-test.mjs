#!/usr/bin/env node
/**
 * End-to-end check of the action templates: creates a throwaway action with
 * `npm run create`, adds a data type, a function, a list function and an
 * event with `npm run add`, and runs typecheck, tests, build and the linter on
 * it. Fails if the generated code doesn't pass every check.
 *
 * The action and the .gitlab-ci.yml change are removed again afterwards
 * (unless --keep is given).
 *
 * Usage: node scripts/action-cli/smoke-test.mjs [--keep]
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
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

if (existsSync(actionDir)) {
    console.error(`${actionDir} already exists - remove it first.`);
    process.exit(1);
}

const ciBefore = readFileSync(ciFile, "utf8");
let ok = false;
try {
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
    run("node", ["scripts/lint-actions.mjs", `${VENDOR}-action`, "--no-install"]);
    ok = true;
} catch (error) {
    console.error(`\n✖ ${error.message}`);
} finally {
    if (!keep) {
        rmSync(actionDir, { recursive: true, force: true });
        writeFileSync(ciFile, ciBefore);
    }
}

console.log(ok ? "\n✔ Generated action passes typecheck, tests, build and lint." : "\n✖ Smoke test failed.");
process.exit(ok ? 0 : 1);
