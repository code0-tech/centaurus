import { stripTypeScriptTypes } from "node:module";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    addDataType,
    addEvent,
    addFunction,
    addToCi,
    createAction,
    createVfs,
    gerund,
    insertAtMarker,
    plural,
    render,
    sentence,
    singular,
    words,
} from "./generate.mjs";

const CI = ".node-actions:\n  - discord-action\n  - smtp-action\n\n.rust-actions:\n  - cron-action\n";

test("CLI previews leave CI and actions untouched and add reuses the generated type", (t) => {
    const root = mkdtempSync(join(process.cwd(), ".action-cli-test-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    cpSync(join(import.meta.dirname, ".."), join(root, "scripts"), { recursive: true });
    writeFileSync(join(root, ".gitlab-ci.yml"), CI);
    const read = (path) => readFileSync(join(root, path), "utf8");
    const cli = (status, ...args) => {
        const result = spawnSync(process.execPath, ["scripts/action-cli.mjs", ...args, "--no-install"], {
            cwd: root, encoding: "utf8",
        });
        assert.equal(result.status, status, result.stderr + result.stdout);
        return result.stdout + result.stderr;
    };
    const create = ["create", "acme", "--yes", "--no-events", "--credential=botToken"];
    assert.match(cli(0, ...create, "--dry-run"), /acme-action\/src\/index.ts/);
    assert.equal(read(".gitlab-ci.yml"), CI);
    assert.ok(!existsSync(join(root, "actions")));
    cli(0, ...create);
    assert.match(read(".gitlab-ci.yml"), /- acme-action/);
    const dir = "actions/acme-action/src";
    const index = read(`${dir}/index.ts`);
    const event = ["add", "event", "messageCreated", "--action", "acme"];
    assert.match(cli(0, ...event, "--dry-run"), /eventBridge.ts/);
    assert.equal(read(`${dir}/index.ts`), index);
    assert.ok(!existsSync(join(root, dir, "eventBridge.ts")));
    assert.match(cli(1, "add", "data-type", "message-", "--action", "acme"), /Invalid name/);
    cli(0, "add", "data-type", "ACME_MESSAGE", "--action", "acme");
    cli(0, ...event);
    assert.match(read(`${dir}/events/acmeMessageCreated.ts`), /\(botToken: string\): ACME_MESSAGE"/);
    assert.equal(read(`${dir}/index.ts`).match(/registerDataTypeClass\(/g).length, 1);
});

/** An in-memory repository with just what the generators read. */
function repo(files = {}) {
    const disk = { ".gitlab-ci.yml": CI, ...files };
    return createVfs(
        (path) => disk[path],
        (dir) => Object.keys(disk).filter((p) => p.startsWith(`${dir}/`))
    );
}

const created = (vfs) => vfs.changes().filter((c) => c.created).map((c) => c.path).sort();
const file = (vfs, path) => vfs.read(path);

test("names", () => {
    assert.deepEqual(words("sendMessage"), ["send", "message"]);
    assert.deepEqual(words("get-guild_members"), ["get", "guild", "members"]);
    assert.deepEqual(words("APIToken"), ["api", "token"]);
    assert.equal(sentence(["api", "token"]), "API token");
    assert.equal(singular("members"), "member");
    assert.equal(singular("categories"), "category");
    assert.equal(singular("address"), "address");
    assert.equal(plural("category"), "categories");
    assert.equal(plural("message"), "messages");
    assert.equal(gerund("create"), "creating");
    assert.equal(gerund("get"), "getting");
    assert.equal(gerund("send"), "sending");
});

test("render replaces every token and rejects leftovers", () => {
    assert.equal(render("__VENDOR___X __Vendor__ __vendor__", { VENDOR: "TG", Vendor: "Tg", vendor: "tg" }), "TG_X Tg tg");
    assert.throws(() => render("__Missing__", {}), /Unreplaced placeholder __Missing__/);
    assert.equal(render("resolve(__dirname)", {}), "resolve(__dirname)");
    assert.equal(render("__A__", { A: "__B__", B: "replacement" }), "__B__");
});

test("insertAtMarker keeps indentation, skips duplicate single lines, inserts blocks whole", () => {
    const text = "const a = [\n    // @codezero:list\n];";
    const once = insertAtMarker(text, "list", "X,", "f");
    assert.equal(once, "const a = [\n    X,\n    // @codezero:list\n];");
    assert.equal(insertAtMarker(once, "list", "X,", "f"), once);
    const block = insertAtMarker(once, "list", ["}", "}"], "f");
    assert.equal(block.split("}").length - 1, 2);
    assert.throws(() => insertAtMarker(text, "other", "X", "f.ts"), /f\.ts has no "@codezero:other" marker/);
});

test("addToCi appends to .node-actions only, once", () => {
    const vfs = repo();
    addToCi(vfs, "telegram-action");
    addToCi(vfs, "telegram-action");
    assert.equal(vfs.read(".gitlab-ci.yml"), ".node-actions:\n  - discord-action\n  - smtp-action\n  - telegram-action\n\n.rust-actions:\n  - cron-action\n");
});

test("create: files, values, events by default", () => {
    const vfs = repo();
    createAction(vfs, {
        vendor: "telegram",
        sdk: "telegraf",
        credential: "botToken",
        referencePackage: { dependencies: { "@code0-tech/hercules": "^9.9.9", zod: "1.2.3" }, packageManager: "npm@1.0.0" },
    });
    assert.deepEqual(created(vfs), [
        "actions/telegram-action/.gitignore",
        "actions/telegram-action/Dockerfile",
        "actions/telegram-action/README.md",
        "actions/telegram-action/manifest.json",
        "actions/telegram-action/package.json",
        "actions/telegram-action/src/client.ts",
        "actions/telegram-action/src/eventBridge.ts",
        "actions/telegram-action/src/events/.gitkeep",
        "actions/telegram-action/src/helpers.ts",
        "actions/telegram-action/src/index.ts",
        "actions/telegram-action/test/index.test.ts",
        "actions/telegram-action/tsconfig.json",
        "actions/telegram-action/vite.config.ts",
    ]);

    const index = file(vfs, "actions/telegram-action/src/index.ts");
    assert.match(index, /"Telegram integration\."/);
    assert.match(index, /\[\{ code: "en-US", content: "Telegram" \}\],\n\s+\[\]\n\);/);
    assert.match(index, /startEventBridge\(action\);/);
    assert.match(file(vfs, "actions/telegram-action/vite.config.ts"), /'telegraf'/);
    assert.match(file(vfs, "actions/telegram-action/README.md"), /## Events/);
    const client = file(vfs, "actions/telegram-action/src/client.ts");
    assert.match(client, /export const CREDENTIAL = "botToken";/);
    assert.match(client, /"TELEGRAM_MISSING_BOT_TOKEN", "No Telegram bot token was given\."/);
    assert.match(file(vfs, "actions/telegram-action/test/index.test.ts"), /const CREDENTIAL = "botToken";/);

    const pkg = JSON.parse(file(vfs, "actions/telegram-action/package.json"));
    assert.equal(pkg.name, "@code0-tech/telegram-action");
    assert.equal(pkg.dependencies["@code0-tech/hercules"], "^9.9.9");
    assert.equal(pkg.packageManager, "npm@1.0.0");
    assert.match(vfs.read(".gitlab-ci.yml"), /- telegram-action/);
});

test("create --no-events: no bridge, no events folder, no Events section", () => {
    const vfs = repo();
    createAction(vfs, { vendor: "mailer", events: false });
    const pkg = JSON.parse(file(vfs, "actions/mailer-action/package.json"));
    assert.equal(pkg.dependencies.zod, "4.6.7");
    assert.equal(pkg.overrides.minimatch, "^11.0.13");
    const paths = created(vfs);
    assert.ok(!paths.some((p) => p.includes("eventBridge") || p.includes("/events/")));
    assert.doesNotMatch(file(vfs, "actions/mailer-action/README.md"), /## Events/);
    assert.doesNotMatch(file(vfs, "actions/mailer-action/src/index.ts"), /startEventBridge/);
});

test("create: display name as class prefix, description, refuses invalid and existing", () => {
    const vfs = repo();
    createAction(vfs, { vendor: "woocommerce", displayName: "WooCommerce", description: "Shop things." });
    assert.match(file(vfs, "actions/woocommerce-action/src/client.ts"), /getWooCommerceClient/);
    assert.match(file(vfs, "actions/woocommerce-action/manifest.json"), /"Shop things\."/);

    assert.throws(() => createAction(repo(), { vendor: "Bad-Name" }), /lowercase/);
    assert.throws(() => createAction(repo({ "actions/x-action/src/index.ts": "" }), { vendor: "x" }), /already exists/);
});

function createdAction(options = {}) {
    const vfs = repo();
    createAction(vfs, { vendor: "telegram", ...options });
    return vfs;
}

test("add data-type: schema, mapper, registration, mapper test", () => {
    const vfs = createdAction();
    addDataType(vfs, "telegram", ["chat", "member"]);
    const dt = file(vfs, "actions/telegram-action/src/data_types/telegramChatMember.ts");
    assert.match(dt, /@Identifier\("TELEGRAM_CHAT_MEMBER"\)/);
    assert.match(dt, /export const TelegramChatMemberSchema/);
    assert.match(file(vfs, "actions/telegram-action/src/helpers.ts"), /export function mapTelegramChatMember\(source: any\): TelegramChatMemberType/);
    assert.match(file(vfs, "actions/telegram-action/src/index.ts"), /action\.registerDataTypeClass\(TelegramChatMember\);/);
    assert.match(file(vfs, "actions/telegram-action/test/index.test.ts"), /describe\("mapTelegramChatMember"/);
    assert.throws(() => addDataType(vfs, "telegram", ["chat", "member"]), /already exists/);
});

test("add function: names, return type, group, data type created on the fly", () => {
    const vfs = createdAction();
    const result = addFunction(vfs, "telegram", "getChatMembers");
    assert.equal(result.id, "telegramGetChatMembers");
    assert.deepEqual(result.dataTypes, ["TELEGRAM_CHAT_MEMBER"]);

    const fn = file(vfs, "actions/telegram-action/src/functions/members/telegramGetChatMembers.ts");
    assert.match(fn, /@Signature\("\(apiToken: string\): TELEGRAM_CHAT_MEMBER\[\]"\)/);
    assert.match(fn, /runtimeName: "apiToken",\n\s+name: \[\{ code: "en-US", content: "API token" \}\]/);
    assert.match(fn, /async run\(_context: unknown, apiToken: string\)/);
    assert.match(fn, /getTelegramClient\(apiToken\)/);
    assert.match(fn, /Promise<TelegramChatMemberType\[\]>/);
    assert.match(fn, /"ERROR_GETTING_CHAT_MEMBERS"/);
    assert.match(fn, /import \{ TelegramChatMemberType \} from "\.\.\/\.\.\/data_types\/telegramChatMember\.js";/);
    assert.match(file(vfs, "actions/telegram-action/src/index.ts"), /registerRuntimeFunction\(TelegramGetChatMembersFunction\)/);
    assert.match(file(vfs, "actions/telegram-action/test/index.test.ts"), /\n    TelegramGetChatMembersFunction,\n/);
    assert.match(file(vfs, "actions/telegram-action/README.md"), /\| `telegramGetChatMembers` \| Get chat members\. \|/);

    // Reuses the existing data type; relational names return the first noun.
    const second = addFunction(vfs, "telegram", "telegramAddChatMemberToGroup", { group: "members" });
    assert.deepEqual(second.dataTypes, []);
    assert.match(file(vfs, "actions/telegram-action/src/functions/members/telegramAddChatMemberToGroup.ts"), /\(apiToken: string\): TELEGRAM_CHAT_MEMBER"/);

    addFunction(vfs, "telegram", "deleteChat", { returns: "void" });
    const del = file(vfs, "actions/telegram-action/src/functions/chats/telegramDeleteChat.ts");
    assert.match(del, /Promise<void>/);
    assert.match(del, /\(apiToken: string\): void"/);

    assert.throws(() => addFunction(vfs, "telegram", "send"), /<verb><Noun>/);
    assert.throws(() => addFunction(vfs, "telegram", "sendThing", { returns: "OTHER_THING" }), /isn't one of this action's/);
});

test("add event: enables events on an action created without them", () => {
    const vfs = createdAction({ events: false, credential: "botToken" });
    const result = addEvent(vfs, "telegram", "memberJoined");
    assert.equal(result.id, "TelegramMemberJoined");

    const event = file(vfs, "actions/telegram-action/src/events/telegramMemberJoined.ts");
    assert.match(event, /@Signature\("\(botToken: string\): TELEGRAM_MEMBER"\)/);
    assert.match(event, /identifier: "botToken",\n\s+name: \[\{ code: "en-US", content: "Bot token" \}\]/);
    assert.match(event, /"Triggered when a member joined\."/);
    assert.match(file(vfs, "actions/telegram-action/src/eventBridge.ts"), /"TelegramMemberJoined",\n\s+\/\/ @codezero:event-identifiers/);
    assert.match(file(vfs, "actions/telegram-action/src/index.ts"), /startEventBridge\(action\);/);
    assert.match(file(vfs, "actions/telegram-action/README.md"), /## Events[\s\S]*\| `TelegramMemberJoined` \| A member joined\. \| `botToken` \|/);

    addEvent(vfs, "telegram", "messageCreated");
    assert.match(file(vfs, "actions/telegram-action/src/events/telegramMessageCreated.ts"), /"Triggered when a message is created\."/);
    assert.throws(() => addEvent(vfs, "telegram", "messageCreated"), /already exists/);
    assert.throws(() => addEvent(vfs, "telegram", "x", {}), /<Noun><PastTenseVerb>/);
});

test("add refuses actions not created by the generator", () => {
    const vfs = repo({
        "actions/discord-action/src/index.ts": "",
        "actions/discord-action/src/client.ts": "export async function getDiscordClient(token: string) {}",
    });
    assert.throws(() => addFunction(vfs, "discord", "sendMessage"), /has no `export const CREDENTIAL/);
});

test("create protects non-Node actions and partial work", () => {
    for (const file of ["Cargo.toml", "README.md", "src/custom.ts", ".env"]) {
        const vfs = repo({ [`actions/acme-action/${file}`]: "existing" });
        assert.throws(() => createAction(vfs, { vendor: "acme" }), /already exists/);
        assert.deepEqual(vfs.changes(), []);
    }
});

test("create escapes text and rejects invalid code and package inputs", () => {
    const description = 'Send "quoted" messages via C:\\example.';
    const vfs = createdAction({ displayName: 'Tele "Gram"', description, sdk: "@example/sdk" });
    assert.equal(JSON.parse(vfs.read("actions/telegram-action/manifest.json")).description, description);
    assert.ok(vfs.read("actions/telegram-action/src/index.ts").includes(JSON.stringify(description)));
    assert.ok(vfs.read("actions/telegram-action/README.md").includes(description));
    for (const invalid of [{ sdk: "--global" }, { sdk: "a&b" }, { credential: "bad!" }, { credential: "class" }, { icon: 'a"' }]) {
        assert.throws(() => createdAction(invalid));
    }
});

test("add rejects ambiguous markers, duplicate identifiers and unsafe names", () => {
    assert.throws(() => insertAtMarker("// @codezero:events-section", "events", "X", "x"), /has no/);
    assert.throws(() => insertAtMarker("// @codezero:list\n// @codezero:list", "list", "X", "x"), /Duplicate/);
    const vfs = createdAction();
    addFunction(vfs, "telegram", "sendMessage");
    const before = vfs.changes();
    assert.throws(() => addFunction(vfs, "telegram", "sendMessage", { group: "other" }), /already exists/);
    assert.throws(() => addFunction(vfs, "../telegram", "getMessage"), /vendor/);
    assert.throws(() => addFunction(vfs, "telegram", "getMessage", { group: "../../outside" }), /Invalid/);
    assert.throws(() => addFunction(vfs, "telegram", "getMessage", { returns: "TELEGRAM_.*" }), /Invalid/);
    assert.throws(() => addEvent(vfs, "telegram", "../messageCreated"), /Invalid/);
    assert.throws(() => addDataType(vfs, "telegram", []), /Invalid/);
    assert.deepEqual(vfs.changes(), before);
});

// Execute the rendered bridge with in-memory replacements for the SDK and timer.
function bridgeFixture() {
    const vfs = createdAction();
    addEvent(vfs, "telegram", "messageCreated");
    const source = vfs.read("actions/telegram-action/src/eventBridge.ts").replace(/^import .*$/gm, "");
    const js = stripTypeScriptTypes(source).replace(/^export /gm, "");
    const logs = [];
    let tick;
    const bridge = new Function("CodeZeroEvent", "CREDENTIAL", "console", "setTimeout",
        js + "\nreturn { startEventBridge, fireEvent };")(
        { connected: "connected", flowDeleted: "deleted", flowUpdated: "updated" }, "apiToken",
        { error: (...args) => logs.push(args) }, (fn) => { tick = fn; }
    );
    const handlers = {};
    const action = {
        on: (key, fn) => { handlers[key] = fn; },
        flows: [],
    };
    const setFlows = (...tokens) => {
        action.flows = tokens.map((token, flowId) => ({
            type: "TelegramMessageCreated", flowId,
            settings: [{ flowSettingId: "apiToken", value: { kind: { oneofKind: "stringValue", stringValue: token } } }],
        }));
    };
    const sync = async (event) => {
        handlers[event]();
        tick();
        await new Promise(setImmediate);
    };
    return { action, bridge, logs, setFlows, sync };
}

test("bridge isolates failures and reconciles deletion during an asynchronous start", async () => {
    const { action, bridge, logs, setFlows, sync } = bridgeFixture();
    const calls = [];
    setFlows("bad", "good", "good", "good");
    action.fire = (id) => {
        calls.push(id);
        if (id === 1) throw new Error("private");
        if (id === 2) return Promise.reject("private");
    };
    await bridge.fireEvent(action, "TelegramMessageCreated", "good", {});
    assert.deepEqual(calls, [1, 2, 3]);
    const starts = [];
    const pending = Promise.withResolvers();
    let stops = 0;
    bridge.startEventBridge(action, async (_, token) => {
        starts.push(token);
        if (token === "bad") throw new Error("private");
        await pending.promise;
        return () => { stops++; };
    });
    await sync("connected");
    setFlows("good", "good");
    await sync("updated");
    assert.deepEqual(starts, ["bad", "good"]);
    setFlows();
    await sync("deleted");
    pending.resolve();
    await new Promise(setImmediate);
    assert.equal(stops, 1);
    assert.equal(logs.length, 3);
    assert.doesNotMatch(JSON.stringify(logs), /private/);
});

test("a pending start or stop only delays updates to its own credential", async () => {
    const { action, bridge, setFlows, sync } = bridgeFixture();
    const starting = Promise.withResolvers();
    const stopping = Promise.withResolvers();
    const starts = [];
    const stops = [];
    bridge.startEventBridge(action, async (_, token) => {
        starts.push(token);
        if (token === "slow") await starting.promise;
        return async () => {
            stops.push(token);
            if (token === "old") await stopping.promise;
        };
    });

    setFlows("slow", "old");
    await sync("connected");
    setFlows("slow", "new");
    await sync("updated");
    assert.deepEqual(starts, ["slow", "old", "new"]);
    assert.deepEqual(stops, ["old"]);

    // Re-adding old must wait for its stop, while new can stop immediately.
    setFlows("old", "old");
    await sync("updated");
    assert.deepEqual(stops, ["old", "new"]);
    assert.deepEqual(starts, ["slow", "old", "new"]);

    starting.resolve();
    await new Promise(setImmediate);
    assert.deepEqual(stops, ["old", "new", "slow"]);
    stopping.resolve();
    await new Promise(setImmediate);
    assert.deepEqual(starts, ["slow", "old", "new", "old"]);
});

test("bridge retains an update received during a failed start without retrying indefinitely", async () => {
    const { action, bridge, logs, setFlows, sync } = bridgeFixture();
    const pending = Promise.withResolvers();
    let attempts = 0;
    bridge.startEventBridge(action, async () => {
        attempts++;
        if (attempts === 1) await pending.promise;
        if (attempts === 2) throw new Error("private");
        return () => {};
    });
    setFlows("one");
    await sync("connected");
    await sync("updated");
    await sync("updated");
    assert.equal(attempts, 1);
    pending.reject(new Error("private"));
    await new Promise(setImmediate);
    assert.equal(attempts, 2);
    assert.equal(logs.length, 2);
    assert.doesNotMatch(JSON.stringify(logs), /private/);
});

test("rendered error handler preserves local errors and hides SDK messages", () => {
    class RuntimeError extends Error {
        constructor(code, message) {
            super(message);
            this.code = code;
        }
    }
    const source = createdAction().read("actions/telegram-action/src/helpers.ts").replace(/^import .*$/gm, "");
    const js = stripTypeScriptTypes(source).replace(/^export /gm, "");
    const handle = new Function("RuntimeError", js + "\nreturn handleTelegramError;")(RuntimeError);
    const local = new RuntimeError("TELEGRAM_MISSING_TOKEN", "Check credentials.");
    assert.throws(() => handle(local), (error) => error === local);
    for (const raw of ["private", new Error("private"), { message: "private" }]) {
        assert.throws(() => handle(raw, "ERROR_SENDING_MESSAGE", "Delivery failed."), {
            code: "ERROR_SENDING_MESSAGE", message: "Delivery failed.",
        });
    }
});
