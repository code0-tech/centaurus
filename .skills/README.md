# Skills

Step-by-step instructions for working on the actions in this repository, written
for coding agents and humans alike. Each skill lives in its own folder with a
`SKILL.md` (frontmatter `name` + `description`, then the instructions).

The [guidelines](../docs/action-guidelines.md) define requirements and
exceptions. Skills describe procedures, [templates](../scripts/action-cli/templates)
supply examples and [lint](../scripts/lint-actions.mjs) checks selected rules.
Flag conflicts for a decision with the rule and example locations.

For a new TypeScript action, choose the authentication and delivery model first.
From the repository root, preview the generated per-call scaffold with
`npm run create -- telegram --yes --dry-run`. For a generated action preview
a new node with `npm run add -- function sendMessage --action telegram --dry-run`.
Inspect the paths and rerun without `--dry-run` to write.

For an existing action, identify a sibling node, its registrations, tests and
README entry. Preserve the contract and follow that layout manually if the
client, delivery model or markers differ. Never recreate the action to add a node.
See [Discord](../actions/discord-action) for persistent listeners,
[Twilio](../actions/twilio-action) for configuration and
[Stripe](../actions/stripe-action/src/events) for REST adapter events.

| Skill | Use it to |
|---|---|
| [`create-action`](create-action/SKILL.md) | Scaffold a new TypeScript action with `npm run create` and wire it into CI. |
| [`add-function`](add-function/SKILL.md) | Add a runtime function (a node a flow calls). |
| [`add-data-type`](add-data-type/SKILL.md) | Add a data type, hand-written or generated from an OpenAPI spec. |
| [`add-event`](add-event/SKILL.md) | Add an event (a trigger that starts a flow) and fire it. |
| [`test-action`](test-action/SKILL.md) | Write and run the tests, typecheck, build and module export of an action. |
| [`review-action`](review-action/SKILL.md) | Check an action against the conventions before opening a PR. |

Typical order for a new integration: `create-action` → `add-data-type` →
`add-function` / `add-event` → `test-action` → `review-action`.

The skills cover TypeScript actions. The Rust actions (`cron-action`,
`rest-action`, `mcp-action`) use `hercules-sdk` and are not covered yet.
