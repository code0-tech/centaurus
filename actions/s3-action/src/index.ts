import "reflect-metadata";
import { action } from "./action.js";
import { CodeZeroEvent, isExportMode } from "@code0-tech/hercules";

import { S3ObjectDataType } from "./data_types/s3Object.js";
import { S3ObjectContentDataType } from "./data_types/s3ObjectContent.js";
import { S3ObjectDataDataType } from "./data_types/s3ObjectData.js";
import { S3DeleteResultDataType } from "./data_types/s3DeleteResult.js";
import { S3ObjectListDataType } from "./data_types/s3ObjectList.js";
import { S3PresignedUrlDataType } from "./data_types/s3PresignedUrl.js";

// Object function set: S3-native primitives (explicit key + raw data).
import { UploadObjectFunction } from "./functions/objects/uploadObjectFunction.js";
import { DownloadObjectFunction } from "./functions/objects/downloadObjectFunction.js";
import { DeleteObjectFunction } from "./functions/objects/deleteObjectFunction.js";
import { ListObjectsFunction } from "./functions/objects/listObjectsFunction.js";
import { CreateObjectPresignedUrlFunction } from "./functions/objects/createPresignedUrlFunction.js";

// File function set: hercules FILE values (keys derived from file names).
import { UploadFilesFunction } from "./functions/files/uploadFilesFunction.js";
import { DownloadFileFunction } from "./functions/files/downloadFileFunction.js";
import { DeleteFileFunction } from "./functions/files/deleteFileFunction.js";
import { ListFilesFunction } from "./functions/files/listFilesFunction.js";
import { CreateFilePresignedUrlFunction } from "./functions/files/createPresignedUrlFunction.js";

action.registerDataTypeClass(S3ObjectDataType);
action.registerDataTypeClass(S3ObjectContentDataType);
action.registerDataTypeClass(S3ObjectDataDataType);
action.registerDataTypeClass(S3DeleteResultDataType);
action.registerDataTypeClass(S3ObjectListDataType);
action.registerDataTypeClass(S3PresignedUrlDataType);

action.registerRuntimeFunction(UploadObjectFunction);
action.registerRuntimeFunction(DownloadObjectFunction);
action.registerRuntimeFunction(DeleteObjectFunction);
action.registerRuntimeFunction(ListObjectsFunction);
action.registerRuntimeFunction(CreateObjectPresignedUrlFunction);

action.registerRuntimeFunction(UploadFilesFunction);
action.registerRuntimeFunction(DownloadFileFunction);
action.registerRuntimeFunction(DeleteFileFunction);
action.registerRuntimeFunction(ListFilesFunction);
action.registerRuntimeFunction(CreateFilePresignedUrlFunction);

action.on(CodeZeroEvent.connected, () => {
    console.log("Connected to aquila");
});

action.on(CodeZeroEvent.error, (error: Error) => {
    // Hercules also emits errors for individual executions on a healthy stream.
    console.error("Hercules error:", error.message);
});

async function connectToAquila() {
    const token = process.env.HERCULES_AUTH_TOKEN ?? process.env.AUTH_TOKEN ?? "";
    while (true) {
        try {
            // connect() resolves on clean EOF and rejects on transport failure.
            await action.connect(token);
        } catch (error) {
            console.error("Aquila connection failed:", error instanceof Error ? error.message : String(error));
        }
        console.log("Reconnecting to Aquila in 5s...");
        await new Promise((resolve) => setTimeout(resolve, 5000));
    }
}

if (!isExportMode()) {
    void connectToAquila();
}

export { action };
