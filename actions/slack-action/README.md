# Slack Action

Slack integration for the **Hercules** automation platform — the canonical
"notify a human / capture a human decision" step in a flow.

Messages, threads, reactions, files and channel/user operations go out through
the Slack Web API; inbound Slack events arrive over
[Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode), so the
action needs no public URL.

## Credentials

The action holds no credentials of its own. Every function and every trigger
takes the token it works with as its first parameter, so one running action
serves as many Slack apps as its flows use. Functions and triggers need
different tokens, so each has its own token type (a single text value):

| Data type | Parameter | Used by | Description |
|-----------|-----------|---------|-------------|
| `SLACK_BOT_TOKEN` | `botToken` | every function | Bot user OAuth token (`xoxb-…`), the Bearer credential for the Web API. Found under *OAuth & Permissions*. |
| `SLACK_APP_TOKEN` | `appToken` | every trigger | App-level token (`xapp-…`) with the `connections:write` scope; the triggers receive events over Socket Mode with it. Found under *Basic Information → App-Level Tokens*. |

## Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `slackPostMessage` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, text?: TEXT, embed?: SLACK_EMBED): SLACK_MESSAGE` | Post a message to a channel, private group or DM. |
| `slackReplyInThread` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, parentMessageId: TEXT, text?: TEXT, embed?: SLACK_EMBED): SLACK_MESSAGE` | Reply in an existing thread. |
| `slackUpdateMessage` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, messageId: TEXT, text?: TEXT, embed?: SLACK_EMBED): SLACK_MESSAGE` | Replace the content of a message the app posted. |
| `slackDeleteMessage` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, messageId: TEXT): BOOLEAN` | Delete a message the app posted. |
| `slackAddReaction` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, messageId: TEXT, emoji: TEXT): BOOLEAN` | Add an emoji reaction to a message. |
| `slackSendDirectMessage` | `(botToken: SLACK_BOT_TOKEN, user: TEXT, text?: TEXT, embed?: SLACK_EMBED): SLACK_MESSAGE` | Open (or reuse) an IM channel with a user, then post into it. |
| `slackUploadFile` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, file: FILE<TEXT>, title?: TEXT): SLACK_FILE` | Upload a file and share it into a channel. |
| `slackCreateChannel` | `(botToken: SLACK_BOT_TOKEN, name: TEXT, isPrivate?: BOOLEAN): SLACK_CHANNEL` | Create a public or private channel. |
| `slackInviteToChannel` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, user: TEXT): SLACK_CHANNEL` | Invite a user to a channel. |
| `slackGetUserByEmail` | `(botToken: SLACK_BOT_TOKEN, email: TEXT): SLACK_USER` | Look a workspace member up by email address. |
| `slackSetChannelTopic` | `(botToken: SLACK_BOT_TOKEN, channelId: TEXT, topic: TEXT): SLACK_CHANNEL` | Set a channel's topic. |

### Embeds

A message takes a `text`, an `embed` or both. The `SLACK_EMBED` is a rich card
filled in like a form, so nobody has to know Block Kit:

| Field | Rendered as |
|-------|-------------|
| `title` | A bold heading (`header` block, max 150 characters). |
| `text` | The main text, Slack markdown (`section` block). |
| `fields` | A list of `SLACK_EMBED_FIELD` (`name`, `value`) shown in two columns (`section` fields, 10 per section). |
| `thumbnailUrl` | A small image next to the text (section `accessory`). |
| `imageUrl` | A large image below the text (`image` block). |
| `footer` | Small grey text at the bottom (`context` block). |

Every part is optional; unset parts are left out. Without a `text`, the embed's
title (or text) is used as the notification text.

### Users

`slackSendDirectMessage` and `slackInviteToChannel` accept the user as an email
address (looked up via `users.lookupByEmail`, needs `users:read.email`), a user ID
(`U0123456789`) or a mention as it appears in message text (`<@U0123456789>`).
Each call takes exactly one member. The action rejects display names and
recipient lists before opening a conversation or inviting anyone.

## Events

The action uses [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode).
Each replica opens one WebSocket per app token in its trigger flows. No public
Request URL is needed. The action acknowledges an event after handing it to the
matching flows or the relay, without waiting for the flows to finish.

Slack may redeliver an event. Each running replica remembers up to 20,000
dispatches for ten minutes, keyed by flow and Slack event ID or command trigger ID.
The cache does not survive a restart. If Aquila disconnects, the action closes its
sockets and waits for fresh flow definitions. A revoked token stops only that
app's socket. Replace the token in the affected flows to resume delivery.

| Trigger | Slack event | Payload |
|---------|-------------|---------|
| `SlackMessagePosted` | `message.channels` (also `message.groups`, `message.im`, `message.mpim` if subscribed) | `SlackMessagePostedEventPayload` |
| `SlackAppMentioned` | `app_mention` | `SlackAppMentionEventPayload` |
| `SlackReactionAdded` | `reaction_added` | `SlackReactionAddedEventPayload` |
| `SlackChannelCreated` | `channel_created` | `SlackChannelCreatedEventPayload` |
| `SlackSlashCommand` | slash command invocation | `SlackSlashCommandPayload` |

The four Events API triggers receive Slack's `event_callback` envelope
(`{ team_id, event_id, event: { … } }`); a slash command receives its flat fields
without an envelope.

`SlackMessagePosted` includes `/me` messages and replies broadcast to the channel.
It skips edits, deletions, join notices and bot messages, including its own posts.

### Filtering by channel

