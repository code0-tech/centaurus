import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Action, PlainValue, RuntimeError } from "@code0-tech/hercules";
import type { ActionFlow } from "./webhook.js";

const RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING = 1024;

/**
 * Keep receipts, never update bodies or bot credentials. A receipt with an
 * empty flow ID covers the whole update. On partial failure the successful
 * flows keep their individual receipts so a retry only runs missing flows.
 */
export class Deliveries {
    private readonly pending = new Map<string, Promise<void>>();
    private readonly db: DatabaseSync;

    constructor(directory?: string) {
        if (directory) mkdirSync(directory, { recursive: true, mode: 0o700 });
        this.db = new DatabaseSync(directory ? join(directory, "telegram.sqlite") : ":memory:");
        try {
            // Hold the writer lock for the lifetime of the webhook consumer.
            this.db.exec(`
                PRAGMA locking_mode = EXCLUSIVE;
                BEGIN EXCLUSIVE;
                CREATE TABLE IF NOT EXISTS receipts (
                    event TEXT, flow TEXT, received INTEGER NOT NULL,
                    PRIMARY KEY (event, flow)
                );
                CREATE INDEX IF NOT EXISTS receipt_age ON receipts(received);
                COMMIT;
            `);
        } catch {
            this.db.close();
            throw new Error("Cannot open Telegram receipts. Use one action per state directory.");
        }
    }

    close(): void {
        this.db.close();
    }

    deliver(action: Action, event: string, flows: ActionFlow[], payload: PlainValue): Promise<void> {
        const pending = this.pending.get(event);
        if (pending) return pending;
        if (this.pending.size >= MAX_PENDING) return Promise.reject(new Error("Too many pending updates"));

        const work = this.run(action, event, flows, payload).finally(() => this.pending.delete(event));
        this.pending.set(event, work);
        return work;
    }

    private async run(action: Action, event: string, flows: ActionFlow[], payload: PlainValue): Promise<void> {
        this.db.prepare("DELETE FROM receipts WHERE received <= ?").run(Date.now() - RETENTION_MS);
        const done = this.db.prepare("SELECT 1 FROM receipts WHERE event = ? AND flow = ?");
        if (done.get(event, "")) return;

        const save = this.db.prepare("INSERT OR REPLACE INTO receipts VALUES (?, ?, ?)");
        const results = await Promise.allSettled(flows.map(async ({ flowId }) => {
            if (done.get(event, String(flowId))) return;
            try {
                await action.fire(flowId, payload);
            } catch (error) {
                // Aquila rejects a request before dispatch with this code. A
                // runtime error *after* dispatch may already have side effects.
                if (!(error instanceof RuntimeError) || error.code === "A-FLOW-EXECUTION-000001") throw error;
                console.error(`Telegram flow ${flowId} finished with a runtime error.`);
            }
            save.run(event, String(flowId), Date.now());
        }));
        if (results.some((result) => result.status === "rejected")) throw new Error("Flow dispatch failed");

        save.run(event, "", Date.now());
        this.db.prepare("DELETE FROM receipts WHERE event = ? AND flow <> ''").run(event);
    }
}
