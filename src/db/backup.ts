/**
 * Encrypted database backups (decision 8: managed servers in Ghana; Bank of Ghana CISD 2026).
 *
 * A backup is a consistent copy of the live database (SQLite's online backup), encrypted with
 * AES-256-GCM under OUR key (VF_BACKUP_KEY), so the backup site never holds readable data or
 * the key (CISD s.83(8)–(9), s.88(6)). The readable copy exists only for a moment, in a private
 * temporary folder on this server, and is deleted at once.
 *
 * File layout (.vfbak): "VFBK" · version 1 · 12-byte IV · ciphertext · 16-byte GCM tag.
 * The tag proves the file is whole and was made with this key: a wrong key or a damaged file
 * is refused, never restored half-way.
 *
 * Each run adds one line to the staff audit trail (file name, size, time taken; no customer data).
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { open, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { backup as sqliteBackup, DatabaseSync } from "node:sqlite";
import type { Database } from "./database.js";
import { MIGRATIONS } from "./schema.js";

const MAGIC = Buffer.from("VFBK");
const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES;
export const BACKUP_PATTERN = /^vf-\d{8}T\d{6}Z\.vfbak$/;
export const DEFAULT_KEEP = 30;

/** A new random key, base64 (keep it in a password manager, never next to the backups). */
export const newBackupKey = () => randomBytes(32).toString("base64");

/** The key from its base64 form; throws unless it is exactly 32 bytes. */
export function backupKey(base64: string | undefined): Buffer {
  const key = Buffer.from((base64 ?? "").trim(), "base64");
  if (key.length !== 32) throw new Error("VF_BACKUP_KEY must be 32 random bytes in base64 (make one with: npm run backup:key).");
  return key;
}

/** A short fingerprint of the key, to tell keys apart in logs without revealing them. */
export const keyFingerprint = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 8);

const stamp = (now: Date) => now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/** Plain copy → encrypted file. */
async function encryptFile(plain: string, out: string, key: Buffer): Promise<void> {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const sink = createWriteStream(out, { mode: 0o600 });
  sink.write(Buffer.concat([MAGIC, Buffer.from([VERSION]), iv]));
  await pipeline(createReadStream(plain), cipher, sink, { end: false });
  await new Promise<void>((done, fail) => {
    sink.once("error", fail);
    sink.end(cipher.getAuthTag(), done);
  });
}

/** Encrypted file → plain copy; throws (and leaves nothing) on a wrong key or damaged file. */
async function decryptFile(file: string, out: string, key: Buffer): Promise<void> {
  const size = statSync(file).size;
  if (size < HEADER_BYTES + TAG_BYTES) throw new Error("Not a backup file (too short).");
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    await handle.read(header, 0, HEADER_BYTES, 0);
    if (!header.subarray(0, 4).equals(MAGIC) || header[4] !== VERSION) throw new Error("Not a backup file made by this app.");
    const tag = Buffer.alloc(TAG_BYTES);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(5));
    decipher.setAuthTag(tag);
    const body = createReadStream(file, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 });
    try {
      await pipeline(body, decipher, createWriteStream(out, { mode: 0o600 }));
    } catch {
      rmSync(out, { force: true });
      throw new Error("The backup can't be opened: wrong key, or the file is damaged.");
    }
  } finally {
    await handle.close();
  }
}

/** A private folder for the moment a readable copy exists; removed afterwards. */
function withPrivateTemp<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "vf-backup-"));
  return work(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

export type BackupResult = { file: string; bytes: number; ms: number; removedOld: number };

/** Back up `db` into `dir`, encrypted with `key`; keep the newest `keep` backups there. */
export async function backupDatabase(db: Database, dir: string, key: Buffer, options: { now?: Date; keep?: number } = {}): Promise<BackupResult> {
  const now = options.now ?? new Date();
  const started = Date.now();
  const name = `vf-${stamp(now)}.vfbak`;
  const out = join(dir, name);
  const partial = `${out}.partial`;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    await withPrivateTemp(async (tmp) => {
      const plain = join(tmp, "copy.db");
      await sqliteBackup(db, plain);
      await encryptFile(plain, partial, key);
    });
    // Only a finished file gets the real name, so a crash never leaves a half backup that looks whole.
    rmSync(out, { force: true });
    await rename(partial, out);
  } catch (error) {
    try {
      rmSync(partial, { force: true });
    } catch {
      // Nothing was written there.
    }
    audit(db, "failed", { error: error instanceof Error ? error.message : String(error) }, now);
    throw error;
  }
  const removedOld = prune(dir, options.keep ?? DEFAULT_KEEP);
  const result = { file: name, bytes: statSync(out).size, ms: Date.now() - started, removedOld };
  audit(db, "ok", { ...result, key: keyFingerprint(key) }, now);
  return result;
}

