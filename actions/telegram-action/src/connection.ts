import { setTimeout as delay } from "node:timers/promises";
import { Action, CodeZeroEvent } from "@code0-tech/hercules";
import { ActionLogon_ScalingOption, type ActionTransferRequest, type ActionFlowExecutionResponse } from "@code0-tech/tucana/aquila";
import { ChannelCredentials, InterceptingCall, type Interceptor } from "@grpc/grpc-js";

// Hercules 1.9 hardcodes SPLIT. A bot has one webhook, so the single listener
// needs every project's flows even if Aquila has multiple shards configured.
const allProjects: Interceptor = (options, nextCall) => new InterceptingCall(nextCall(options), {
    sendMessage(request: ActionTransferRequest, next) {
        if (request.data.oneofKind === "logon") {
            request.data.logon.scalingOption = ActionLogon_ScalingOption.DISABLED;
        }
        next(request);
    },
});

export async function connect(action: Action, host: string, token: string, offline: () => void): Promise<never> {
    // A closed stream never delivers the results Hercules is still waiting for.
    const waiting = new Map<string, NodeJS.Timeout>();
    function cancel(id: string) {
        clearTimeout(waiting.get(id));
        waiting.delete(id);
        action.resolveExecutionResponse(id, { oneofKind: undefined });
    }
    action.on(CodeZeroEvent.streamMessageSent, ({ data }: ActionTransferRequest) => {
        if (data.oneofKind !== "flowExecution") return;
        const id = data.flowExecution.executionIdentifier;
        waiting.set(id, setTimeout(() => cancel(id), 10 * 60 * 1000).unref());
    });
    action.on(CodeZeroEvent.flowExecutionResponseReceived, ({ executionIdentifier }: ActionFlowExecutionResponse) => {
        clearTimeout(waiting.get(executionIdentifier));
        waiting.delete(executionIdentifier);
    });
    // connect() also rejects on transport errors. Only this loop reconnects.
    action.on(CodeZeroEvent.error, () => console.error("Telegram action stream error."));
    for (;;) {
        try {
            await action.connect(token, host, {
                host,
                channelCredentials: ChannelCredentials.createInsecure(),
                clientOptions: { interceptors: [allProjects] },
            });
        } catch {
            console.error("Lost the Aquila connection. Retrying in 5 seconds.");
        }
        offline();
        for (const id of waiting.keys()) cancel(id);
        // Aquila replays the current snapshot, with no tombstones for offline deletions.
        action.flows.clear();
        await delay(5000);
    }
}
