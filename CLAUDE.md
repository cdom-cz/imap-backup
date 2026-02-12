# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**imap-backup** — A Node.js CLI tool for one-shot IMAP email backup. Exports all mailboxes from an IMAP server to local `.eml` files and imports them back. Single-file architecture in `index.js`.

## Tech Stack

- **Runtime:** Node.js 22 (managed via Volta)
- **Package manager:** pnpm 10.25
- **Module system:** ESM (`"type": "module"`)
- **Key dependencies:**
  - `imapflow` — IMAP client
  - `commander` — CLI argument parsing
  - `cli-progress` — progress bars

## Architecture

Everything lives in `index.js`:

1. **CLI parsing** — Commander-based, all options via `--flags`
2. **Helpers** — `sanitizePath`, `ensureDir`, `createClient`, `runInBatches`
3. **Backup root** — `<out>/<sanitized-username>/` — each IMAP account gets its own subdirectory, allowing multi-account backups into a single `--out` directory
4. **Export flow** — Connects to IMAP, lists all mailboxes, downloads each message as `<uid>.eml`, skips already-downloaded files (incremental)
5. **Import flow** — Walks local backup directory, creates mailboxes on server, appends `.eml` files

## Commands

```bash
pnpm install        # Install dependencies
pnpm test           # Run tests (not yet configured)
```

## Running

```bash
# Export
node index.js --mode export --host imap.example.com --port 993 --user user@example.com --password secret --out ./backup
# → creates ./backup/user@example.com/INBOX/, ./backup/user@example.com/Sent/, …

# Import
node index.js --mode import --host imap.example.com --port 993 --user user@example.com --password secret --out ./backup

# Dry run (preview only)
node index.js --mode export --host imap.example.com --port 993 --user user@example.com --password secret --out ./backup --dry-run
```

## License

MIT (CDOM.cz)