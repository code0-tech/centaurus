//! The `sftp::*` functions a flow calls to operate on the remote server.
//!
//! Every handler follows the same shape: resolve the connection details from
//! the project configuration, open a fresh [`SftpConnection`], run one
//! operation, and map any failure to a [`HerculesError::Runtime`] carrying a
//! stable code (see [`crate::client::Error::code`]) so flows can branch on it.

use hercules_sdk::{
    Arguments, FunctionContext, HerculesError, PlainValue, Result, RuntimeFunctionHandler,
    RuntimeFunctionReturn, async_trait,
};

use crate::client::SftpConnection;
use crate::config::SftpConfig;

async fn with_sftp<T>(
    context: &FunctionContext,
    operation: impl AsyncFnOnce(&SftpConnection) -> std::result::Result<T, crate::client::Error>,
) -> Result<T> {
    let config = SftpConfig::from_config(&context.matched_config)
        .map_err(|err| HerculesError::runtime("SFTP_CONFIG_ERROR", err.to_string()))?;
    SftpConnection::run(&config, operation)
        .await
        .map_err(|err| HerculesError::runtime(err.code(), err.to_string()))
}

#[hercules_sdk::runtime_function(
    identifier = "sftp::file::read",
    signature = "(path: TEXT): TEXT",
    name(en_US = "Read File"),
    description(
        en_US = "Reads up to 1020 KiB of UTF-8 text from the SFTP server. Larger files and invalid UTF-8 return an error."
    ),
    display_message(en_US = "Reads the file ${path} from the SFTP server"),
    alias(en_US = "sftp;file;read;download;get;fetch"),
    display_icon = "tabler:file-download"
)]
#[parameter(
    runtime_name = "path",
    name(en_US = "Path"),
    description(en_US = "Absolute or relative path of the remote file to read.")
)]
pub struct ReadFile;

#[async_trait]
impl RuntimeFunctionHandler for ReadFile {
    async fn run(
        &self,
        context: &FunctionContext,
        args: &Arguments,
    ) -> Result<RuntimeFunctionReturn> {
        let path: String = args.get("path")?;
        log::info!("reading {path:?}");

        let bytes = with_sftp(context, async |sftp| sftp.read(&path).await).await?;
        let text = String::from_utf8(bytes).map_err(|_| {
            HerculesError::runtime(
                "SFTP_NOT_UTF8",
                format!("file {path:?} is not valid UTF-8 text"),
            )
        })?;

        Ok(PlainValue::String(text).into())
    }
}

#[hercules_sdk::runtime_function(
    identifier = "sftp::file::write",
    signature = "(path: TEXT, content: TEXT): void",
    name(en_US = "Write File"),
    description(
        en_US = "Writes UTF-8 text to a file on the SFTP server, creating the file or overwriting it if it already exists."
    ),
    display_message(en_US = "Writes to the file ${path} on the SFTP server"),
    alias(en_US = "sftp;file;write;upload;put;save"),
    display_icon = "tabler:file-upload"
)]
#[parameter(
    runtime_name = "path",
    name(en_US = "Path"),
    description(en_US = "Absolute or relative path of the remote file to write.")
)]
#[parameter(
    runtime_name = "content",
    name(en_US = "Content"),
    description(en_US = "The UTF-8 text content to write to the file.")
)]
pub struct WriteFile;

#[async_trait]
impl RuntimeFunctionHandler for WriteFile {
    async fn run(
        &self,
        context: &FunctionContext,
        args: &Arguments,
    ) -> Result<RuntimeFunctionReturn> {
        let path: String = args.get("path")?;
        let content: String = args.get("content")?;
        log::info!("writing {} byte(s) to {path:?}", content.len());

        with_sftp(context, async |sftp| {
            sftp.write(&path, content.as_bytes()).await
        })
        .await?;

        Ok(PlainValue::Null.into())
    }
}

#[hercules_sdk::runtime_function(
    identifier = "sftp::file::delete",
    signature = "(path: TEXT): void",
    name(en_US = "Delete File"),
    description(
        en_US = "Deletes a file on the SFTP server. Fails if the file does not exist or cannot be removed."
    ),
    display_message(en_US = "Deletes the file ${path} on the SFTP server"),
    alias(en_US = "sftp;file;delete;remove;rm;unlink"),
    display_icon = "tabler:file-x"
)]
#[parameter(
    runtime_name = "path",
    name(en_US = "Path"),
    description(en_US = "Absolute or relative path of the remote file to delete.")
)]
pub struct DeleteFile;

#[async_trait]
impl RuntimeFunctionHandler for DeleteFile {
    async fn run(
        &self,
        context: &FunctionContext,
        args: &Arguments,
    ) -> Result<RuntimeFunctionReturn> {
        let path: String = args.get("path")?;
        log::info!("deleting {path:?}");

        with_sftp(context, async |sftp| sftp.remove(&path).await).await?;

        Ok(PlainValue::Null.into())
    }
}

#[hercules_sdk::runtime_function(
    identifier = "sftp::directory::list",
    signature = "(path: TEXT): ARRAY<SFTP_ENTRY>",
    name(en_US = "List Directory"),
    description(
        en_US = "Lists all entries except `.` and `..`. Returns an error if the listing exceeds the response size limit."
    ),
    display_message(en_US = "Lists the directory ${path} on the SFTP server"),
    alias(en_US = "sftp;directory;list;ls;dir;files"),
    display_icon = "tabler:folder-search",
    linked_data_type_identifiers("SFTP_ENTRY")
)]
#[parameter(
    runtime_name = "path",
    name(en_US = "Path"),
    description(en_US = "Absolute or relative path of the remote directory to list.")
)]
pub struct ListDirectory;

#[async_trait]
impl RuntimeFunctionHandler for ListDirectory {
    async fn run(
        &self,
        context: &FunctionContext,
        args: &Arguments,
    ) -> Result<RuntimeFunctionReturn> {
        let path: String = args.get("path")?;
        log::info!("listing {path:?}");

        let entries = with_sftp(context, async |sftp| sftp.list(&path).await).await?;

        Ok(serde_json::to_value(entries)?.into())
    }
}
