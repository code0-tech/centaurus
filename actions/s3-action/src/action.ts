import { Action } from "@code0-tech/hercules";

// Shared by registration and file handlers. Importing this module never starts a connection.
export const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "s3-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "localhost:50051",
    "CodeZero",
    "tabler:bucket",
    "Upload, download, list and delete S3 objects, transfer project files and create presigned URLs for AWS S3 or compatible storage.",
    [{ code: "en-US", content: "S3" }],
    [
        {
            identifier: "access_key_id",
            type: "TEXT",
            optional: true,
            name: [{ code: "en-US", content: "Access key ID" }],
            description: [
                {
                    code: "en-US",
                    content:
                        "The access key ID used to authenticate with the S3 API. Leave both credentials empty to fall back to the AWS SDK's default credential provider chain (environment variables, shared config file, or an IAM role).",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "secret_access_key",
            type: "TEXT",
            optional: true,
            name: [{ code: "en-US", content: "Secret access key" }],
            description: [
                {
                    code: "en-US",
                    content:
                        "The secret access key used to authenticate with the S3 API. Leave both credentials empty to fall back to the AWS SDK's default credential provider chain.",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "region",
            type: "TEXT",
            defaultValue: "us-east-1",
            name: [{ code: "en-US", content: "Region" }],
            description: [
                {
                    code: "en-US",
                    content: "The region to connect to, e.g. us-east-1. S3-compatible providers may require a placeholder such as 'auto'.",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "endpoint",
            type: "TEXT",
            defaultValue: "",
            name: [{ code: "en-US", content: "Endpoint" }],
            description: [
                {
                    code: "en-US",
                    content:
                        "Optional custom endpoint URL for S3-compatible providers (MinIO, Cloudflare R2, DigitalOcean Spaces, ...). Leave empty to use AWS S3.",
                },
            ],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "bucket",
            type: "TEXT",
            defaultValue: "",
            name: [{ code: "en-US", content: "Default bucket" }],
            description: [
                { code: "en-US", content: "Optional default bucket used when a function call does not specify one." },
            ],
            linkedDataTypes: ["TEXT"],
        },
    ]
);
