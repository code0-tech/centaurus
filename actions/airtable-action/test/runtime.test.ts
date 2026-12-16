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
    const replies: string[] = [];
    let authorization = "";
    server.addService(createDefinition(ActionTransferService), {
        transfer(call: ServerDuplexStream<ActionTransferRequest, ActionTransferResponse>) {
            authorization = String(call.metadata.get("authorization")[0]);
            function sort(direction: string) {
                call.write(ActionTransferResponse.create({
                    data: {
                        oneofKind: "execution",
                        execution: {
                            projectId: 1n,
                            executionIdentifier: direction,
                            functionIdentifier: "airtableCreateSort",
                            parameters: ["Name", direction].map((value) => ({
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
                    if (logons.length === 1) sort("up");
                }
                if (data.oneofKind === "result") {
                    const result = data.result.nodeResult!.result;
                    replies.push(result.oneofKind === "error" ? result.error.code : "ok");
                    if (replies.length === 1) sort("asc");
                    else call.end();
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
        },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    try {
        await vi.waitFor(() => {
            expect(replies, stderr).toEqual(["AIRTABLE_INVALID_SORT", "ok"]);
            expect(logons).toHaveLength(2);
        }, { timeout: 25_000 });
        const [header, claims, signature] = authorization.split(".");
        expect(signature).toBe(createHmac("sha256", "test-key").update(header + "." + claims).digest("base64url"));
        expect(logons[0]).toMatchObject({ logon: { module: {
            identifier: "test-airtable",
            version: "1.2.3",
            configurations: [{ identifier: "api_token" }, { identifier: "endpoint_url" }],
        } } });
    } finally {
        child.kill();
        server.forceShutdown();
    }
}, 30_000);
