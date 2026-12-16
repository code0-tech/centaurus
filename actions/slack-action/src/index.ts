import "reflect-metadata"
import { setTimeout as wait } from "node:timers/promises"
import type { NatsConnection } from "@nats-io/transport-node"
import { Action, CodeZeroEvent, isExportMode } from "@code0-tech/hercules"

import { SlackAppTokenDataType, SlackBotTokenDataType } from "./data_types/slackTokens.js"
import { SlackEmbedDataType, SlackEmbedFieldDataType } from "./data_types/slackEmbed.js"
import { SlackChannelDataType } from "./data_types/slackChannel.js"
import { SlackFileDataType } from "./data_types/slackFile.js"
import { SlackMessageDataType } from "./data_types/slackMessage.js"
import { SlackReactionDataType } from "./data_types/slackReaction.js"
import { SlackUserDataType } from "./data_types/slackUser.js"
import { SlackAppMentionEventPayload } from "./data_types/slackAppMentionEventPayload.js"
import { SlackChannelCreatedEventPayload } from "./data_types/slackChannelCreatedEventPayload.js"
import { SlackMessagePostedEventPayload } from "./data_types/slackMessagePostedEventPayload.js"
import { SlackReactionAddedEventPayload } from "./data_types/slackReactionAddedEventPayload.js"
import { SlackSlashCommandPayload } from "./data_types/slackSlashCommandPayload.js"

import { AddReactionFunction } from "./functions/addReactionFunction.js"
import { CreateChannelFunction } from "./functions/createChannelFunction.js"
import { DeleteMessageFunction } from "./functions/deleteMessageFunction.js"
import { GetUserByEmailFunction } from "./functions/getUserByEmailFunction.js"
import { InviteToChannelFunction } from "./functions/inviteToChannelFunction.js"
import { PostMessageFunction } from "./functions/postMessageFunction.js"
import { ReplyInThreadFunction } from "./functions/replyInThreadFunction.js"
import { SendDirectMessageFunction } from "./functions/sendDirectMessageFunction.js"
import { SetChannelTopicFunction } from "./functions/setChannelTopicFunction.js"
import { UpdateMessageFunction } from "./functions/updateMessageFunction.js"
import { UploadFileFunction } from "./functions/uploadFileFunction.js"

import { SlackAppMentioned } from "./events/slackAppMentioned.js"
import { SlackChannelCreated } from "./events/slackChannelCreated.js"
import { SlackMessagePosted } from "./events/slackMessagePosted.js"
import { SlackReactionAdded } from "./events/slackReactionAdded.js"
import { SlackSlashCommand } from "./events/slackSlashCommand.js"
import { connectRelay, slackRelay } from "./relay.js"
import { SlackSocketManager } from "./socketMode.js"

const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "slack-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "localhost:50051",
    "code0-tech",
    "tabler:brand-slack",
    "Slack integration: post and update messages, react to Slack events, and drive channel, user and file operations via the Slack Web API.",
    [{ code: "en-US", content: "Slack" }],
    []
)

action.registerDataTypeClass(SlackBotTokenDataType)
action.registerDataTypeClass(SlackAppTokenDataType)
action.registerDataTypeClass(SlackEmbedFieldDataType)
action.registerDataTypeClass(SlackEmbedDataType)
action.registerDataTypeClass(SlackChannelDataType)
action.registerDataTypeClass(SlackFileDataType)
action.registerDataTypeClass(SlackMessageDataType)
action.registerDataTypeClass(SlackReactionDataType)
action.registerDataTypeClass(SlackUserDataType)
action.registerDataTypeClass(SlackAppMentionEventPayload)
action.registerDataTypeClass(SlackChannelCreatedEventPayload)
action.registerDataTypeClass(SlackMessagePostedEventPayload)
action.registerDataTypeClass(SlackReactionAddedEventPayload)
action.registerDataTypeClass(SlackSlashCommandPayload)

action.registerRuntimeFunction(PostMessageFunction)
action.registerRuntimeFunction(ReplyInThreadFunction)
action.registerRuntimeFunction(UpdateMessageFunction)
action.registerRuntimeFunction(DeleteMessageFunction)
action.registerRuntimeFunction(AddReactionFunction)
action.registerRuntimeFunction(SendDirectMessageFunction)
action.registerRuntimeFunction(UploadFileFunction)
action.registerRuntimeFunction(CreateChannelFunction)
action.registerRuntimeFunction(InviteToChannelFunction)
action.registerRuntimeFunction(GetUserByEmailFunction)
action.registerRuntimeFunction(SetChannelTopicFunction)

action.registerRuntimeEventClass(SlackMessagePosted)
action.registerRuntimeEventClass(SlackAppMentioned)
action.registerRuntimeEventClass(SlackReactionAdded)
action.registerRuntimeEventClass(SlackChannelCreated)
action.registerRuntimeEventClass(SlackSlashCommand)

if (!isExportMode()) {
    const sockets = new SlackSocketManager(action)
    const authToken = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN ?? ""
    const relayUrl = process.env.SLACK_NATS_URL
    let relay: NatsConnection | undefined
    let stopping = false

    // A stream can also emit errors for individual requests. Only reconnect when
    // connect() actually returns (clean EOF) or rejects (transport failure).
    action.on(CodeZeroEvent.error, (error: Error) => console.error("Aquila error:", error.message))
    async function runAquila() {
        while (!stopping) {
            try {
                await action.connect(authToken)
            } catch (error) {
                console.error("Aquila stream failed:", error instanceof Error ? error.message : error)
            }
            // Aquila replays the current flows on login, without tombstones for
            // flows that disappeared while the stream was down.
            action.flows.clear()
            sockets.sync()
            console.log("Aquila stream closed, reconnecting in 5s.")
            await wait(5000)
        }
    }

    async function runRelay(url: string) {
        while (!stopping) {
            try {
                relay = await connectRelay(url)
                if (stopping) return
                sockets.start(slackRelay(relay, action.identifier))
                // Permission errors can leave the NATS connection open but unable to deliver.
                for await (const status of relay.status()) {
                    if (status.type === "error") {
                        console.error("Slack relay server rejected a request. Check NATS permissions.")
                        break
                    }
                }
            } catch {
                // Connection errors can contain credentials from the server URL.
                console.error("Slack relay connection failed.")
            } finally {
                await sockets.stop()
                await relay?.close()
                relay = undefined
            }
            if (stopping) return
            console.log("Slack relay disconnected, reconnecting in 5s.")
            await wait(5000)
        }
    }

    if (relayUrl) void runRelay(relayUrl)
    else sockets.start()
    void runAquila()

    for (const signal of ["SIGTERM", "SIGINT"] as const) {
        process.once(signal, () => {
            stopping = true
            Promise.all([sockets.stop(), relay?.close()]).finally(() => process.exit(0))
        })
    }
}

export { action }
