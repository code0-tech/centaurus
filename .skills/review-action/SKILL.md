---
name: review-action
description: Checklist to review a new or changed TypeScript action against the action design guidelines (structure, naming, credentials, payloads, errors, events, texts, compatibility, tests, docs) before opening or merging a PR. Use when reviewing action changes or finishing work on an action.
---

# Review an action

## Establish the baseline

Use the actual PR base ref or SHA as `$BASE`. Review `git diff "$BASE"...HEAD`,
including tooling and generated files. For local work also inspect staged,
unstaged and untracked changes. If the base is unavailable, state that limit.
Run `npm run lint -- <vendor>-action` from the root, compare findings with
the base and inspect targeted exceptions. Record failed or skipped checks.

## Trace behaviour

1. Read the [guidelines](../../docs/action-guidelines.md) for requirements
   and exceptions. Identify the credential and event models before applying
   CRED or EVT. Flag inconsistent examples for a decision.
2. Compare identifiers, parameters, defaults, returns, settings and schemas
   in both exports. Check error codes and replay a saved input (COMPAT).
3. Trace actual argument binding, permissions, validation, pagination, retries,
   and absent or unexpected vendor data. Check mapped keys and safe errors
   (FUNC, DATA, ERR, SEC).
4. Exercise one failing account or flow alongside a successful one. Interleave
   flow updates with pending starts, deletion and reconnects. Check listener,
   timer and cache cleanup. For REST events trace sender verification before
   dispatch and test rejected requests (EVT).
5. Inspect texts and README against real behaviour. Check CI registration,
   image, shared versions and externals (Hercules and the SDK). Review
   [test evidence](../test-action/SKILL.md) for the changed paths (TEXT, PKG).

## Report

Lead with regressions introduced or worsened by this diff, ordered by impact.
Give file and line, a concrete failing scenario, consequence and suggested fix.
Include a rule ID when applicable. Report genuine bugs even without a rule ID.
Separate existing findings, open decisions and missing evidence from regressions.
