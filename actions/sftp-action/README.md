# SFTP action

See the [SFTP flow guide](../../docs/sftp.mdx) for node inputs, outputs and a file copy example.

Set `HERCULES_AQUILA_URL` and `HERCULES_AUTH_TOKEN` for the action process.
Run `cargo run --locked` from this directory. Use `cargo run --locked -- export`
to inspect the function definitions offline.

## Project configuration

Each project supplies its own SFTP connection details. Keep credentials out of flow parameters.

| Setting | Value |
| --- | --- |
| `SFTP_HOST` | Hostname or IP address |
| `SFTP_PORT` | Port from 1 through 65535, defaults to 22 |
| `SFTP_USERNAME` | SSH account |
| `SFTP_PASSWORD` | Password, including any leading and trailing spaces. Defaults to empty. |
| `SFTP_HOST_FINGERPRINT` | Required OpenSSH SHA256 fingerprint of the negotiated host key |

Get the fingerprint from the server administrator over a trusted channel. For
an Ed25519 host key, an administrator can run the following on the server.

```sh
ssh-keygen -E sha256 -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Use the full field beginning with `SHA256:`. Verify a replacement key before
updating the project. A mismatch stops the connection before authentication
and returns `SFTP_HOST_KEY_MISMATCH`.

## File operations

| Function | Behavior |
| --- | --- |
| `sftp::file::read(path)` | Returns UTF-8 text. Invalid text returns `SFTP_NOT_UTF8`. |
| `sftp::file::write(path, content)` | Creates or replaces a file. Empty content truncates it to zero bytes. |
| `sftp::file::delete(path)` | Removes one file. A missing file returns `SFTP_PROTOCOL_ERROR`. |
| `sftp::directory::list(path)` | Returns entries with `name`, `path`, `size` in bytes and `kind`. Skips `.` and `..`. |

Reads and listings have a 1020 KiB response budget to fit the default 1 MiB
NATS payload. Listings count both the name and full path plus a metadata
allowance per entry. Oversized results return `SFTP_RESULT_TOO_LARGE` without
returning partial data.

Each call has 20 seconds for connection, authentication and transfer. On
`SFTP_TIMEOUT`, check the remote file before retrying a write or delete.
The server may already have applied part or all of the operation.
