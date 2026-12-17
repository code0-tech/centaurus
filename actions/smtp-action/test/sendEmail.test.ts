import "reflect-metadata";
import { once } from "node:events";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import type { FunctionContext } from "@code0-tech/hercules";
import nodemailer from "nodemailer";
import { afterEach, expect, it, vi } from "vitest";
import { sendEmail } from "../src/helpers.js";

function context(port: number): FunctionContext {
    const config: Record<string, string> = {
        host: "127.0.0.1",
        port: String(port),
        from_address: "sender@example.test",
    };
    return {
        projectId: 1,
        executionId: "test",
        matchedConfig: {
            projectId: 1,
            configValues: Object.entries(config).map(([identifier, value]) => ({ identifier, value })),
            findConfig: (key) => config[key],
        },
        executeFlow: async () => null,
    };
}

afterEach(() => vi.restoreAllMocks());

it("composes To, Cc, Bcc, HTML and a binary attachment with Nodemailer", async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true });
    const send = vi.spyOn(transport, "sendMail");
    vi.spyOn(nodemailer, "createTransport").mockReturnValueOnce(transport);
    const bytes = Buffer.from([0, 1, 127, 128, 254, 255]);
    const result = await sendEmail({
        To: "a@example.test, b@example.test",
        Cc: "copy@example.test",
        Bcc: "hidden@example.test",
        Subject: "Test message",
        Text: "Plain text",
        Html: "<p>Formatted</p>",
        Attachments: [{
            fileName: "sample.bin",
            contentType: "application/octet-stream",
            valueType: "base64",
            value: bytes.toString("base64"),
        }],
    }, context(587));

    const info = await send.mock.results[0].value;
    const message = JSON.parse(info.message);
    expect(message).toMatchObject({
        to: [{ address: "a@example.test" }, { address: "b@example.test" }],
        cc: [{ address: "copy@example.test" }],
        bcc: [{ address: "hidden@example.test" }],
        subject: "Test message",
        text: "Plain text",
        html: "<p>Formatted</p>",
        attachments: [{ filename: "sample.bin", contentType: "application/octet-stream", encoding: "base64" }],
    });
    expect(Buffer.from(message.attachments[0].content, "base64")).toEqual(bytes);
    expect(result.messageId).toBe(info.messageId);
    expect(result.to).toEqual(["a@example.test", "b@example.test", "copy@example.test", "hidden@example.test"]);
});

it("maps a real SMTP response with both accepted and rejected recipients", async () => {
    // The JSON transport has no SMTP delivery status. Reply on loopback only.
    const server = createServer((socket) => {
        let readingBody = false;
        socket.write("220 localhost ESMTP\r\n");
        createInterface({ input: socket, crlfDelay: Infinity }).on("line", (line) => {
            if (readingBody) {
                if (line !== ".") return;
                readingBody = false;
                socket.write("250 Queued\r\n");
            } else if (line === "RCPT TO:<reject@example.test>") {
                socket.write("550 Unknown recipient\r\n");
            } else if (line === "DATA") {
                readingBody = true;
                socket.write("354 Send message\r\n");
            } else if (line === "QUIT") {
                socket.end("221 Bye\r\n");
            } else {
                socket.write("250 OK\r\n");
            }
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Missing SMTP test port");
        const result = await sendEmail({
            To: "accept@example.test, reject@example.test",
            Subject: "Delivery test",
            Text: "Hello",
        }, context(address.port));
        expect(result).toEqual({
            messageId: expect.stringMatching(/^<.+>$/),
            accepted: ["accept@example.test"],
            rejected: ["reject@example.test"],
            response: "250 Queued",
            from: "sender@example.test",
            to: ["accept@example.test", "reject@example.test"],
        });
    } finally {
        server.close();
    }
});
