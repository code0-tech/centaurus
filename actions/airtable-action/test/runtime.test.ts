import "reflect-metadata";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { Server, ServerCredentials, type ServerDuplexStream } from "@grpc/grpc-js";
import { createDefinition } from "@protobuf-ts/grpc-backend";
import { ActionTransferRequest, ActionTransferResponse, ActionTransferService } from "@code0-tech/tucana/aquila";
import { constructValue } from "@code0-tech/tucana/helpers";
import { expect, it, vi } from "vitest";

// Only Aquila is replaced. In particular these requests exercise Hercules' handling
// of a synchronous throw, which a direct call to run() would miss.
it("reports bad input on the same stream and logs on again after a clean EOF", async () => {
    const server = new Server();
    const logons: ActionTransferRequest["data"][] = [];
    const calls = [
        { name: "airtableCreateSort", args: ["Name", "up"], expected: "AIRTABLE_INVALID_SORT" },
        { name: "airtableCreateSort", args: ["Name", "asc"], expected: "success" },
        { name: "airtableCreateFieldMap", args: ["", "Ada"], expected: "AIRTABLE_MISSING_PARAMETER" },
        { name: "airtableCreateFieldMap", args: ["Name", "Ada"], expected: "success" },
        { name: "airtableAddAttachment", args: ["Files", "invalid"], expected: "AIRTABLE_INVALID_ATTACHMENT_URL" },
        { name: "airtableAddAttachment", args: ["Files", "https://example.com/a.pdf"], expected: "success" },
    ];
    const replies: (string | undefined)[] = [];
    const authorizations: string[] = [];
    server.addService(createDefinition(ActionTransferService), {
        transfer(call: ServerDuplexStream<ActionTransferRequest, ActionTransferResponse>) {
            authorizations.push(String(call.metadata.get("authorization")[0]));
            function sendNext() {
                const next = calls[replies.length];
                if (!next) return call.end();
                call.write(ActionTransferResponse.create({
                    data: {
                        oneofKind: "execution",
                        execution: {
                            projectId: 1n,
                            executionIdentifier: String(replies.length),
                            functionIdentifier: next.name,
                            parameters: next.args.map((value) => ({
                                value: {
                                    oneofKind: "literalValue" as const,
                                    literalValue: { value: constructValue(value), references: [] },
                                },
                            })),
                        },
                    },
                }));
            }
            call.on("data", ({ data }: ActionTransferRequest) => {
                if (data.oneofKind === "logon") {
                    logons.push(data);
                    if (logons.length === 1) sendNext();
                }
                if (data.oneofKind === "result") {
                    const result = data.result.nodeResult!.result;
                    replies.push(result.oneofKind === "error" ? result.error.code : result.oneofKind);
                    sendNext();
                }
            });
        },
    });
    const port = await new Promise<number>((resolve, reject) => {
        server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, port) =>
            error ? reject(error) : resolve(port));
    });
    const child = spawn(process.execPath, ["dist/index.js"], {
        env: {
            HERCULES_AQUILA_URL: "127.0.0.1:" + port,
            HERCULES_AUTH_TOKEN: "test-key",
            HERCULES_ACTION_ID: "test-airtable",
            HERCULES_SDK_VERSION: "1.2.3",
            AQUILA_URL: "127.0.0.1:1",
            AUTH_TOKEN: "ignored",
            ACTION_ID: "ignored",
            VERSION: "ignored",
        },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    try {
        await vi.waitFor(() => {
            expect(replies, stderr).toEqual(calls.map(({ expected }) => expected));
            expect(logons).toHaveLength(2);
        }, { timeout: 25_000 });
        for (const [index, logon] of logons.entries()) {
            const [header, claims, signature] = authorizations[index].split(".");
            expect(signature).toBe(createHmac("sha256", "test-key").update(header + "." + claims).digest("base64url"));
            expect(logon).toMatchObject({ logon: { module: {
                identifier: "test-airtable",
                version: "1.2.3",
                configurations: [{ identifier: "api_token" }, { identifier: "endpoint_url" }],
            } } });
        }
    } finally {
        child.kill();
        server.forceShutdown();
    }
}, 30_000);
