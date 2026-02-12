#!/usr/bin/env node

import { ImapFlow } from "imapflow";
import { program } from "commander";
import cliProgress from "cli-progress";
import fs from "node:fs/promises";
import path from "node:path";

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

program
  .requiredOption("--mode <mode>", "Operation mode: export | import")
  .requiredOption("--host <host>", "IMAP server hostname")
  .requiredOption("--port <port>", "IMAP server port", parseInt)
  .requiredOption("--user <user>", "IMAP username")
  .requiredOption("--password <password>", "IMAP password")
  .requiredOption("--out <path>", "Local backup directory")
  .option("--secure <bool>", "Use TLS (true/false)", "true")
  .option("--concurrency <n>", "Max parallel operations", parseInt, 5)
  .option("--dry-run", "Preview only, no actual changes")
  .parse();

const opts = program.opts();

if (!["export", "import"].includes(opts.mode)) {
  console.error('Error: --mode must be "export" or "import"');
  process.exit(1);
}

opts.secure = opts.secure === "true";

// Resolve backup root: <out>/<sanitized-username>/
const backupRoot = path.join(opts.out, sanitizePath(opts.user));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sanitizePath(mailboxPath) {
  return mailboxPath.replace(/[<>:"|?*\x00-\x1f]/g, "_");
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

function createClient() {
  return new ImapFlow({
    host: opts.host,
    port: opts.port,
    secure: opts.secure,
    auth: { user: opts.user, pass: opts.password },
    logger: false,
  });
}

async function runInBatches(items, concurrency, fn) {
  let idx = 0;
  const results = [];
  async function next() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next()
  );
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

async function runExport() {
  const client = createClient();
  await client.connect();

  try {
    const mailboxes = await client.list();

    // Gather mailbox stats (no lock needed for STATUS)
    const mailboxStats = [];
    for (const mb of mailboxes) {
      const status = await client.status(mb.path, { messages: true });
      mailboxStats.push({ ...mb, messages: status.messages });
    }

    const totalMessages = mailboxStats.reduce((s, m) => s + m.messages, 0);

    if (opts.dryRun) {
      console.log("\n[DRY RUN] Export preview:\n");
      console.log(`  Backup directory: ${backupRoot}\n`);
      for (const mb of mailboxStats) {
        const dir = path.join(backupRoot, sanitizePath(mb.path));
        console.log(`  ${mb.path} → ${dir} (${mb.messages} messages)`);
      }
      console.log(`\n  Total: ${mailboxStats.length} mailboxes, ${totalMessages} messages`);
      return;
    }

    console.log(`\nExporting ${totalMessages} messages from ${mailboxStats.length} mailboxes\n`);

    for (const [mbIdx, mb] of mailboxStats.entries()) {
      const mailboxDir = path.join(backupRoot, sanitizePath(mb.path));
      await ensureDir(mailboxDir);

      const prefix = `[${mbIdx + 1}/${mailboxStats.length}] ${mb.path}`;

      if (mb.messages === 0) {
        console.log(`${prefix}: empty, skipping`);
        continue;
      }

      const lock = await client.getMailboxLock(mb.path, { readOnly: true });
      try {
        // Collect UIDs first
        const uids = [];
        for await (const msg of client.fetch("1:*", { uid: true })) {
          uids.push(msg.uid);
        }

        const msgBar = new cliProgress.SingleBar(
          {
            format: `${prefix} |{bar}| {value}/{total}`,
            clearOnComplete: false,
            hideCursor: true,
          },
          cliProgress.Presets.shades_classic
        );
        msgBar.start(uids.length, 0);

        await runInBatches(uids, opts.concurrency, async (uid) => {
          const emlPath = path.join(mailboxDir, `${uid}.eml`);

          // Skip if already exists
          try {
            await fs.access(emlPath);
            msgBar.increment();
            return;
          } catch {
            // File doesn't exist — proceed
          }

          const download = await client.download(uid, undefined, { uid: true });
          const chunks = [];
          for await (const chunk of download.content) {
            chunks.push(chunk);
          }
          await fs.writeFile(emlPath, Buffer.concat(chunks));
          msgBar.increment();
        });

        msgBar.stop();
      } finally {
        lock.release();
      }
    }

    console.log("\nExport complete.");
  } finally {
    await client.logout();
  }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

async function runImport() {
  const baseDir = backupRoot;

  // Discover mailbox directories (each subdir = one mailbox)
  const discovered = [];

  async function walk(dir, mailboxPath) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const emls = entries.filter(
      (e) => e.isFile() && e.name.endsWith(".eml")
    );
    if (emls.length > 0) {
      discovered.push({ dir, mailboxPath, emls });
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const childMailbox = mailboxPath
          ? `${mailboxPath}/${entry.name}`
          : entry.name;
        await walk(path.join(dir, entry.name), childMailbox);
      }
    }
  }

  await walk(baseDir, "");

  if (discovered.length === 0) {
    console.log("No .eml files found in the backup directory.");
    return;
  }

  const totalEmails = discovered.reduce((s, d) => s + d.emls.length, 0);

  if (opts.dryRun) {
    console.log("\n[DRY RUN] Import preview:\n");
    console.log(`  Backup directory: ${baseDir}\n`);
    for (const { dir, mailboxPath, emls } of discovered) {
      console.log(`  ${dir} → ${mailboxPath || "(root)"} (${emls.length} emails)`);
    }
    console.log(`\n  Total: ${discovered.length} mailboxes, ${totalEmails} emails`);
    return;
  }

  const client = createClient();
  await client.connect();

  try {
    console.log(`\nImporting ${totalEmails} emails into ${discovered.length} mailboxes\n`);

    for (const [mbIdx, { dir, mailboxPath, emls }] of discovered.entries()) {
      if (!mailboxPath) {
        console.log(`[${mbIdx + 1}/${discovered.length}] (root — skipped)`);
        continue;
      }

      // Create mailbox if it doesn't exist (ignores error if already exists)
      try {
        await client.mailboxCreate(mailboxPath);
      } catch {
        // Already exists — fine
      }

      const prefix = `[${mbIdx + 1}/${discovered.length}] ${mailboxPath}`;

      const msgBar = new cliProgress.SingleBar(
        {
          format: `${prefix} |{bar}| {value}/{total}`,
          clearOnComplete: false,
          hideCursor: true,
        },
        cliProgress.Presets.shades_classic
      );
      msgBar.start(emls.length, 0);

      await runInBatches(emls, opts.concurrency, async (entry) => {
        const filePath = path.join(dir, entry.name);
        const content = await fs.readFile(filePath);
        await client.append(mailboxPath, content);
        msgBar.increment();
      });

      msgBar.stop();
    }

    console.log("\nImport complete.");
  } finally {
    await client.logout();
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

try {
  if (opts.mode === "export") {
    await runExport();
  } else {
    await runImport();
  }
} catch (err) {
  console.error(`\nError: ${err.message}`);
  process.exit(1);
}