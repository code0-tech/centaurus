import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { FunctionContext } from "@code0-tech/hercules";
import { S3ObjectListSchema } from "../data_types/s3ObjectList.js";
import { definedFields, getS3Client, resolveBucket, toRuntimeError } from "../helpers.js";

export async function listObjects(
    context: FunctionContext,
    errorCode: string,
    prefix?: string,
    bucket?: string,
    maxKeys?: number,
    continuationToken?: string
) {
    const Bucket = resolveBucket(context, bucket);
    const client = getS3Client(context);
    try {
        const result = await client.send(new ListObjectsV2Command({
            Bucket,
            Prefix: prefix || undefined,
            MaxKeys: maxKeys ?? undefined,
            ContinuationToken: continuationToken || undefined,
        }));

        const objects = (result.Contents ?? []).map((object) => definedFields({
            Key: object.Key,
            Size: object.Size,
            ETag: object.ETag,
            LastModified: object.LastModified?.toISOString(),
            StorageClass: object.StorageClass,
        }));
        return S3ObjectListSchema.parse(definedFields({
            Bucket,
            Prefix: prefix,
            Objects: objects,
            IsTruncated: result.IsTruncated,
            NextContinuationToken: result.NextContinuationToken,
        }));
    } catch (error) {
        throw toRuntimeError(errorCode, error);
    }
}
