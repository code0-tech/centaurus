import { Description, DisplayIcon, DisplayMessage, EventSetting, Identifier, Name, Signature } from "@code0-tech/hercules";

/*
 * TODO:
 * - Add filters with @EventSetting after the credential: optional, and empty
 *   matches everything (EVT-01). List them in the signature, e.g.
 *   "(__credential__: string, channelId?: string): __PAYLOAD__".
 * - Say in @Description what is ignored, e.g. the action's own output (EVT-03).
 * - Fire it from src/eventBridge.ts with fireEvent(action, "__EVENT_ID__", …).
 */
@Identifier("__EVENT_ID__")
@DisplayIcon("__ICON__")
@Name({ code: "en-US", content: "__NAME__" })
@Description({ code: "en-US", content: "__DESCRIPTION__" })
@DisplayMessage({ code: "en-US", content: "__NAME__" })
@Signature("(__credential__: string): __PAYLOAD__")
@EventSetting({
    identifier: "__credential__",
    name: [{ code: "en-US", content: "__CredentialLabel__" }],
    description: [{ code: "en-US", content: "The __credentialLabel__ of the __Vendor__ account that listens for updates." }],
})
export class __EVENT_ID__ {}
