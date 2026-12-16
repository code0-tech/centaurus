#!/usr/bin/env node
/**
 * Scaffolds actions and their nodes.
 *
 *   npm run create -- <vendor> [options]
 *   npm run add -- function <verbNoun> [--action <vendor>] [--group <group>] [--returns <DATA_TYPE|void>]
 *   npm run add -- event <nounPastTenseVerb> [--action <vendor>] [--payload <DATA_TYPE>]
 *   npm run add -- data-type <noun> [--action <vendor>]
 *
 * create options:
 *   --name <Display name>    default: the vendor, capitalised
 *   --sdk <npm package>      vendor SDK to install (default: none, use fetch)
 *   --icon <icon>            default: simple:<vendor>
 *   --credential <name>      name of the credential parameter of every function / setting of every event (default: apiToken)
 *   --description <text>     default: "<Name> integration." — edit it later in index.ts, manifest.json and README.md
 *   --no-events              no event bridge and no src/events/
 *   --yes                    don't ask, use the defaults for everything not given
 *
 * common options:
 *   --dry-run                show what would be written, write nothing
 *   --no-install             don't run npm install (create) and skip the lint run
 *
 * `add` works in the action given with --action, or the action folder you are in.
 * Generated code passes `npm run lint`; the TODO comments say what to fill in.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
    addDataType,
    addEvent,
    addFunction,
    createAction,
    diskVfs,
    withoutVendor,
} from "./action-cli/generate.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REFERENCE_ACTION = "discord-action";

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
    const positional = [];
    const options = Object.create(null);
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith("--no-")) {
            options[arg.slice(5)] = false;
        } else if (arg.startsWith("--")) {
            const [key, inline] = arg.slice(2).split(/=(.*)/s);
            const next = argv[i + 1];
            if (inline !== undefined) options[key] = inline;
            else if (next !== undefined && !next.startsWith("--") && !["yes", "dry-run"].includes(key)) options[key] = argv[++i];
            else options[key] = true;
        } else {
            positional.push(arg);
        }
    }
    return { positional, options };
}

function fail(message) {
    console.error(`\n✖ ${message}`);
    process.exit(1);
}

function run(command, args, cwd) {
    const shell = command === "npm" && process.platform === "win32";
    const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const result = shell
        ? spawnSync([command, ...args].map(quote).join(" "), { cwd, stdio: "inherit", shell: true })
        : spawnSync(command, args, { cwd, stdio: "inherit" });
    return result.status === 0;
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

async function ask(questions, options) {
    const interactive = process.stdin.isTTY && !options.yes;
    const answers = {};
    const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
    try {
        for (const q of questions) {
            if (options[q.key] !== undefined) {
                answers[q.key] = options[q.key];
                continue;
            }
            const fallback = q.default(answers);
            if (!rl) {
                answers[q.key] = fallback;
                continue;
            }
            if (q.type === "boolean") {
                const reply = (await rl.question(`◆ ${q.label} (${fallback ? "Y/n" : "y/N"}) › `)).trim().toLowerCase();
                answers[q.key] = reply ? reply.startsWith("y") : fallback;
            } else {
                const hint = fallback ? ` (${fallback})` : "";
                const reply = (await rl.question(`◆ ${q.label}${hint} › `)).trim();
                answers[q.key] = reply || fallback;
            }
        }
    } finally {
        rl?.close();
    }
    return answers;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function apply(vfs, dryRun) {
    const changes = vfs.changes().sort((a, b) => a.path.localeCompare(b.path));
    console.log(dryRun ? "\nWould write:" : "\nWrote:");
    for (const change of changes) {
        console.log(`  ${change.created ? "+" : "~"} ${change.path}`);
        if (dryRun) continue;
        const full = join(rootDir, change.path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, change.content, { flag: change.created ? "wx" : "w" });
    }
}

function lint(actionName) {
    console.log(`\n> npm run lint -- ${actionName}`);
    return run("node", ["scripts/lint-actions.mjs", actionName], rootDir);
}

const newVfs = () => diskVfs(rootDir);

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function create(positional, options) {
    const answers = await ask(
        [
            { key: "vendor", label: "Vendor (folder name, lowercase)", default: () => positional[0] ?? "" },
            { key: "name", label: "Display name", default: (a) => (a.vendor ? a.vendor.charAt(0).toUpperCase() + a.vendor.slice(1) : "") },
            { key: "sdk", label: "npm SDK (empty = fetch)", default: () => "" },
            { key: "icon", label: "Icon", default: (a) => `simple:${a.vendor}` },
            { key: "credential", label: "Credential parameter name", default: () => "apiToken" },
            { key: "events", label: "Has events?", type: "boolean", default: () => true },
        ],
        { ...options, vendor: positional[0] ?? options.vendor }
    );
    if (!answers.vendor) fail("Usage: npm run create -- <vendor> [options]");

    const vfs = newVfs();
    let names;
    try {
        names = createAction(vfs, {
            vendor: answers.vendor,
            displayName: answers.name,
            sdk: answers.sdk || undefined,
            icon: answers.icon,
            credential: answers.credential,
            description: options.description,
            events: answers.events !== false,
            referencePackage: JSON.parse(vfs.read(`actions/${REFERENCE_ACTION}/package.json`) ?? "{}"),
        });
    } catch (error) {
        fail(error.message);
    }

    apply(vfs, options["dry-run"]);
    if (options["dry-run"]) return;

    const actionDir = join(rootDir, names.dir);
    if (options.install !== false) {
        console.log(`\n> npm install${answers.sdk ? ` ${answers.sdk}` : ""}`);
        const ok = run("npm", ["install", ...(answers.sdk ? [answers.sdk] : [])], actionDir);
        if (!ok) fail(`npm install failed in ${names.dir}.`);
        if (!lint(names.action)) fail("Action created, but lint failed.");
    }

    console.log(`
✔ Created ${names.dir}

Next:
  1. Fill in the TODOs in src/client.ts (vendor client) and src/helpers.ts (error mapping).
  2. Describe the action in one sentence — identical in src/index.ts, manifest.json and README.md (PKG-04).
  3. Add nodes:
       npm run add -- data-type message --action ${names.vendor}
       npm run add -- function sendMessage --action ${names.vendor}${answers.events !== false ? `\n       npm run add -- event messageCreated --action ${names.vendor}` : ""}
  4. Run the checks (.skills/test-action) and review (.skills/review-action).`);
}

function currentAction(options) {
    if (typeof options.action === "string") return options.action.replace(/-action$/, "");
    const rel = relative(join(rootDir, "actions"), process.env.INIT_CWD ?? process.cwd());
    const first = rel.split(sep)[0];
    if (rel && !rel.startsWith("..") && first.endsWith("-action")) return first.replace(/-action$/, "");
    fail("Which action? Pass --action <vendor> or run the command inside actions/<vendor>-action.");
}

function add(positional, options) {
    const [kind, name] = positional;
    const usage = "Usage: npm run add -- <function|event|data-type> <name> [--action <vendor>]";
    if (!kind || !name) fail(usage);

    const vendor = currentAction(options);
    const vfs = newVfs();
    let result;
    try {
        if (kind === "function") {
            result = addFunction(vfs, vendor, name, {
                group: typeof options.group === "string" ? options.group : undefined,
                returns: typeof options.returns === "string" ? options.returns : undefined,
            });
        } else if (kind === "event") {
            result = addEvent(vfs, vendor, name, { payload: typeof options.payload === "string" ? options.payload : undefined });
        } else if (kind === "data-type") {
            result = addDataType(vfs, vendor, withoutVendor(vendor, name));
        } else {
            fail(usage);
        }
    } catch (error) {
        fail(error.message);
    }

    apply(vfs, options["dry-run"]);
    if (options["dry-run"]) return;
    if (result.dataTypes?.length) console.log(`\nAlso created data type ${result.dataTypes.join(", ")}.`);
    if (options.install !== false && !lint(`${vendor}-action`)) fail("Node added, but lint failed.");
    console.log(`\n✔ Added ${result.id}. Fill in the TODO comments in ${result.file}.`);
}

const [command, ...rest] = process.argv.slice(2);
const { positional, options } = parseArgs(rest);
const allowed = command === "create"
    ? ["vendor", "name", "sdk", "icon", "credential", "description", "yes", "events"]
    : ["action", ...(positional[0] === "function" ? ["group", "returns"] : positional[0] === "event" ? ["payload"] : [])];
for (const [key, value] of Object.entries(options)) {
    if (![...allowed, "dry-run", "install"].includes(key)) fail(`Unknown option --${key}.`);
    if (["install", "events"].includes(key) ? value !== false :
        ["dry-run", "yes"].includes(key) ? value !== true : typeof value !== "string" || !value.trim()) {
        fail(`Invalid or missing value for --${key}.`);
    }
}
if (positional.length > (command === "create" ? 1 : 2)) fail("Unexpected extra arguments.");
if (command === "create") await create(positional, options);
else if (command === "add") add(positional, options);
else fail("Usage: node scripts/action-cli.mjs <create|add> …  (npm run create / npm run add)");
