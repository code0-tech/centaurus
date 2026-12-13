---
title: Action Design Guidelines
description: Rules for designing actions that behave the same way, so flows built with one action feel familiar in every other.
---

These guidelines describe **what** a good action looks like and **why**. The
[skills][skills] describe **how** to build one step by step, and
the [`review-action`][review-action] checklist checks a
change against the rules below by their ID.

Rules that can be checked by a machine are enforced by the linter:

```bash
npm run lint                      # every TypeScript action
npm run lint -- discord-action    # one action
```

Its findings name the rule they check. A justified exception goes into the
action's `package.json`, always with a reason:

```json
"lint": {
  "ignore": {
    "EVT-01": {
      "reason": "commandName and description define the slash command",
      "targets": ["DiscordSlashCommandInvoked"]
    }
  }
}
```

A string instead of an object (`"EVT-01": "reason"`) ignores the rule for the
whole action. An ignore without a reason is an error, one that matches nothing
a warning.

The reference implementation is [`actions/discord-action`][discord-action].
When this document and that action disagree, open an issue: either the action
or the rule is wrong.

**Keywords.** **MUST** is a hard rule; breaking it needs a reason in the PR.
**SHOULD** is the default; deviate when the vendor leaves no sensible
alternative, and say why. **MAY** is a pattern that is allowed, not expected.

**Scope.** The rules apply to every action. Code examples and file names refer
to the TypeScript actions built on `@code0-tech/hercules`; the Rust actions
(`hercules-sdk`) follow the same rules with their own file layout.

## Contents

