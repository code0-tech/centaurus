import { test } from "node:test";
import assert from "node:assert/strict";
import {
    applyIgnores,
    lintModule,
    lintRepository,
    lintSources,
    lintUniqueness,
    parseSignature,
    stripLiterals,
} from "./rules.mjs";

const t = (content) => [{ code: "en-US", content }];
const param = (runtimeName, optional = false) => ({
    runtimeName,
    optional,
    name: t("Some name"),
    description: t("Some description."),
});
const fn = (runtimeName, params, signature) => ({
    runtimeName,
    runtimeParameterDefinitions: params,
    signature,
    name: t("Send message"),
    description: t("Send a message."),
    documentation: t("Sends a message."),
    displayMessage: t("Send message"),
    displayIcon: "simple:acme",
});
const setting = (identifier, optional = false) => ({ ...param(identifier, optional), runtimeName: undefined, identifier });
const event = (identifier, settings, signature) => ({
    identifier,
    runtimeSettings: settings,
    signature,
    name: t("Acme message created"),
    description: t("Triggered when a message is created."),
    displayMessage: t("Acme message created"),
    displayIcon: "simple:acme",
});
const dataType = (identifier) => ({ identifier, name: t("Acme Message"), displayMessage: t("Message") });

const validModule = () => ({
    icon: "simple:acme",
    documentation: "Acme integration.",
    runtimeFunctionDefinitions: [
        fn("acmeSendMessage", [param("apiToken"), param("channelId"), param("silent", true)], "(apiToken: string, channelId: string, silent?: boolean): ACME_MESSAGE"),
    ],
    runtimeFlowTypes: [
        event("AcmeMessageCreated", [setting("apiToken"), setting("channelId", true)], "(apiToken: string, channelId?: string): ACME_MESSAGE"),
    ],
    definitionDataTypes: [dataType("ACME_MESSAGE")],
});
const ctx = { actionName: "acme-action", indexFile: "actions/acme-action/src/index.ts" };
const rules = (findings) => findings.map((f) => f.rule).sort();

test("parseSignature handles optional, generic and nested types", () => {
    assert.deepEqual(parseSignature("(a: string, b?: Map<string, { x: number, y: string }>, c?: X[]): R<Y>"), {
        params: [
            { name: "a", optional: false },
            { name: "b", optional: true },
            { name: "c", optional: true },
        ],
        returns: "R<Y>",
    });
    assert.deepEqual(parseSignature("(): void"), { params: [], returns: "void" });
    assert.equal(parseSignature("nonsense"), undefined);
});

test("a module following the guidelines has no findings", () => {
    assert.deepEqual(lintModule(validModule(), ctx), []);
});

test("NAME-01 / NAME-02: prefix and casing", () => {
    const m = validModule();
    m.runtimeFunctionDefinitions[0].runtimeName = "send_message";
    m.runtimeFunctionDefinitions[0].signature = "(apiToken: string, channelId: string, silent?: boolean): ACME_MESSAGE";
    m.definitionDataTypes.push(dataType("Message"));
    const found = rules(lintModule(m, ctx));
    assert.ok(found.filter((r) => r === "NAME-01").length >= 2);
    assert.ok(found.includes("NAME-02"));
});

test("NAME-05: id parameters", () => {
    const m = validModule();
    m.runtimeFunctionDefinitions[0].runtimeParameterDefinitions[1].runtimeName = "channel_id";
    m.runtimeFunctionDefinitions[0].signature = "(apiToken: string, channel_id: string, silent?: boolean): ACME_MESSAGE";
    assert.ok(rules(lintModule(m, ctx)).includes("NAME-05"));
});

test("FUNC-01: signature and parameters disagree", () => {
    const m = validModule();
    m.runtimeFunctionDefinitions[0].signature = "(apiToken: string, silent?: boolean, channelId: string): ACME_MESSAGE";
    assert.ok(rules(lintModule(m, ctx)).includes("FUNC-01"));

    const m2 = validModule();
    m2.runtimeFunctionDefinitions[0].signature = "(apiToken: string, channelId?: string, silent?: boolean): ACME_MESSAGE";
    assert.ok(rules(lintModule(m2, ctx)).includes("FUNC-01"));
});

test("FUNC-01: required parameter after an optional one", () => {
    const m = validModule();
    m.runtimeFunctionDefinitions[0].runtimeParameterDefinitions = [param("apiToken"), param("silent", true), param("channelId")];
    m.runtimeFunctionDefinitions[0].signature = "(apiToken: string, silent?: boolean, channelId: string): ACME_MESSAGE";
    assert.deepEqual(rules(lintModule(m, ctx)), ["FUNC-01"]);
});

