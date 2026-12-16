const serviceAccount = {
    name: [{ code: "en-US", content: "Service account key (JSON)" }],
    description: [{
        code: "en-US",
        content: "The service-account key JSON with client_email and private_key. Share the spreadsheet with that email.",
    }],
};

const scopes = {
    name: [{ code: "en-US", content: "OAuth scopes" }],
    description: [{
        code: "en-US",
        content: "Space- or comma-separated scopes. Defaults to https://www.googleapis.com/auth/spreadsheets.",
    }],
    optional: true,
};

export const serviceAccountParameter = { runtimeName: "serviceAccountKey", ...serviceAccount };
export const scopesParameter = { runtimeName: "scopes", ...scopes };
export const serviceAccountSetting = { identifier: "serviceAccountKey", ...serviceAccount, linkedDataTypeIdentifiers: ["TEXT"] };
export const scopesSetting = { identifier: "scopes", ...scopes, linkedDataTypeIdentifiers: ["TEXT"] };