Every trigger takes the **Slack app token** to listen with. Every trigger except `SlackChannelCreated` also has an optional
**Channel ID** setting.
Leave it empty to trigger for every channel the app is in, or set it to a channel
ID (e.g. `C0123456789`) to trigger only for that channel.

`SlackReactionAdded` also has an optional **Message ID** setting to trigger only
for reactions to one message, e.g. an approval request. Paste the message link
from Slack (*Copy link*) to match both the channel and the message timestamp.
If you also set **Channel ID**, it must match the link. For a bare timestamp
(`1712345678.123456`, with or without the dot), set **Channel ID** to limit the
match to one channel.

### Slash commands

Slash commands are registered in the Slack app, not in the flow (see step 4 of
*Setting up the Slack app* below). Every command of the app triggers
`SlackSlashCommand`; set its optional **Command** setting (e.g. `/deploy`, the
slash is optional and case does not matter) to react to one command only.

#### Replying to slash commands

The command is acknowledged immediately without a visible reply. Reply from the
flow with `slackPostMessage` into `channel_id`, or post to the payload's
`response_url` for up to 30 minutes afterwards.

### Setting up the Slack app

1. **Socket Mode**: enable it under *Settings → Socket Mode*.
2. **App token**: create one under *Basic Information → App-Level Tokens* with the
   `connections:write` scope and set it as the **Slack app token** of the triggers.
3. **Events**: under *Event Subscriptions*, enable events and subscribe to the bot
   events you use (`message.channels`, `app_mention`, `reaction_added`,
   `channel_created`). With Socket Mode enabled no Request URL is asked for.
4. **Slash commands**: create each command under *Slash Commands* → *Create New
   Command* (command, short description, optional usage hint); no Request URL is
   needed either.
5. Reinstall the app to the workspace after changing scopes or events.

## Data types

One class per file in `src/data_types/`, each a hand-written `zod` schema
registered with `@Identifier` / `@Name` / `@Schema`:

| Data type | Description |
|-----------|-------------|
| `SLACK_MESSAGE` | A posted message. `ts` identifies it within its channel and doubles as the thread to reply in. |
| `SLACK_CHANNEL` | A conversation: public or private channel, DM or group DM. |
| `SLACK_USER` | A workspace member, including their profile. |
| `SLACK_FILE` | A file hosted by Slack. |
| `SLACK_REACTION` | An emoji reaction and the item it points at. |
| `SLACK_BOT_TOKEN` | The bot token the functions call the Web API with. |
| `SLACK_APP_TOKEN` | The app token the triggers receive events with. |
| `SLACK_EMBED` | A rich message body: title, text, fields, images and footer. |
| `SLACK_EMBED_FIELD` | One label/value pair of an embed. |

All points in time are `DATE` values (Unix microseconds): the `created` and
`last_set` fields of `SLACK_CHANNEL` and `SLACK_FILE`, and `event_ts` of
`SLACK_REACTION` and the event payloads (as well as `event_time` and
`channel.created`).

Slack identifies a message within its channel by its `ts`
(`1712345678.123456`). It is an ID, not a date, so `ts`, `thread_ts` and the
`item.ts` of a reaction are `TEXT` values in exactly that form. Pass them
unchanged into the `messageId` / `parentMessageId` parameter of the next step;
those parameters also accept a message link copied from Slack.

The five event payload schemas live next to them; the four Events API ones share
the envelope built by `src/data_types/slackEventEnvelope.ts`.

## Configuration

Use the [shared Hercules variables](../../README.md) to connect to Aquila.
`HERCULES_AUTH_TOKEN`, `HERCULES_AQUILA_URL`, `HERCULES_ACTION_ID` and
`HERCULES_SDK_VERSION` take precedence over the older `AUTH_TOKEN`, `AQUILA_URL`,
`ACTION_ID` and `VERSION` respectively. Slack credentials belong to individual
flows (see [Credentials](#credentials)).

### Multiple replicas

For one replica, leave `SLACK_NATS_URL` unset. Before scaling out, set it on
**every replica** to the same NATS server, for example `nats://nats:4222`.
Aquila splits flows by project, while Slack sends each event to just one socket.
Without the relay, the receiving replica can miss flows owned by other replicas.

Grant the action publish and subscribe permissions on `slack.events.*`. Use a
dedicated NATS account and a `tls://` URL for remote connections. Each replica
subscribes only for its own app tokens. The action encrypts events with a key
derived from the app token and action ID. Core NATS delivers to live subscribers
only. A disconnected replica cannot replay missed events.

### Slack app scopes

The bot token needs the scopes for the functions and events a flow actually uses:

| Scope | Used by |
|-------|---------|
| `chat:write` | `slackPostMessage`, `slackReplyInThread`, `slackUpdateMessage`, `slackDeleteMessage`, `slackSendDirectMessage` |
| `reactions:write` | `slackAddReaction` |
| `files:write` | `slackUploadFile` |
| `channels:manage`, `groups:write` | `slackCreateChannel`, `slackInviteToChannel`, `slackSetChannelTopic` |
| `im:write` | `slackSendDirectMessage` |
| `users:read`, `users:read.email` | `slackGetUserByEmail`, and email addresses in `slackSendDirectMessage` / `slackInviteToChannel` |
| `channels:history`, `app_mentions:read`, `reactions:read`, `channels:read` | the corresponding events |

All API calls go through the official
[`@slack/web-api`](https://www.npmjs.com/package/@slack/web-api) SDK, which
handles authentication, retries and rate limit backoff.
