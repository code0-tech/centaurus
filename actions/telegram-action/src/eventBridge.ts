import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { Action, CodeZeroEvent } from "@code0-tech/hercules";
import { Deliveries } from "./delivery.js";
import { ApiUpdate, mapTelegramCallbackQuery, mapTelegramMessage, toEventPayload } from "./helpers.js";
import { Registrations } from "./registrations.js";
import { ActionFlow, BotWebhook, matchingFlows, planWebhooks, resolveWebhookRequest, SECRET_HEADER } from "./webhook.js";

export interface WebhookConfig {
    /** The public base URL Telegram reaches the webhook server under, e.g. https://bots.example.com. */
    publicUrl?: string;
    host: string;
    port: number;
}

export function webhookConfigFromEnv(env: NodeJS.ProcessEnv = process.env): WebhookConfig {
    const port = Number(env.TELEGRAM_WEBHOOK_PORT ?? 8080);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        throw new Error(`Invalid TELEGRAM_WEBHOOK_PORT: ${env.TELEGRAM_WEBHOOK_PORT}`);
    }

    return {
        publicUrl: env.TELEGRAM_WEBHOOK_URL?.trim().replace(/\/+$/, "") || undefined,
        host: env.TELEGRAM_WEBHOOK_HOST ?? "0.0.0.0",
        port,
    };
}

// Aquila sends the snapshot one flow at a time.
const SYNC_DEBOUNCE_MS = 250;
const MAX_BODY_BYTES = 1024 * 1024;

export class EventBridge {
    private webhooks = new Map<string, BotWebhook>();
    private readonly registrations?: Registrations;
    private syncTimer?: NodeJS.Timeout;
    private ready = false;
    private warnedNoUrl = false;

    constructor(
        private readonly action: Action,
        private readonly config: WebhookConfig,
        private readonly deliveries = new Deliveries()
    ) {
        if (config.publicUrl) {
            this.registrations = new Registrations(config.publicUrl, () => this.ready ? this.webhooks : undefined);
        }
    }

    start(): Server {
        this.action.on(CodeZeroEvent.connected, () => this.changed());
        this.action.on(CodeZeroEvent.flowUpdated, (flow: ActionFlow) => {
            console.log(`Flow ${flow.flowId} (${flow.type}) was updated.`);
            this.changed();
        });
        this.action.on(CodeZeroEvent.flowDeleted, () => this.changed());

        const server = createServer((request, response) => {
            void this.handle(request, response).catch(() => respond(response, 503, "Delivery unavailable"));
        });
        server.once("close", () => {
            this.offline();
            this.deliveries.close();
        });
        server.listen(this.config.port, this.config.host, () => {
            console.log(`Listening for Telegram updates on ${this.config.host}:${this.config.port}`);
        });
        return server;
    }

    offline(): void {
        this.ready = false;
        clearTimeout(this.syncTimer);
        this.webhooks.clear();
        // Keep confirmed remote registrations until Aquila replays the snapshot.
        this.registrations?.stop();
    }

    private changed(): void {
        // Only registration is debounced. A revoked chat must stop matching immediately.
        if (this.ready) this.webhooks = planWebhooks(this.action.flows.values());
        clearTimeout(this.syncTimer);
        this.syncTimer = setTimeout(() => void this.sync(), SYNC_DEBOUNCE_MS).unref();
    }

    async sync(): Promise<void> {
        this.webhooks = planWebhooks(this.action.flows.values());
        this.ready = true;
        if (this.registrations) {
            await this.registrations.sync();
        } else if (this.webhooks.size && !this.warnedNoUrl) {
            this.warnedNoUrl = true;
            console.warn("TELEGRAM_WEBHOOK_URL is not set. Telegram webhooks will not be registered.");
        }
    }

    private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
        const body = request.method === "POST" ? await readBody(request) : "";
        if (body === undefined) return respond(response, 413, "Payload too large");
        if (!this.ready) return respond(response, 503, "Aquila unavailable");

        const result = resolveWebhookRequest(
            { method: request.method, url: request.url, secret: request.headers[SECRET_HEADER], body },
            this.webhooks
        );
        if (result.status !== 200) return respond(response, result.status, result.message);

        // A slow execution stays in flight. Telegram's retry joins the same work.
        const timer = setTimeout(() => respond(response, 503, "Delivery pending"), 8000);
        try {
            await this.dispatch(result.webhook, result.update);
            respond(response, 200, "OK");
        } finally {
            clearTimeout(timer);
        }
    }

    async dispatch(webhook: BotWebhook, update: ApiUpdate): Promise<void> {
        const match = matchingFlows(webhook, update);
        if (!match) return;
        const payload = match.identifier === "TelegramMessageReceived"
            ? toEventPayload(mapTelegramMessage(update.message!))
            : toEventPayload(mapTelegramCallbackQuery(update.callback_query!));
        await this.deliveries.deliver(this.action, `${webhook.path}/${update.update_id}`, match.flows, payload);
    }
}

async function readBody(request: IncomingMessage): Promise<string | undefined> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
            request.resume();
            return undefined;
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
}

function respond(response: ServerResponse, status: number, message: string): void {
    if (response.headersSent || response.destroyed) return;
    response.writeHead(status, { "Content-Type": "text/plain" });
    response.end(message);
}
