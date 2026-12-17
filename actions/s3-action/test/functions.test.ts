import "reflect-metadata";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { RuntimeError } from "@code0-tech/hercules";
import { projectFiles } from "./projectFiles.js";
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
const bytes = Buffer.from([0, 255]);
const mime = "application/octet-stream";

// Use the promise overload of send, not its callback overload.
const client: { send(command: { input: unknown }): Promise<unknown> } = S3Client.prototype;
afterEach(() => vi.restoreAllMocks());

describe("Hercules result serialization", () => {
    it("returns serializable writes when the bucket has no version IDs or delete markers", async () => {
        vi.spyOn(client, "send").mockResolvedValue({});
        const file = projectFiles().save("a.bin", mime, bytes);
        const results = [
            await new UploadObjectFunction().run(context, "a.txt", "hello"),
            await new UploadFilesFunction().run(context, [file]),
            await new DeleteObjectFunction().run(context, "a.txt"),
            await new DeleteFileFunction().run(context, file.fileName),
        ];
        for (const result of results) expect(() => constructValue(result)).not.toThrow();
    });

    it("handles absent download metadata for binary and text objects", async () => {
        const files = projectFiles();
        vi.spyOn(client, "send")
            .mockResolvedValueOnce({ Body: Readable.from([bytes]) })
            .mockResolvedValueOnce({ Body: { transformToString: async () => "hello" } });
        const binary = await new DownloadFileFunction().run(context, "dir/a.bin");
        const text = await new DownloadObjectFunction().run(context, "a.txt");
        expect(binary.File).toMatchObject({ fileName: "a.bin", id: 1, contentType: mime, size: 2 });
        expect(files.bytes(binary.File.id)).toEqual(bytes);
        expect(binary.File).not.toHaveProperty("value");
        expect(files.write).toHaveBeenCalledWith(expect.objectContaining({ onConflict: "rename" }));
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

it("rejects a missing file anywhere in the batch before sending a PUT", async () => {
    const files = projectFiles();
    const file = files.save("a.bin", mime, bytes);
    const send = vi.spyOn(client, "send").mockResolvedValue({});
    await expect(new UploadFilesFunction().run(context, [file, { ...file, id: 9 }]))
        .rejects.toMatchObject({ code: "S3_FILE_UNAVAILABLE" });
    expect(send).not.toHaveBeenCalled();
    expect(files.read).not.toHaveBeenCalled();
});

it("streams a download back to S3 using current project metadata, including empty files", async () => {
    const files = projectFiles();
    const original = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    const bodies: Buffer[] = [];
    const send = vi.spyOn(client, "send")
        .mockResolvedValueOnce({ Body: Readable.from([original]), ContentType: "application/pdf", ETag: "revision" })
        .mockImplementation(async command => {
            bodies.push(await buffer((command.input as { Body: Readable }).Body));
            return {};
        });
    const result = await new DownloadFileFunction().run(context, "dir/a.pdf");
    expect(result.ETag).toBe("revision");
    const stale = { ...result.File, fileName: "old.bin", contentType: mime, size: 1 };
    const empty = files.save("empty", mime, Buffer.alloc(0));
    const written = await new UploadFilesFunction().run(context, [stale, empty], "archive");
    expect(written.map(item => item.Key)).toEqual(["archive/a.pdf", "archive/empty"]);
    expect(send.mock.calls[1][0].input).toMatchObject({ ContentType: "application/pdf", ContentLength: 256 });
    expect(bodies).toEqual([original, Buffer.alloc(0)]);
});

it("preserves storage errors and closes an unconsumed S3 stream", async () => {
    const body = Readable.from([bytes]);
    vi.spyOn(client, "send").mockResolvedValue({ Body: body });
    const denied = new RuntimeError("AQ-FILE-0003", "not available");
    projectFiles().write.mockRejectedValueOnce(denied);
    await expect(new DownloadFileFunction().run(context, "a.bin")).rejects.toBe(denied);
    expect(body.destroyed).toBe(true);
});

it("rejects folder markers and missing response bodies without storing empty files", async () => {
    const files = projectFiles();
    const send = vi.spyOn(client, "send").mockResolvedValue({});
    await expect(new DownloadFileFunction().run(context, "folder/")).rejects.toMatchObject({ code: "S3_INVALID_FILE_NAME" });
    expect(send).not.toHaveBeenCalled();
    await expect(new DownloadFileFunction().run(context, "folder/a")).rejects.toMatchObject({ code: "S3_DOWNLOAD_FILE_FAILED" });
    expect(files.write).not.toHaveBeenCalled();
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
