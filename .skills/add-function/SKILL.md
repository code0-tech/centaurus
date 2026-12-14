---
name: add-function
description: Add or change a runtime function (a node a flow calls) in a TypeScript action — decorators, signature, parameters, error handling, registration and tests. Use when an action should be able to do something new, or an existing node's inputs/outputs change.
---

# Add a runtime function

A runtime function is one node in the flow editor. It is a class with hercules
decorators that describe the node, and a `run()` method that executes it.

Reference: `actions/discord-action/src/functions/messaging/discordSendMessage.ts`.

Rules: [`docs/action-guidelines.md`](../../docs/action-guidelines.md), sections NAME, FUNC, ERR, TEXT and COMPAT.

## 0. Inspect the existing action

Compare a sibling node, its exported contract, registration, tests and README.
For changes, edit these together and preserve saved flows (COMPAT). For a new
node in a compatible scaffold with `CREDENTIAL`, `get<Vendor>Client` and
`@codezero:` markers, preview from the repository root with `--dry-run`,
then repeat without that flag. Otherwise follow the same registration and
test steps manually in the local layout. Do not regenerate the action.

```bash
npm run add -- function sendMessage --action telegram --group messaging --returns TELEGRAM_MESSAGE --dry-run
```

Without `--dry-run` this creates the class below with the credential as its only parameter,
registers it in `src/index.ts`, adds it to the `functions` list in
`test/index.test.ts` and a row to the README. The return type defaults to the
data type of the noun (`getMessages` → `TELEGRAM_MESSAGE[]`) and is created if
it doesn't exist. Then fill in the TODOs: further parameters,
`@Documentation`, the body. Use `--returns void` for operations with no result.
For configured actions follow Twilio's context lookup and omit the per-call
credential in the example below. Preserve existing authentication and validation.

## 1. Name it

| What | Convention | Example |
|---|---|---|
| File | `src/functions/<group>/<vendor><Verb><Noun>.ts` | `functions/messaging/discordSendMessage.ts` |
| Class | `<Vendor><Verb><Noun>Function` | `DiscordSendMessageFunction` |
| `@Identifier` | `<vendor><Verb><Noun>` (camelCase, globally unique — always prefix the vendor) | `discordSendMessage` |
| Error fallback code | `ERROR_<VERB>ING_<NOUN>` | `ERROR_SENDING_MESSAGE` |

Verbs: `get` (one, by id), `get…s` (list), `create`, `update`, `delete`,
`send`, `add…To…`, `remove…From…`. Use the vendor's nouns, but plain English
where the vendor's term is obscure (Discord "guild" is shown as "server").

## 2. Write the class

```ts
import { Description, DisplayIcon, DisplayMessage, Documentation, Identifier, Name, Parameter, Signature } from "@code0-tech/hercules";
import { getVendorClient } from "../../client.js";
import { handleVendorError, mapVendorMessage } from "../../helpers.js";
import { VendorMessageType } from "../../data_types/vendorMessage.js";

@Identifier("vendorSendMessage")
@Signature("(apiToken: string, channelId: string, content: string, silent?: boolean): VENDOR_MESSAGE")
@Name({ code: "en-US", content: "Send message" })
@DisplayIcon("simple:vendor")
@DisplayMessage({ code: "en-US", content: "Send message to ${channelId}" })
@Documentation({ code: "en-US", content: "Longer explanation: what it does, limits, what is returned." })
@Description({ code: "en-US", content: "Send a message to a channel." })
@Parameter({
    runtimeName: "apiToken",
    name: [{ code: "en-US", content: "API token" }],
    description: [{ code: "en-US", content: "The token of the Vendor account that sends the message." }],
})
@Parameter({
    runtimeName: "channelId",
    name: [{ code: "en-US", content: "Channel ID" }],
    description: [{ code: "en-US", content: "The ID of the target channel." }],
})
@Parameter({
    runtimeName: "content",
    name: [{ code: "en-US", content: "Content" }],
    description: [{ code: "en-US", content: "The text of the message." }],
})
@Parameter({
    runtimeName: "silent",
    name: [{ code: "en-US", content: "Silent" }],
    description: [{ code: "en-US", content: "Send without a notification. Defaults to false." }],
    optional: true,
})
export class VendorSendMessageFunction {
    async run(
        _context: unknown,
        apiToken: string,
        channelId: string,
        content: string,
        silent?: boolean
    ): Promise<VendorMessageType> {
        try {
            const client = await getVendorClient(apiToken);
            const message = await client.messages.send(channelId, { content, silent: silent ?? false });
            return mapVendorMessage(message);
        } catch (error) {
            return handleVendorError(error, "ERROR_SENDING_MESSAGE", "Failed to send the message.");
        }
    }
}
```

### Rules

- **`@Signature` is the contract.** TypeScript-like:
  `(name: type, optional?: type): RETURN`. Types are `string`, `number`,
  `boolean`, or a data type identifier (`VENDOR_MESSAGE`), arrays as `TYPE[]`.
  Return `void` only if there is really nothing to return — prefer returning
  the affected object (e.g. delete returns the deleted message).
- **One `@Parameter` per signature parameter, in the same order**, with the
  same `runtimeName`. `run()` takes `context` first, then the parameters in
  that order. Optional parameters get `optional: true`, `?` in the signature
  and `?` in `run()`.
- **Per-call model only.** The first parameter is the credential, required
  (discord: `botToken`). Same name in every function and event of the action.
- **Context.** Name it `_context: unknown` when unused. Use
  `context: FunctionContext` only when reading action configuration
  (`context.matchedConfig.findConfig("<id>")`).
- **Texts.** `@Name` is short and in sentence case ("Send message").
  `@Description` is one sentence. `@Documentation` may be longer and use
  markdown. `@DisplayMessage` is what the node shows on the canvas and may
  interpolate parameters with `${name}`. Locale is `en-US`.
- **Errors.** Never let a raw vendor error escape: wrap the body in
  `try/catch` and route through `handle<Vendor>Error`, which throws a
  `RuntimeError` with an upper-snake code prefixed with the vendor
  (`DISCORD_UNKNOWN_CHANNEL`). Validation errors on input are `RuntimeError`s
  too (e.g. `DISCORD_EMPTY_MESSAGE`).
- **Output.** Always return through a `map<Vendor><Noun>` mapper so every field
  of the data type is present (see `add-data-type`). Lists return
  `map(...)` over the results and filter out `null`s the vendor returns for
  inaccessible items.
- **Inputs.** Apply FUNC-03 per parameter. Preserve message whitespace and
  explicit clears. Map failures to trusted messages without raw SDK details.
- Keep vendor-specific logic (building payloads, pagination, limits) in
  `helpers.ts` so it can be unit-tested without the class.

## 3. Register it

In `src/index.ts`: import the class and add
`action.registerRuntimeFunction(<Class>);` next to the others of its group.

## 4. Test and document

- Add the class to the `functions` list in `test/index.test.ts` (credential and
  parameter checks run automatically; `npm run add` does this) and test any new helper — see
  [`test-action`](../test-action/SKILL.md).
- Add a row to the **Functions** table in the action's `README.md`.

## Changing an existing function

- Renaming `@Identifier` or a parameter's `runtimeName`, removing a
  parameter, or making an optional parameter required **breaks existing flows**.
  Add a distinct replacement and keep the original registered.
- Append optional inputs only with compatible defaults.
- Keep signature, `@Parameter` list, `run()` and README in sync. The
  metadata test checks names and arity. Test argument binding with a fake client.
