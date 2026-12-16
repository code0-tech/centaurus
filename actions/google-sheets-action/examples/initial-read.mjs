// Some static Aquila versions send configuration only after the first
// action result. Encode a local A1 builder call that needs no credentials.
import { readFileSync } from "node:fs";
import { ExecutionFlow, Value } from "@code0-tech/tucana/shared";
import { constructValue } from "@code0-tech/tucana/helpers";

if (process.stdout.isTTY) throw new Error("Pipe this binary execution request to the test NATS server. See README.md.");
const { flows: [example] } = JSON.parse(readFileSync(new URL("./flowExport.json", import.meta.url), "utf8"));
const input = { sheetName: "Inbox", startColumn: "B", startRow: 2 };
const request = ExecutionFlow.fromJson({
    flowId: "870",
    projectId: example.projectId,
    startingNodeId: "1",
    nodeFunctions: [{
        databaseId: "1",
        definitionSource: example.definitionSource,
        runtimeFunctionId: "sheetsCreateA1Range",
        parameters: Object.entries(input).map(([runtimeParameterId, value], i) => ({
            databaseId: String(i + 1),
            runtimeParameterId,
            value: { literalValue: { value: Value.toJson(constructValue(value)) } },
        })),
    }],
});
process.stdout.write(ExecutionFlow.toBinary(request));
