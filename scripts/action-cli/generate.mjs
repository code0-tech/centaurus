/**
 * Generators behind `npm run create` and `npm run add`.
 *
 * Everything works on a small virtual file system ({@link createVfs}) so that
 * `--dry-run` and the tests see exactly what would be written, and nothing is
 * written if a step fails halfway.
 *
 * Templates live in ./templates and use `__token__` placeholders, which keep
 * the .ts templates valid TypeScript identifiers. Generated files are extended
 * later through `@codezero:<name>` marker comments: new lines are inserted
 * directly above the marker.
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "templates");

export const ACTION_TEMPLATE_FILES = [
    ".gitignore",
    "Dockerfile",
    "README.md",
    "manifest.json",
    "tsconfig.json",
    "vite.config.ts",
    "src/index.ts",
    "src/client.ts",
    "src/helpers.ts",
    "test/index.test.ts",
];

// ---------------------------------------------------------------------------
// Virtual file system
// ---------------------------------------------------------------------------

/**
 * Reads through to `read(path)` (paths relative to the repo root), keeps all
 * writes in memory. `changes()` lists what would be written.
 */
export function createVfs(read, list = () => [], directoryExists = (dir) => list(dir).length > 0) {
    const written = new Map();
    const created = new Set();
    return {
        directoryExists: (dir) => directoryExists(dir) || [...written.keys()].some((p) => p.startsWith(`${dir}/`)),
        exists: (path) => written.has(path) || read(path) !== undefined,
        /** Files below `dir`, on disk and written so far. */
        list: (dir) => [...new Set([...list(dir), ...[...written.keys()].filter((p) => p.startsWith(`${dir}/`))])],
        read: (path) => (written.has(path) ? written.get(path) : read(path)),
        write(path, content) {
            if (!written.has(path) && read(path) === undefined) created.add(path);
            written.set(path, content);
        },
        changes: () => [...written.entries()].map(([path, content]) => ({ path, content, created: created.has(path) })),
    };
}

function checkedPath(root, path) {
    let full = root;
    for (const part of path.split("/")) {
        full = join(full, part);
        if (lstatSync(full, { throwIfNoEntry: false })?.isSymbolicLink()) {
            throw new Error("Cannot generate through a symbolic link: " + path);
        }
    }
    return full;
}

export const diskReader = (root) => (path) => {
    const full = checkedPath(root, path);
    return existsSync(full) ? readFileSync(full, "utf8") : undefined;
};