function audit(db: Database, outcome: "ok" | "failed", detail: Record<string, unknown>, now: Date) {
  try {
    db.prepare("INSERT INTO admin_audit (staff_id, action, outcome, detail, at) VALUES (NULL, 'database_backup', ?, ?, ?)").run(outcome, JSON.stringify(detail), now.toISOString());
  } catch {
    // The audit line must never hide the backup's own result.
  }
}

/** Backups in `dir`, newest first. */
export const listBackups = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => BACKUP_PATTERN.test(f)).sort().reverse() : []);

/** Keep the newest `keep` backups; delete the rest. */
export function prune(dir: string, keep: number): number {
  const old = listBackups(dir).slice(Math.max(1, keep));
  for (const f of old) rmSync(join(dir, f));
  return old.length;
}

export type RestoreCheck = { file: string; schemaVersion: number; latestVersion: number; integrity: "ok"; rows: { users: number; transactions: number } };

/** Decrypt `file` into a new database at `dest` (never over an existing file) and check it. */
export async function restoreBackup(file: string, dest: string, key: Buffer): Promise<RestoreCheck> {
  if (existsSync(dest)) throw new Error(`${dest} already exists. Restore into a new file, then swap it in with the server stopped.`);
  await decryptFile(file, dest, key);
  try {
    return checkDatabaseFile(dest, file);
  } catch (error) {
    rmSync(dest, { force: true });
    throw error;
  }
}

function checkDatabaseFile(path: string, file: string): RestoreCheck {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    if (integrity !== "ok") throw new Error(`The restored database failed its integrity check: ${integrity}`);
    const version = (db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null }).v ?? 0;
    const n = (table: string) => Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
    return { file, schemaVersion: version, latestVersion: MIGRATIONS.length, integrity: "ok", rows: { users: n("users"), transactions: n("transactions") } };
  } finally {
    db.close();
  }
}

/** An encrypted copy of `db` as bytes (same .vfbak layout), for an off-site store. */
export function encryptedSnapshot(db: Database, key: Buffer): Promise<Buffer> {
  return withPrivateTemp(async (tmp) => {
    const plain = join(tmp, "copy.db");
    const sealed = join(tmp, "copy.vfbak");
    await sqliteBackup(db, plain);
    await encryptFile(plain, sealed, key);
    return readFile(sealed);
  });
}

/** Restore .vfbak bytes into a new database at `dest` (never over an existing file) and check it. */
export function restoreFromBytes(bytes: Buffer, dest: string, key: Buffer): Promise<RestoreCheck> {
  return withPrivateTemp(async (tmp) => {
    const file = join(tmp, "download.vfbak");
    await writeFile(file, bytes, { mode: 0o600 });
    return restoreBackup(file, dest, key);
  });
}

/** Restore drill: open the newest backup in a private temporary folder, check it, delete it. */
export async function checkLatestBackup(dir: string, key: Buffer): Promise<RestoreCheck> {
  const latest = listBackups(dir)[0];
  if (!latest) throw new Error(`No backups in ${dir}.`);
  return withPrivateTemp((tmp) => restoreBackup(join(dir, latest), join(tmp, "restored.db"), key));
}

/** Milliseconds until the next `hour`:00 UTC (Ghana time is UTC all year). */
export function msUntilHour(hour: number, now: Date): number {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() - now.getTime();
}

/** Back up every day at `hour`:00 Ghana time. Timers don't keep the process alive. */
export function scheduleBackups(db: Database, dir: string, key: Buffer, options: { hour?: number; keep?: number; log?: (line: string) => void } = {}): () => void {
  const log = options.log ?? console.log;
  const hour = options.hour ?? 1;
  let timer: NodeJS.Timeout;
  const run = () => {
    backupDatabase(db, dir, key, { keep: options.keep ?? DEFAULT_KEEP })
      .then((r) => log(`Backup written: ${r.file} (${Math.round(r.bytes / 1024)} KB, ${r.ms} ms).`))
      .catch((error: unknown) => log(`BACKUP FAILED: ${error instanceof Error ? error.message : String(error)}`))
      .finally(arm);
  };
  const arm = () => {
    timer = setTimeout(run, msUntilHour(hour, new Date()));
    timer.unref();
  };
  arm();
  return () => clearTimeout(timer);
}
