import { callTelegram } from "./api.js";
import { ALLOWED_UPDATES, BotWebhook, webhookPath } from "./webhook.js";

const RETRY_MS = 60_000;

/** Serialize changes for one bot without holding up other bots or local routing. */
export class Registrations {
    private readonly registered = new Map<string, string>();
    private readonly active = new Map<string, Promise<void>>();
    private readonly retries = new Map<string, { secret?: string; timer: NodeJS.Timeout }>();

    constructor(
        private readonly publicUrl: string,
        private readonly routes: () => Map<string, BotWebhook> | undefined
    ) {}

    async sync(): Promise<void> {
        const routes = this.routes();
        if (!routes) return;
        const tokens = new Set([...this.registered.keys(), ...this.active.keys(), ...this.retries.keys()]);
        for (const webhook of routes.values()) tokens.add(webhook.token);
        await Promise.all([...tokens].map((token) => this.schedule(token)));
    }

    stop(): void {
        for (const { timer } of this.retries.values()) clearTimeout(timer);
        this.retries.clear();
    }

    private schedule(token: string): Promise<void> {
        const previous = this.active.get(token);
        const work = (previous ?? Promise.resolve()).then(() => this.reconcile(token)).finally(() => {
            if (this.active.get(token) === work) this.active.delete(token);
        });
        this.active.set(token, work);
        return work;
    }

    private async reconcile(token: string): Promise<void> {
        const routes = this.routes();
        if (!routes) return;
        const webhook = routes.get(webhookPath(token));
        const retry = this.retries.get(token);
        // An unrelated flow change must not bypass this bot's backoff. An
        // actual change of operation (e.g. rotate, then delete) must proceed.
        if (retry && retry.secret === webhook?.secret) return;
        clearTimeout(retry?.timer);
        this.retries.delete(token);
        const bot = /^(\d+):[\w-]+$/.exec(token)?.[1] ?? "[redacted]";
        try {
            if (!webhook) {
                if (!this.registered.has(token)) return;
                await callTelegram(token, "deleteWebhook");
                this.registered.delete(token);
                console.log(`Removed the Telegram webhook of bot ${bot}.`);
                return;
            }
            const url = this.publicUrl + webhook.path;
            const fingerprint = url + "\n" + webhook.secret;
            if (this.registered.get(token) === fingerprint) return;
            await callTelegram(token, "setWebhook", {
                url,
                secret_token: webhook.secret,
                allowed_updates: ALLOWED_UPDATES,
            });
            this.registered.set(token, fingerprint);
            console.log(`Registered the Telegram webhook of bot ${bot} for ${webhook.flows.length} flow(s).`);
        } catch {
            // Keep the last confirmed registration, including after a failed rotation.
            console.error(`Could not ${webhook ? "register" : "remove"} the Telegram webhook of bot ${bot}.`);
            if (this.routes()) {
                const timer = setTimeout(() => {
                    this.retries.delete(token);
                    void this.schedule(token);
                }, RETRY_MS).unref();
                this.retries.set(token, { secret: webhook?.secret, timer });
            }
        }
    }
}
