# Skills

Step-by-step instructions for working on the actions in this repository, written
for coding agents and humans alike. Each skill lives in its own folder with a
`SKILL.md` (frontmatter `name` + `description`, then the instructions).

New actions and nodes are generated, not copied:

```bash
npm run create -- <vendor>                                   # new action
npm run add -- <function|event|data-type> <name> --action <vendor>
```

The generator templates in [`scripts/action-cli/templates`](../scripts/action-cli/templates)
are the reference for the file skeleton; CI generates an action from them and
checks it passes typecheck, tests, build and lint.
[`actions/discord-action`](../actions/discord-action) is the reference for a
complete, real integration (mappers, error mapping, event bridge). When a
skill and these references disagree, fix the skill.

The rules behind the skills — what a good action looks like and why — are in
[`docs/action-guidelines.md`](../docs/action-guidelines.md). Skills say *how*,
the guidelines say *what* and *why*, and `review-action` checks the rules by ID.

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
