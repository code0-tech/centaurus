import "reflect-metadata";
import { projectFiles } from "./projectFiles.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FunctionContext } from "@code0-tech/hercules";
import { UploadObjectFunction } from "../src/functions/objects/uploadObjectFunction.js";
import { DownloadObjectFunction } from "../src/functions/objects/downloadObjectFunction.js";
import { DeleteObjectFunction } from "../src/functions/objects/deleteObjectFunction.js";
import { ListObjectsFunction } from "../src/functions/objects/listObjectsFunction.js";
import { CreateObjectPresignedUrlFunction } from "../src/functions/objects/createPresignedUrlFunction.js";
import { UploadFilesFunction } from "../src/functions/files/uploadFilesFunction.js";
import { DownloadFileFunction } from "../src/functions/files/downloadFileFunction.js";
import { DeleteFileFunction } from "../src/functions/files/deleteFileFunction.js";
import { ListFilesFunction } from "../src/functions/files/listFilesFunction.js";
import { CreateFilePresignedUrlFunction } from "../src/functions/files/createPresignedUrlFunction.js";

/**
 * Runs the functions against a real S3-compatible server. Skipped unless S3_TEST_ENDPOINT is set.
 * Start one locally with:
 *   docker run --rm -d --name s3-test -p 9190:9090 -e COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS=test-bucket adobe/s3mock
 *   S3_TEST_ENDPOINT=http://127.0.0.1:9190 npm test
 */
const endpoint = process.env.S3_TEST_ENDPOINT;
const bucket = process.env.S3_TEST_BUCKET ?? "test-bucket";
const config: Record<string, string> = {
    endpoint: endpoint ?? "",
    region: process.env.S3_TEST_REGION ?? "us-east-1",
    access_key_id: process.env.S3_TEST_ACCESS_KEY_ID ?? "test",
    secret_access_key: process.env.S3_TEST_SECRET_ACCESS_KEY ?? "test",
    bucket,
};
const context = {
    projectId: 1,
    executionId: "test-execution",
    executeFlow: async () => null,
    matchedConfig: {
        projectId: 1,
        configValues: Object.entries(config).map(([identifier, value]) => ({ identifier, value })),
        findConfig: (identifier: string) => config[identifier],
    },
} as FunctionContext;
const prefix = `it-${Date.now()}`;

afterEach(() => vi.restoreAllMocks());

describe.skipIf(!endpoint)("s3-action against a real S3-compatible server", () => {
    it("uploads and downloads raw data (object set)", async () => {
        const uploaded = await new UploadObjectFunction().run(context, `${prefix}/data.json`, '{"a":1}', "application/json");
        expect(uploaded).toMatchObject({ Key: `${prefix}/data.json`, Bucket: bucket });

        const downloaded = await new DownloadObjectFunction().run(context, `${prefix}/data.json`);
        expect(downloaded).toMatchObject({ Key: `${prefix}/data.json`, Data: '{"a":1}', ContentType: "application/json" });
    });

    it("uploads multiple files and downloads one as FILE (file set)", async () => {
        const files = projectFiles();
        const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
        const uploaded = await new UploadFilesFunction().run(
            context,
            [
                files.save("a.txt", "text/plain", Buffer.from("hello")),
                files.save("b.bin", "application/octet-stream", bytes),
            ],
            `${prefix}/files/`
        );
        expect(uploaded.map((o) => o.Key)).toEqual([`${prefix}/files/a.txt`, `${prefix}/files/b.bin`]);

        const downloaded = await new DownloadFileFunction().run(context, `${prefix}/files/b.bin`);
        expect(downloaded.File.fileName).toBe("b.bin");
        expect(downloaded.File.id).toBe(3);
        expect(files.bytes(downloaded.File.id)).toEqual(bytes);
    });

    it("lists objects and files under a prefix", async () => {
        const objects = await new ListObjectsFunction().run(context, `${prefix}/`);
        expect(objects.Objects.map((o) => o.Key).sort()).toEqual(
            [`${prefix}/data.json`, `${prefix}/files/a.txt`, `${prefix}/files/b.bin`].sort()
        );
        const files = await new ListFilesFunction().run(context, `${prefix}/files/`);
        expect(files.Objects.map((o) => o.Key).sort()).toEqual([`${prefix}/files/a.txt`, `${prefix}/files/b.bin`]);
    });

    it("paginates with MaxKeys and ContinuationToken", async () => {
        const first = await new ListObjectsFunction().run(context, `${prefix}/`, undefined, 2);
        expect(first.Objects).toHaveLength(2);
        expect(first.IsTruncated).toBe(true);
        const second = await new ListObjectsFunction().run(context, `${prefix}/`, undefined, 2, first.NextContinuationToken);
        expect(second.Objects).toHaveLength(1);
    });

    it("creates working presigned GET and PUT URLs", async () => {
        const put = await new CreateObjectPresignedUrlFunction().run(context, `${prefix}/presigned.txt`, "put", 60);
        expect((await fetch(put.Url, { method: "PUT", body: "via presigned put" })).ok).toBe(true);

        const get = await new CreateFilePresignedUrlFunction().run(context, `${prefix}/presigned.txt`, "get", 60);
        const response = await fetch(get.Url);
        expect(response.ok).toBe(true);
        expect(await response.text()).toBe("via presigned put");
    });

    it("deletes objects and files", async () => {
        await new DeleteObjectFunction().run(context, `${prefix}/data.json`);
        await new DeleteFileFunction().run(context, `${prefix}/files/a.txt`);
        await new DeleteFileFunction().run(context, `${prefix}/presigned.txt`);
        const remaining = await new ListObjectsFunction().run(context, `${prefix}/`);
        expect(remaining.Objects.map((o) => o.Key)).toEqual([`${prefix}/files/b.bin`]);
    });

    it("maps errors to runtime errors", async () => {
        await expect(new DownloadFileFunction().run(context, `${prefix}/missing.txt`)).rejects.toMatchObject({
            code: "S3_DOWNLOAD_FILE_FAILED",
        });
        await expect(new ListObjectsFunction().run(context, undefined, "bucket-that-does-not-exist")).rejects.toMatchObject({
            code: expect.stringMatching(/^S3_/),
        });
    });
});
