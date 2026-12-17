import {
    Description,
    type File,
    DisplayIcon,
    DisplayMessage,
    Documentation,
    FunctionContext,
    Identifier,
    Name,
    Parameter,
    RuntimeError,
    Signature,
} from "@code0-tech/hercules";
import { action } from "../action.js";
import { getSlackClient, handleSlackError } from "../helpers.js";
import { BOT_TOKEN_PARAMETER, SlackBotToken } from "../data_types/slackTokens.js";
import { parseSlackFile, SlackFile } from "../data_types/slackFile.js";
import { CHANNEL_ID_PARAMETER } from "./messageParameters.js";

@Identifier("slackUploadFile")
@DisplayIcon("tabler:brand-slack")
@Signature("(botToken: SLACK_BOT_TOKEN, channelId: TEXT, file: FILE<TEXT>, title?: TEXT): SLACK_FILE")
@Name({ code: "en-US", content: "Upload file" })
@DisplayMessage({ code: "en-US", content: "Upload file to Slack channel ${channelId}" })
@Documentation({
    code: "en-US",
    content:
        "Uploads a file and shares it into a channel, using Slack's external upload flow (`files.getUploadURLExternal` + `files.completeUploadExternal`).\nThe current name of the selected project file, including its extension, is used in Slack and determines how Slack renders the content, e.g. `report.csv` or `screenshot.png`.",
})
@Description({ code: "en-US", content: "Uploads a file and shares it into a Slack channel." })
@Parameter(BOT_TOKEN_PARAMETER)
@Parameter(CHANNEL_ID_PARAMETER)
@Parameter({
    runtimeName: "file",
    name: [{ code: "en-US", content: "File" }],
    description: [{ code: "en-US", content: "Choose a stored project file. Slack uses its current name and extension." }],
})
@Parameter({
    runtimeName: "title",
    name: [{ code: "en-US", content: "Title" }],
    description: [{ code: "en-US", content: "The title shown for the file in Slack. Defaults to the file name." }],
    optional: true,
})
export class UploadFileFunction {
    async run(_context: FunctionContext, botToken: SlackBotToken, channelId: string, file: File<string>, title?: string): Promise<SlackFile> {
        if (!Number.isSafeInteger(file?.id) || file.id < 1) {
            throw new RuntimeError("SLACK_INVALID_FILE", "Choose a stored project file to share.");
        }
        const client = getSlackClient(botToken);
        const { metadata, content } = await action.files.downloadStream(file.id);
        try {
            const result = await client.filesUploadV2({
                channel_id: channelId,
                filename: metadata.fileName,
                file: content,
                title: title ?? metadata.fileName,
            });
            const uploaded = result.files?.[0]?.files?.[0];
            if (!uploaded) {
                throw new RuntimeError("SLACK_UPLOAD_FILE_FAILED", `Slack did not return a file for ${metadata.fileName}.`);
            }
            return parseSlackFile(uploaded);
        } catch (error) {
            throw handleSlackError("SLACK_UPLOAD_FILE_FAILED", error);
        } finally {
            content.destroy();
        }
    }
}
