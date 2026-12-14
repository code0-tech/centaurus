import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { handle__Vendor__Error } from "../src/helpers.js";
// @codezero:imports

describe("vendor errors", () => {
    it("keeps vendor details out of the public error", () => {
        for (const error of [new Error("private-detail"), "private-detail", { message: "private-detail" }]) {
            const fail = () => handle__Vendor__Error(error, "__VENDOR___FAILED", "Check your input.");
            expect(fail).toThrow(/Check your input/);
            expect(fail).not.toThrow(/private-detail/);
        }
    });
});

/** Every runtime function of the action. `npm run add` keeps this in sync. */
const functions: Function[] = [
    // @codezero:functions
];

/** Every event of the action. `npm run add` keeps this in sync. */
const events: Function[] = [
    // @codezero:events
];

/** The name of the credential every function and event takes first (CRED-01). */
const CREDENTIAL = "__credential__";

describe("registration", () => {
    it("registers every function and event in index.ts", async () => {
        const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

        for (const cls of [...functions, ...events]) {
            expect(source, `${cls.name} is not registered in index.ts`).toMatch(
                new RegExp(`register\\w+\\(${cls.name}\\)`)
            );
        }
    });
});

describe("credential", () => {
    it("is the first, required parameter of every function", () => {
        for (const fn of functions) {
            const parameters = (Reflect.getMetadata("hercules:function_parameters", fn) ?? []) as { runtimeName: string }[];
            const signature = Reflect.getMetadata("hercules:signature", fn) as string;

            expect(parameters[0]?.runtimeName, fn.name).toEqual(CREDENTIAL);
            expect(parameters[0], fn.name).not.toHaveProperty("optional", true);
            expect(signature.startsWith(`(${CREDENTIAL}: string`), fn.name).toBe(true);
        }
    });

    it("is the first, required setting of every event", () => {
        for (const event of events) {
            const settings = (Reflect.getMetadata("hercules:flow_settings", event) ?? []) as { identifier: string }[];
            const signature = Reflect.getMetadata("hercules:signature", event) as string;

            expect(settings[0]?.identifier, event.name).toEqual(CREDENTIAL);
            expect(settings[0], event.name).not.toHaveProperty("optional", true);
            expect(signature.startsWith(`(${CREDENTIAL}: string`), event.name).toBe(true);
        }
    });
});

describe("parameters", () => {
    it("match signature names and run() arity", () => {
        for (const fn of functions) {
            const parameters = (Reflect.getMetadata("hercules:function_parameters", fn) ?? []) as { runtimeName: string }[];
            const signature = Reflect.getMetadata("hercules:signature", fn) as string;
            const inSignature = [...signature.matchAll(/(\w+)\??:/g)].map((m) => m[1]);

            expect(parameters.map((p) => p.runtimeName), fn.name).toEqual(inSignature);
            // run(context, ...parameters)
            expect((fn as any).prototype.run.length, fn.name).toEqual(parameters.length + 1);
        }
    });
});

// Mapper tests: every schema field is present and the result parses (DATA-01).
// @codezero:mapper-tests
