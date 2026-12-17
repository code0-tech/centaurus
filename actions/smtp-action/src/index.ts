import "reflect-metadata";
import { action } from "./action.js";
import { CodeZeroEvent, isExportMode } from "@code0-tech/hercules";

import { SmtpSendResultDataType } from "./data_types/smtpSendResult.js";
import { SendEmailFunction } from "./functions/sendEmailFunction.js";
import { SendEmailWithAttachmentsFunction } from "./functions/sendEmailWithAttachmentsFunction.js";

action.registerDataTypeClass(SmtpSendResultDataType);

action.registerRuntimeFunction(SendEmailFunction);
action.registerRuntimeFunction(SendEmailWithAttachmentsFunction);

action.on(CodeZeroEvent.connected, () => {
    console.log("Connected to aquila");
});

action.on(CodeZeroEvent.error, (error: Error) => {
    console.error("Hercules error:", error.message);
});

async function connectToAquila() {
    const token = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN ?? "smtp-action";
    while (true) {
        try {
            await action.connect(token);
        } catch (error) {
            console.error("Aquila connection failed:", error instanceof Error ? error.message : String(error));
        }
        await new Promise(resolve => setTimeout(resolve, 5000));
    }
}

if (!isExportMode()) void connectToAquila();

export { action };
