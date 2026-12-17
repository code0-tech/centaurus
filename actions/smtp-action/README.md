# SMTP Action

Send emails through any SMTP server from a flow, built on nodemailer.

Select one or more project files in `sendEmailWithAttachments`. The action checks
their availability before sending and streams each attachment using its current name
and MIME type. For example, take `downloadFile.File` from S3 and put it in a one-item
list. To send a message without attachments, use `sendEmail`.

For a local build, first [prepare the file SDK](../../docs/file-migration.md#local-build).

## Configuration

Configured via the action's `ConfigurationDefinition`s:

| Identifier | Type | Required | Description |
|---|---|---|---|
| `host` | TEXT | yes | Hostname of the SMTP server, e.g. `smtp.example.com`. |
| `port` | TEXT | no (default `587`) | SMTP port. Common values: `587` (STARTTLS), `465` (implicit TLS). |
| `secure` | TEXT | no (default `false`) | `"true"` to use implicit TLS (port 465), `"false"` for STARTTLS (port 587). |
| `username` | TEXT | no | Username for SMTP AUTH. Leave empty for unauthenticated relays. |
| `password` | TEXT | no | Password for SMTP AUTH. |
| `from_address` | TEXT | no | Default `From` used when a function call omits it, e.g. `Acme <no-reply@example.com>`. |

## ENV

Beyond the shared Hercules variables (`HERCULES_AUTH_TOKEN`,
`HERCULES_AQUILA_URL`, `HERCULES_ACTION_ID`, `HERCULES_SDK_VERSION`), no
provider-specific environment variables are required — SMTP credentials are
supplied through the configuration above.

## Functions

| Identifier | Signature | Description |
|---|---|---|
| `sendEmail` | `(Recipients, Subject, Text, Html?, From?, CarbonCopy?, Bcc?, ReplyTo?): SMTP_SEND_RESULT` | Send plain text with optional HTML. |
| `sendEmailWithAttachments` | `(Recipients, Subject, Text, Attachments, Html?, From?, CarbonCopy?, Bcc?): SMTP_SEND_RESULT` | Attach a list of stored project files. |

## Data types

`SMTP_SEND_RESULT` contains `messageId`, `accepted`, `rejected`, `response`, `from` and `to`.

## Provider setup

Most providers (Gmail, Microsoft 365, Amazon SES, Postmark, Mailgun, etc.)
expose SMTP credentials. For Gmail/Workspace you typically need an
[App Password](https://support.google.com/accounts/answer/185833) rather than
your account password. Point `host`/`port` at the provider's SMTP endpoint and
set `secure` to match the port (465 → `true`, 587 → `false`).

## Development

```bash
cd actions/smtp-action
npm install
npm run typecheck
npm run build
npm run test
```
