import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { FunctionContext, RuntimeError } from "@code0-tech/hercules";
import { S3PresignedUrlSchema } from "../data_types/s3PresignedUrl.js";
import { getS3Client, resolveBucket, toRuntimeError } from "../helpers.js";

export async function presign(
    context: FunctionContext,
    errorCode: string,
    key: string,
    operation?: "get" | "put",
    expiresInSeconds?: number,
    bucket?: string
) {
    const method = operation ?? "get";
    const expiresIn = expiresInSeconds ?? 900;
    if (method !== "get" && method !== "put") {
        throw new RuntimeError("S3_INVALID_PRESIGNED_URL_OPERATION", `Operation must be 'get' or 'put', got '${method}'.`);
    }
    if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 604800) {
        throw new RuntimeError("S3_INVALID_PRESIGNED_URL_EXPIRY", "ExpiresInSeconds must be an integer from 1 to 604800.");
    }

    const input = { Bucket: resolveBucket(context, bucket), Key: key };
    const client = getS3Client(context, "presign");
    try {
        const command = method === "get" ? new GetObjectCommand(input) : new PutObjectCommand(input);
        const url = await getSignedUrl(client, command, { expiresIn });
        return S3PresignedUrlSchema.parse({ ...input, Url: url, Operation: method, ExpiresInSeconds: expiresIn });
    } catch (error) {
        throw toRuntimeError(errorCode, error);
    }
}