export const diskLister = (root) => (dir) => {
    const walk = (rel) => {
        const full = checkedPath(root, rel);
        if (!existsSync(full)) return [];
        return readdirSync(full, { withFileTypes: true }).flatMap((e) =>
            e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`]
        );
    };
    return walk(dir);
};

export function diskVfs(root) {
    return createVfs(diskReader(root), diskLister(root), (dir) => existsSync(checkedPath(root, dir)));
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

// Reserved words, strict-mode bindings and the local client variable in run().
const RESERVED_PARAMETERS = new Set(`
    arguments await break case catch class client const continue debugger default delete do else enum eval
    export extends false finally for function if implements import in instanceof interface let new null
    package private protected public return static super switch this throw true try typeof var void while with yield
`.trim().split(/\s+/));

const ACRONYMS = new Map([
    ["api", "API"],
    ["id", "ID"],
    ["url", "URL"],
    ["sid", "SID"],
    ["sms", "SMS"],
    ["mms", "MMS"],
    ["http", "HTTP"],
    ["oauth", "OAuth"],
]);

/** "sendMessage", "send-message", "send_message", "SendMessage" -> ["send", "message"] */
export function words(name) {
    return String(name)
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/[\s_\-]+/)
        .filter(Boolean)
        .map((w) => w.toLowerCase());
}

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
export const pascal = (ws) => ws.map(cap).join("");
export const camel = (ws) => ws.map((w, i) => (i === 0 ? w : cap(w))).join("");
export const upperSnake = (ws) => ws.map((w) => w.toUpperCase()).join("_");
const display = (w) => ACRONYMS.get(w) ?? w;
/** ["api", "token"] -> "API token" */
export const sentence = (ws) => ws.map((w, i) => (i === 0 ? cap(display(w)) : display(w))).join(" ");
/** ["guild", "member"] -> "Guild Member" */
export const title = (ws) => ws.map((w) => cap(display(w))).join(" ");

export function singular(word) {
    if (/ies$/.test(word)) return word.replace(/ies$/, "y");
    if (/(ss|us|is)$/.test(word)) return word;
    if (/(x|ch|sh|ss)es$/.test(word)) return word.replace(/es$/, "");
    if (/s$/.test(word)) return word.replace(/s$/, "");
    return word;
}

export function plural(word) {
    if (/[^aeiou]y$/.test(word)) return word.replace(/y$/, "ies");
    if (/(s|x|ch|sh)$/.test(word)) return `${word}es`;
    return `${word}s`;
}

const isPlural = (word) => singular(word) !== word;

const GERUNDS = { get: "getting", set: "setting", put: "putting", add: "adding", run: "running", stop: "stopping" };
export function gerund(verb) {
    if (GERUNDS[verb]) return GERUNDS[verb];
    if (/[^e]e$/.test(verb)) return verb.replace(/e$/, "ing");
    return `${verb}ing`;
}

/** Strips a leading vendor prefix: ("telegram", "telegramSendMessage") -> ["send", "message"] */
export function withoutVendor(vendor, name) {
    validateName(name);
    const ws = words(name);
    return ws[0] === vendor && ws.length > 1 ? ws.slice(1) : ws;
}

function validateName(name) {
    if (!/^[a-z][a-z0-9]*(?:[-_ ]+[a-z0-9]+)*$/i.test(name)) throw new Error(`Invalid name "${name}".`);
}

/**
 * `Vendor` is the PascalCase prefix of classes and event identifiers. It is the
 * display name when that is a plain word spelling the vendor ("WooCommerce"),
 * otherwise derived from the vendor ("Woocommerce").
 */
export function vendorNames(vendor, Vendor) {
    if (!/^[a-z][a-z0-9]*$/.test(vendor)) throw new Error("Invalid vendor.");
    return {
        vendor,
        Vendor: Vendor ?? pascal(words(vendor)),
        VENDOR: vendor.toUpperCase(),
        action: `${vendor}-action`,
        dir: `actions/${vendor}-action`,
    };
}

/** Names of a data type from its noun words: ["guild", "member"] */
export function dataTypeNames(v, nounWords) {
    const vendor = v.vendor;
    const Noun = pascal(nounWords);
    return {
        id: `${v.VENDOR}_${upperSnake(nounWords)}`,
        className: `${v.Vendor}${Noun}`,
        schema: `${v.Vendor}${Noun}Schema`,
        type: `${v.Vendor}${Noun}Type`,
        mapper: `map${v.Vendor}${Noun}`,
        file: `src/data_types/${vendor}${Noun}.ts`,
        name: `${v.Vendor} ${title(nounWords)}`,
    };
}

// ---------------------------------------------------------------------------
// Templates and markers
// ---------------------------------------------------------------------------

/** Replaces every `__token__` from `values`; fails on tokens left over. */
export function render(text, values, what = "template") {
    // Substitute once so text supplied by the user cannot become a second placeholder.
    const keys = Object.keys(values).sort((a, b) => b.length - a.length);
    const token = new RegExp(`__(${[...keys, "[A-Za-z][A-Za-z_]*?"].join("|")})__`, "g");
    return text.replace(token, (match, key) => {
        if (!Object.hasOwn(values, key)) throw new Error(`Unreplaced placeholder ${match} in ${what}.`);
        return values[key];
    });
}

export function readTemplate(path) {
    return readFileSync(join(TEMPLATES, path), "utf8").replace(/\r\n/g, "\n");
}

/**
 * Inserts `lines` directly above the line containing `@codezero:<marker>`,
 * indented like the marker. A single line (import, registration) that is
 * already present is skipped; blocks are always inserted whole.
 */
export function insertAtMarker(text, marker, lines, file) {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const rows = text.split(/\r?\n/);
    const matches = rows.map((row) => row.trim()).map((line) =>
        line === `// @codezero:${marker}` || line === `<!-- @codezero:${marker} -->`
    );
    const index = matches.indexOf(true);
    if (index !== matches.lastIndexOf(true)) throw new Error(`Duplicate @codezero:${marker} marker in ${file}.`);
    if (index === -1) {
        throw new Error(`${file} has no "@codezero:${marker}" marker. Add it where new entries belong, or add the code by hand.`);
    }
    const indent = rows[index].match(/^\s*/)[0];
    const block = [].concat(lines);
    const toAdd = block.length === 1 && rows.some((row) => row.trim() === block[0].trim()) ? [] : block;
    rows.splice(index, 0, ...toAdd.map((line) => (line ? indent + line : line)));
    return rows.join(eol);
}

function replaceMarker(text, marker, lines) {
    const inserted = insertAtMarker(text, marker, lines, "README.md");
    return inserted.split(/\r?\n/).filter((line) => line.trim() !== `<!-- @codezero:${marker} -->`)
        .join(text.includes("\r\n") ? "\r\n" : "\n");
}

function edit(vfs, path, fn) {
    const text = vfs.read(path);
    if (text === undefined) throw new Error(`${path} does not exist.`);
    vfs.write(path, fn(text));
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

/**
 * @param options {
 *   vendor, displayName?, sdk?, icon?, credential?, description?, events (default true),
 *   referencePackage: package.json of the reference action (versions are copied from it)
 * }
 */
export function createAction(vfs, options) {
    const vendor = String(options.vendor ?? "").toLowerCase();
    if (!/^[a-z][a-z0-9]*$/.test(vendor)) {
        throw new Error(`Vendor must be lowercase letters and digits, e.g. "telegram" (got "${options.vendor}").`);
    }
    const displayName = options.displayName?.trim() || pascal(words(vendor));
    const prefix = /^[A-Z][A-Za-z0-9]*$/.test(displayName) && displayName.toLowerCase() === vendor ? displayName : undefined;
    const v = vendorNames(vendor, prefix);
    const targets = [...ACTION_TEMPLATE_FILES, "package.json", "src/eventBridge.ts", "src/events/.gitkeep"];
    if (vfs.directoryExists(v.dir) || targets.some((file) => vfs.exists(`${v.dir}/${file}`))) {
        throw new Error(`${v.dir} already exists.`);
    }

    if (options.sdk && !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(options.sdk)) {
        throw new Error("Expected an npm package name for --sdk.");
    }
    if (options.icon && !/^(simple|tabler):[\w-]+$/.test(options.icon)) throw new Error("Invalid icon.");
    if (/[\r\n]|@codezero:/.test(displayName + (options.description ?? ""))) throw new Error("Expected single-line text without markers.");
    const credential = options.credential?.trim() || "apiToken";
    validateName(credential);
    const credentialWords = words(credential);
    if (RESERVED_PARAMETERS.has(camel(credentialWords))) throw new Error("Invalid credential name.");
    const values = {
        vendor,
        Vendor: v.Vendor,
        VENDOR: v.VENDOR,
        ICON: options.icon?.trim() || `simple:${vendor}`,
        DESCRIPTION: options.description?.trim() || `${displayName} integration.`,
        ...credentialValues(camel(credentialWords)),
        SDK_EXTERNAL: options.sdk ? `\n                    '${options.sdk}'` : "",
        SDK_HINT: options.sdk ? ` (${options.sdk})` : "",
    };

    for (const file of ACTION_TEMPLATE_FILES) {
        const escape = (value) => file === "README.md" ? value : JSON.stringify(value).slice(1, -1);
        vfs.write(`${v.dir}/${file}`, render(readTemplate(`action/${file}`),
            { ...values, DESCRIPTION: escape(values.DESCRIPTION), DISPLAY_NAME: escape(displayName) }, `action/${file}`));
    }

    vfs.write(`${v.dir}/package.json`, `${JSON.stringify(packageJson(vendor, options.referencePackage), null, 2)}\n`);

    if (options.events !== false) enableEvents(vfs, v);
    addToCi(vfs, v.action);
    return v;
}

/** Placeholder values for the credential: "botToken" -> Bot token / bot token / BOT_TOKEN */
function credentialValues(credential) {
    const ws = words(credential);
    const label = sentence(ws);
    return {
        credential,
        CredentialLabel: label,
        // Keep acronyms ("API token"), lowercase a plain first word ("bot token").
        credentialLabel: /^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label,
        CREDENTIAL_SNAKE: upperSnake(ws),
    };
}

function packageJson(vendor, reference = {}) {
    const dep = (name) => reference.dependencies?.[name];
    return {
        name: `@code0-tech/${vendor}-action`,
        version: "1.0.0",
        private: true,
        type: "module",
        packageManager: reference.packageManager ?? "npm@11.21.3",
        engines: reference.engines ?? { npm: ">=11.21.3" },
        main: "dist/index.js",
        scripts: {
            dev: "tsx watch src/index.ts",
            typecheck: "tsc --noEmit",
            build: "vite build",
            test: "vitest run",
            start: "node dist/index.js",
        },
        dependencies: {
            "@code0-tech/hercules": dep("@code0-tech/hercules") ?? "^1.9.0",
            zod: dep("zod") ?? "4.6.7",
        },
        overrides: { minimatch: reference.overrides?.minimatch ?? "^11.0.13" },
        devDependencies: reference.devDependencies ?? {
            "@types/node": "^22.0.0",
            tsx: "^4.0.0",
            typescript: "^5.9.3",
            vite: "^8.0.3",
            vitest: "^4.1.10",
        },
    };
}

/** Adds the action to `.node-actions` in .gitlab-ci.yml (PKG-03). */
export function addToCi(vfs, actionName) {
    edit(vfs, ".gitlab-ci.yml", (text) => {
        const eol = text.includes("\r\n") ? "\r\n" : "\n";
        const rows = text.split(/\r?\n/);
        const start = rows.findIndex((row) => /^\.node-actions:\s*$/.test(row));
        if (start === -1) throw new Error(".gitlab-ci.yml has no .node-actions list.");
        let end = start + 1;
        while (end < rows.length && /^\s+-\s+\S/.test(rows[end])) end++;
        if (rows.slice(start + 1, end).some((row) => row.trim() === `- ${actionName}`)) return text;
        const indent = rows[start + 1]?.match(/^\s*/)[0] || "  ";
        rows.splice(end, 0, `${indent}- ${actionName}`);
        return rows.join(eol);
    });
}

/**
 * Gives an action an event bridge, an events folder and an Events section in
 * the README. Does nothing for the parts that already exist.
 */
export function enableEvents(vfs, v) {
    const bridge = `${v.dir}/src/eventBridge.ts`;
    if (vfs.exists(bridge)) return;

    vfs.write(bridge, render(readTemplate("nodes/eventBridge.ts"), { Vendor: v.Vendor }, "eventBridge.ts"));
    if (!vfs.exists(`${v.dir}/src/events/.gitkeep`)) vfs.write(`${v.dir}/src/events/.gitkeep`, "");
    edit(vfs, `${v.dir}/src/index.ts`, (t) => {
        t = insertAtMarker(t, "imports", 'import { startEventBridge } from "./eventBridge.js";', "src/index.ts");
        return insertAtMarker(t, "event-bridge", "startEventBridge(action);", "src/index.ts");
    });
    edit(vfs, `${v.dir}/README.md`, (t) =>
        t.includes("@codezero:events-section")
            ? replaceMarker(t, "events-section", [
                  "## Events",
                  "",
                  "| Event | Fires when | Settings |",
                  "|-------|------------|----------|",
                  "<!-- @codezero:events -->",
                  "",
                  "Every event takes the credential as its first setting. An optional setting",
                  "that is left empty is a wildcard.",
              ])
            : t
    );
}

// ---------------------------------------------------------------------------
// add
// ---------------------------------------------------------------------------

/**
 * Names of an existing action created with `npm run create`: the class prefix
 * is read from `get<Vendor>Client` and the credential name from `CREDENTIAL`
 * in client.ts.
 */
export function existingAction(vfs, vendor) {
    const base = vendorNames(vendor);
    if (!vfs.exists(`${base.dir}/src/index.ts`)) throw new Error(`${base.dir} doesn't exist.`);
    const client = vfs.read(`${base.dir}/src/client.ts`) ?? "";
    const prefix = client.match(/export\s+async\s+function\s+get(\w+)Client\b/)?.[1];
    const credential = client.match(/export\s+const\s+CREDENTIAL\s*=\s*["'`](\w+)["'`]/)?.[1];
    if (!prefix || !credential) {
        throw new Error(
            `${base.action} has no \`export const CREDENTIAL = "…"\` and \`get<Vendor>Client\` in src/client.ts. ` +
                "`npm run add` only generates code for actions created with `npm run create`."
        );
    }
    return { ...vendorNames(vendor, prefix), credential };
}

/** Identifier, file and names of a data type that already exists in the action. */
function findDataType(vfs, v, id) {
    for (const file of vfs.list(`${v.dir}/src/data_types`)) {
        if (!file.startsWith(`${v.dir}/src/data_types/`) || !file.endsWith(".ts")) continue;
        const text = vfs.read(file) ?? "";
        if (!new RegExp(`@Identifier\\(\\s*["'\`]${id}["'\`]`).test(text)) continue;
        const types = [...text.matchAll(/export\s+type\s+(\w+)/g)].map((match) => match[1]);
        const expected = dataTypeNames(v, id.split("_").slice(1).map((w) => w.toLowerCase())).type;
        const type = types.includes(expected) ? expected : types.length === 1 ? types[0] : undefined;
        return { id, file: file.slice(v.dir.length + 1), type };
    }
    return undefined;
}

function actionIcon(vfs, v) {
    const index = vfs.read(`${v.dir}/src/index.ts`) ?? "";
    return index.match(/"((?:simple|tabler):[\w-]+)"/)?.[1] ?? `simple:${v.vendor}`;
}

const relativeImport = (fromFile, toFile) => {
    const depth = fromFile.split("/").length - 2; // below src/
    return `${depth > 0 ? "../".repeat(depth) : "./"}${toFile.replace(/^src\//, "").replace(/\.ts$/, ".js")}`;
};

/**
 * Adds a data type: schema file, mapper in helpers.ts, registration in
 * index.ts and a mapper test. `nounWords` e.g. ["guild", "member"].
 */
export function addDataType(vfs, vendor, nounWords) {
    const v = existingAction(vfs, vendor);
    if (!nounWords.length || nounWords.some((word) => !/^[a-z0-9]+$/.test(word))) throw new Error("Invalid data type name.");
    const n = dataTypeNames(v, nounWords);
    const existing = findDataType(vfs, v, n.id);
    if (existing || vfs.exists(`${v.dir}/${n.file}`)) throw new Error(`Data type ${n.id} already exists (${v.dir}/${n.file}).`);

    vfs.write(
        `${v.dir}/${n.file}`,
        render(readTemplate("nodes/data-type.ts"), {
            SCHEMA: n.schema,
            TYPE: n.type,
            DATA_TYPE_ID: n.id,
            NAME: n.name,
            CLASS: n.className,
            MAPPER: n.mapper,
        }, "data-type.ts")
    );

    const fromHelpers = relativeImport("src/helpers.ts", n.file);
    edit(vfs, `${v.dir}/src/helpers.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${n.type} } from "${fromHelpers}";`, "src/helpers.ts");
        return insertAtMarker(t, "mappers", [
            `/** Maps a ${v.Vendor} ${nounWords.join(" ")} to ${n.id}. TODO: map every field of ${n.schema}. */`,
            `export function ${n.mapper}(source: any): ${n.type} {`,
            `    if (source?.id == null) throw new RuntimeError("${v.VENDOR}_INVALID_RESPONSE", "Missing resource ID.");`,
            "    return {",
            "        id: String(source.id),",
            "    };",
            "}",
            "",
        ], "src/helpers.ts");
    });

    edit(vfs, `${v.dir}/src/index.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${n.className} } from "${relativeImport("src/index.ts", n.file)}";`, "src/index.ts");
        return insertAtMarker(t, "data-types", `action.registerDataTypeClass(${n.className});`, "src/index.ts");
    });

    edit(vfs, `${v.dir}/test/index.test.ts`, (t) => {
        t = insertAtMarker(t, "imports", [
            `import { ${n.schema} } from "../${n.file.replace(/\.ts$/, ".js")}";`,
            `import { ${n.mapper} } from "../src/helpers.js";`,
        ], "test/index.test.ts");
        return insertAtMarker(t, "mapper-tests", [
            `describe("${n.mapper}", () => {`,
            `    it("fills every field of ${n.id}", () => {`,
            `        // TODO: use a representative ${v.Vendor} object (made-up ids, SEC-04).`,
            `        const result = ${n.mapper}({ id: "example-id" });`,
            "",
            `        expect(Object.values(result)).not.toContain(undefined);`,
            `        expect(Object.keys(result).sort()).toEqual(Object.keys(${n.schema}.shape).sort());`,
            `        expect(() => ${n.schema}.parse(result)).not.toThrow();`,
            "    });",
            "});",
            "",
        ], "test/index.test.ts");
    });

    return { ...n, file: `${v.dir}/${n.file}` };
}

