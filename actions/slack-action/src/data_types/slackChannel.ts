import { dateSchema, DisplayMessage, Identifier, Name, Schema } from "@code0-tech/hercules";
import { z } from "zod";
import { fromUnixSeconds } from "../helpers.js";

/**
 * A Slack conversation: a public or private channel, a DM (`is_im`) or a group
 * DM (`is_mpim`).
 * See https://docs.slack.dev/reference/objects/conversation-object
 */
export const SlackChannelSchema = z.object({
    id: z.string().describe("The channel ID, e.g. C0123456789."),
    name: z.string().nullish().default(null).describe("The channel name without the leading #."),
    is_channel: z.boolean().nullish().default(null).describe("Whether the conversation is a channel."),
    is_group: z.boolean().nullish().default(null).describe("Whether the conversation is a legacy private group."),
    is_im: z.boolean().nullish().default(null).describe("Whether the conversation is a direct message."),
    is_mpim: z.boolean().nullish().default(null).describe("Whether the conversation is a group direct message."),
    is_private: z.boolean().nullish().default(null).describe("Whether the channel is private."),
    is_archived: z.boolean().nullish().default(null).describe("Whether the channel has been archived."),
    created: dateSchema.nullish().default(null).describe("When the channel was created."),
    creator: z.string().nullish().default(null).describe("The ID of the user who created the channel."),
    num_members: z.number().nullish().default(null).describe("The number of members in the channel."),
    topic: z
        .object({
            value: z.string().nullish().default(null).describe("The channel topic."),
            creator: z.string().nullish().default(null).describe("The ID of the user who set the topic."),
            last_set: dateSchema.nullish().default(null).describe("When the topic was last set."),
        })
        .nullish().default(null)
        .describe("The channel topic."),
    purpose: z
        .object({
            value: z.string().nullish().default(null).describe("The channel purpose."),
            creator: z.string().nullish().default(null).describe("The ID of the user who set the purpose."),
            last_set: dateSchema.nullish().default(null).describe("When the purpose was last set."),
        })
        .nullish().default(null)
        .describe("The channel purpose."),
});
export type SlackChannel = z.infer<typeof SlackChannelSchema>;

type RawSlackChannel = {
    created?: number | null;
    topic?: { last_set?: number | null } | null;
    purpose?: { last_set?: number | null } | null;
};

/**
 * Parses a conversation object from the Slack Web API, converting its Unix
 * second timestamps into `DATE` values.
 */
export function parseSlackChannel(raw: RawSlackChannel): SlackChannel {
    return SlackChannelSchema.parse({
        ...raw,
        created: fromUnixSeconds(raw.created),
        topic: raw.topic ? { ...raw.topic, last_set: fromUnixSeconds(raw.topic.last_set) } : raw.topic,
        purpose: raw.purpose ? { ...raw.purpose, last_set: fromUnixSeconds(raw.purpose.last_set) } : raw.purpose,
    });
}

@Identifier("SLACK_CHANNEL")
@Name({ code: "en-US", content: "Slack channel" })
@DisplayMessage({ code: "en-US", content: "Slack channel" })
@Schema(SlackChannelSchema)
export class SlackChannelDataType {}
