import {
    Description,
    DisplayIcon,
    DisplayMessage,
    Documentation,
    FunctionContext,
    Identifier,
    Name,
    Parameter,
    Signature,
} from "@code0-tech/hercules";
import { presign } from "../presign.js";
import type { S3PresignedUrl } from "../../data_types/s3PresignedUrl.js";

@Identifier("createObjectPresignedUrl")
@DisplayIcon("tabler:bucket")
@Signature('(Key: string, Operation?: "get"|"put", ExpiresInSeconds?: number, Bucket?: string): S3_PRESIGNED_URL')
@Name({ code: "en-US", content: "Create object presigned URL" })
@DisplayMessage({ code: "en-US", content: "Create object presigned URL for ${Key}" })
@Documentation({
    code: "en-US",
    content:
        "Generates a temporary, signed URL that grants direct GET or PUT access to an object without sharing the configured credentials. The URL expires after ExpiresInSeconds (default 900, i.e. 15 minutes).",
})
@Description({
    code: "en-US",
    content: "Generates a temporary presigned URL for an object.",
})
@Parameter({
    runtimeName: "Key",
    name: [{ code: "en-US", content: "Key" }],
    description: [{ code: "en-US", content: "The object key (path) to grant access to within the bucket." }],
})
@Parameter({
    runtimeName: "Operation",
    name: [{ code: "en-US", content: "Operation" }],
    description: [{ code: "en-US", content: "Whether the URL grants read ('get') or write ('put') access. Defaults to 'get'." }],
    optional: true,
})
@Parameter({
    runtimeName: "ExpiresInSeconds",
    name: [{ code: "en-US", content: "Expires in (seconds)" }],
    description: [{ code: "en-US", content: "Whole seconds from 1 to 604800. Defaults to 900 (15 minutes)." }],
    optional: true,
})
@Parameter({
    runtimeName: "Bucket",
    name: [{ code: "en-US", content: "Bucket" }],
    description: [
        { code: "en-US", content: "The bucket the object lives in. Falls back to the configured default bucket when omitted." },
    ],
    optional: true,
})
export class CreateObjectPresignedUrlFunction {
    async run(
        context: FunctionContext,
        Key: string,
        Operation?: "get" | "put",
        ExpiresInSeconds?: number,
        Bucket?: string
    ): Promise<S3PresignedUrl> {
        return presign(context, "S3_CREATE_OBJECT_PRESIGNED_URL_FAILED", Key, Operation, ExpiresInSeconds, Bucket);
    }
}