test("EVT-01 / EVT-02: filters optional, payload a data type", () => {
    const m = validModule();
    m.runtimeFlowTypes[0].runtimeSettings[1].optional = false;
    m.runtimeFlowTypes[0].signature = "(apiToken: string, channelId: string): ACME_OTHER";
    assert.deepEqual(rules(lintModule(m, ctx)), ["EVT-01", "EVT-02"]);

    const m2 = validModule();
    m2.runtimeFlowTypes[0].signature = "(apiToken: string, channelId?: string): REST_ADAPTER_INPUT<ACME_MESSAGE>";
    assert.deepEqual(lintModule(m2, ctx), []);
});

test("CRED-01: credential first, required, same name", () => {
    const m = validModule();
    m.runtimeFlowTypes[0].runtimeSettings[0].identifier = "botToken";
    m.runtimeFlowTypes[0].signature = "(botToken: string, channelId?: string): ACME_MESSAGE";
    m.runtimeFunctionDefinitions.push(fn("acmeGetUser", [param("apiToken"), param("userId")], "(apiToken: string, userId: string): ACME_MESSAGE"));
    assert.deepEqual(rules(lintModule(m, ctx)), ["CRED-01"]);

    // Action configuration instead of per-call credentials: not checked.
    const m2 = validModule();
    m2.runtimeFunctionDefinitions[0].runtimeParameterDefinitions[0].runtimeName = "to";
    m2.runtimeFunctionDefinitions[0].signature = "(to: string, channelId: string, silent?: boolean): ACME_MESSAGE";
    m2.runtimeFlowTypes = [event("AcmeMessageCreated", [setting("channelId", true)], "(channelId?: string): ACME_MESSAGE")];
    assert.deepEqual(lintModule(m2, { ...ctx, configModel: true }), []);
});

test("TEXT-01 / TEXT-02 / TEXT-03 / TEXT-04", () => {
    const m = validModule();
    const f = m.runtimeFunctionDefinitions[0];
    f.documentation = [];
    f.name = t("Send message.");
    f.description = [{ code: "de-DE", content: "Nachricht senden." }];
    f.runtimeParameterDefinitions[1].description = t("no period");
    f.displayIcon = "tabler:send";
    assert.deepEqual(rules(lintModule(m, ctx)), ["TEXT-01", "TEXT-02", "TEXT-02", "TEXT-03", "TEXT-04"]);
});

test("NAME-06: duplicates across actions", () => {
    const ids = [
        { id: "acmeSend", actionName: "acme-action", file: "a.ts", line: 1 },
        { id: "acmeSend", actionName: "other-action", file: "b.ts", line: 2 },
        { id: "acmeOther", actionName: "acme-action", file: "a.ts", line: 3 },
    ];
    const found = lintUniqueness(ids, "acme-action");
    assert.equal(found.length, 1);
    assert.equal(found[0].rule, "NAME-06");
    assert.match(found[0].message, /b\.ts:2/);
});

