//! One authenticated SSH session per call, with a single deadline covering
//! the handshake, authentication and the complete SFTP operation.

use std::{io, sync::Arc, time::Duration};

use russh::client::{self, Handle};
use russh::keys::{HashAlg, PublicKeyOrCertificate, ssh_key::Fingerprint};
use russh_sftp::{
    client::{Config as SftpOptions, RawSftpSession, SftpSession, error::Error as SftpError},
    protocol::{File, StatusCode},
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};

use crate::config::SftpConfig;
use crate::data_types::SftpEntry;

// Leave time for Aquila to reply before Taurus's default 30-second timeout.
const OPERATION_TIMEOUT: Duration = Duration::from_secs(20);
// NATS defaults to 1 MiB, below Aquila's 4 MiB gRPC ceiling. Reserve room
// for the execution identifier, timestamps and protobuf wrappers.
const MAX_RESULT_BYTES: usize = 1024 * 1024 - 4096;

struct Client {
    trusted_key: Fingerprint,
}

impl client::Handler for Client {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        Ok(server_key.public_key().fingerprint(HashAlg::Sha256) == self.trusted_key)
    }
}

pub struct SftpConnection {
    session: Handle<Client>,
}

impl SftpConnection {
    /// Bound connection setup and the operation together, including stalled SSH handshakes.
    pub async fn run<T>(
        config: &SftpConfig,
        operation: impl AsyncFnOnce(&Self) -> Result<T, Error>,
    ) -> Result<T, Error> {
        tokio::time::timeout(OPERATION_TIMEOUT, async {
            let client = Client {
                trusted_key: config.host_fingerprint,
            };
            let ssh_config = client::Config {
                inactivity_timeout: Some(OPERATION_TIMEOUT),
                ..Default::default()
            };
            let mut session = client::connect(
                Arc::new(ssh_config),
                (config.host.as_str(), config.port),
                client,
            )
            .await?;
            let auth = session
                .authenticate_password(&config.username, &config.password)
                .await?;
            if !auth.success() {
                return Err(Error::Auth);
            }
            operation(&Self { session }).await
        })
        .await
        .unwrap_or(Err(Error::Timeout))
    }

    async fn stream(&self) -> Result<russh::ChannelStream<client::Msg>, Error> {
        let channel = self.session.channel_open_session().await?;
        channel.request_subsystem(true, "sftp").await?;
        Ok(channel.into_stream())
    }

    pub async fn read(&self, path: &str) -> Result<Vec<u8>, Error> {
        // Avoid queuing the default 16 speculative reads beyond the result limit.
        let options = SftpOptions {
            max_concurrent_reads: 2,
            ..Default::default()
        };
        let sftp = SftpSession::new_with_config(self.stream().await?, options).await?;
        let mut file = sftp.open(path).await?;
        let bytes = read_bounded(&mut file).await?;
        file.close().await?;
        Ok(bytes)
    }

    /// Create or replace the file, including when the new content is empty.
    pub async fn write(&self, path: &str, data: &[u8]) -> Result<(), Error> {
        let sftp = SftpSession::new(self.stream().await?).await?;
        write_file(&sftp, path, data).await
    }

    pub async fn remove(&self, path: &str) -> Result<(), Error> {
        let sftp = SftpSession::new(self.stream().await?).await?;
        sftp.remove_file(path).await?;
        Ok(())
    }

    pub async fn list(&self, path: &str) -> Result<Vec<SftpEntry>, Error> {
        // The high-level read_dir collects every page before yielding any entries.
        let sftp = RawSftpSession::new(self.stream().await?);
        sftp.init().await?;
        let handle = sftp.opendir(path).await?.handle;
        let mut entries = Vec::new();
        let mut remaining = MAX_RESULT_BYTES;
        loop {
            let page = match sftp.readdir(handle.as_str()).await {
                Ok(page) => page,
                Err(SftpError::Status(status)) if status.status_code == StatusCode::Eof => break,
                Err(error) => return Err(error.into()),
            };
            for file in page.files {
                if file.filename == "." || file.filename == ".." {
                    continue;
                }
                entries.push(directory_entry(path, file, &mut remaining)?);
            }
        }
        sftp.close(handle).await?;
        Ok(entries)
    }
}

async fn write_file(sftp: &SftpSession, path: &str, data: &[u8]) -> Result<(), Error> {
    // SftpSession::write opens with WRITE alone. create also sets CREATE and TRUNCATE.
    let mut file = sftp.create(path).await?;
    file.write_all(data).await?;
    // close waits for outstanding write acknowledgements and the server's CLOSE reply.
    file.close().await?;
    Ok(())
}

async fn read_bounded(reader: impl AsyncRead + Unpin) -> Result<Vec<u8>, Error> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_RESULT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .await?;
    if bytes.len() > MAX_RESULT_BYTES {
        return Err(Error::TooLarge);
    }
    Ok(bytes)
}

fn directory_entry(parent: &str, file: File, remaining: &mut usize) -> Result<SftpEntry, Error> {
    let name = file.filename;
    let separator = if parent.is_empty() || parent.ends_with('/') {
        ""
    } else {
        "/"
    };
    // Budget both copies of the filename plus the four protobuf map keys,
    // wrappers, type label and numeric size before allocating the full path.
    let bytes = parent.len() + separator.len() + 2 * name.len() + 128;
    *remaining = remaining.checked_sub(bytes).ok_or(Error::TooLarge)?;
    let path = format!("{parent}{separator}{name}");
    Ok(SftpEntry::new(
        name,
        path,
        file.attrs.len(),
        file.attrs.file_type(),
    ))
}

