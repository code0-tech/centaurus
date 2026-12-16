import { RuntimeError } from "@code0-tech/hercules";
import { ErrorCode, LogLevel, type Logger, WebClient, type CodedError } from "@slack/web-api";
import { SlackBotToken } from "./data_types/slackTokens.js";
import { SlackEmbed } from "./data_types/slackEmbed.js";

// The SDK logs raw errors and can include private request data. Callers handle
// failures using safe messages and flow IDs instead.
export const slackLogger: Logger = {
    getLevel: () => LogLevel.ERROR,
    setLevel() {},
    setName() {},
    debug() {},
    info() {},
    warn() {},
    error() {},
};

/**
 * Builds a Slack Web API client for the given bot token.
 *
 * Every flow brings its own bot token, so a client is created per call
 * instead of being cached. The official `@slack/web-api` SDK handles
 * authentication, retries and rate limit backoff for us.
 */
export function getSlackClient(token: SlackBotToken | null | undefined): WebClient {
    const botToken = typeof token === "string" ? token.trim() : "";
    if (!botToken) {
        throw new RuntimeError(
            "SLACK_MISSING_BOT_TOKEN",
            "No Slack bot token given. Set the bot token parameter to your xoxb-... token."
        );
    }

    return new WebClient(botToken, { logger: slackLogger });
}

/**
 * Slack reports points in time as Unix seconds, while a `DATE` holds Unix
 * microseconds (UTC). Missing values stay missing.
 */
export function fromUnixSeconds(seconds: number | null | undefined): number | null | undefined {
    if (seconds === null || seconds === undefined) {
        return seconds;
    }
    return Math.round(seconds * 1_000_000);
}

/**
 * Turns a message timestamp or a Slack message link
 * (`…/archives/C0123ABC/p1712345678123456`) into Slack's `1712345678.123456`
 * form, so the copied link works as well as the timestamp itself.
 */
export function normalizeMessageTs(value: string): string {
    const linked = /\/p(\d{7,})(?:[/?#]|$)/.exec(value);
    const digits = linked ? linked[1] : value.trim().replace(/^p/, "");
    return /^\d{7,}$/.test(digits) ? `${digits.slice(0, -6)}.${digits.slice(-6)}` : value.trim();
}

/**
 * Converts one of Slack's event timestamps (`1712345678.123456`, Unix seconds
 * with six decimals) into a `DATE` in Unix microseconds. Only for real points
 * in time such as `event_ts`; message IDs (`ts`) stay text.
 */
export function fromSlackTs(ts: string | null | undefined): number | null | undefined {
    if (ts === null || ts === undefined) {
        return ts;
    }
    const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(ts).trim());
    if (!match) {
        return undefined;
    }
    return Number(match[1]) * 1_000_000 + Number((match[2] ?? "").padEnd(6, "0"));
}

/**
 * Slack identifies a message within its channel by its `ts`
 * (`1712345678.123456`). Accepts that form or a message link copied from Slack
 * and returns the `ts` the Web API expects.
 */
export function toMessageTs(value: string | null | undefined, code: string): string {
    const ts = typeof value === "string" ? normalizeMessageTs(value) : "";
    if (!/^\d+\.\d{6}$/.test(ts)) {
        throw new RuntimeError(
            code,
            `"${value ?? ""}" is not a valid Slack message ID. Use the form 1712345678.123456 (the dot is optional) or a link to the message.`
        );
    }
    return ts;
}

/** Only relay trusted messages. The SDK can include request bodies or URLs in errors. */
export function handleSlackError(code: string, error: unknown): RuntimeError {
    if (error instanceof RuntimeError) return error;
    const failure = error as Partial<CodedError> & { data?: { error?: string }; retryAfter?: number };
    if (failure?.code === ErrorCode.PlatformError) {
        switch (failure.data?.error) {
            case "invalid_auth":
            case "token_revoked":
            case "token_expired":
                return new RuntimeError("SLACK_INVALID_AUTH", "Replace the Slack bot token and try again.");
            case "missing_scope":
                return new RuntimeError("SLACK_MISSING_SCOPE", "Grant the bot the required scope and reinstall the Slack app.");
            case "channel_not_found":
                return new RuntimeError("SLACK_CHANNEL_NOT_FOUND", "Check the channel ID and the bot's access to it.");
            case "not_in_channel":
                return new RuntimeError("SLACK_NOT_IN_CHANNEL", "Invite the Slack bot to the channel first.");
            case "users_not_found":
                return new RuntimeError("SLACK_USER_NOT_FOUND", "Check that the user belongs to this Slack workspace.");
            case "invalid_blocks":
                return new RuntimeError("SLACK_INVALID_BLOCKS", "Check the message content and embed fields.");
        }
    }
    if (failure?.code === ErrorCode.RateLimitedError) {
        const delay = failure.retryAfter;
        const retry = typeof delay === "number" && Number.isFinite(delay) ? `Retry after ${delay}s.` : "Retry later.";
        return new RuntimeError("SLACK_RATE_LIMITED", `Slack rate limited the request. ${retry}`);
    }
    return new RuntimeError(code, "Slack could not complete the request. Check the inputs and bot permissions.");
}

/** A trimmed text, or `undefined` for null, undefined and blank values. */
function given(value: string | null | undefined): string | undefined {
    const trimmed = typeof value === "string" ? value.trim() : undefined;
    return trimmed ? trimmed : undefined;
}

const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

/** Slack allows at most 10 fields per section block. */
const FIELDS_PER_SECTION = 10;

// Block Kit blocks are an implementation detail of the embed, so they stay untyped here.
export type Block = Record<string, unknown>;

/**
 * Turns a {@link SlackEmbed} into Block Kit blocks: a header for the title, a
 * section for the text (with the thumbnail next to it), sections of two column
 * fields, an image block and a context block for the footer.
 */
export function embedToBlocks(embed: SlackEmbed | null | undefined): Block[] {
    if (!embed) {
        return [];
    }

    const title = given(embed.title);
    const text = given(embed.text);
    const imageUrl = given(embed.imageUrl);
    const thumbnailUrl = given(embed.thumbnailUrl);
    const footer = given(embed.footer);
    const fields = (embed.fields ?? [])
        .map((field) => ({ name: given(field?.name), value: given(field?.value) }))
        .filter((field) => field.name || field.value)
        .map((field) => ({
            type: "mrkdwn",
            text: truncate([field.name && `*${field.name}*`, field.value].filter(Boolean).join("\n"), 2000),
        }));

    const blocks: Block[] = [];
    // The thumbnail is the accessory of the first section, whichever that is.
    let thumbnail: Block | undefined = thumbnailUrl
        ? { type: "image", image_url: thumbnailUrl, alt_text: title ?? "Thumbnail" }
        : undefined;
    const withThumbnail = (section: Block): Block => {
        if (!thumbnail) return section;
        const accessory = thumbnail;
        thumbnail = undefined;
        return { ...section, accessory };
    };

    if (title) {
        // Header blocks only take plain text.
        blocks.push({ type: "header", text: { type: "plain_text", text: truncate(title, 150), emoji: true } });
    }
    if (text) {
        blocks.push(withThumbnail({ type: "section", text: { type: "mrkdwn", text: truncate(text, 3000) } }));
    }
    for (let index = 0; index < fields.length; index += FIELDS_PER_SECTION) {
        blocks.push(withThumbnail({ type: "section", fields: fields.slice(index, index + FIELDS_PER_SECTION) }));
    }
    if (thumbnail) {
        // There is no section to show the thumbnail next to, so it becomes an image.
        blocks.push(thumbnail);
    }
    if (imageUrl) {
        blocks.push({ type: "image", image_url: imageUrl, alt_text: title ?? "Image" });
    }
    if (footer) {
        blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: truncate(footer, 3000) }] });
    }
    return blocks;
}

