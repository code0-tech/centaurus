import { Readable } from "node:stream";
import { action } from "../../action.js";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import {
    Description,
    DisplayIcon,
    DisplayMessage,
    Documentation,
    FunctionContext,
    Identifier,
    Name,
    Parameter,
    RuntimeError,
    Signature,
} from "@code0-tech/hercules";
import { definedFields, getS3Client, resolveBucket, toRuntimeError } from "../../helpers.js";
import { S3ObjectContent, S3ObjectContentSchema } from "../../data_types/s3ObjectContent.js";

@Identifier("downloadFile")
@DisplayIcon("tabler:bucket")
@Signature("(Key: string, Bucket?: string): S3_OBJECT_CONTENT")
@Name({ code: "en-US", content: "Download file" })
@DisplayMessage({ code: "en-US", content: "Download file ${Key}" })
@Documentation({
    code: "en-US",
    content:
        "Streams the S3 object into the project root and returns its stored FILE reference in File. Name collisions receive a numeric suffix. Use Download object for UTF-8 text.",
})
@Description({
    code: "en-US",
    content: "Downloads a file from S3.",
})
@Parameter({
    runtimeName: "Key",
    name: [{ code: "en-US", content: "Key" }],
    description: [{ code: "en-US", content: "The object key (path) to read within the bucket." }],
})
@Parameter({
    runtimeName: "Bucket",
    name: [{ code: "en-US", content: "Bucket" }],
    description: [
        { code: "en-US", content: "The bucket to read from. Falls back to the configured default bucket when omitted." },
    ],
    optional: true,
})
export class DownloadFileFunction {
    async run(context: FunctionContext, Key: string, Bucket?: string): Promise<S3ObjectContent> {
        const bucket = resolveBucket(context, Bucket);
        const fileName = Key.split("/").pop();
        if (!fileName || fileName === "." || fileName === ".." || fileName.includes("\\")) {
            throw new RuntimeError("S3_INVALID_FILE_NAME", "The object key must end with a valid file name.");
        }
        const client = getS3Client(context);
        try {
            const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key }));
            const body = result.Body;
            if (!(body instanceof Readable)) {
                throw new RuntimeError("S3_DOWNLOAD_FILE_FAILED", "S3 did not return a readable object body.");
            }
            try {
                const file = await action.files.uploadValue({
                    fileName,
                    contentType: result.ContentType || "application/octet-stream",
                    content: body,
                    onConflict: "rename",
                });
                return S3ObjectContentSchema.parse(definedFields({
                    Key,
                    Bucket: bucket,
                    File: file,
                    ContentLength: result.ContentLength,
                    ETag: result.ETag,
                    LastModified: result.LastModified?.toISOString(),
                }));
            } finally {
                // Storage can reject the upload before reading the HTTP response.
                body.destroy();
            }
        } catch (error) {
            if (error instanceof RuntimeError) throw error;
            throw toRuntimeError("S3_DOWNLOAD_FILE_FAILED", error);
        }
    }
}
