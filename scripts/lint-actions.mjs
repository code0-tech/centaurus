#!/usr/bin/env node
/**
 * Lints TypeScript actions against docs/action-guidelines.md.
 *
 * Usage: node scripts/lint-actions.mjs [<action>…] [--json] [--report] [--no-install]
 *
 *   <action>      folder names under actions/ (default: every action with a package.json)
 *   --json        print findings as JSON instead of text
 *   --report      always exit 0 (for surveys of the whole repository)
 *   --no-install  use installed dependencies even in CI; fail if unavailable
 *
 * The contract checks run on the output of `hercules export`, so each action's
 * dependencies are installed first if node_modules is missing (or always in
 * CI unless --no-install) — with `npm ci` only, so a lint run never
 * changes package-lock.json.
 *
 * Exceptions live in the action's package.json, always with a reason:
 *   "lint": { "ignore": { "CRED-01": "why", "TEXT-02": { "reason": "why", "targets": ["someIdentifier"] } } }
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
    REQUIRED_FILES,
    applyIgnores,
    lintModule,
    lintRepository,
    lintSources,
    lintUniqueness,
    stripLiterals,
} from "./lint/rules.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const actionsDir = join(rootDir, "actions");
const REFERENCE_ACTION = "discord-action";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const selected = args.filter((a) => !a.startsWith("--"));
const asJson = flags.has("--json");
const reportOnly = flags.has("--report");
const noInstall = flags.has("--no-install");
for (const flag of flags) {
    if (!["--no-install", "--json", "--report"].includes(flag)) {
        console.error(`Unknown lint flag ${flag}`);
        process.exit(2);
    }
}

const toPosix = (p) => p.split(sep).join("/");
const repoPath = (abs) => toPosix(relative(rootDir, abs));
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined);
const readText = (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
const log = (...a) => {
    if (!asJson) console.error(...a);
};

function walk(dir, filter = () => true) {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === "node_modules" || entry.name === "dist") continue;
            out.push(...walk(full, filter));
        } else if (filter(full)) {
            out.push(full);
        }
    }
    return out;
}

function run(command, commandArgs, cwd) {
    if (process.platform !== "win32") return spawnSync(command, commandArgs, { cwd, encoding: "utf8" });
    // npm and node_modules/.bin entries are .cmd files on Windows and need a shell.
    const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    return spawnSync([command, ...commandArgs].map(quote).join(" "), { cwd, encoding: "utf8", shell: true });
}

/** Action folders under actions/ that are TypeScript actions (have a package.json). */
const allActions = readdirSync(actionsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(actionsDir, e.name, "package.json")))
    .map((e) => e.name)
    .sort();

const actions = selected.length ? selected : allActions;
for (const name of actions) {
    if (!allActions.includes(name)) {
        console.error(`Unknown TypeScript action "${name}". Known: ${allActions.join(", ")}`);
        process.exit(2);
    }
}

/** `.node-actions` list from .gitlab-ci.yml. */
function readCiNodeActions() {
    const text = readText(join(rootDir, ".gitlab-ci.yml")) ?? "";
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex((l) => /^\.node-actions:\s*$/.test(l));
    const list = [];
    for (let i = start + 1; start !== -1 && i < lines.length; i++) {
        const match = lines[i].match(/^\s+-\s+([\w-]+)\s*$/);
        if (!match) break;
        list.push(match[1]);
    }
    return list;
}