/**
 * Builds the `text`/`blocks` arguments of a chat call from a plain text and an
 * optional embed. Slack shows `text` in notifications, so a message with only
 * an embed falls back to the embed's title or text there.
 */
export function buildMessageContent(
    code: string,
    text: string | null | undefined,
    embed: SlackEmbed | null | undefined
): { text: string; blocks?: Block[] } {
    const blocks = embedToBlocks(embed);
    const plain = given(text);

    if (!plain && blocks.length === 0) {
        throw new RuntimeError(code, "A Slack message needs a text or an embed with content.");
    }
    if (blocks.length === 0) {
        return { text: plain! };
    }
    // With blocks Slack only renders the blocks, so the text becomes the first section.
    const body: Block[] = plain ? [{ type: "section", text: { type: "mrkdwn", text: truncate(plain, 3000) } }] : [];
    return {
        text: plain ?? given(embed?.title) ?? given(embed?.text) ?? "New message",
        blocks: [...body, ...blocks],
    };
}

const MENTION = /^<@([UW][A-Z0-9]+)(?:\|[^>]*)?>$/;
const EMAIL = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;

// Both conversations.open and conversations.invite interpret commas as extra recipients.
function singleUserId(id: string, code: string): string {
    if (!/^[UW][A-Z0-9]+$/.test(id)) {
        throw new RuntimeError(code, "Provide one Slack user ID, mention or email address.");
    }
    return id;
}

/**
 * Resolves the ways a flow can name a workspace member into a user ID: a user
 * ID (`U0123456789`), a mention as it appears in message text (`<@U0123456789>`)
 * or an email address, which is looked up via `users.lookupByEmail`.
 * Returns `undefined` when no user is given.
 */
export async function resolveUserId(
    client: WebClient,
    user: string | null | undefined,
    code: string
): Promise<string | undefined> {
    const value = given(user);
    if (value === undefined) {
        return undefined;
    }
    if (!EMAIL.test(value)) {
        return singleUserId(MENTION.exec(value)?.[1] ?? value, code);
    }
    const id = await client.users
        .lookupByEmail({ email: value })
        .then((result) => result.user?.id)
        .catch((error: { data?: { error?: string } }) => {
            if (error?.data?.error === "users_not_found") return undefined;
            throw error;
        });
    if (!id) {
        throw new RuntimeError(code, `No Slack user found for the email address ${value}.`);
    }
    return singleUserId(id, code);
}