/** Resolves `--returns` / `--payload`, creating the data type when it doesn't exist yet. */
function resolveDataType(vfs, v, { explicit, nounWords }, created) {
    if (explicit === "void") return undefined;
    const id = explicit ?? dataTypeNames(v, nounWords).id;
    if (!/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(id)) throw new Error("Invalid data type identifier.");
    const existing = findDataType(vfs, v, id);
    if (existing) return existing;

    if (!id.startsWith(`${v.VENDOR}_`)) throw new Error(`Data type ${id} doesn't exist and isn't one of this action's (${v.VENDOR}_…).`);
    const derived = id.slice(v.VENDOR.length + 1).toLowerCase().split("_");
    const n = addDataType(vfs, v.vendor, derived);
    created.push(n.id);
    return { id: n.id, file: n.file.slice(v.dir.length + 1), type: n.type };
}

/**
 * Adds a runtime function. `name` is <verb><Noun> with or without the vendor
 * prefix, e.g. "sendMessage" or "getGuildMembers".
 */
export function addFunction(vfs, vendor, name, options = {}) {
    const v = existingAction(vfs, vendor);
    const ws = withoutVendor(vendor, name);
    if (ws.length < 2) throw new Error(`A function name is <verb><Noun>, e.g. "sendMessage" (got "${name}").`);

    const [verb, ...rawNoun] = ws;
    // Relational names (addRoleToMember) return the object of the first noun.
    const cut = rawNoun.findIndex((w) => ["to", "from", "in", "of", "for", "by", "on"].includes(w));
    const nounPart = cut > 0 ? rawNoun.slice(0, cut) : rawNoun;
    const isList = isPlural(nounPart[nounPart.length - 1]) && ["get", "list", "search", "find"].includes(verb);
    const nounWords = [...nounPart.slice(0, -1), singular(nounPart[nounPart.length - 1])];

    const id = `${vendor}${pascal(ws)}`;
    const className = `${v.Vendor}${pascal(ws)}Function`;
    if (options.group !== undefined) validateName(options.group);
    const group = options.group ? camel(words(options.group)) : plural(nounWords[nounWords.length - 1]);
    const file = `src/functions/${group}/${id}.ts`;
    if (vfs.exists(`${v.dir}/${file}`) || vfs.list(`${v.dir}/src`).some((path) =>
        path.endsWith(".ts") && new RegExp(`@Identifier\\(\\s*["'\`]${id}["'\`]`).test(vfs.read(path))
    )) throw new Error(`${v.dir}/${file} already exists.`);

    const created = [];
    const dataType = resolveDataType(vfs, v, { explicit: options.returns, nounWords }, created);

    if (dataType && !dataType.type) throw new Error(`Missing exported type for ${dataType.id}. Add the function manually.`);
    const element = dataType?.type;
    const tsReturn = !dataType ? "void" : isList ? `${element}[]` : element;
    const signatureReturn = !dataType ? "void" : isList ? `${dataType.id}[]` : dataType.id;
    const returnImport = dataType ? `import { ${dataType.type} } from "${relativeImport(file, dataType.file)}";\n` : "";
    const nounText = rawNoun.join(" ");

    vfs.write(
        `${v.dir}/${file}`,
        render(readTemplate("nodes/function.ts"), {
            Vendor: v.Vendor,
            VENDOR: v.VENDOR,
            ...credentialValues(v.credential),
            RETURN_IMPORT: returnImport,
            FUNCTION_ID: id,
            SIGNATURE_RETURN: signatureReturn,
            NAME: sentence(ws),
            ICON: actionIcon(vfs, v),
            CLASS: className,
            TS_RETURN: tsReturn,
            FALLBACK_CODE: `ERROR_${gerund(verb).toUpperCase()}_${upperSnake(nounPart)}`,
            FALLBACK_MESSAGE: `Failed to ${verb} the ${nounText}.`,
        }, "function.ts")
    );

    edit(vfs, `${v.dir}/src/index.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${className} } from "${relativeImport("src/index.ts", file)}";`, "src/index.ts");
        return insertAtMarker(t, "functions", `action.registerRuntimeFunction(${className});`, "src/index.ts");
    });
    edit(vfs, `${v.dir}/test/index.test.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${className} } from "../${file.replace(/\.ts$/, ".js")}";`, "test/index.test.ts");
        return insertAtMarker(t, "functions", `${className},`, "test/index.test.ts");
    });
    edit(vfs, `${v.dir}/README.md`, (t) => insertAtMarker(t, "functions", `| \`${id}\` | ${sentence(ws)}. |`, "README.md"));

    return { id, file: `${v.dir}/${file}`, dataTypes: created };
}

