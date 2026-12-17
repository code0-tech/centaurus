import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { vi } from "vitest";
import { buildFileValue, type FileUploadOptions } from "@code0-tech/hercules";
import { action } from "../src/action.js";

// Exercise the actual S3 client independently of a running CodeZero project.
export function projectFiles() {
    const stored = new Map<number, { name: string; type: string; bytes: Buffer }>();
    const metadata = (id: number) => {
        const { name, type, bytes } = stored.get(id)!;
        return {
            id: BigInt(id), fileName: name, contentType: type, byteSize: BigInt(bytes.length),
            path: "/" + name, checksum: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
        };
    };
    const save = (name: string, type: string, bytes: Buffer) => {
        const id = stored.size + 1;
        stored.set(id, { name, type, bytes });
        return buildFileValue(metadata(id));
    };
    const get = vi.spyOn(action.files, "getFile").mockImplementation(async id =>
        stored.has(Number(id)) ? metadata(Number(id)) : null);
    const read = vi.spyOn(action.files, "downloadStream").mockImplementation(async id => ({
        metadata: metadata(Number(id)), content: Readable.from([stored.get(Number(id))!.bytes]),
    }));
    const write = vi.spyOn(action.files, "uploadValue").mockImplementation(async (options: FileUploadOptions) => {
        if (!(options.content instanceof Readable)) throw new Error("Expected an object stream");
        return save(options.fileName, options.contentType, await buffer(options.content));
    });
    return { get, read, write, save, bytes: (id: number) => stored.get(id)?.bytes };
}
