import "reflect-metadata";
import { Readable } from "node:stream";
import nodemailer from "nodemailer";
import { afterEach, expect, it, vi } from "vitest";
import { RuntimeError, type FunctionContext } from "@code0-tech/hercules";
import { action } from "../src/action.js";
import { SendEmailWithAttachmentsFunction } from "../src/functions/sendEmailWithAttachmentsFunction.js";
import { SendEmailFunction } from "../src/functions/sendEmailFunction.js";

const context: FunctionContext = {
    projectId: 1n, executionId: "test", executeFlow: async () => null,
    matchedConfig: {
        projectId: 1n, configValues: [],
        findConfig: key => ({ host: "localhost", from_address: "from@example.invalid" })[key],
    },
};
const file = { id: 2, fileName: "old.dat", contentType: "text/plain", size: 3, checksum: "sha256:test" };
const metadata = { id: 2n, fileName: "new.pdf", path: "/new.pdf", contentType: "application/pdf", byteSize: 3n, checksum: file.checksum };
const send = (files: typeof file[]) =>
    new SendEmailWithAttachmentsFunction().run(context, "to@example.invalid", "Subject", "Hello", files);

// Use Nodemailer's real MIME encoder without an SMTP connection.
function captureMail() {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
    vi.spyOn(nodemailer, "createTransport").mockReturnValue(transport as unknown as ReturnType<typeof nodemailer.createTransport>);
    const sent = vi.spyOn(transport, "sendMail");
    return { sent, message: async () => (await sent.mock.results[0].value).message.toString("utf8") as string };
}

afterEach(() => vi.restoreAllMocks());

it("attaches current project bytes and names in order with a single MIME encoding", async () => {
    const mail = captureMail();
    const second = { ...metadata, id: 3n, fileName: "notes.txt", contentType: "text/plain" };
    vi.spyOn(action.files, "getFile").mockResolvedValueOnce(metadata).mockResolvedValueOnce(second);
    const read = vi.spyOn(action.files, "downloadStream")
        .mockResolvedValueOnce({ metadata, content: Readable.from([Buffer.from([0, 255, 1])]) })
        .mockResolvedValueOnce({ metadata: second, content: Readable.from([Buffer.from("abc")]) });
    await send([file, { ...file, id: 3 }]);
    expect(read.mock.calls).toEqual([[2], [3]]);
    const mime = await mail.message();
    expect(mime).toContain("application/pdf");
    expect(mime).toMatch(/filename=new\.pdf[\s\S]*AP8B[\s\S]*filename=notes\.txt[\s\S]*YWJj/);
    expect(mime).not.toContain("old.dat");
});

it("does not submit mail when the second file is unavailable", async () => {
    const mail = captureMail();
    const read = vi.spyOn(action.files, "downloadStream");
    vi.spyOn(action.files, "getFile").mockResolvedValueOnce(metadata).mockResolvedValueOnce(null);
    await expect(send([file, { ...file, id: 9 }])).rejects.toMatchObject({ code: "SMTP_FILE_UNAVAILABLE" });
    expect(read).not.toHaveBeenCalled();
    expect(mail.sent).not.toHaveBeenCalled();
});

it("rejects expired or invalid inputs and preserves permission errors", async () => {
    const mail = captureMail();
    const denied = new RuntimeError("AQ-FILE-0003", "access denied");
    vi.spyOn(action.files, "getFile").mockResolvedValueOnce({ ...metadata, expiresAt: 1n }).mockRejectedValueOnce(denied);
    await expect(send([])).rejects.toMatchObject({ code: "SMTP_INVALID_FILE" });
    await expect(send([{ ...file, id: 0 }])).rejects.toMatchObject({ code: "SMTP_INVALID_FILE" });
    await expect(send([file])).rejects.toMatchObject({ code: "SMTP_FILE_UNAVAILABLE" });
    await expect(send([file])).rejects.toBe(denied);
    expect(mail.sent).not.toHaveBeenCalled();
});

it("keeps ordinary mail independent of storage", async () => {
    const mail = captureMail();
    const read = vi.spyOn(action.files, "getFile");
    await new SendEmailFunction().run(context, "to@example.invalid", "Subject", "Plain message");
    expect(read).not.toHaveBeenCalled();
    expect(await mail.message()).toContain("Plain message");
});
