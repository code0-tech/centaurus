import { Action } from "@code0-tech/hercules";

// Shared by registration and file handlers. Importing this module never starts a connection.
export const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "slack-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "localhost:50051",
    "code0-tech",
    "tabler:brand-slack",
    "Send messages and files, manage channels and start flows from Slack events and slash commands.",
    [{ code: "en-US", content: "Slack" }],
    []
)
