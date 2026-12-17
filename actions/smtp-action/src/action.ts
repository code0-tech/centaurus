import { Action } from "@code0-tech/hercules";

// Shared by registration and file handlers. Importing this module never starts a connection.
export const action = new Action(
    process.env.HERCULES_ACTION_ID ?? process.env.ACTION_ID ?? "smtp-action",
    process.env.HERCULES_SDK_VERSION ?? process.env.VERSION ?? "1.0.0",
    process.env.HERCULES_AQUILA_URL ?? process.env.AQUILA_URL ?? "127.0.0.1:8081",
    "code0-tech",
    "tabler:mail",
    "Send emails through any SMTP server from a flow, built on nodemailer.",
    [{ code: "en-US", content: "Email" }],
    [
        {
            identifier: "host",
            type: "TEXT",
            name: [{ code: "en-US", content: "SMTP host" }],
            description: [{ code: "en-US", content: "The hostname of the SMTP server, e.g. smtp.example.com." }],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "port",
            type: "TEXT",
            defaultValue: "587",
            name: [{ code: "en-US", content: "SMTP port" }],
            description: [{ code: "en-US", content: "The port of the SMTP server. Common values are 587 (STARTTLS) and 465 (implicit TLS)." }],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "secure",
            type: "TEXT",
            defaultValue: "false",
            name: [{ code: "en-US", content: "Use implicit TLS" }],
            description: [{ code: "en-US", content: "Set to \"true\" to connect using implicit TLS (typically port 465). Use \"false\" for STARTTLS on port 587." }],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "username",
            type: "TEXT",
            defaultValue: "",
            name: [{ code: "en-US", content: "Username" }],
            description: [{ code: "en-US", content: "The username used to authenticate with the SMTP server. Leave empty for unauthenticated servers." }],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "password",
            type: "TEXT",
            defaultValue: "",
            name: [{ code: "en-US", content: "Password" }],
            description: [{ code: "en-US", content: "The password used to authenticate with the SMTP server." }],
            linkedDataTypes: ["TEXT"],
        },
        {
            identifier: "from_address",
            type: "TEXT",
            defaultValue: "",
            name: [{ code: "en-US", content: "Default sender" }],
            description: [{ code: "en-US", content: "The default From address used when an email does not specify a From value, e.g. \"Acme <no-reply@example.com>\"." }],
            linkedDataTypes: ["TEXT"],
        },
    ]
);
