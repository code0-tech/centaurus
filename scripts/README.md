# Shared monorepo scripts

Tooling shared by every action under [`actions/`](../actions). Run from within
an action directory using a relative path (`../../scripts/...`), or from the
repo root via the root `package.json` scripts.

## OpenAPI → zod schema generation

Two composable steps turn a vendor's OpenAPI spec into a typed zod schema module
for an action. Any action that exposes data types from an OpenAPI spec (Stripe,
Shopify, etc.) can reuse them — nothing is vendor-specific.

### `openapi-filter.mjs`

Reduces a large OpenAPI document to just the resources an action exposes plus
everything they reference, so nested objects stay fully typed instead of
collapsing to untyped passthrough objects.

```
node ../../scripts/openapi-filter.mjs <input-spec.(json|yaml)> <output.json> \
     --roots <name,name,...> [--depth <n|infinity>] [--rename <old>=<new> ...]
```

- `--roots` — comma-separated component schema names the action exposes.
- `--depth` — how many `$ref` hops from a root to keep (default `infinity`,
  i.e. the full transitive closure; `$refs` beyond the horizon are stubbed as
  untyped objects). Lower it to trade completeness for a smaller output.
- `--rename <old>=<new>` (repeatable) — give an awkwardly-named component a
  stable identifier before roots are resolved (e.g. Twilio's
  `api.v2010.account.message`=`TwilioMessage`).
- YAML specs (`.yaml`/`.yml`) are accepted; the parser (`yaml` or `js-yaml`) is
  loaded from the action's `node_modules`, so add one as a devDependency. Output
  is always JSON.

### `openapi-to-zod.mjs`

Converts every schema under `components.schemas` into a zod schema.

```
node ../../scripts/openapi-to-zod.mjs <input-spec.json> <output.ts>
```

- Each schema becomes a `z.lazy(() => ...)` named const; every `$ref` becomes a
  reference to that const. Lazy evaluation resolves circular references without
  inlining, so memory stays O(number of schemas). (This is why we do not use
  `openapi-zod-client`, which OOMs expanding large circular specs like Stripe's.)
- Handles the full OpenAPI 3.0/3.1 Schema Object: `$ref`, `type` (incl. `null`
  and type arrays), `enum`, `const`, `allOf`/`anyOf`/`oneOf`/`not`, object shapes
  (`properties`/`required`/`additionalProperties`/`patternProperties`) and array
  shapes (`items`/`prefixItems`).
- Value constraints and annotations are recognized but not enforced (they never
  change the type). Any keyword that is neither handled nor ignored **throws**,
  so a new spec construct fails generation loudly instead of emitting a wrong
  schema.

### Wiring it into an action

Add a `generate:*-schemas` script to the action's `package.json`, e.g.:

```json
"generate:stripe-schemas": "curl -fsSL --create-dirs -o schemas/stripe-openapi.json <spec-url> && node ../../scripts/openapi-filter.mjs schemas/stripe-openapi.json schemas/stripe-openapi.filtered.json --roots customer,payment_intent,refund,charge && node ../../scripts/openapi-to-zod.mjs schemas/stripe-openapi.filtered.json src/generated/stripe-schemas.ts"
```

The generated file is committed, so this is a dev-time script — it is not run
during Docker builds or CI.

## `for-each-action.mjs`

Runs an npm script in every action that defines it (used by the root
`typecheck` / `build` / `test` scripts).

```
node scripts/for-each-action.mjs <script>
```

## Action linter

`lint-actions.mjs` checks TypeScript actions against
[`docs/action-guidelines.md`](../docs/action-guidelines.md). Every finding
names the rule it checks.

```
npm run lint                               # every TypeScript action
npm run lint -- discord-action smtp-action # selected actions
npm run lint -- --report                   # survey: always exit 0
npm run lint -- --json                     # machine-readable output
npm run lint -- --no-install               # don't install missing dependencies
npm run test:lint                          # tests of the rules themselves
```

It works in three stages:

1. **Contract** — runs `hercules export` and checks the exported module:
   naming and prefixes, credential parameters, signature vs. parameters,
   event filters and payloads, texts, icons (NAME, CRED, FUNC, EVT, TEXT).
   Identifiers are also checked for duplicates across all actions (NAME-06).
2. **Repository** — files, `package.json`, shared versions, vite externals,
   CI registration, manifest, description and README (PKG).
3. **Sources** — heuristics over `src/`: error handling in `run()`, error
   code names, credentials read from env, secrets in logs (ERR, NAME, CRED,
   SEC).

MUST rules are errors and fail the run, SHOULD rules are warnings. Exceptions
go into the action's `package.json` with a reason:

```json
"lint": {
  "ignore": {
    "TEXT-04": "The vendor has no simple-icon.",
    "EVT-01": { "reason": "…", "targets": ["SomeEventIdentifier"] }
  }
}
```

The rules live in `lint/rules.mjs` as pure functions; `lint-actions.mjs` only
loads the data. Rust actions are not linted yet.

## Action generator

`action-cli.mjs` creates actions and adds nodes to them, so that new code
starts out passing typecheck, tests, build and the linter.

```
npm run create -- telegram --sdk telegraf --credential botToken   # new action
npm run create -- mailer --no-events                              # without event bridge / src/events
npm run add -- data-type message --action telegram
npm run add -- function sendMessage --action telegram --group messaging
npm run add -- function deleteChat --action telegram --returns void
npm run add -- event messageCreated --action telegram
npm run test:cli                                                  # unit tests + smoke test
```

`create` asks for what isn't given as a flag (`--yes` or no terminal: use the
defaults), writes the action from `action-cli/templates/action`, adds it to
`.node-actions` in `.gitlab-ci.yml`, runs `npm install` (with the SDK) and the
linter. The credential is always passed per call: the first, required
parameter of every function and setting of every event (CRED-01). `--dry-run`
shows what would be written; `--no-install` skips install and lint.

`add` generates a node from `action-cli/templates/nodes` and inserts imports,
registrations, test entries and README rows above the `@codezero:<name>`
marker comments of the generated files. A function's return type and an
event's payload default to the data type of the noun (`getMessages` →
`<VENDOR>_MESSAGE[]`) and are created when missing. It only works in actions
created with `create` (`CREDENTIAL` in client.ts, markers present).

- `action-cli/generate.mjs` — the generators, on an in-memory file system so
  `--dry-run` and the tests see exactly what would be written
- `action-cli/generate.test.mjs` — unit tests (`node --test`)
- `action-cli/smoke-test.mjs` — creates `actions/smoketest-action`, adds every
  kind of node, runs install, typecheck, test, build and lint, and removes it
  again (`--keep` to inspect it). Runs in CI as `test-action-cli`.

