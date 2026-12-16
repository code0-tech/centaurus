import { PlainValue, RuntimeError } from "@code0-tech/hercules";
import { constructValue } from "@code0-tech/tucana/helpers";
import { Value } from "@code0-tech/tucana/shared";

// Leave room for the execution envelope below NATS' default 1 MiB limit.
// A large response must fail this call, not break the shared gRPC stream.
export function boundedResult<T extends PlainValue>(value: T): T {
    if (Value.toBinary(constructValue(value)).length > 960 * 1024) {
        throw new RuntimeError("SHEETS_RESULT_TOO_LARGE", "The result exceeds 960 KiB. Request a smaller range or batch.");
    }
    return value;
}
