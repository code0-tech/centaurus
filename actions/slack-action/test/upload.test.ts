import "reflect-metadata";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { afterEach, expect, it, vi } from "vitest";
import { RuntimeError, type FunctionContext } from "@code0-tech/hercules";
import { action } from "../src/action.js";
import * as helpers from "../src/helpers.js";
import { UploadFileFunction } from "../src/functions/uploadFileFunction.js";

const input = { id: 8, fileName: "old.txt", size: 4, contentType: "text/plain", checksum: "old" };
const content = Buffer.from([0, 255, 0, 100]);
const context = {} as FunctionContext;
const call = (file = input, title?: string) =>
    new UploadFileFunction().run(context, "fixture", "C01", file, title);

function localSlack() {
    const filesUploadV2 = vi.fn(async ({ file }: { file: Readable }) => {
        expect(await buffer(file)).toEqual(content);
        return { files: [{ files: [{ id: "F1", name: "current.bin" }] }] };
    });
    vi.spyOn(helpers, "getSlackClient").mockReturnValue({ filesUploadV2 } as unknown as ReturnType<typeof helpers.getSlackClient>);
    return filesUploadV2;
}

afterEach(() => vi.restoreAllMocks());

it.each([undefined, "My report"])("uses a project stream and current filename with title %s", async title => {
    const upload = localSlack();
    const stream = Readable.from([content]);
    const read = vi.spyOn(action.files, "downloadStream").mockResolvedValue({
        metadata: { id: 8n, fileName: "current.bin", byteSize: 4n, contentType: "application/octet-stream", checksum: "new", path: "/current.bin" },
        content: stream,
    });
    const result = await call(input, title);
    expect(read).toHaveBeenCalledWith(8);
    expect(upload).toHaveBeenCalledWith({ channel_id: "C01", filename: "current.bin", title: title ?? "current.bin", file: stream });
    expect(result.id).toBe("F1");
    expect(stream.destroyed).toBe(true);
});

it("never calls Slack for malformed, expired or inaccessible files", async () => {
    const upload = localSlack();
    const denied = new RuntimeError("AQ-FILE-0003", "no access");
    const read = vi.spyOn(action.files, "downloadStream").mockRejectedValue(denied);
    await expect(call({ ...input, id: -1 })).rejects.toMatchObject({ code: "SLACK_INVALID_FILE" });
    await expect(call()).rejects.toBe(denied);
    expect(read).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
});
