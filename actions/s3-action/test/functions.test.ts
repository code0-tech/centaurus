import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";
import { ConfigManager, type FunctionContext } from "@code0-tech/hercules";
import { constructValue } from "@code0-tech/tucana/helpers";
import { CreateFilePresignedUrlFunction } from "../src/functions/files/createPresignedUrlFunction.js";
import { DeleteFileFunction } from "../src/functions/files/deleteFileFunction.js";
import { DownloadFileFunction } from "../src/functions/files/downloadFileFunction.js";
import { ListFilesFunction } from "../src/functions/files/listFilesFunction.js";
import { UploadFilesFunction } from "../src/functions/files/uploadFilesFunction.js";
import { CreateObjectPresignedUrlFunction } from "../src/functions/objects/createPresignedUrlFunction.js";
import { DeleteObjectFunction } from "../src/functions/objects/deleteObjectFunction.js";
import { DownloadObjectFunction } from "../src/functions/objects/downloadObjectFunction.js";
import { ListObjectsFunction } from "../src/functions/objects/listObjectsFunction.js";
import { UploadObjectFunction } from "../src/functions/objects/uploadObjectFunction.js";

const configs = new ConfigManager();
configs.update([{
    projectId: 1n,
    moduleConfigurations: Object.entries({
        bucket: "test-bucket",
        endpoint: "http://127.0.0.1:9000",
        access_key_id: "test-id",
        secret_access_key: "test-secret",
    }).map(([identifier, value]) => ({ identifier, value: constructValue(value) })),
}]);
const context: FunctionContext = {
    projectId: 1n,
    executionId: "test",
    matchedConfig: configs.get(1n)!,
    executeFlow: async () => null,
};
const file = { fileName: "a.bin", contentType: "application/octet-stream", valueType: "base64" as const, value: "AP8=" };

// Use the promise overload of send, not its callback overload.
const client: { send(command: { input: unknown }): Promise<unknown> } = S3Client.prototype;
afterEach(() => vi.restoreAllMocks());

describe("Hercules result serialization", () => {
    it("returns serializable writes when the bucket has no version IDs or delete markers", async () => {
        vi.spyOn(client, "send").mockResolvedValue({});
        const results = [
            await new UploadObjectFunction().run(context, "a.txt", "hello"),
            await new UploadFilesFunction().run(context, [file]),
            await new DeleteObjectFunction().run(context, "a.txt"),
            await new DeleteFileFunction().run(context, file.fileName),
        ];
        for (const result of results) expect(() => constructValue(result)).not.toThrow();
    });

    it("handles absent download metadata for binary and text objects", async () => {
        vi.spyOn(client, "send").mockResolvedValue({
            Body: { transformToByteArray: async () => Uint8Array.of(0, 255), transformToString: async () => "hello" },
        });
        const binary = await new DownloadFileFunction().run(context, "dir/a.bin");
        const text = await new DownloadObjectFunction().run(context, "a.txt");
        expect(binary.File).toStrictEqual(file);
        expect(text.Data).toBe("hello");
        expect(() => constructValue([binary, text])).not.toThrow();
    });

    for (const list of [new ListFilesFunction(), new ListObjectsFunction()]) {
        it(`${list.constructor.name} preserves zero and omits absent page and entry fields`, async () => {
            const send = vi.spyOn(client, "send")
                .mockResolvedValueOnce({ IsTruncated: false })
                .mockResolvedValueOnce({ IsTruncated: false, Contents: [{ Key: "empty", Size: 0 }] });
            await list.run(context, undefined, undefined, 0);
            expect(send.mock.calls[0][0].input).toMatchObject({ MaxKeys: 0 });
            const page = await list.run(context);
            expect(page).toStrictEqual({
                Bucket: "test-bucket", IsTruncated: false, Objects: [{ Key: "empty", Size: 0 }],
            });
            expect(() => constructValue(page)).not.toThrow();
        });
    }
});

it("validates every filename before starting any upload", async () => {
    const send = vi.spyOn(client, "send").mockResolvedValue({});
    await expect(new UploadFilesFunction().run(context, [file, { ...file, fileName: "" }]))
        .rejects.toMatchObject({ code: "S3_MISSING_FILE_NAME" });
    expect(send).not.toHaveBeenCalled();
});

for (const signer of [new CreateFilePresignedUrlFunction(), new CreateObjectPresignedUrlFunction()]) {
    describe(signer.constructor.name, () => {
        it("signs a PUT without committing to an empty payload", async () => {
            const result = await signer.run(context, "a.bin", "put");
            const query = new URL(result.Url).searchParams;
            expect(query.has("x-amz-checksum-crc32")).toBe(false);
            expect(query.get("X-Amz-Expires")).toBe("900");
            expect(query.get("X-Amz-Credential")).toMatch(/^test-id\//);
        });

        it.each([-1, 0, 1.5, 604801])("rejects a lifetime of %s seconds", async (seconds) => {
            await expect(signer.run(context, "a.bin", "get", seconds))
                .rejects.toMatchObject({ code: "S3_INVALID_PRESIGNED_URL_EXPIRY" });
        });
    });
}
