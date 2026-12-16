/**
 * Lint rules for actions, implementing the machine-checkable parts of
 * docs/action-guidelines.md. Every finding carries the rule id of the
 * guideline it checks.
 *
 * The functions here are pure: they get already-loaded data (the module
 * exported by `hercules export`, file contents, package.json, …) and return
 * findings. Loading lives in ../lint-actions.mjs, so the rules can be tested
 * with plain objects.
 *
 * Finding: { rule, severity: "error" | "warning", file, line?, target?, message }
 *   file   — repo-relative path the finding points to
 *   target — identifier or file the finding is about, used by ignores
 */

/** Severity per rule: MUST rules are errors, SHOULD rules warnings. */
export const RULES = {
    "NAME-01": "error",
    "NAME-02": "error",
    "NAME-05": "warning",
    "NAME-06": "error",
    "CRED-01": "warning",
    "CRED-03": "error",
    "FUNC-01": "error",
    "EVT-01": "error",
    "EVT-02": "error",
    "ERR-01": "error",
    "TEXT-01": "error",
    "TEXT-02": "error",
    "TEXT-03": "error",
    "TEXT-04": "warning",
    "SEC-01": "error",
    "PKG-01": "error",
    "PKG-02": "error",
    "PKG-03": "error",
    "PKG-04": "error",
    "PKG-05": "error",
    "PKG-06": "error",
    // Problems with the lint configuration itself.
    "LINT-01": "error",
    "LINT-02": "warning",
};

const CREDENTIAL_NAME = /token|key|secret|password|credential|auth/i;
const CAMEL = /^[a-z][a-zA-Z0-9]*$/;
const PASCAL = /^[A-Z][a-zA-Z0-9]*$/;
const UPPER_SNAKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

/** Environment variables an action may read even though they look like credentials. */
const ALLOWED_ENV = /^(HERCULES_.*|AUTH_TOKEN)$/;

function finding(rule, file, message, extra = {}) {
    return { rule, severity: RULES[rule] ?? "error", file, message, ...extra };
}

/** `discord-action` -> `discord` */
export function vendorOf(actionName) {
    return actionName.replace(/-action$/, "");
}

/** Content of the en-US entry of a translation array, trimmed, or undefined. */
function enUS(translations) {
    return translations?.find((t) => t.code === "en-US")?.content?.trim() || undefined;
}

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

/**
 * Parses the parameter list of a hercules signature:
 * `(a: string, b?: X[]): R` -> { params: [{ name: "a", optional: false }, …], returns: "R" }
 * Returns undefined if the signature can't be parsed.
 */
export function parseSignature(signature) {
    if (typeof signature !== "string") return undefined;
    const start = signature.indexOf("(");
    if (start === -1) return undefined;

    let depth = 0;
    let end = -1;
    for (let i = start; i < signature.length; i++) {
        const c = signature[i];
        if ("([{<".includes(c)) depth++;
        else if (")]}>".includes(c)) depth--;
        if (depth === 0) {
            end = i;
            break;
        }
    }
    if (end === -1) return undefined;

    const inner = signature.slice(start + 1, end);
    const parts = [];
    let current = "";
    depth = 0;
    for (const c of inner) {
        if ("([{<".includes(c)) depth++;
        else if (")]}>".includes(c)) depth--;
        if (c === "," && depth === 0) {
            parts.push(current);
            current = "";
        } else {
            current += c;
        }
    }
    if (current.trim()) parts.push(current);

    const params = [];
    for (const part of parts) {
        const match = part.match(/^\s*([A-Za-z_$][\w$]*)\s*(\?)?\s*:\s*\S/);
        if (!match) return undefined;
        params.push({ name: match[1], optional: Boolean(match[2]) });
    }

    const suffix = signature.slice(end + 1).trim();
    if (!suffix.startsWith(":") || !suffix.slice(1).trim()) return undefined;
    const returns = suffix.slice(1).trim();
    return { params, returns };
}

// ---------------------------------------------------------------------------
// Stage 1: the contract, from the exported module
// ---------------------------------------------------------------------------

/**
 * @param module   output of `hercules export`
 * @param ctx      { actionName, indexFile, locate(id) -> {file, line} | undefined, configModel: boolean }
 */
