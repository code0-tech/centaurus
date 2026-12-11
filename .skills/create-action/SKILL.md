---
name: create-action
description: Scaffold a new TypeScript action under actions/<vendor>-action with `npm run create` (package.json, vite, tsconfig, Dockerfile, manifest, index.ts, client, helpers, event bridge, README, tests, CI entry). Use when starting a new integration for a vendor or service.
---

# Create a new action

An action is a standalone service that registers data types, runtime functions
and events with the runtime and executes them. Every action lives in
`actions/<vendor>-action/` and ships as its own container image.

Don't copy files by hand — the generator creates an action that passes
typecheck, tests, build and `npm run lint` from the start.

Rules: [`docs/action-guidelines.md`](../../docs/action-guidelines.md), sections SCOPE, CRED and PKG.

## 1. Decide before you generate

Write these down (in the PR description or as a comment to the user) first:

- **Vendor** — lowercase letters and digits (`telegram`), becomes
  `actions/<vendor>-action` and the prefix of every identifier.
- **Display name** — how the vendor spells itself (`WooCommerce`). If it is
  one word, it also becomes the class prefix (`getWooCommerceClient`).
- **Vendor SDK** — prefer the vendor's official Node SDK (`telegraf`,
  `twilio`, …). Leave it empty to use `fetch`.
- **Credential** — its parameter name (`apiToken`, `botToken`,
  `accessToken`). The credential is always passed per call: the **first,
  required parameter of every function and the first setting of every event**,
  same name everywhere, so one running action serves any number of accounts
  and the action itself has no configuration (CRED-01).
- **Events** — does anything at the vendor start flows? Default yes; without
  events there is no event bridge and no `src/events/`.
- **Scope of the first version** — a list of functions (verb + noun, e.g.
  `sendMessage`, `getChannels`), the data types they return, and the events.
  Start with the most common read + write operations; don't mirror the whole API.

## 2. Generate the action

From the repo root:

```bash
npm run create -- telegram --name Telegram --sdk telegraf --credential botToken
npm run create -- mailer --no-events              # an action without events
npm run create -- telegram --yes --dry-run        # show what would be written
```

Without the flags it asks for them interactively; with `--yes` (or without a
terminal, as an agent) it uses the defaults for everything not given:

| Option | Default |
|---|---|
| `--name` | the vendor, capitalised |
| `--sdk` | none (`fetch`) |
| `--icon` | `simple:<vendor>` |
| `--credential` | `apiToken` (name of the credential parameter / setting) |
| `--description` | `<Name> integration.` |
| `--no-events` | events enabled |
| `--no-install` | runs `npm install` (with the SDK) and the linter |

It creates:

```
actions/<vendor>-action/
├── .gitignore, Dockerfile, manifest.json, package.json, tsconfig.json, vite.config.ts
├── README.md               # credential, functions / events tables, setup, ENV
├── src/
│   ├── index.ts            # creates the Action (no configuration), registrations
│   ├── client.ts           # CREDENTIAL name + get<Vendor>Client, cached per credential
│   ├── helpers.ts          # handle<Vendor>Error, cleanString, mappers
│   ├── eventBridge.ts      # unless --no-events: one listener per credential in use, fireEvent
│   └── events/             # unless --no-events
└── test/
    └── index.test.ts       # registration, credential-first, signature tests
```

and adds the action to `.node-actions` in `.gitlab-ci.yml`. Versions of
`@code0-tech/hercules`, `zod` and the dev dependencies are copied from
`discord-action` (PKG-02).

The generated files contain `@codezero:<name>` marker comments. `npm run add`
inserts new imports, registrations, test entries and README rows above them —
**keep the markers**.

## 3. Fill in the vendor specifics

- `src/client.ts`: replace the `<Vendor>Client` placeholder with the SDK
  client and create it in `createClient` (verify the credential if the SDK
  allows it). Drop idle clients if the SDK holds connections open.
- `src/helpers.ts`: map the vendor errors a user can fix to their own codes in
  `handle<Vendor>Error` (ERR-02).
- `src/eventBridge.ts` (with events): start the vendor listener per credential
  in `startListener` and call `fireEvent(...)` for every update.
- The description: one sentence, identical in `src/index.ts`,
  `manifest.json` and `README.md` (PKG-04).
- `README.md`: the **Setup** section (where to get the credential, scopes,
  webhooks).

## 4. Add data types, functions and events

```bash
npm run add -- data-type message --action telegram
npm run add -- function sendMessage --action telegram
npm run add -- event messageCreated --action telegram
```

Then follow [`add-data-type`](../add-data-type/SKILL.md),
[`add-function`](../add-function/SKILL.md) and
[`add-event`](../add-event/SKILL.md) to fill in the generated TODOs.

## 5. Verify

Run [`test-action`](../test-action/SKILL.md) (including
`npm run lint -- <vendor>-action`), then
[`review-action`](../review-action/SKILL.md). Also add the action to the root
`README.md` wherever actions are listed.
