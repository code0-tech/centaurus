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
