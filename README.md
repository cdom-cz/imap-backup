# imap-backup

One-shot IMAP mailbox export/import CLI tool. Back up all your emails as `.eml` files and restore them to any IMAP server.

## Features

- **Export** — Downloads all messages from every mailbox as individual `.eml` files
- **Import** — Uploads `.eml` files back to an IMAP server, recreating the mailbox structure
- **Multi-account** — Each account is stored in its own subdirectory (`<out>/<username>/`)
- **Incremental** — Skips already-downloaded messages on re-export
- **Dry run** — Preview what would be exported/imported without making changes
- **Concurrent** — Configurable parallelism for faster transfers
- **Progress bars** — Visual feedback for both mailbox and message progress

## Requirements

- Node.js 22+

## Installation

```bash
git clone https://github.com/your-username/imap-backup.git
cd imap-backup
pnpm install
```

## Usage

### Export (backup)

```bash
node index.js \
  --mode export \
  --host imap.example.com \
  --port 993 \
  --user user@example.com \
  --password "your-password" \
  --out ./backup
```

### Import (restore)

```bash
node index.js \
  --mode import \
  --host imap.example.com \
  --port 993 \
  --user user@example.com \
  --password "your-password" \
  --out ./backup
```

### Options

| Option | Required | Description |
|---|---|---|
| `--mode <mode>` | Yes | `export` or `import` |
| `--host <host>` | Yes | IMAP server hostname |
| `--port <port>` | Yes | IMAP server port (typically 993) |
| `--user <user>` | Yes | IMAP username |
| `--password <password>` | Yes | IMAP password |
| `--out <path>` | Yes | Local backup directory |
| `--secure <bool>` | No | Use TLS (default: `true`) |
| `--concurrency <n>` | No | Max parallel operations (default: `5`) |
| `--dry-run` | No | Preview only, no actual changes |

### Backup structure

```
backup/
└── user@example.com/
    ├── INBOX/
    │   ├── 1.eml
    │   ├── 2.eml
    │   └── ...
    ├── Sent/
    │   └── ...
    └── Drafts/
        └── ...
```

Each IMAP account gets its own subdirectory (derived from `--user`). Each `.eml` file is named by its IMAP UID. You can back up multiple accounts into the same `--out` directory.

## License

MIT — [CDOM.cz](https://cdom.cz)