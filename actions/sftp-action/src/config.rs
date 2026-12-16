//! Project credentials and the trusted identity of the SFTP server.

use hercules_sdk::ProjectConfiguration;
use russh::keys::ssh_key::Fingerprint;
use std::num::NonZeroU16;

pub const HOST: &str = "SFTP_HOST";
pub const PORT: &str = "SFTP_PORT";
pub const USERNAME: &str = "SFTP_USERNAME";
pub const PASSWORD: &str = "SFTP_PASSWORD";
pub const HOST_FINGERPRINT: &str = "SFTP_HOST_FINGERPRINT";
pub const DEFAULT_PORT: u16 = 22;

pub struct SftpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub host_fingerprint: Fingerprint,
}

impl SftpConfig {
    pub fn from_config(config: &ProjectConfiguration) -> Result<Self, ConfigError> {
        let host = required(config, HOST)?;
        let username = required(config, USERNAME)?;
        // Spaces are significant in passwords, including an all-space password.
        let password = optional(config, PASSWORD)?.unwrap_or_default();
        let port = match optional(config, PORT)?.map(str::trim) {
            None | Some("") => DEFAULT_PORT,
            Some(raw) => raw
                .parse::<NonZeroU16>()
                .map_err(|_| ConfigError::InvalidPort)?
                .get(),
        };
        let host_fingerprint = required(config, HOST_FINGERPRINT)?
            .parse::<Fingerprint>()
            .ok()
            .filter(|fp| fp.sha256().is_some())
            .ok_or(ConfigError::InvalidFingerprint)?;

        Ok(Self {
            host: host.to_owned(),
            port,
            username: username.to_owned(),
            password: password.to_owned(),
            host_fingerprint,
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum ConfigError {
    Missing(&'static str),
    NotText(&'static str),
    InvalidPort,
    InvalidFingerprint,
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Missing(key) => {
                write!(f, "required configuration value {key} is missing or empty")
            }
            Self::NotText(key) => write!(f, "{key} must be text"),
            Self::InvalidPort => write!(f, "{PORT} must be between 1 and 65535"),
            Self::InvalidFingerprint => write!(
                f,
                "{HOST_FINGERPRINT} must be an OpenSSH SHA256 fingerprint"
            ),
        }
    }
}

impl std::error::Error for ConfigError {}

fn optional<'a>(
    config: &'a ProjectConfiguration,
    key: &'static str,
) -> Result<Option<&'a str>, ConfigError> {
    config
        .get(key)
        .filter(|value| !value.is_null())
        .map(|value| value.as_str().ok_or(ConfigError::NotText(key)))
        .transpose()
}

fn required<'a>(
    config: &'a ProjectConfiguration,
    key: &'static str,
) -> Result<&'a str, ConfigError> {
    optional(config, key)?
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or(ConfigError::Missing(key))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PIN: &str = "SHA256:Nh0Me49Zh9fDw/VYUfq43IJmI1T+XrjiYONPND8GzaM";

    fn project() -> ProjectConfiguration {
        ProjectConfiguration {
            project_id: 1,
            config_values: [
                (HOST.to_owned(), json!(" sftp.example.com ")),
                (USERNAME.to_owned(), json!("alice")),
                (HOST_FINGERPRINT.to_owned(), json!(PIN)),
            ]
            .into(),
        }
    }

    #[test]
    fn resolves_required_fields_and_defaults() {
        let config = SftpConfig::from_config(&project()).unwrap();
        assert_eq!(config.host, "sftp.example.com");
        assert_eq!(config.username, "alice");
        assert_eq!(config.host_fingerprint.to_string(), PIN);
        assert_eq!(config.port, DEFAULT_PORT);
        assert_eq!(config.password, "");
    }

    #[test]
    fn preserves_every_password_byte() {
        for password in ["  test secret  ", "   ", "\tpass\n", ""] {
            let mut config = project();
            config
                .config_values
                .insert(PASSWORD.into(), json!(password));
            assert_eq!(SftpConfig::from_config(&config).unwrap().password, password);
        }
    }

    #[test]
    fn host_username_and_pin_are_required() {
        for key in [HOST, USERNAME, HOST_FINGERPRINT] {
            let mut config = project();
            config.config_values.remove(key);
            assert_eq!(
                SftpConfig::from_config(&config).err(),
                Some(ConfigError::Missing(key))
            );
            config.config_values.insert(key.into(), json!("  "));
            assert_eq!(
                SftpConfig::from_config(&config).err(),
                Some(ConfigError::Missing(key))
            );
        }
    }

    #[test]
    fn rejects_invalid_host_fingerprints() {
        for pin in [
            "SHA256:short",
            "not-a-fingerprint",
            &Fingerprint::Sha512([0; 64]).to_string(),
        ] {
            let mut config = project();
            config
                .config_values
                .insert(HOST_FINGERPRINT.into(), json!(pin));
            assert_eq!(
                SftpConfig::from_config(&config).err(),
                Some(ConfigError::InvalidFingerprint)
            );
        }
    }

    #[test]
    fn port_defaults_only_for_missing_or_blank_values() {
        for (port, expected) in [
            (json!(null), 22),
            (json!("   "), 22),
            (json!("1"), 1),
            (json!(" 2222 "), 2222),
            (json!("65535"), 65535),
        ] {
            let mut config = project();
            config.config_values.insert(PORT.into(), port);
            assert_eq!(SftpConfig::from_config(&config).unwrap().port, expected);
        }
        for port in ["0", "65536", "not-a-port"] {
            let mut config = project();
            config.config_values.insert(PORT.into(), json!(port));
            assert_eq!(
                SftpConfig::from_config(&config).err(),
                Some(ConfigError::InvalidPort)
            );
        }
    }

    #[test]
    fn wrong_types_do_not_silently_select_defaults() {
        for key in [PORT, PASSWORD] {
            let mut config = project();
            config.config_values.insert(key.into(), json!(123));
            assert_eq!(
                SftpConfig::from_config(&config).err(),
                Some(ConfigError::NotText(key))
            );
        }
    }
}