/** Every `@Identifier("…")` in the sources of every TypeScript action. */
function readIdentifiers() {
    const out = [];
    for (const actionName of allActions) {
        for (const file of walk(join(actionsDir, actionName, "src"), (f) => f.endsWith(".ts"))) {
            const source = readFileSync(file, "utf8");
            const code = stripLiterals(source);
            for (const match of source.matchAll(/@Identifier\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
                if (!code.startsWith("@Identifier", match.index)) continue;
                out.push({
                    id: match[1],
                    actionName,
                    file: repoPath(file),
                    line: source.slice(0, match.index).split("\n").length,
                });
            }
        }
    }
    return out;
}

function herculesBin(actionDir) {
    return join(actionDir, "node_modules", ".bin", process.platform === "win32" ? "hercules.cmd" : "hercules");
}

function installError(actionDir) {
    if (existsSync(herculesBin(actionDir)) && (noInstall || !process.env.CI)) return;
    if (noInstall) return "Missing local Hercules CLI. Install dependencies before using --no-install.";
    if (!existsSync(join(actionDir, "package-lock.json"))) return "npm ci requires package-lock.json.";
    log("  installing dependencies…");
    if (run("npm", ["ci"], actionDir).status !== 0) return "npm ci failed. Check dependencies and the lockfile.";
}

function exportModule(actionDir, indexSource) {
    const tmp = mkdtempSync(join(tmpdir(), "centaurus-lint-"));
    const out = join(tmp, "module.json");
    try {
        const result = run(herculesBin(actionDir), ["export", "src/index.ts", "-o", out], actionDir);
        if (result.status !== 0 || !existsSync(out)) return { error: "hercules export failed. Check src/index.ts and dependencies." };
        const module = JSON.parse(readFileSync(out, "utf8"));
        module.runtimeFunctionDefinitions ??= module.functionDefinitions;
        module.runtimeFlowTypes ??= module.flowTypes;
        const groups = [module.runtimeFunctionDefinitions, module.runtimeFlowTypes, module.definitionDataTypes];
        if (!groups.some(Array.isArray) || groups.some((group) => group !== undefined && !Array.isArray(group))) {
            return { error: "Unrecognized Hercules export format." };
        }
        // A missing or empty group cannot represent an explicit registration.
        const registrations = [/\bregisterRuntimeFunction\s*\(/, /\bregister(?:Runtime)?EventClass\s*\(/, /\bregisterDataTypeClass\s*\(/];
        if (registrations.some((pattern, i) => pattern.test(indexSource) && !groups[i]?.length)) {
            return { error: "Hercules export is missing registered functions, events or data types." };
        }
        if (module.documentation != null && typeof module.documentation !== "string") {
            return { error: "Invalid Hercules module documentation." };
        }
        return { module };
    } catch {
        return { error: "Cannot read Hercules export as module JSON." };
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

function trackedFiles(actionDir) {
    const result = run("git", ["ls-files"], actionDir);
    return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : [];
}

function lintAction(actionName, shared) {
    const actionDir = join(actionsDir, actionName);
    const dir = `actions/${actionName}`;
    const pkg = readJson(join(actionDir, "package.json"));
    const findings = [];

    const sourceFiles = walk(join(actionDir, "src"), (f) => f.endsWith(".ts")).map((file) => ({
        path: repoPath(file),
        source: readFileSync(file, "utf8"),
        isFunction: toPosix(relative(join(actionDir, "src"), file)).startsWith("functions/"),
    }));
    const configModel = sourceFiles.some((f) => /\bfindConfig\s*\(|\bmatchedConfig\b/.test(stripLiterals(f.source)));
    const ownIdentifiers = new Map(
        shared.identifiers.filter((e) => e.actionName === actionName).map((e) => [e.id, { file: e.file, line: e.line }])
    );

    // Stage 1: contract
    const installFailure = installError(actionDir);
    const indexFile = `${dir}/src/index.ts`;
    const indexSource = stripLiterals(sourceFiles.find((file) => file.path === indexFile)?.source ?? "");
    const exported = installFailure ? { error: installFailure } : exportModule(actionDir, indexSource);
    let module;
    if (exported.error) {
        findings.push({ rule: "PKG-06", severity: "error", file: indexFile, target: "export", message: exported.error });
    } else {
        try {
            findings.push(...lintModule(exported.module, {
                actionName, indexFile, locate: (id) => ownIdentifiers.get(id), configModel,
            }));
            module = exported.module;
        } catch {
            findings.push({ rule: "PKG-06", severity: "error", file: indexFile, target: "export", message: "Invalid Hercules contract metadata." });
        }
    }
    findings.push(...lintUniqueness(shared.identifiers, actionName));

    // Stage 2: repository
    const files = new Set(REQUIRED_FILES.filter((f) => existsSync(join(actionDir, f))));
    for (const f of walk(join(actionDir, "test"))) files.add(toPosix(relative(actionDir, f)));
    findings.push(
        ...lintRepository({
            actionName,
            dir,
            files,
            tracked: trackedFiles(actionDir),
            pkg,
            referencePkg: actionName === REFERENCE_ACTION ? undefined : shared.referencePkg,
            viteConfig: readText(join(actionDir, "vite.config.ts")),
            manifest: readJson(join(actionDir, "manifest.json")),
            readme: readText(join(actionDir, "README.md")),
            ciNodeActions: shared.ciNodeActions,
            // Without a module the description and node lists are unknown; skip those checks.
            description: module ? module.documentation : (readJson(join(actionDir, "manifest.json"))?.description ?? ""),
            functions: (module?.runtimeFunctionDefinitions ?? []).map((f) => f.runtimeName),
            events: (module?.runtimeFlowTypes ?? []).map((e) => e.identifier),
        })
    );

    // Stage 3: sources
    findings.push(...lintSources(sourceFiles, { actionName }));

    return applyIgnores(findings, pkg?.lint?.ignore, `${dir}/package.json`);
}

const shared = {
    identifiers: readIdentifiers(),
    ciNodeActions: readCiNodeActions(),
    referencePkg: readJson(join(actionsDir, REFERENCE_ACTION, "package.json")),
};

const results = [];
for (const actionName of actions) {
    log(`> lint ${actionName}`);
    results.push({ action: actionName, findings: lintAction(actionName, shared) });
}

const order = (a, b) => (a.file + (a.line ?? 0)).localeCompare(b.file + (b.line ?? 0), undefined, { numeric: true });
let errors = 0;
let warnings = 0;
for (const r of results) {
    r.findings.sort(order);
    errors += r.findings.filter((f) => f.severity === "error").length;
    warnings += r.findings.filter((f) => f.severity === "warning").length;
}

if (asJson) {
    console.log(JSON.stringify(results, null, 2));
} else {
    for (const r of results) {
        if (r.findings.length === 0) continue;
        console.log(`\n${r.action}`);
        for (const f of r.findings) {
            const loc = f.line ? `${f.file}:${f.line}` : f.file;
            console.log(`  ${f.severity === "error" ? "error  " : "warning"} ${f.rule.padEnd(8)} ${loc} — ${f.message}`);
        }
    }
    console.log(`\n--- lint summary ---`);
    for (const r of results) {
        const e = r.findings.filter((f) => f.severity === "error").length;
        const w = r.findings.length - e;
        console.log(`  ${r.action.padEnd(22)} ${String(e).padStart(4)} errors ${String(w).padStart(4)} warnings`);
    }
    console.log(`  ${"total".padEnd(22)} ${String(errors).padStart(4)} errors ${String(warnings).padStart(4)} warnings`);
    console.log(`Rules: docs/action-guidelines.md. Rust actions are not linted yet.`);
}

if (errors > 0 && !reportOnly) process.exit(1);
