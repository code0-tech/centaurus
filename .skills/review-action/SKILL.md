---
name: review-action
description: Checklist to review a new or changed TypeScript action against the action design guidelines (structure, naming, credentials, payloads, errors, events, texts, compatibility, tests, docs) before opening or merging a PR. Use when reviewing action changes or finishing work on an action.
---

# Review an action

Go through the list for every action the change touches
(`git diff --stat main...HEAD -- actions/`). Each item names the rule in
[`docs/action-guidelines.md`](../../docs/action-guidelines.md) it checks; the
rule explains the why and the allowed exceptions. Reference for "how it should
look": `actions/discord-action`.

**Start with the linter** — it checks most of the structure, naming,
contract, text and packaging items below mechanically:

```bash
npm run lint -- <vendor>-action
```

Report its errors as they are, check every `lint.ignore` in the action's
`package.json` has a convincing reason, and then go through the list for what
a machine can't judge (scope, behaviour, events, compatibility, wording).

**Report** every failed item as `<RULE-ID> <file>:<line> — <what is wrong>`,
e.g. `DATA-01 src/helpers.ts:42 — mapSlackUser leaves out "avatar"`. A
deviation from a SHOULD rule is fine if the PR explains it; a MUST rule needs
a fix or an explicit reason in the PR.

## Structure and packaging

- [ ] **PKG-01** Standard layout; no `dist/`, `node_modules/`, `module.json`
      or `.env` committed.
- [ ] **PKG-02** Package name `@code0-tech/<vendor>-action`, npm pinned in
      `packageManager`, scripts `dev`, `typecheck`, `build`, `test`, `start`;
      `@code0-tech/hercules` and `zod` match `discord-action`; every runtime
      dependency is external in `vite.config.ts`.
- [ ] **PKG-03** Listed in `.node-actions` in `.gitlab-ci.yml` (and only
      there); `manifest.json` identifier `<vendor>-action`, image
      `ghcr.io/code0-tech/centaurus/ci-builds/<vendor>-action`.
- [ ] **PKG-04** Description identical in `index.ts`, `manifest.json` and
      README.

## Scope

- [ ] **SCOPE-02** Nodes model user intents, not API endpoints; no intent is
      split over several nodes without reason.
- [ ] **SCOPE-03** Every shipped node is complete (texts, errors, tests,
      README row).
- [ ] **SCOPE-04** Things that happen at the vendor are events, not
      functions a flow has to poll.

## Naming

- [ ] **NAME-01 / NAME-02** All identifiers and error codes vendor-prefixed
      with the right casing. Files and classes follow the skills:
      `functions/<group>/<vendor><Verb><Noun>.ts` (`…Function`),
      `data_types/<vendor><Noun>.ts` (`…Schema`, `…Type`),
      `events/<vendor><Noun><PastTenseVerb>.ts` (class = identifier).
- [ ] **NAME-03** Function verbs from the shared list, or a reason for a
      vendor verb.
- [ ] **NAME-05** Id parameters are called `<noun>Id`.

## Credentials

- [ ] **CRED-01** Credential is the first, required parameter of every
      function and first setting of every event, same name everywhere
      (or **CRED-02** action configuration, not mixed).
- [ ] **CRED-03** No credentials read from env.
- [ ] **CRED-04** Clients cached per credential, failed logins not cached.
- [ ] **CRED-05** Empty credential fails before a network call.

## Functions

- [ ] **FUNC-01** `@Signature`, `@Parameter` list and `run()` agree in names,
      order and optionality.
- [ ] **FUNC-02** Write operations return the affected object.
- [ ] **FUNC-03 / FUNC-04** Inputs trimmed / cleaned, empty optional input
      behaves like unset, impossible input rejected before the vendor call.
- [ ] **FUNC-05 / FUNC-06** Unbounded lists have a clamped `limit` with
      documented default and maximum; paging via explicit cursor parameters.
- [ ] **FUNC-07** Non-idempotent behaviour documented; vendor idempotency
      keys used where offered.

## Data types

- [ ] **DATA-01** Every returned value / payload goes through a mapper that
      fills **every** schema field (`null` instead of missing).
- [ ] **DATA-02** Optional fields are `.nullish()`.
- [ ] **DATA-04** camelCase fields, string ids, ISO timestamps.
- [ ] **DATA-05** Vendor enums map unknown values to `"unknown"`.
- [ ] **DATA-06** Nested objects reuse existing data types; nested types are
      registered before the types that use them.

## Events

- [ ] **EVT-01** Filter settings optional, empty matches all, and the
      description says so.
- [ ] **EVT-02** Payload is a data type, mapped with the same mapper as the
      functions.
- [ ] **EVT-03** The action ignores its own output where that could loop,
      and `@Description` says what is ignored.
- [ ] **EVT-04** Listeners never throw out of a vendor callback; flows fired
      with `Promise.allSettled`.
- [ ] **EVT-05** Listeners follow the flows (opened and released on flow
      changes, debounced).
- [ ] **EVT-06 / EVT-07** Vendor deadlines met and documented; webhooks
      verify the sender.

## Errors

- [ ] **ERR-01** Every function body goes through `handle<Vendor>Error`.
- [ ] **ERR-02** User-fixable vendor errors have their own codes; generic and
      fallback codes exist.
- [ ] **ERR-04** Failures throw; no empty object / list / `null` on error.

## Texts

- [ ] **TEXT-01** Every node has `@Name`, `@Description`, `@DisplayMessage`,
      `@DisplayIcon`; functions also `@Documentation`; every parameter and
      setting has a name and description.
- [ ] **TEXT-02 / TEXT-03** Style table followed, `en-US` present, texts
      describe the behaviour correctly.
- [ ] **TEXT-04** Same `simple:<vendor>` icon on every node.

## Compatibility

- [ ] **COMPAT-01 / COMPAT-02** No breaking change to identifiers, parameter
      `runtimeName`s, setting identifiers, data type fields or error codes —
      or it is called out in the PR title and description. Check with
      `git diff main...HEAD -- actions/<vendor>-action/src`.

## Security

- [ ] **SEC-01** No credentials in logs, error messages or payloads.
- [ ] **SEC-02** No `console.log` of payloads with personal data.
- [ ] **SEC-03** README lists the vendor scopes / intents needed, no more
      requested.
- [ ] **SEC-04** No real tokens, ids or personal data in fixtures.

## Tests and docs

- [ ] **PKG-06** [`test-action`](../test-action/SKILL.md) checks pass:
      `typecheck`, `test`, `build`, `hercules export` counts match the
      registrations; metadata tests list every function and event; a mapper
      test exists for every data type; new helpers and error mappings are
      tested.
- [ ] **PKG-05** README: credential model, functions table, events table
      (with settings), the "payloads always carry every field" note, vendor
      setup (scopes, intents, webhooks, deadlines), ENV table.
