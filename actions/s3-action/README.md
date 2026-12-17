# S3 Action

Upload, download, list and delete S3 objects, transfer project files and create presigned URLs for AWS S3 or compatible storage.

Use the object functions for UTF-8 text at an explicit key. For binary transfers, use
`uploadFiles` and `downloadFile`. The latter saves into the project root and returns
`File` alongside the S3 metadata. A name collision creates a numbered copy. Use the Files
action to move the result to a project folder. S3 prefixes stay in S3.

For example, select a PDF in `uploadFiles`, set `KeyPrefix` to `inbox` and pass the first
result’s `Key` to `downloadFile`. Pass `File` to `slackUploadFile` or a list containing
`File` to `sendEmailWithAttachments`. The project keeps the downloaded copy until it is
deleted or expires. Each upload uses the current stored name, even after a rename.
S3 writes are sequential and can overwrite an existing key. A transfer failure can
leave earlier writes in place.

For a local build, first [prepare the file SDK](../../docs/file-migration.md#local-build).

## Functions

### Object functions (raw data, explicit key)

| Function | Description |
|----------|-------------|
| `uploadObject` | Upload raw text `Data` to an explicit `Key`, creating or overwriting the object. |
| `downloadObject` | Download an object's body as raw UTF-8 text, plus metadata. |
| `deleteObject` | Delete an object. |
| `listObjects` | List objects in a bucket, optionally filtered by prefix. |
| `createObjectPresignedUrl` | Generate a temporary signed URL for direct GET or PUT access. |

### File functions (hercules `FILE` values)

| Function | Description |
|----------|-------------|
| `uploadFiles` | Upload one or more `FILE` values, creating or overwriting them. Each file's key is its own name, optionally under a `KeyPrefix`. |
| `downloadFile` | Store the object as a project file and return its `FILE` reference and metadata. |
| `deleteFile` | Delete the S3 key. The stored project file is unaffected. |
| `listFiles` | List files in a bucket, optionally filtered by prefix. |
| `createFilePresignedUrl` | Generate a temporary signed URL for direct GET or PUT access. |

## ENV

Set `HERCULES_AQUILA_URL` (default `localhost:50051`), `HERCULES_AUTH_TOKEN`
and `HERCULES_ACTION_ID` (default `s3-action`) to connect to Aquila. These
take precedence over the legacy `AQUILA_URL`, `AUTH_TOKEN` and `ACTION_ID` names.

## Setup

Provide both S3 credentials or leave both empty to use the AWS SDK's default
credential provider chain (environment variables, shared credentials or an IAM
role). A partial pair fails before the action sends a request or signs a URL.

| Config | Required | Description |
|--------|----------|-------------|
| `access_key_id` | no | Access key ID for static credentials. |
| `secret_access_key` | no | Matching secret access key. |
| `region` | no | Region to connect to. Defaults to `us-east-1`. |
| `endpoint` | no | Custom endpoint URL for S3-compatible providers. Empty uses AWS S3. |
| `bucket` | no | Default bucket used when a function call does not specify one. |

When `endpoint` is set, requests use path-style addressing (required by most
S3-compatible providers); AWS S3 keeps using virtual-hosted-style requests.

All API calls use the official
[`@aws-sdk/client-s3`](https://www.npmjs.com/package/@aws-sdk/client-s3) and
[`@aws-sdk/s3-request-presigner`](https://www.npmjs.com/package/@aws-sdk/s3-request-presigner)
packages.

## Data types

The `@Schema` data types are manually defined zod schemas covering the fields
each function needs — there is no vendor OpenAPI spec for the S3 API to
generate from. `S3_OBJECT_CONTENT`'s `File` field reuses hercules' built-in
`fileSchema`/`FILE` data type rather than inventing a bespoke one.

## Testing locally

Unit tests run with `npm test`. The integration tests exercise S3 over HTTP with a test project store
when `S3_TEST_ENDPOINT` is set:

```sh
docker run --rm -d --name s3-test -p 9190:9090 -e COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS=test-bucket adobe/s3mock
S3_TEST_ENDPOINT=http://127.0.0.1:9190 npm test
```

`S3_TEST_BUCKET`, `S3_TEST_REGION`, `S3_TEST_ACCESS_KEY_ID` and `S3_TEST_SECRET_ACCESS_KEY` point the tests at
another provider.
