import { action } from "../../action.js";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import type { File } from "@code0-tech/hercules";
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
import { definedFields, getS3Client, resolveBucket, resolveObjectKey, toRuntimeError } from "../../helpers.js";
import { S3Object, S3ObjectSchema } from "../../data_types/s3Object.js";

@Identifier("uploadFiles")
@DisplayIcon("tabler:bucket")
@Signature("(Files: FILE<string>[], KeyPrefix?: string, Bucket?: string): S3_OBJECT[]")
@Name({ code: "en-US", content: "Upload files" })
@DisplayMessage({ code: "en-US", content: "Upload files under ${KeyPrefix}" })
@Documentation({
    code: "en-US",
    content:
        "Streams project files to S3 using their current names under the optional KeyPrefix. An existing object with the same key is overwritten. Use Upload object for raw text at an explicit key.",
})
@Description({
    code: "en-US",
    content: "Uploads one or more files to S3.",
})
@Parameter({
    runtimeName: "Files",
    name: [{ code: "en-US", content: "Files" }],
    description: [
        {
            code: "en-US",
            content: "The files to upload, as standard FILE values. Each file's name becomes its object key.",
        },
    ],
})
@Parameter({
    runtimeName: "KeyPrefix",
    name: [{ code: "en-US", content: "Key prefix" }],
    description: [
        {
            code: "en-US",
            content:
                "Optional key prefix (folder) the files are uploaded under, e.g. `reports/`. Joined to each file name with a `/`. Omit to upload at the bucket root under each file's name.",
        },
    ],
    optional: true,
})
@Parameter({
    runtimeName: "Bucket",
    name: [{ code: "en-US", content: "Bucket" }],
    description: [
        { code: "en-US", content: "The bucket to upload to. Falls back to the configured default bucket when omitted." },
    ],
    optional: true,
})
export class UploadFilesFunction {
    async run(context: FunctionContext, Files: File<string>[], KeyPrefix?: string, Bucket?: string): Promise<S3Object[]> {
        const bucket = resolveBucket(context, Bucket);
        if (!Array.isArray(Files) || !Files.length || Files.some(file => !Number.isSafeInteger(file?.id) || file.id < 1)) {
            throw new RuntimeError("S3_INVALID_FILE", "Choose one or more stored project files.");
        }

        // Check the entire batch before the first PUT. Only storage can tell us the current file name.
        const uploads = [];
        for (const { id } of Files) {
            const file = await action.files.getFile(id);
            if (!file || (file.expiresAt != null && Number(file.expiresAt) <= Date.now())) {
                throw new RuntimeError("S3_FILE_UNAVAILABLE", "A selected project file is no longer available.");
            }
            uploads.push({ id, key: resolveObjectKey(file.fileName, KeyPrefix) });
        }

        const client = getS3Client(context, "stream");
        const results: S3Object[] = [];
        for (const { id, key } of uploads) {
            const { content, metadata } = await action.files.downloadStream(id);
            try {
                const result = await client.send(new PutObjectCommand({
                    Bucket: bucket,
                    Key: key,
                    Body: content,
                    ContentLength: Number(metadata.byteSize),
                    ContentType: metadata.contentType,
                }));
                results.push(S3ObjectSchema.parse(definedFields({
                    Key: key,
                    Bucket: bucket,
                    ETag: result.ETag,
                    Location: `${bucket}/${key}`,
                    VersionId: result.VersionId,
                })));
            } catch (error) {
                if (error instanceof RuntimeError) throw error;
                throw toRuntimeError("S3_UPLOAD_FILES_FAILED", error);
            } finally {
                content.destroy();
            }
        }
        return results;
    }
}