1. [Scope of an action](#1-scope-of-an-action) — `SCOPE`
2. [Naming](#2-naming) — `NAME`
3. [Credentials](#3-credentials) — `CRED`
4. [Functions](#4-functions) — `FUNC`
5. [Data types](#5-data-types) — `DATA`
6. [Events](#6-events) — `EVT`
7. [Errors](#7-errors) — `ERR`
8. [Texts and presentation](#8-texts-and-presentation) — `TEXT`
9. [Compatibility](#9-compatibility) — `COMPAT`
10. [Security and privacy](#10-security-and-privacy) — `SEC`
11. [Packaging and documentation](#11-packaging-and-documentation) — `PKG`

---

## 1. Scope of an action

**SCOPE-01 — One action per vendor or service. (MUST)**
An action is `actions/<vendor>-action` and integrates exactly one external
service. Generic capabilities (HTTP, cron, MCP) are their own actions.
*Why:* users look for "the Slack action", and one image per vendor can be
deployed and scaled on its own.

**SCOPE-02 — Model what a user wants to do, not the API. (SHOULD)**
A function is one thing a person would draw as one step in a flow ("send a
message", "add a role to a member"). Don't mirror every endpoint, and don't
split one intent over several nodes because the API needs several calls —
`discordSendDirectMessage` opens the DM channel and sends in one node.
*Why:* the canvas is the interface; every extra node is a step the user has to
understand and wire.

**SCOPE-03 — Start small and complete. (SHOULD)**
The first version covers the most common read and write operations of the
service and the events that make it useful as a trigger. Each node it ships is
finished: documented, tested, error-mapped. Ten solid nodes beat fifty thin
ones.

**SCOPE-04 — Function or event. (MUST)**
Something the flow *does* is a function. Something that *happens at the
vendor* and should start a flow is an event. Polling a resource to detect a
change belongs in the action's event bridge, not in a flow that calls a
function on a timer.

**SCOPE-05 — Use the official SDK. (SHOULD)**
Prefer the vendor's official Node SDK. Fall back to `fetch` only if there is
none or it is unmaintained.
*Why:* auth, retries, rate limits and pagination are the vendor's problem,
not ours.

## 2. Naming

Identifiers are global across all actions a runtime has loaded, and they are
stored in every flow that uses them.

**NAME-01 — Prefix every identifier with the vendor. (MUST)**
Functions, data types, events and error codes all carry the vendor:
`discordSendMessage`, `DISCORD_MESSAGE`, `DiscordMessageCreated`,
`DISCORD_UNKNOWN_CHANNEL`. The one exception are the per-function fallback
codes `ERROR_<VERB>ING_<NOUN>` passed to `handle<Vendor>Error` (ERR-02).

**NAME-02 — Casing per kind. (MUST)**
Each kind of identifier has one fixed casing:

| Kind | Pattern | Example |
|---|---|---|
| Function | `<vendor><Verb><Noun>` (camelCase) | `discordGetChannel` |
| Data type | `<VENDOR>_<NOUN>` (upper snake) | `DISCORD_GUILD_MEMBER` |
| Event | `<Vendor><Noun><PastTenseVerb>` (PascalCase) | `DiscordMemberJoined` |
| Error code | `<VENDOR>_<REASON>` (upper snake) | `DISCORD_MISSING_PERMISSIONS` |
| Parameter / setting | camelCase | `channelId`, `botToken` |

**NAME-03 — Use the shared verbs. (SHOULD)**
Functions start with one of these verbs:

| Verb | Meaning | Returns |
|---|---|---|
| `get<Noun>` | One object by its id | the object |
| `get<Noun>s` | A list, optionally filtered | an array |
| `create<Noun>` | Create a new object | the created object |
| `update<Noun>` | Change fields of an existing object | the updated object |
| `delete<Noun>` | Remove an object | the removed object |
| `send<Noun>` | Deliver something to a recipient | the sent object |
| `add<Noun>To<Target>` / `remove<Noun>From<Target>` | Change a relation | the affected object |

Use a vendor-specific verb (`reply`, `answer`, `archive`) only when none of the
above says the same thing.

**NAME-04 — The user's words over the vendor's jargon. (SHOULD)**
Identifiers keep the vendor's nouns so they match the vendor's docs, but
display texts use the term a user knows (Discord "guild" is shown as
"server").

**NAME-05 — Ids are called `<noun>Id`. (SHOULD)**
`channelId`, `messageId`, never `id`, `channel` or `channel_id` for a
parameter that takes an id.

**NAME-06 — Identifiers are unique across the repository. (MUST)**
No two actions declare the same function, data type or event identifier.
*Why:* a runtime loads several actions at once; a duplicate silently replaces
the other action's node.

## 3. Credentials

**CRED-01 — Credentials are passed per call. (SHOULD)**
The credential is the **first, required parameter of every function** and the
**first, required setting of every event**, with the **same name everywhere**
in the action (`botToken`, `apiKey`, `accessToken`). The action itself has no
configuration.
*Why:* one running action serves any number of accounts, and a flow shows
which account it uses.

**CRED-02 — Action configuration only for one-account-per-project vendors. (MAY)**
When a vendor has exactly one account per project by nature, the credential
MAY be action configuration (`context.matchedConfig.findConfig(...)`, see
`twilio-action`). Mixing both models within one action is not allowed.

**CRED-03 — Never read credentials from the environment. (MUST)**
Environment variables are for the connection to the runtime (`HERCULES_*`) and
for operational settings (ports, public URLs), never for vendor accounts.

**CRED-04 — Cache clients per credential, never cache a failure. (MUST)**
Vendor clients are created once per credential and reused. A failed login is
removed from the cache so the next call retries. Clients nobody uses SHOULD be
released after an idle timeout unless an event needs them.

**CRED-05 — Validate the credential early. (SHOULD)**
An empty or whitespace credential fails with a clear error
(`DISCORD_MISSING_BOT_TOKEN`) before any network call.

## 4. Functions

**FUNC-01 — The signature is the contract. (MUST)**
`@Signature`, the `@Parameter` list and the `run()` arguments agree in names,
order and optionality. Optional parameters come after required ones. The
same holds for an event's `@Signature` and its `@EventSetting`s.

**FUNC-02 — Return the affected object. (SHOULD)**
Write operations return the object they created, changed or removed — not
`void`, not a success flag. A flow can then use the result without a
follow-up `get`. `void` is for functions where there really is nothing
(acknowledging an interaction).

**FUNC-03 — Inputs from flows are loose; normalise them. (MUST)**
Trim strings. Treat `""`, `null` and `undefined` the same for optional
parameters ("not set"). Coerce numbers that arrive as strings. Keep these
helpers (`cleanString`, `cleanUrl`) in `helpers.ts`.

**FUNC-04 — Validate before calling the vendor. (SHOULD)**
Reject input that can't work (empty message, invalid URL, out-of-range
number) with a `RuntimeError` that names the parameter, instead of letting
the vendor answer with a generic 400.

**FUNC-05 — Lists are bounded and say so. (MUST)**
A list that can grow without limit (messages, members, orders) has a `limit`
parameter with a documented default and maximum, clamped to the vendor's
limit. Lists the vendor bounds by nature (channels of a server) MAY return
everything. Either way, `@Documentation` says what is returned and in which
order ("newest first, at most 100 per call").

**FUNC-06 — Paginate with explicit cursors. (SHOULD)**
When a flow needs more than one page, expose the vendor's cursor
(`before`, `after`, `cursor`) as an optional parameter. Don't silently fetch
all pages.
*Why:* unbounded fetches make flow run time and vendor rate limits
unpredictable.

**FUNC-07 — Operations are safe to retry where possible. (SHOULD)**
Prefer vendor operations that are idempotent (set a value, add a role that is
already present) and pass the vendor's idempotency key when it offers one
(Stripe). Document in `@Documentation` when calling a node twice has a
different effect than calling it once (sending a message).

**FUNC-08 — Keep logic out of the class. (SHOULD)**
The function class wires decorators to a few lines of `run()`. Payload
building, limits and pagination live in `helpers.ts` so they can be tested
without the decorator machinery.

## 5. Data types

**DATA-01 — Every field is always present. (MUST)**
A mapper fills every field its schema declares; what the vendor didn't send
is `null`, never a missing key.
*Why:* a flow that reads a missing key fails with `ReferenceValueNotFound`
instead of seeing an empty value.

**DATA-02 — Optional means `.nullish()`. (MUST)**
Fields the vendor may omit are `.nullish()`, not `.optional()`, so mappers can
return `null` and flow-built inputs may leave them out.

**DATA-03 — Curate, don't dump. (SHOULD)**
A data type holds the fields a flow would plausibly use, not the whole vendor
response. Add fields when someone needs them — adding is safe (COMPAT-03),
removing is not.

**DATA-04 — Plain, portable values. (MUST)**
Values use one representation across all actions:

| Value | Representation |
|---|---|
| Field names | camelCase (generated OpenAPI types MAY keep the vendor's names) |
| Ids | `string`, even when the vendor uses numbers |
| Timestamps | ISO 8601 string (`toISOString()`) |
| Money | the vendor's minor unit as `number` plus a `currency` field |
| Fixed value sets | `z.enum([...])` with its own data type, including `"unknown"` |
| URLs | absolute `string` |

**DATA-05 — Enums tolerate growth. (MUST)**
A mapper from a vendor enum maps values it doesn't know to `"unknown"` instead
of throwing.
*Why:* vendors add values without notice; a new channel type must not break
every flow that reads channels.

**DATA-06 — Reuse nested types. (SHOULD)**
The same vendor object has one data type, imported wherever it is nested
(`author: DiscordUserSchema`). Nested objects a flow may build itself (embed
fields) get their own data type.

**DATA-07 — One mapper per source shape. (SHOULD)**
If the same object arrives in two shapes (SDK object and raw API JSON), write
one mapper per shape and test that both produce the same keys.

## 6. Events

**EVT-01 — Settings are credential plus filters. (MUST)**
The first setting is the credential (CRED-01). Every other setting is an
optional filter, and **an empty filter matches everything** — the setting's
description says so ("Empty reacts to every channel"). A setting that
configures the trigger itself rather than filtering it (the name of a slash
command the action registers) MAY be required; declare it as a lint exception
with that reason.

**EVT-02 — The payload is a data type. (MUST)**
The event signature returns a data type, and the payload passes through the
same mapper the functions use, so an event's payload and a `get` of the same
object look identical (DATA-01).

**EVT-03 — No self-triggering loops. (MUST)**
An event ignores what the action itself caused where that could start the
same flow again (messages sent by the bot, updates written by the action),
and `@Description` says what is ignored.

**EVT-04 — Listeners never crash the action. (MUST)**
Vendor callbacks catch and log every error. Flows are fired with
`Promise.allSettled`, so one failing flow doesn't stop the others.

**EVT-05 — Listen only for what flows need. (SHOULD)**
The event bridge follows the flows: it opens listeners or webhooks for the
credentials that event flows use, and releases them when the last flow using
them is deleted. Sync on `flowUpdated` / `flowDeleted` is debounced.

**EVT-06 — Respect vendor deadlines. (MUST)**
If the vendor requires an answer within a deadline (Discord interactions
within 3 s, webhooks within a few seconds), the bridge acknowledges first and
lets the flow answer afterwards. Document the deadline in the README.

**EVT-07 — Webhook events verify the sender. (MUST)**
Events received over HTTP check the vendor's signature or secret before
firing any flow.

## 7. Errors

**ERR-01 — No raw vendor errors. (MUST)**
Every function body goes through `handle<Vendor>Error`, which turns vendor
errors into `RuntimeError`s. A stack trace or an SDK class name never reaches
the user.

**ERR-02 — Codes are stable and specific. (MUST)**
Error codes are upper snake and vendor-prefixed (NAME-02). Map the vendor
errors a user can fix (unknown id, missing permission, invalid input,
expired token) to their own codes; keep a generic
`<VENDOR>_API_ERROR_<code>` for the rest and a fallback per function
(`ERROR_SENDING_MESSAGE`). Codes are part of the contract (COMPAT-01).

**ERR-03 — Messages help the user fix it. (SHOULD)**
An error message says what went wrong and, where known, what to do
("Missing permissions: the bot needs *Manage Roles* in this server"). It
includes the vendor's message, never credentials.

**ERR-04 — Fail, don't fake. (MUST)**
A function that couldn't do its job throws. It never returns an empty object,
an empty list or `null` to signal failure. An empty list means "found
nothing".

## 8. Texts and presentation

**TEXT-01 — Every node is fully described. (MUST)**
Functions have `@Name`, `@Description`, `@Documentation`, `@DisplayMessage`
and `@DisplayIcon`; events and data types the subset they support. Every
parameter and setting has a name and a description.

**TEXT-02 — Consistent style. (MUST)**
Every text follows the style of its kind:

| Text | Style | Example |
|---|---|---|
| `@Name` | Sentence case, verb first for functions, no period | "Send message" |
| `@Description` | One sentence, ends with a period | "Send a message to a channel." |
| `@Documentation` | Markdown; behaviour, limits, what is returned | "Reads the latest messages … At most 100 per call." |
| `@DisplayMessage` | Short, interpolates the key parameters | "Send message to ${channelId}" |
| Parameter name | Sentence case, abbreviations as written | "Channel ID", "API token" |
| Parameter description | One sentence; for optional ones, what empty means | "Empty reads 50." |

**TEXT-03 — `en-US` first. (MUST)**
Every text exists in `en-US`. Further locales MAY be added, but never instead
of `en-US`.

**TEXT-04 — Icons. (SHOULD)**
Use the vendor's logo from simple-icons (`simple:<vendor>`) for every node of
an action. Use a `tabler:` icon only when the vendor has no simple-icon.

**TEXT-05 — Describe behaviour, not implementation. (SHOULD)**
Texts say what happens for the user ("Ignores messages sent by bots"), not how
(`"Calls POST /channels/{id}/messages"`).

## 9. Compatibility

Identifiers, parameter names and data type fields are stored in users' flows.
Changing them breaks flows that already exist.

**COMPAT-01 — These are the public contract. (MUST)**
Function, data type and event identifiers; parameter `runtimeName`s and event
setting identifiers, their order and optionality; data type field names and
types; error codes.

**COMPAT-02 — Breaking changes are avoided, and called out when unavoidable. (MUST)**
Breaking: renaming or removing anything in COMPAT-01, making an optional
parameter or setting required, changing a field's type, narrowing an enum.
If a break is unavoidable, the PR title and description say so.

**COMPAT-03 — Prefer additive changes. (SHOULD)**
Safe: new functions, events and data types; new optional parameters at the
end; new `.nullish()` fields; new enum values (consumers already handle
`"unknown"`, DATA-05).

**COMPAT-04 — Replace, then retire. (SHOULD)**
Instead of changing a node incompatibly, add a new one (`…V2` or a better
name), mark the old one as deprecated in its `@Description` and README, and
remove it in a later, announced release.

## 10. Security and privacy

**SEC-01 — Never log secrets. (MUST)**
Credentials, tokens and webhook secrets are never logged, never part of an
error message and never part of a payload.

**SEC-02 — Minimal personal data. (SHOULD)**
Don't log payloads that contain personal data. Data types expose the
personal fields a flow needs and no more (DATA-03).

**SEC-03 — Minimal vendor permissions. (SHOULD)**
Request only the scopes, intents and permissions the shipped nodes need, and
list them in the README.

**SEC-04 — No real data in the repository. (MUST)**
Tests and fixtures use made-up ids, tokens and names.

## 11. Packaging and documentation

**PKG-01 — Standard layout. (MUST)**
`package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`,
`Dockerfile`, `manifest.json`, `README.md`, `.gitignore`, `src/`, `test/`, as
created by [`create-action`][create-action]. Build output,
`node_modules`, `module.json` and `.env` are not committed.

**PKG-02 — Shared versions. (MUST)**
`@code0-tech/hercules` and `zod` match `discord-action`; the npm version is
pinned in `packageManager`. `@code0-tech/hercules` and the vendor SDK are
external in `vite.config.ts`; small libraries (zod, axios) MAY be bundled.

**PKG-03 — Registered in CI. (MUST)**
The action is listed in `.node-actions` in `.gitlab-ci.yml` and its image is
`ghcr.io/code0-tech/centaurus/ci-builds/<vendor>-action`.

**PKG-04 — One description. (MUST)**
The one-sentence description of the action is identical in `src/index.ts`,
`manifest.json` and `README.md`.

**PKG-05 — The README is the user manual. (MUST)**
It contains: the credential model, a functions table, an events table with
settings, the note that payloads always carry every field (DATA-01), the
vendor setup (scopes, intents, webhook URL, deadlines) and a table of
environment variables beyond the `HERCULES_*` defaults.

**PKG-06 — Tested. (MUST)**
`typecheck`, `test`, `build` and `hercules export` pass, and the export
counts match the registrations. Every function and event is in the metadata
tests, every data type has a mapper test, every error mapping and helper is
tested. See [`test-action`][test-action].

[skills]: https://github.com/code0-tech/centaurus/blob/main/.skills/README.md
[review-action]: https://github.com/code0-tech/centaurus/blob/main/.skills/review-action/SKILL.md
[create-action]: https://github.com/code0-tech/centaurus/blob/main/.skills/create-action/SKILL.md
[test-action]: https://github.com/code0-tech/centaurus/blob/main/.skills/test-action/SKILL.md
[discord-action]: https://github.com/code0-tech/centaurus/tree/main/actions/discord-action