const INTRANSITIVE = new Set(["joined", "left", "arrived", "started", "finished", "failed", "expired", "changed", "succeeded", "went", "came"]);

/**
 * Adds an event. `name` is <Noun><PastTenseVerb> with or without the vendor
 * prefix, e.g. "messageCreated".
 */
export function addEvent(vfs, vendor, name, options = {}) {
    const v = existingAction(vfs, vendor);
    const ws = withoutVendor(vendor, name);
    if (ws.length < 2) throw new Error(`An event name is <Noun><PastTenseVerb>, e.g. "messageCreated" (got "${name}").`);

    const nounWords = ws.slice(0, -1);
    const pastVerb = ws[ws.length - 1];
    const id = `${v.Vendor}${pascal(ws)}`;
    const file = `src/events/${vendor}${pascal(ws)}.ts`;
    if (vfs.exists(`${v.dir}/${file}`) || vfs.list(`${v.dir}/src`).some((path) =>
        path.endsWith(".ts") && new RegExp(`@Identifier\\(\\s*["'\`]${id}["'\`]`).test(vfs.read(path))
    )) throw new Error(`${v.dir}/${file} already exists.`);

    enableEvents(vfs, v);
    const created = [];
    const dataType = resolveDataType(vfs, v, { explicit: options.payload, nounWords }, created);
    if (!dataType) throw new Error("An event needs a payload data type (EVT-02); --payload void is not allowed.");

    const label = `${v.Vendor} ${ws.join(" ")}`;
    // "a message is created", but "a member joined"
    const happened = INTRANSITIVE.has(pastVerb) ? pastVerb : `is ${pastVerb}`;
    vfs.write(
        `${v.dir}/${file}`,
        render(readTemplate("nodes/event.ts"), {
            Vendor: v.Vendor,
            ...credentialValues(v.credential),
            PAYLOAD: dataType.id,
            EVENT_ID: id,
            ICON: actionIcon(vfs, v),
            NAME: label,
            DESCRIPTION: `Triggered when a ${nounWords.join(" ")} ${happened}.`,
        }, "event.ts")
    );

    edit(vfs, `${v.dir}/src/index.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${id} } from "${relativeImport("src/index.ts", file)}";`, "src/index.ts");
        return insertAtMarker(t, "events", `action.registerRuntimeEventClass(${id});`, "src/index.ts");
    });
    edit(vfs, `${v.dir}/src/eventBridge.ts`, (t) => insertAtMarker(t, "event-identifiers", `"${id}",`, "src/eventBridge.ts"));
    edit(vfs, `${v.dir}/test/index.test.ts`, (t) => {
        t = insertAtMarker(t, "imports", `import { ${id} } from "../${file.replace(/\.ts$/, ".js")}";`, "test/index.test.ts");
        return insertAtMarker(t, "events", `${id},`, "test/index.test.ts");
    });
    edit(vfs, `${v.dir}/README.md`, (t) =>
        insertAtMarker(t, "events", `| \`${id}\` | A ${nounWords.join(" ")} ${happened}. | \`${v.credential}\` |`, "README.md")
    );

    return { id, file: `${v.dir}/${file}`, dataTypes: created };
}