const validRepo = () => ({
    actionName: "acme-action",
    dir: "actions/acme-action",
    files: new Set(["package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "Dockerfile", "manifest.json", "README.md", ".gitignore", "src/index.ts", "test/index.test.ts"]),
    tracked: ["package.json", "src/index.ts"],
    pkg: {
        name: "@code0-tech/acme-action",
        packageManager: "npm@11.21.3",
        scripts: { dev: "x", typecheck: "x", build: "x", test: "x", start: "x" },
        dependencies: { "@code0-tech/hercules": "^1.9.0", zod: "4.4.3" },
    },
    referencePkg: { dependencies: { "@code0-tech/hercules": "^1.9.0", zod: "4.4.3" } },
    viteConfig: "external: ['@code0-tech/hercules']",
    manifest: {
        identifier: "acme-action",
        description: "Acme integration.",
        deployment: { docker: { image: "ghcr.io/code0-tech/centaurus/ci-builds/acme-action" } },
    },
    readme: "# Acme\n\nAcme integration.\n\n## Functions\n\n`acmeSendMessage`\n\n## Events\n\n`AcmeMessageCreated`\n\n## Bot setup\n\n## ENV\n",
    ciNodeActions: ["acme-action"],
    description: "Acme integration.",
    functions: ["acmeSendMessage"],
    events: ["AcmeMessageCreated"],
});

test("a repository following the guidelines has no findings", () => {
    assert.deepEqual(lintRepository(validRepo()), []);
});

test("PKG-01 … PKG-05", () => {
    const r = validRepo();
    r.files.delete("Dockerfile");
    r.tracked.push("dist/index.js", ".env");
    r.pkg.dependencies.zod = "3.0.0";
    r.ciNodeActions = [];
    r.manifest.description = "Something else.";
    r.readme = r.readme.replace("`AcmeMessageCreated`", "");
    assert.deepEqual(rules(lintRepository(r)), ["PKG-01", "PKG-01", "PKG-01", "PKG-02", "PKG-03", "PKG-04", "PKG-05"]);
});

test("stripLiterals blanks strings and comments but keeps template expressions", () => {
    const src = 'a("token") // token\nb(`x ${token} y`) /* secret */ c(\'it\\\'s\')';
    const out = stripLiterals(src);
    assert.equal(out.length, src.length);
    assert.equal(out.split("\n").length, 2);
    assert.doesNotMatch(out, /"token"|\/\/ token|secret/);
    assert.match(out, /\$\{token\}/);
});

test("ERR-01, error codes, CRED-03, SEC-01", () => {
    const files = [
        {
            path: "actions/acme-action/src/functions/x.ts",
            isFunction: true,
            source: 'class X { async run() { return api.call(); } }\nthrow new RuntimeError("bad-code", "x");\nthrow new RuntimeError("OTHER_CODE", "x");',
        },
        {
            path: "actions/acme-action/src/functions/y.ts",
            isFunction: true,
            source: 'class Y { async run() { try { } catch (e) { return handleAcmeError(e, "ERROR_DOING_Y"); } } }\nthrow new RuntimeError(`ACME_API_ERROR_${code}`, m);',
        },
        {
            path: "actions/acme-action/src/index.ts",
            isFunction: false,
            source: 'const k = process.env.ACME_API_KEY;\nconst a = process.env.AUTH_TOKEN;\nconsole.log("token is", apiToken);\nconsole.log("no token here");',
        },
    ];
    const found = lintSources(files, { actionName: "acme-action" });
    assert.deepEqual(rules(found), ["CRED-03", "ERR-01", "NAME-01", "NAME-02", "SEC-01"]);
    assert.equal(found.find((f) => f.rule === "SEC-01").line, 3);
});

test("applyIgnores: whole rule, targets, missing reason, unused", () => {
    const findings = [
        { rule: "EVT-01", severity: "error", file: "a/x.ts", target: "AcmeA", message: "" },
        { rule: "EVT-01", severity: "error", file: "a/x.ts", target: "AcmeB", message: "" },
        { rule: "TEXT-04", severity: "warning", file: "a/y.ts", target: "acmeC", message: "" },
    ];
    const out = applyIgnores(
        findings,
        {
            "EVT-01": { reason: "configures the trigger", targets: ["AcmeA", "AcmeGone"] },
            "TEXT-04": "vendor has no simple-icon",
            "PKG-02": "",
            "NOPE-01": "x",
        },
        "a/package.json"
    );
    assert.deepEqual(
        out.map((f) => `${f.rule}:${f.target}`).sort(),
        ["EVT-01:AcmeB", "LINT-01:NOPE-01", "LINT-01:PKG-02", "LINT-02:EVT-01"].sort()
    );
});

test("REST adapter settings retain their wire names and required routing fields", () => {
    const m = validModule();
    m.runtimeFlowTypes = [event("AcmeWebhook", [setting("http_url"), setting("http_method")],
        "(http_url: HTTP_URL, http_method: HTTP_METHOD): REST_ADAPTER_INPUT<ACME_MESSAGE>")];
    assert.deepEqual(lintModule(m, ctx), []);
    m.runtimeFlowTypes[0].signature = "(http_method: HTTP_METHOD): REST_ADAPTER_INPUT<ACME_UNKNOWN>";
    assert.deepEqual(rules(lintModule(m, ctx)), ["EVT-02", "FUNC-01"]);
});

test("a missing payload or malformed signature never passes silently", () => {
    for (const text of ["(a: ): R", "(a: string)", "():", "() R"]) assert.equal(parseSignature(text), undefined);
    const m = validModule();
    m.runtimeFlowTypes[0].signature = "()";
    assert.deepEqual(rules(lintModule(m, ctx)), ["EVT-02", "FUNC-01"]);
});

test("invalid exceptions cannot silently suppress findings", () => {
    const error = { rule: "EVT-01", file: "x", target: "x" };
    for (const entry of [{ reason: true }, { reason: "why", targets: "x" }, { reason: "why", targets: [] }]) {
        assert.deepEqual(rules(applyIgnores([error], { "EVT-01": entry }, "pkg")), ["EVT-01", "LINT-01"]);
    }
    const failed = { rule: "PKG-06", file: "index" };
    assert.deepEqual(rules(applyIgnores([failed], { "PKG-06": "skip", "EVT-01": "why" }, "pkg")), ["LINT-01", "PKG-06"]);
});

test("source checks skip comments and quoted examples", () => {
    const source = '// process.env.API_KEY\nconst example = `new RuntimeError("INVALID", "")`;';
    assert.deepEqual(lintSources([{ path: "x", source }], ctx), []);
});
