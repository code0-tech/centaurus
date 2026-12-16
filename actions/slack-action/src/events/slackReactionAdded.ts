import { Description, DisplayIcon, DisplayMessage, EventSetting, Identifier, Name, Signature } from "@code0-tech/hercules";

/**
 * Delivered over Slack Socket Mode by {@link SlackSocketManager}, not over HTTP.
 */
@Identifier("SlackReactionAdded")
@DisplayIcon("tabler:brand-slack")
@Name({ code: "en-US", content: "Slack reaction added" })
@Description({ code: "en-US", content: "Triggered when a member adds an emoji reaction to a message or file (reaction_added). Use it to drive approval and reaction-role flows." })
@DisplayMessage({ code: "en-US", content: "Slack reaction added" })
@Signature("(appToken: SLACK_APP_TOKEN, channelId?: TEXT, messageId?: TEXT): SLACK_REACTION_ADDED_EVENT_PAYLOAD")
@EventSetting({
    identifier: "appToken",
    name: [{ code: "en-US", content: "Slack app token" }],
    description: [
        {
            code: "en-US",
            content: "The app token (xapp-...) of the Slack app to listen with. Events arrive over Socket Mode.",
        },
    ],
    linkedDataTypeIdentifiers: ["SLACK_APP_TOKEN"],
})
@EventSetting({
    identifier: "channelId",
    name: [{ code: "en-US", content: "Channel ID" }],
    description: [
        {
            code: "en-US",
            content: "Only trigger for the channel of the message reacted to, e.g. C0123456789. Leave empty to trigger for every channel.",
        },
    ],
    linkedDataTypeIdentifiers: ["TEXT"],
    optional: true,
})
@EventSetting({
    identifier: "messageId",
    name: [{ code: "en-US", content: "Message ID" }],
    description: [
        {
            code: "en-US",
            content:
                "Only trigger for reactions to this message. Paste its Slack link to match the channel and message, or enter its timestamp (1712345678.123456) and set Channel ID separately. Leave empty to trigger for every message.",
        },
    ],
    linkedDataTypeIdentifiers: ["TEXT"],
    optional: true,
})
export class SlackReactionAdded {}