#[derive(Debug)]
pub enum Error {
    Ssh(russh::Error),
    Sftp(SftpError),
    Auth,
    Timeout,
    TooLarge,
}

impl Error {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Ssh(russh::Error::UnknownKey) => "SFTP_HOST_KEY_MISMATCH",
            Self::Ssh(_) => "SFTP_SSH_ERROR",
            Self::Sftp(SftpError::Timeout) | Self::Timeout => "SFTP_TIMEOUT",
            Self::Sftp(_) => "SFTP_PROTOCOL_ERROR",
            Self::Auth => "SFTP_AUTH_FAILED",
            Self::TooLarge => "SFTP_RESULT_TOO_LARGE",
        }
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Ssh(russh::Error::UnknownKey) => {
                f.write_str("SSH host key did not match SFTP_HOST_FINGERPRINT")
            }
            Self::Ssh(err) => write!(f, "SSH transport error: {err}"),
            Self::Sftp(err) => write!(f, "SFTP error: {err}"),
            Self::Auth => f.write_str("authentication failed: the server rejected the credentials"),
            Self::Timeout => f.write_str("SFTP operation timed out"),
            Self::TooLarge => write!(f, "SFTP result exceeds the {MAX_RESULT_BYTES}-byte limit"),
        }
    }
}

impl std::error::Error for Error {}

impl From<russh::Error> for Error {
    fn from(err: russh::Error) -> Self {
        Self::Ssh(err)
    }
}

impl From<SftpError> for Error {
    fn from(err: SftpError) -> Self {
        Self::Sftp(err)
    }
}

impl From<io::Error> for Error {
    fn from(err: io::Error) -> Self {
        Self::Sftp(err.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use russh::{client::Handler, keys::PublicKey};
    use russh_sftp::{
        protocol::{FileAttributes, Handle as FileHandle, OpenFlags, Status},
        server,
    };

    #[tokio::test]
    async fn only_accepts_the_pinned_host_key() {
        let key = PublicKey::from_openssh(
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAeD9zqEk1eJd1EtNntp+J9SKzARk27l1fcDpKZNpXpA",
        )
        .unwrap()
        .into();
        let mut client = Client {
            trusted_key: "SHA256:YkIL1ypo+wNW2UtPKVT6s9jcUMO6VcA9Ze8B7k2GE+0"
                .parse()
                .unwrap(),
        };
        assert!(client.check_server_key(&key).await.unwrap());
        client.trusted_key = Fingerprint::Sha256([0; 32]);
        assert!(!client.check_server_key(&key).await.unwrap());
    }

    #[tokio::test]
    async fn reads_at_the_limit_and_stops_after_the_first_extra_byte() {
        let data = vec![b'x'; MAX_RESULT_BYTES];
        assert_eq!(read_bounded(&data[..]).await.unwrap(), data);
        let mut oversized = tokio::io::repeat(b'y').take(MAX_RESULT_BYTES as u64 + 100);
        assert!(matches!(
            read_bounded(&mut oversized).await,
            Err(Error::TooLarge)
        ));
        assert_eq!(oversized.limit(), 99);
    }

    #[test]
    fn listing_budgets_the_full_path_and_name_for_every_entry() {
        let mut remaining = MAX_RESULT_BYTES;
        for (dir, path) in [("", "a"), ("/", "/a"), ("dir", "dir/a"), ("dir/", "dir/a")] {
            let entry = directory_entry(dir, File::dummy("a"), &mut remaining).unwrap();
            assert_eq!(entry.path, path);
        }
        let parent = "x".repeat(MAX_RESULT_BYTES / 2);
        directory_entry(&parent, File::dummy("one"), &mut remaining).unwrap();
        assert!(matches!(
            directory_entry(&parent, File::dummy("two"), &mut remaining),
            Err(Error::TooLarge)
        ));
    }

    // Exercise the real protocol over an in-memory stream. Reject opens that
    // would leave an old suffix or fail when the file does not exist.
    struct WriteServer;

    impl server::Handler for WriteServer {
        type Error = StatusCode;

        fn unimplemented(&self) -> StatusCode {
            StatusCode::OpUnsupported
        }

        async fn open(
            &mut self,
            id: u32,
            filename: String,
            flags: OpenFlags,
            _: FileAttributes,
        ) -> Result<FileHandle, StatusCode> {
            if !flags.contains(OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::TRUNCATE) {
                return Err(StatusCode::PermissionDenied);
            }
            Ok(FileHandle {
                id,
                handle: filename,
            })
        }

        async fn write(
            &mut self,
            _: u32,
            _: String,
            offset: u64,
            data: Vec<u8>,
        ) -> Result<Status, StatusCode> {
            if offset == 0 && data == b"xy" {
                Err(StatusCode::Ok)
            } else {
                Err(StatusCode::Failure)
            }
        }

        async fn close(&mut self, _: u32, handle: String) -> Result<Status, StatusCode> {
            if handle == "reject-close" {
                Err(StatusCode::Failure)
            } else {
                Err(StatusCode::Ok)
            }
        }
    }

    #[tokio::test]
    async fn creates_and_truncates_files_and_checks_server_acknowledgements() {
        let (client, server) = tokio::io::duplex(8192);
        server::run(server, WriteServer).await;
        let sftp = SftpSession::new(client).await.unwrap();
        write_file(&sftp, "new", b"xy").await.unwrap();
        write_file(&sftp, "empty", b"").await.unwrap();
        assert!(write_file(&sftp, "rejected", b"unexpected").await.is_err());
        assert!(write_file(&sftp, "reject-close", b"").await.is_err());
    }
}
