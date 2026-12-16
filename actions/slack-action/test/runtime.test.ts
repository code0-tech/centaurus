import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server, ServerCredentials, type ServerDuplexStream } from "@grpc/grpc-js";
import { createDefinition } from "@protobuf-ts/grpc-backend";
import { ActionFlow, ActionTransferRequest, ActionTransferResponse, ActionTransferService } from "@code0-tech/tucana/aquila";
import { constructValue, toAllowedValue } from "@code0-tech/tucana/helpers";
import { WebSocketServer } from "ws";
import { expect, it, vi } from "vitest";

const host = "127.0.0.1";

// Exercise the production bundle, Hercules and both Slack SDKs. Only the two
// remote services are replaced, so this test needs no workspace or credentials.
it("logs on, receives a Socket Mode event and posts the triggered message", async () => {
    const api = createServer();
    const sockets = new WebSocketServer({ server: api });
    api.listen(0, host);
    await once(api, "listening");
    const address = host + ":" + (api.address() as AddressInfo).port;
    const calls: { path?: string; token?: string; params: Record<string, string> }[] = [];
    api.on("request", async (req, res) => {
        let form = "";
        for await (const chunk of req) form += chunk;
        calls.push({ path: req.url, token: req.headers.authorization, params: Object.fromEntries(new URLSearchParams(form)) });
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(req.url === "/api/apps.connections.open"
            ? { ok: true, url: "ws://" + address }
            : { ok: true, channel: "COUT", ts: "1712345678.123456", message: { text: "hello" } }));
    });
    const acks: string[] = [];
    sockets.on("connection", (socket) => {
        socket.on("message", (data) => acks.push(JSON.parse(data.toString()).envelope_id));
        socket.send(JSON.stringify({ type: "hello" }));
        socket.send(JSON.stringify({
            type: "events_api", envelope_id: "env1",
            payload: { type: "event_callback", event_id: "Ev1", event: { type: "message", channel: "CIN", text: "hello" } },
        }));
    });

    const aquila = new Server();
    const requests: ActionTransferRequest["data"][] = [];
    let authorization = "";
    aquila.addService(createDefinition(ActionTransferService), {
        transfer(call: ServerDuplexStream<ActionTransferRequest, ActionTransferResponse>) {
            authorization = String(call.metadata.get("authorization")[0]);
            call.on("data", ({ data }: ActionTransferRequest) => {
                requests.push(data);
                if (data.oneofKind === "logon") {
                    const updatedFlow = ActionFlow.create({
                        flowId: 7n,
                        projectId: 1n,
                        type: "SlackMessagePosted",
                        settings: [{ flowSettingId: "appToken", value: constructValue("xapp-test") }],
                    });
                    call.write(ActionTransferResponse.create({
                        data: {
                            oneofKind: "flowUpdate",
                            flowUpdate: { data: { oneofKind: "updatedFlow", updatedFlow } },
                        },
                    }));
                }
                if (data.oneofKind === "flowExecution") {
                    const { payload, executionIdentifier } = data.flowExecution;
                    const { event } = toAllowedValue(payload!) as { event: { text: string } };
                    const parameters = ["xoxb-test", "COUT", event.text].map((value) => ({
                        value: {
                            oneofKind: "literalValue" as const,
                            literalValue: { value: constructValue(value), references: [] },
                        },
                    }));
                    call.write(ActionTransferResponse.create({
                        data: {
                            oneofKind: "execution",
                            execution: { executionIdentifier, projectId: 1n, functionIdentifier: "slackPostMessage", parameters },
                        },
                    }));
                }
                if (data.oneofKind === "result") call.end();
            });
        },
    });
    const port = await new Promise<number>((resolve, reject) => {
        aquila.bindAsync(host + ":0", ServerCredentials.createInsecure(), (err, port) => err ? reject(err) : resolve(port));
    });

    const child = spawn(process.execPath, ["--input-type=module", "--eval", `
        const fetch = globalThis.fetch;
        globalThis.fetch = (url, init) => {
            const target = new URL(url);
            if (target.origin !== "https://slack.com") throw new Error("Unexpected request");
            return fetch("http://${address}" + target.pathname, { ...init, redirect: "error" });
        };
        await import("./dist/index.js");
    `], { env: {
        HERCULES_AQUILA_URL: host + ":" + port, HERCULES_AUTH_TOKEN: "test-key",
        HERCULES_ACTION_ID: "test-slack", HERCULES_SDK_VERSION: "1.2.3",
    } });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    try {
        await vi.waitFor(() => {
            expect(requests, stderr).toContainEqual(expect.objectContaining({ oneofKind: "result" }));
            expect(acks).toEqual(["env1"]);
            // A clean Aquila EOF must also suspend Slack delivery.
            expect(sockets.clients.size).toBe(0);
        }, { timeout: 8000 });
        const [header, claims, signature] = authorization.split(".");
        expect(signature).toBe(createHmac("sha256", "test-key").update(header + "." + claims).digest("base64url"));
        expect(requests).toMatchObject([
            { logon: { module: { identifier: "test-slack", version: "1.2.3" } } },
            { flowExecution: { flowId: "7" } },
            { result: { nodeResult: { result: { oneofKind: "success" } } } },
        ]);
        expect(calls).toMatchObject([
            { path: "/api/apps.connections.open", token: "Bearer xapp-test" },
            { path: "/api/chat.postMessage", token: "Bearer xoxb-test", params: { channel: "COUT", text: "hello" } },
        ]);
    } finally {
        child.kill("SIGKILL");
        for (const socket of sockets.clients) socket.terminate();
        sockets.close();
        api.closeAllConnections();
        api.close();
        aquila.forceShutdown();
    }
}, 12_000);
