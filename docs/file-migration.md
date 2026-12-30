---
title: Project files across Centaurus actions
description: Which actions need the stored FILE contract, how to migrate flows and how to verify the rollout.
---

# Project files across Centaurus actions

Taurus supplies the file and folder functions in its standard library. They are available in
the flow editor without registering an action. Aquila verifies the Taurus runtime identity and
forwards project storage requests to Sagittarius. Hercules remains the file client for actions.

This assessment covers all 21 actions in Centaurus at `2f76c37` on `feat/file-system`.
S3, Slack and SMTP exchange CodeZero `FILE` values and need the file-enabled SDK. These
three received integration or runtime testing. The other 18 assessments come from reviewing
the registered functions and triggers, input and output types, provider adapters and tests.
Prioritize SFTP, GLS and REST for additional binary transfers after rollout.

## What changes in a saved flow

A `FILE` is a project-scoped reference. It contains a numeric `id`, `fileName`, `contentType`, `size` in
bytes, `checksum` and an optional `expiresAt` in epoch milliseconds. Names and paths can change.
Use the ID for access and the latest storage metadata for the outgoing filename and MIME type.

1. Find saved literals containing `valueType: "base64"` and references that read `File.value`.
   Check nested lists, copied templates and saved examples. Upload the original file to the owning
   project and reselect it in the file picker. An old literal cannot be converted by inventing an ID.
2. Connect `downloadFile.File` to a single-file input. Supply a list for `uploadFiles.Files` and
   `sendEmailWithAttachments.Attachments`. Keep `SLACK_FILE`, S3 keys and provider file IDs in their
   provider-specific fields.
3. For an existing remote URL, decide whether to retain a project copy. Use `std::file::fetch_url` only
   for a trusted public HTTP(S) URL. Use a direct URL without embedded credentials or redirects.
   For a service that fetches by URL, create a short-lived URL at delivery time. A URL pointing at localhost cannot be fetched by a hosted service.
4. Validate and run a copy of the flow with test destinations. Open the execution and compare the
   downloaded bytes, names and output IDs. Historical executions retain their snapshots. Deleted
   and expired files can no longer be opened.

## Migrate the prototype Files action

Remove the standalone `file-action` service and its credentials after updating any preview flows.
Match the new definitions by identifier and rebind parameter definitions and node references.
Keep node IDs and execution history. Validate a copy before switching over. The three providers
still run as independent services. The built-ins use the current project and execution automatically.

| Old identifier | Taurus function | Parameters in order |
| --- | --- | --- |
| `createTextFile` | `std::file::create` | `content, path, content_type?, on_conflict?` |
| `createJsonFile` | `std::file::create` | `content, path, content_type?, on_conflict?`. Pass serialized JSON text as `content` and a path ending in `.json`. |
| `fetchUrlToFile` | `std::file::fetch_url` | `url, file_name?` |
| `readTextFile` | `std::file::read` | `file`. Returns text. |
| `readJsonFile` | `std::file::read` | `file`. Returns text. Parse it if you need a JSON value. |
| `getFileByPath` | `std::file::by_path` | `path` |
| `getFilePath` | `std::file::path` | `file` |
| `pathExists` | `std::file::exists` | `path` |
| `getFileUrl` | `std::file::url` | `file` |
| `listFolder` | `std::folder::list_files` | `path, recursive?, pattern?` |
| `listSubfolders` | `std::folder::list` | `path, recursive?` |
| `createFolder` | `std::folder::create` | `path` |
| `moveFile` | `std::file::move` | `file, destination, on_conflict?` |
| `renameFile` | `std::file::rename` | `file, new_name, on_conflict?` |
| `copyFile` | `std::file::copy` | `file, destination, on_conflict?` |
| `deleteProjectFile` | `std::file::delete` | `file` |
| `moveFolder` | `std::folder::move` | `path, destination` |
| `deleteFolder` | `std::folder::delete` | `path, recursive?` |

A trailing `?` marks an optional input. When creating a text file, use the old `FileName` as `path`.
Map `OnConflict` to `on_conflict`, `NewName` to `new_name` and `ContentType` to `content_type`.
The other names follow the table in the same order. Keep the S3 `deleteFile` operation unchanged.
The file metadata getters `std::file::size`, `std::file::content_type` and `std::file::name`
remain available without storage access. Use `std::file::path` for a fresh lookup.

## Ship together