export function lintModule(module, ctx) {
    const findings = [];
    const vendor = vendorOf(ctx.actionName).toLowerCase();
    const where = (id) => ctx.locate?.(id) ?? { file: ctx.indexFile };
    const add = (rule, id, message) => {
        const { file, line } = where(id);
        findings.push(finding(rule, file, message, { line, target: id }));
    };

    const functions = (module.runtimeFunctionDefinitions ?? module.functionDefinitions ?? []).map((f) => ({
        id: f.runtimeName,
        kind: "function",
        node: f,
        params: (f.runtimeParameterDefinitions ?? f.parameterDefinitions ?? []).map((p) => ({ ...p, id: p.runtimeName })),
    }));
    const events = (module.runtimeFlowTypes ?? module.flowTypes ?? []).map((e) => ({
        id: e.identifier,
        kind: "event",
        rest: /^REST_ADAPTER_INPUT<.+>$/.test(parseSignature(e.signature)?.returns ?? ""),
        node: e,
        params: (e.runtimeSettings ?? e.settings ?? []).map((s) => ({ ...s, id: s.identifier })),
    }));
    const dataTypes = (module.definitionDataTypes ?? []).map((d) => ({ id: d.identifier, kind: "data type", node: d }));
    const dataTypeIds = new Set(dataTypes.map((d) => d.id));

    // NAME-01 / NAME-02: prefix and casing
    for (const f of functions) {
        if (!CAMEL.test(f.id)) add("NAME-02", f.id, `Function "${f.id}" must be camelCase (<vendor><Verb><Noun>).`);
        if (!f.id.toLowerCase().startsWith(vendor)) add("NAME-01", f.id, `Function "${f.id}" must start with the vendor "${vendor}".`);
    }
    for (const e of events) {
        if (!PASCAL.test(e.id)) add("NAME-02", e.id, `Event "${e.id}" must be PascalCase (<Vendor><Noun><PastTenseVerb>).`);
        if (!e.id.toLowerCase().startsWith(vendor)) add("NAME-01", e.id, `Event "${e.id}" must start with the vendor "${vendor}".`);
    }
    for (const d of dataTypes) {
        if (!UPPER_SNAKE.test(d.id)) add("NAME-02", d.id, `Data type "${d.id}" must be UPPER_SNAKE (<VENDOR>_<NOUN>).`);
        if (!d.id.startsWith(`${vendor.toUpperCase()}_`)) add("NAME-01", d.id, `Data type "${d.id}" must start with "${vendor.toUpperCase()}_".`);
    }
    for (const n of [...functions, ...events]) {
        for (const p of n.params) {
            const what = n.kind === "function" ? "Parameter" : "Setting";
            if (n.rest && /^(?:http_schema|http_url|http_method|http_auth|http_auth_value|input_schema)$/.test(p.id)) continue;
            if (!CAMEL.test(p.id ?? "")) add("NAME-02", n.id, `${what} "${p.id}" of ${n.kind} "${n.id}" must be camelCase.`);
            // NAME-05: ids are called <noun>Id
            if (p.id === "id" || /_id$/i.test(p.id ?? "") || /[a-z]ID$/.test(p.id ?? "")) {
                add("NAME-05", n.id, `${what} "${p.id}" of ${n.kind} "${n.id}" should be called <noun>Id (e.g. "channelId").`);
            }
        }
    }

    // FUNC-01: signature, parameter list and optionality agree
    for (const n of [...functions, ...events]) {
        const parsed = parseSignature(n.node.signature);
        const what = n.kind === "function" ? "parameter" : "setting";
        if (!parsed) {
            add("FUNC-01", n.id, `Signature of ${n.kind} "${n.id}" can't be parsed: ${JSON.stringify(n.node.signature)}.`);
            continue;
        }
        const sigNames = parsed.params.map((p) => p.name).join(", ");
        const defNames = n.params.map((p) => p.id).join(", ");
        if (sigNames !== defNames) {
            add("FUNC-01", n.id, `Signature of ${n.kind} "${n.id}" lists (${sigNames}) but the ${what}s are (${defNames}).`);
        } else {
            parsed.params.forEach((p, i) => {
                if (p.optional !== Boolean(n.params[i].optional)) {
                    add("FUNC-01", n.id, `${n.kind} "${n.id}": ${what} "${p.name}" is ${p.optional ? "" : "not "}optional in the signature but ${n.params[i].optional ? "" : "not "}optional in its definition.`);
                }
            });
        }
        if (!n.rest) {
            const firstOptional = n.params.findIndex((p) => p.optional);
            if (firstOptional !== -1) {
                const late = n.params.slice(firstOptional).find((p) => !p.optional);
                if (late) add("FUNC-01", n.id, `${n.kind} "${n.id}": required ${what} "${late.id}" comes after an optional one.`);
            }
        }
    }

    // EVT-01: REST routing fields are adapter settings, not listener filters.
    // EVT-02: the payload is a data type
    for (const e of events) {
        for (const s of e.rest ? [] : e.params.slice(ctx.configModel ? 0 : 1)) {
            if (!s.optional) add("EVT-01", e.id, `Event "${e.id}": required setting "${s.id}" needs a documented trigger configuration exception. Make filters optional.`);
        }
        // A generic wrapper (REST_ADAPTER_INPUT<PAYLOAD>) is fine if its payload is a data type.
        const returns = parseSignature(e.node.signature)
            ?.returns?.replace(/^REST_ADAPTER_INPUT<(.+)>$/, "$1")
            .replace(/\[\]$/, "");
        if (!returns || !dataTypeIds.has(returns)) {
            add("EVT-02", e.id, `Event "${e.id}" returns "${returns}", which is not a data type of this action.`);
        }
    }

    // CRED-01: credential first, required, same name everywhere
    if (!ctx.configModel && (functions.length || events.length)) {
        const nodes = [...functions, ...events.filter((e) => !e.rest)];
        const firsts = nodes.map((n) => ({ n, p: n.params[0] }));
        const names = new Map();
        for (const { p } of firsts) {
            if (p && CREDENTIAL_NAME.test(p.id)) names.set(p.id, (names.get(p.id) ?? 0) + 1);
        }
        const expected = [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        for (const { n, p } of firsts) {
            const what = n.kind === "function" ? "parameter" : "setting";
            if (!p || !CREDENTIAL_NAME.test(p.id)) {
                add("CRED-01", n.id, `${n.kind} "${n.id}": the first ${what} should be the credential${expected ? ` ("${expected}")` : ""}, got ${p ? `"${p.id}"` : "none"}.`);
            } else if (p.optional) {
                add("CRED-01", n.id, `${n.kind} "${n.id}": credential "${p.id}" should be required.`);
            } else if (expected && p.id !== expected) {
                add("CRED-01", n.id, `${n.kind} "${n.id}": credential is called "${p.id}", elsewhere "${expected}".`);
            }
        }
    }

    // TEXT-01 / TEXT-03: every text present, en-US included
    const requireText = (n, field, label) => {
        const value = n.node[field];
        if (!Array.isArray(value) || value.length === 0 || value.every((t) => !t.content?.trim())) {
            add("TEXT-01", n.id, `${n.kind} "${n.id}" has no ${label}.`);
            return undefined;
        }
        const en = enUS(value);
        if (!en) add("TEXT-03", n.id, `${n.kind} "${n.id}": ${label} has no en-US text.`);
        return en;
    };
    const requireParamText = (n, p, field, label) => {
        const what = n.kind === "function" ? "parameter" : "setting";
        const value = p[field];
        if (!Array.isArray(value) || value.length === 0 || value.every((t) => !t.content?.trim())) {
            add("TEXT-01", n.id, `${n.kind} "${n.id}": ${what} "${p.id}" has no ${label}.`);
            return undefined;
        }
        const en = enUS(value);
        if (!en) add("TEXT-03", n.id, `${n.kind} "${n.id}": ${what} "${p.id}" ${label} has no en-US text.`);
        return en;
    };

    const endsSentence = (s) => /[.!?:)]$/.test(s) || /```\s*$/.test(s);
    const startsUpper = (s) => /^[^a-z]/.test(s);

    for (const n of [...functions, ...events]) {
        const name = requireText(n, "name", "name");
        const description = requireText(n, "description", "description");
        if (n.kind === "function") requireText(n, "documentation", "documentation");
        requireText(n, "displayMessage", "display message");
        if (!n.node.displayIcon) add("TEXT-01", n.id, `${n.kind} "${n.id}" has no display icon.`);

        // TEXT-02: style
        if (name && name.endsWith(".")) add("TEXT-02", n.id, `${n.kind} "${n.id}": name "${name}" must not end with a period.`);
        if (name && !startsUpper(name)) add("TEXT-02", n.id, `${n.kind} "${n.id}": name "${name}" must start with a capital letter.`);
        if (description && !endsSentence(description)) add("TEXT-02", n.id, `${n.kind} "${n.id}": description must be a sentence ending with a period.`);

        for (const p of n.params) {
            const what = n.kind === "function" ? "parameter" : "setting";
            if (n.rest && p.hidden) continue;
            const pName = requireParamText(n, p, "name", "name");
            const pDescription = requireParamText(n, p, "description", "description");
            if (pName && pName.endsWith(".")) add("TEXT-02", n.id, `${n.kind} "${n.id}": ${what} name "${pName}" must not end with a period.`);
            if (pName && !startsUpper(pName)) add("TEXT-02", n.id, `${n.kind} "${n.id}": ${what} name "${pName}" must start with a capital letter.`);
            if (pDescription && !endsSentence(pDescription)) add("TEXT-02", n.id, `${n.kind} "${n.id}": ${what} "${p.id}" description must end with a period.`);
        }
    }
    for (const d of dataTypes) {
        requireText(d, "name", "name");
    }

    // TEXT-04: one icon for the whole action
    const icon = module.icon || [...functions, ...events][0]?.node.displayIcon;
    for (const n of [...functions, ...events]) {
        if (n.node.displayIcon && icon && n.node.displayIcon !== icon) {
            add("TEXT-04", n.id, `${n.kind} "${n.id}" uses icon "${n.node.displayIcon}", the action uses "${icon}".`);
        }
    }
    if (icon && !icon.startsWith("simple:")) {
        findings.push(finding("TEXT-04", ctx.indexFile, `The action icon "${icon}" is not a simple-icon; use simple:<vendor> where one exists.`, { target: "icon" }));
    }

    return findings;
}

// ---------------------------------------------------------------------------
// NAME-06: identifiers unique across the repository
// ---------------------------------------------------------------------------

/**
 * @param identifiers  [{ id, actionName, file, line }] from every action's sources
 * @param actionName   only report duplicates that involve this action
 */
export function lintUniqueness(identifiers, actionName) {
    const byId = new Map();
    for (const entry of identifiers) {
        if (!byId.has(entry.id)) byId.set(entry.id, []);
        byId.get(entry.id).push(entry);
    }
    const findings = [];
    for (const [id, entries] of byId) {
        const own = entries.filter((e) => e.actionName === actionName);
        if (own.length === 0 || entries.length < 2) continue;
        for (const e of own) {
            const others = entries.filter((o) => o !== e).map((o) => `${o.file}:${o.line}`);
            findings.push(finding("NAME-06", e.file, `Identifier "${id}" is also declared in ${others.join(", ")}.`, { line: e.line, target: id }));
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// Stage 2: repository and files
// ---------------------------------------------------------------------------

export const REQUIRED_FILES = [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vite.config.ts",
    "Dockerfile",
    "manifest.json",
    "README.md",
    ".gitignore",
    "src/index.ts",
];
const REQUIRED_SCRIPTS = ["dev", "typecheck", "build", "test", "start"];
const FORBIDDEN_TRACKED = [
    { pattern: /(^|\/)dist\//, label: "build output (dist/)" },
    { pattern: /(^|\/)node_modules\//, label: "node_modules/" },
    { pattern: /(^|\/)module\.json$/, label: "module.json" },
    { pattern: /(^|\/)\.env(\.(?!example$|sample$)[^/]+)?$/, label: ".env file" },
];

const normalise = (s) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * @param ctx {
 *   actionName, dir (repo-relative, e.g. "actions/x-action"),
 *   files: Set of existing paths relative to the action dir (for REQUIRED_FILES and test/),
 *   tracked: string[] of git-tracked paths relative to the action dir,
 *   pkg, referencePkg (discord-action's package.json, or undefined for discord itself),
 *   viteConfig (text), manifest (object | undefined), readme (text | undefined),
 *   ciNodeActions: string[], description (from the exported module),
 *   functions: string[], events: string[]
 * }
 */
export function lintRepository(ctx) {
    const findings = [];
    const at = (file) => `${ctx.dir}/${file}`;
    const add = (rule, file, message, target = file) => findings.push(finding(rule, at(file), message, { target }));

    // PKG-01: layout
    for (const file of REQUIRED_FILES) {
        if (!ctx.files.has(file)) add("PKG-01", file, `Missing ${file}.`);
    }
    if (![...ctx.files].some((f) => f.startsWith("test/"))) add("PKG-01", "test/", "Missing test/ directory with tests.");
    for (const file of ctx.tracked) {
        const hit = FORBIDDEN_TRACKED.find((f) => f.pattern.test(file));
        if (hit) add("PKG-01", file, `${hit.label} must not be committed.`);
    }

    // PKG-02: package.json and shared versions
    const pkg = ctx.pkg ?? {};
    if (pkg.name !== `@code0-tech/${ctx.actionName}`) {
        add("PKG-02", "package.json", `Package name is "${pkg.name}", expected "@code0-tech/${ctx.actionName}".`);
    }
    if (!/^npm@\d/.test(pkg.packageManager ?? "")) add("PKG-02", "package.json", `"packageManager" must pin npm (npm@<version>).`);
    for (const script of REQUIRED_SCRIPTS) {
        if (!pkg.scripts?.[script]) add("PKG-02", "package.json", `Missing script "${script}".`);
    }
    if (ctx.referencePkg) {
        for (const dep of ["@code0-tech/hercules", "zod"]) {
            const mine = pkg.dependencies?.[dep];
            const reference = ctx.referencePkg.dependencies?.[dep];
            if (mine !== reference) {
                add("PKG-02", "package.json", `"${dep}" is ${mine ? `"${mine}"` : "missing"}, discord-action uses "${reference}".`);
            }
        }
    }
    if (ctx.viteConfig !== undefined && !/\bexternal\s*:[^;]*?["'`]@code0-tech\/hercules["'`]/.test(ctx.viteConfig.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""))) {
        add("PKG-02", "vite.config.ts", `"@code0-tech/hercules" must be external in vite.config.ts.`);
    }

    // PKG-03: CI and manifest
    if (!ctx.ciNodeActions.includes(ctx.actionName)) {
        findings.push(finding("PKG-03", ".gitlab-ci.yml", `${ctx.actionName} is not listed in .node-actions.`, { target: ".gitlab-ci.yml" }));
    }
    if (ctx.manifest) {
        if (ctx.manifest.identifier !== ctx.actionName) {
            add("PKG-03", "manifest.json", `identifier is "${ctx.manifest.identifier}", expected "${ctx.actionName}".`);
        }
        const image = `ghcr.io/code0-tech/centaurus/ci-builds/${ctx.actionName}`;
        if (ctx.manifest.deployment?.docker?.image !== image) {
            add("PKG-03", "manifest.json", `docker image is "${ctx.manifest.deployment?.docker?.image}", expected "${image}".`);
        }
    }

    // PKG-04: one description
    const description = normalise(ctx.description);
    if (!description) {
        add("PKG-04", "src/index.ts", "The action has no description.");
    } else {
        if (ctx.manifest && normalise(ctx.manifest.description) !== description) {
            add("PKG-04", "manifest.json", `description differs from src/index.ts ("${description}").`);
        }
        if (ctx.readme !== undefined && !normalise(ctx.readme).includes(description)) {
            add("PKG-04", "README.md", `does not contain the description from src/index.ts ("${description}").`);
        }
    }

    // PKG-05: README documents every node
    if (ctx.readme !== undefined) {
        const readme = ctx.readme;
        if (ctx.functions.length && !/^##\s+Functions\b/m.test(readme)) add("PKG-05", "README.md", `Missing "## Functions" section.`);
        if (ctx.events.length && !/^##\s+Events\b/m.test(readme)) add("PKG-05", "README.md", `Missing "## Events" section.`);
        if (!/^##\s+(.*\s)?Setup\b/im.test(readme)) add("PKG-05", "README.md", `Missing "## Setup" section (vendor setup, scopes, permissions).`);
        if (!/^##\s+ENV\b/im.test(readme)) add("PKG-05", "README.md", `Missing "## ENV" section.`);
        for (const id of [...ctx.functions, ...ctx.events]) {
            if (!readme.includes(`\`${id}\``)) add("PKG-05", "README.md", `\`${id}\` is not documented.`, id);
        }
    }

    return findings;
}

// ---------------------------------------------------------------------------
// Stage 3: source heuristics
// ---------------------------------------------------------------------------

/** Replaces string and comment contents with spaces, keeping line numbers. */
export function stripLiterals(source) {
    let out = "";
    let i = 0;
    const blankChar = (ch) => (ch === "\n" ? "\n" : " ");
    // Brace depth per open `${ … }` of a template literal; empty = top-level code.
    const templateBraces = [];

    const readTemplate = () => {
        // at: inside a template literal, i points at the first character of its text
        while (i < source.length) {
            const ch = source[i];
            if (ch === "\\") {
                out += blankChar(ch) + blankChar(source[i + 1] ?? "");
                i += 2;
            } else if (ch === "`") {
                out += ch;
                i++;
                return;
            } else if (ch === "$" && source[i + 1] === "{") {
                out += "${";
                i += 2;
                templateBraces.push(0);
                return;
            } else {
                out += blankChar(ch);
                i++;
            }
        }
    };

    while (i < source.length) {
        const c = source[i];
        const next = source[i + 1];
        if (c === "/" && next === "/") {
            while (i < source.length && source[i] !== "\n") out += blankChar(source[i++]);
        } else if (c === "/" && next === "*") {
            const end = source.indexOf("*/", i + 2);
            const stop = end === -1 ? source.length : end + 2;
            while (i < stop) out += blankChar(source[i++]);
        } else if (c === '"' || c === "'") {
            out += c;
            i++;
            while (i < source.length && source[i] !== c && source[i] !== "\n") {
                if (source[i] === "\\") out += blankChar(source[i++]);
                out += blankChar(source[i++] ?? "");
            }
            if (i < source.length) out += source[i++];
        } else if (c === "`") {
            out += c;
            i++;
            readTemplate();
        } else if (templateBraces.length && c === "{") {
            templateBraces[templateBraces.length - 1]++;
            out += c;
            i++;
        } else if (templateBraces.length && c === "}") {
            out += c;
            i++;
            if (templateBraces[templateBraces.length - 1] === 0) {
                templateBraces.pop();
                readTemplate();
            } else {
                templateBraces[templateBraces.length - 1]--;
            }
        } else {
            out += c;
            i++;
        }
    }
    return out;
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

/**
 * @param files [{ path (repo-relative), source, isFunction: boolean }]
 * @param ctx   { actionName }
 */
export function lintSources(files, ctx) {
    const findings = [];
    const vendor = vendorOf(ctx.actionName).toUpperCase();

    for (const { path, source, isFunction } of files) {
        const code = stripLiterals(source);

        // ERR-01: function bodies go through handle<Vendor>Error
        if (isFunction && /\brun\s*\(/.test(code)) {
            const hasCatch = /\bcatch\b/.test(code);
            const handles = /\bhandle\w*Error\s*\(/.test(code);
            if (!hasCatch || !handles) {
                const index = code.search(/\brun\s*\(/);
                findings.push(finding("ERR-01", path, `run() does not route errors through handle<Vendor>Error in a try/catch.`, { line: lineOf(code, index), target: path }));
            }
        }

        // NAME-02 / NAME-01 for error codes: new RuntimeError("CODE", …)
        for (const match of source.matchAll(/new\s+RuntimeError\s*\(\s*(["'`])([^"'`$]*)/g)) {
            if (!code.startsWith("new", match.index)) continue;
            const literal = match[2];
            const isTemplatePrefix = match[1] === "`" && source[match.index + match[0].length] === "$";
            const code_ = literal;
            const line = lineOf(source, match.index);
            const valid = isTemplatePrefix ? /^[A-Z0-9_]*$/.test(code_) : UPPER_SNAKE.test(code_);
            if (!valid) {
                findings.push(finding("NAME-02", path, `Error code "${code_}" must be UPPER_SNAKE.`, { line, target: code_ }));
            } else if (code_ && !code_.startsWith(`${vendor}_`) && !code_.startsWith("ERROR_")) {
                findings.push(finding("NAME-01", path, `Error code "${code_}" must start with "${vendor}_" (or be an ERROR_<VERB>ING_<NOUN> fallback).`, { line, target: code_ }));
            }
        }

        // CRED-03: no credentials from the environment
        for (const match of source.matchAll(/process\.env(?:\.([A-Za-z_][\w]*)|\[\s*["'`]([^"'`]+)["'`]\s*\])/g)) {
            if (!code.startsWith("process.env", match.index)) continue;
            const name = match[1] ?? match[2];
            if (CREDENTIAL_NAME.test(name) && !ALLOWED_ENV.test(name)) {
                findings.push(finding("CRED-03", path, `Reads credential-like env variable "${name}"; credentials come from flows, not the environment.`, { line: lineOf(source, match.index), target: name }));
            }
        }

        // SEC-01: no secrets in logs
        for (const match of code.matchAll(/console\.(log|info|warn|error|debug)\s*\(/g)) {
            let depth = 0;
            let end = match.index + match[0].length - 1;
            for (; end < code.length; end++) {
                if (code[end] === "(") depth++;
                else if (code[end] === ")" && --depth === 0) break;
            }
            const args = code.slice(match.index + match[0].length, end);
            const leak = args.match(/\b([A-Za-z_$][\w$]*(?:token|Token|secret|Secret|password|Password|apiKey|ApiKey|credential|Credential)[\w$]*|token|secret|password|apiKey|credentials?)\b/);
            if (leak) {
                findings.push(finding("SEC-01", path, `console.${match[1]} logs "${leak[1]}", which looks like a secret.`, { line: lineOf(code, match.index), target: leak[1] }));
            }
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// Ignores
// ---------------------------------------------------------------------------

/**
 * Applies `"lint": { "ignore": { … } }` from an action's package.json:
 *
 *   "CRED-01": "reason"                                  ignores the rule for the whole action
 *   "CRED-01": { "reason": "…", "targets": ["id", …] }    only for these identifiers / files
 *
 * A missing reason is an error (LINT-01), an ignore that matches nothing a
 * warning (LINT-02).
 */
export function applyIgnores(findings, ignore, pkgFile) {
    if (ignore === undefined) return findings;
    if (!ignore || typeof ignore !== "object" || Array.isArray(ignore)) {
        return [...findings, finding("LINT-01", pkgFile, "lint.ignore must be an object.")];
    }
    const out = [];
    const used = new Set();
    const config = new Map();

    for (const [rule, value] of Object.entries(ignore)) {
        const reason = typeof value === "string" ? value : value?.reason;
        const targets = typeof value === "object" && Array.isArray(value?.targets) ? value.targets : undefined;
        if (!Object.hasOwn(RULES, rule) || rule === "PKG-06") {
            out.push(finding("LINT-01", pkgFile, `lint.ignore cannot suppress unknown or mandatory rule "${rule}".`, { target: rule }));
            continue;
        }
        if (value?.targets !== undefined && (!targets?.length || targets.some((t) => typeof t !== "string" || !t.trim()))) {
            out.push(finding("LINT-01", pkgFile, `lint.ignore "${rule}" needs a non-empty array of target names.`, { target: rule }));
            continue;
        }
        if (typeof reason !== "string" || !reason.trim()) {
            out.push(finding("LINT-01", pkgFile, `lint.ignore "${rule}" needs a reason.`, { target: rule }));
            continue;
        }
        config.set(rule, targets);
    }

    for (const f of findings) {
        if (!config.has(f.rule)) {
            out.push(f);
            continue;
        }
        const targets = config.get(f.rule);
        if (!targets) {
            used.add(f.rule);
            continue;
        }
        const target = targets.find((t) => t === f.target || f.file.endsWith(`/${t}`));
        if (target !== undefined) {
            used.add(`${f.rule}\0${target}`);
            continue;
        }
        out.push(f);
    }

    // A failed export gives no evidence that a contract exception is stale.
    if (findings.some((f) => f.rule === "PKG-06")) return out;
    for (const [rule, targets] of config) {
        if (!targets) {
            if (!used.has(rule)) out.push(finding("LINT-02", pkgFile, `lint.ignore "${rule}" matches nothing and can be removed.`, { target: rule }));
        } else {
            for (const t of targets) {
                if (!used.has(`${rule}\0${t}`)) out.push(finding("LINT-02", pkgFile, `lint.ignore "${rule}" target "${t}" matches nothing and can be removed.`, { target: rule }));
            }
        }
    }
    return out;
}
