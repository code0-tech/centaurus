import {
    Description,
    DisplayIcon,
    DisplayMessage,
    Documentation,
    EventSetting,
    Identifier,
    Name,
    Signature,
} from "@code0-tech/hercules";

/**
 * Delivered over Slack Socket Mode by {@link SlackSocketManager}, not over HTTP.
 * The commands themselves are registered in the Slack app configuration, not here.
 */
@Identifier("SlackSlashCommand")
@DisplayIcon("tabler:brand-slack")
@Name({ code: "en-US", content: "Slack slash command" })
@Description({ code: "en-US", content: "Triggered when one of the app's slash commands is invoked. Reply by posting to the payload's response_url or with slackPostMessage." })
@Documentation({
    code: "en-US",
    content:
        "Slash commands are registered in the Slack app itself, not in the flow: open the app on https://api.slack.com/apps, go to *Slash Commands* → *Create New Command* and enter the command (e.g. `/deploy`) with a short description. With Socket Mode enabled no Request URL is needed. Reinstall the app to the workspace afterwards.\nEvery command of the app triggers this event; set the *Command* setting to react to one command only.",
})
@DisplayMessage({ code: "en-US", content: "Slack slash command" })
@Signature("(appToken: SLACK_APP_TOKEN, command?: TEXT, channelId?: TEXT): SLACK_SLASH_COMMAND_PAYLOAD")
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
    identifier: "command",
    name: [{ code: "en-US", content: "Command" }],
    description: [
        {
            code: "en-US",
            content:
                "Only trigger for this command, e.g. /deploy (the leading slash is optional). It must be registered under Slash Commands in the Slack app. Leave empty to trigger for every command of the app.",
        },
    ],
    linkedDataTypeIdentifiers: ["TEXT"],
    optional: true,
})
@EventSetting({
    identifier: "channelId",
    name: [{ code: "en-US", content: "Channel ID" }],
    description: [
        {
            code: "en-US",
            content: "Only trigger for the channel the command was invoked in, e.g. C0123456789. Leave empty to trigger for every channel.",
        },
    ],
    linkedDataTypeIdentifiers: ["TEXT"],
    optional: true,
})
export class SlackSlashCommand {}