| Action | Affected operations | Acceptance check |
| --- | --- | --- |
| [S3](../actions/s3-action/README.md) | `downloadFile` writes into the project root and returns `S3_OBJECT_CONTENT.File`. `uploadFiles` checks the batch and streams the selected IDs to S3. Text object functions, key listing, presigning and deletion keep their contracts. | Download a binary and an empty object, then upload again. Compare bytes, MIME and keys. Test a renamed source, a missing second file and a duplicate destination. |
| [Slack](../actions/slack-action/README.md) | `slackUploadFile` passes a readable stream and current filename to the Slack SDK. `title` remains optional. Messages, events and `SLACK_FILE` retain Slack metadata. | A denied ID must produce no upload. Verify title fallback, an explicit title, binary bytes and stream cleanup. Test memory at the expected file size because the provider SDK buffers uploads internally. |
| [SMTP](../actions/smtp-action/README.md) | `sendEmailWithAttachments` checks all references before submitting mail and opens streams as Nodemailer consumes each part. `sendEmail` stays independent of storage. | Decode the message in a local mail sink. Check attachment order, names, MIME types and bytes. A missing second file must prevent submission. |

**Worked example.** Run `uploadFiles` with one PDF and a test prefix. Feed its list into
`std::list::first`, then connect the resulting `Key` to `downloadFile`. Connect the returned `File`
to `std::file::copy` with destination `/Exports/Restored brief.pdf` and conflict strategy `rename`.
Use the First step because this runtime rejects a direct `[0].Key` reference during validation.
The execution should show one input and two distinct outputs. Running again keeps the existing project
copies. S3 can overwrite an existing key. A failure during a batch can leave earlier S3 writes in place.

## Recommended next changes

These are additive proposals. None of these three actions currently requires the old `FILE` layout.

| Action | Evidence in the current implementation | First change and test |
| --- | --- | --- |
| SFTP | `src/functions.rs` exposes UTF-8 read/write, delete and directory listing. Read and listing results have a 1020 KiB budget. | Add separate binary download-to-project and upload-from-project nodes using the Rust file client. Preserve text functions, host fingerprint verification and timeouts. Round-trip a binary larger than the text budget, an empty file and a failed transfer. |
| GLS | Parcel creation and reprint expose `PrintData[].Data` with `LabelFormat`. `createCustomContent.customerLogo` accepts Base64. End-of-day reports are structured records. | Add a label-to-files helper and a logo input that encodes at the provider boundary. Confirm each format using actual provider fixtures before decoding. Test multiple labels, malformed data, PDF and printer output. Preserve existing shipment payloads. |
| REST | `src/content_type.rs` converts structured and textual bodies. `rest::control::respond` returns a value. Body limits also apply to streamed requests. | Add explicit binary and multipart handling with limits before storage, plus a file response mode. Authorize the project first. Test repeated parts, aborted transfers, oversized requests and headers while preserving JSON, XML, HTML, CSV, form and text behavior. |

## Optional provider integrations

| Action | Keep working | Add only when the workflow needs it |
| --- | --- | --- |
| AI | Chat conversion handles `image_url` and model-specific messages. | Translate a selected file only for a model that supports its MIME type. Test unsupported models and ensure client-visible logs omit temporary URLs. |
| Airtable | `airtableAddAttachment` builds a field map with a public URL and optional filename. Airtable fetches it later. | Add a file-aware create or update path that issues a reachable URL immediately before submission. Test delayed retrieval and retries. Avoid storing an expiring URL in a reusable map. |
| Discord | `DiscordAttachmentSchema` exposes provider ID, URL, filename, size and MIME. Message helpers map metadata. | Offer explicit import and send-with-files nodes. Test an expired CDN link and a permission failure. Receiving an event should not silently copy every attachment. |
| Notion | Page properties can contain nested provider file objects and expiry times. | Add an explicit import helper that refreshes expiring Notion links. Preserve external links. Test private, expired and external files. |
| Telegram | `telegramSendPhoto` and `telegramSendDocument` accept URLs or Telegram IDs. Incoming messages expose `photoFileId` and `documentFileId`. | Add a multipart FILE sender and explicit ID-to-project import. Test a document, a compressed photo and reuse of a Telegram ID. |
| Twilio | `sendMessage.MediaUrl` supplies an MMS URL. | Offer a file-to-media helper only with externally reachable, appropriately scoped URLs. Test provider fetch delays, unsupported MIME types and SMS without media. |

## No file-specific change required

| Action | Reviewed boundary | Revisit when |
| --- | --- | --- |
| Cron | `CRON` emits scheduled events. | A scheduled flow needs files. Compose a Files step after the trigger. |
| GitHub | Repository, release, CI, issue and review calls exchange records, IDs and paths. A workflow filename identifies a workflow. | Adding release asset or artifact byte transfer. Keep asset metadata distinct from a project file. |
| Google Sheets | Reads, writes and triggers exchange cells, ranges and row values. | Adding spreadsheet or CSV import/export. Keep row operations unchanged. |
| HubSpot | Contacts, deals, notes, associations and webhooks exchange CRM data. Base64 in signature verification is authentication data. | Adding HubSpot Files API operations or attaching a stored file to a note. |
| MCP | `src/tools.rs` exposes flow schemas and structured tool values. | Adding explicit resource transfer. Do not treat arbitrary tool JSON with an `id` as authority to read a file. |
| Shopify | Order, fulfillment and refund webhooks carry provider records. | Adding product media or document transfer. Preserve webhook schemas. |
| Shopware | Order events include `ShopwareOrderLineItemDownload` metadata. | Adding an authorized download of a purchased asset. Preserve generated provider types. |
| Stripe | Customers, payment intents, refunds and webhook data use provider records. | Adding a document upload, dispute evidence or invoice PDF import. Keep provider IDs intact. |
| WooCommerce | Order-created and order-updated events carry order data. | Adding explicit downloadable-product transfer or invoice import. |

## Local build

This branch uses local packages until the stored FILE definition, Hercules file client and matching
Tucana protocol are released together. The original Hercules 1.9.0 lockfiles still used embedded data.
The tarballs are ignored by Git and must be prepared before a clean install or a Docker build.

Start with a built Hercules TypeScript checkout on the file branch, its generated stored FILE definitions
and its matching Tucana package installed. From the Centaurus root, run the following commands.

```sh
node scripts/prepare-file-sdk.mjs ../hercules/ts
for name in s3 slack smtp; do
  (cd "actions/$name-action" && npm install && npm run typecheck && npm run build && npm test) || exit 1
done
```

Use `npm ci` for repeat installs with the same tarballs and lockfiles. The S3 integration suite is opt-in.
Set `S3_TEST_ENDPOINT` to an isolated local S3-compatible service with a disposable bucket.
The tests write and delete objects. Slack tests substitute the upload client and SMTP tests use a
local MIME encoder. Test live vendor permissions separately in an authorized test workspace.

## Verification on the file branch

Clean installs, TypeScript checks, builds and metadata exports passed for the three provider actions.
The local runtime registered 21 Taurus file functions and 23 functions from these providers. The browser test opened the input and both
outputs from the execution, downloaded all three and compared them byte for byte. A repeat run
produced new output names without replacing the first project copies.

A separate workflow ran all 18 storage operations in the Taurus standard library, including a public
URL import and a recursive delete in a disposable project. A second project could not copy the
source project's file by ID. The gateway returned `storage_object_not_found` and created no output.
No standalone Files action was registered during these checks.

| Package | Passing tests | Test boundary |
| --- | ---: | --- |
| S3 | 44 | Includes seven integration tests against isolated S3-compatible storage. The workflow exercised local storage, Aquila and S3 together. |
| Slack | 77 | A substitute Slack client consumes the stream. Live workspace permissions remain unverified. |
| SMTP | 5 | Local MIME encoding and attachment checks. Live SMTP delivery remains unverified. |

Action lint still fails. Reproduce the findings with
`node scripts/lint-actions.mjs s3-action smtp-action slack-action --no-install`.
Use the checklist below to separate SDK release work from changes that affect saved flows.

## Rollout checklist

- [ ] Publish the compatible protocol, generated FILE definitions and SDK. Check that `fileSchema` exports
  the stored fields and that both the runtime and action packages agree on `FILE`.
- [ ] Replace both `file:vendor/` dependencies in all three packages with released versions and regenerate
  their lockfiles. Remove temporary vendor copies, Docker copy steps and the preparation script. Run
  clean installs, type checks, builds, tests, action lint and offline metadata exports.
- [ ] Resolve the action lint findings before release. Local SDK pins fail dependency parity. S3 and
  SMTP have older identifiers, parameter casing and error handling. Changing those identifiers or
  parameter names requires flow migration. Review the existing icon warnings separately.
- [ ] Deploy compatible storage and gateway services, then Aquila with Taurus file authorization.
  Deploy Taurus and confirm the `taurus-file` module is available before updating the three providers.
  Check the S3 nested `File` type, optional settings, single and list pickers and per-project access.
  Stop the old Files service after migrating any saved prototype nodes.
- [ ] Migrate saved literals and dependent steps. Verify a fresh run, a repeat run, a moved file,
  expiry, denied access, upload failure and a different project. Check that no Base64 body or signed
  URL appears inside a `FILE` value.
- [ ] If rollout fails, pause affected flows and revert the runtime, SDK, action images and saved flow versions
  as a compatible set. Keep stored files until references and retention requirements have been checked.

## How to assess a new action

Trace its registered node, input type, provider request, response mapping and event payload. If a node
reads embedded bytes or constructs the legacy FILE object, migrate it with the SDK. If it exchanges
provider IDs, keys, URLs or structured records, keep that contract and add a separate transfer only
when requested. For inbound transfers use `action.files.uploadValue` in the running execution. For
outbound transfers resolve the ID through `action.files.downloadStream` and close streams on failure.
Test both successful bytes and denied access. Update the inventory when a new package or transfer node lands.
