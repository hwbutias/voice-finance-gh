/**
 * Backups by hand (decision 8). On the server, with the same environment as the app:
 *
 *   npm run backup:key                      print a new random key (store it in a password manager)
 *   npm run backup                          back up VF_DB into VF_BACKUP_DIR now
 *   npm run backup:check                    restore drill: open the newest backup, check it, delete the copy
 *   npm run backup:restore -- FILE NEWFILE  decrypt FILE into a new database file NEWFILE
 *
 * Needs VF_BACKUP_KEY (base64, 32 bytes) except for `key`. Never prints the key it is given.
 */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { backupDatabase, backupKey, checkLatestBackup, DEFAULT_KEEP, keyFingerprint, newBackupKey, restoreBackup } from "../db/backup.js";

const [command, ...args] = process.argv.slice(2);
const env = process.env;

async function main(): Promise<number> {
  if (command === "key") {
    console.log(newBackupKey());
    console.error("Keep this key in a password manager and in the server's environment file only, never next to the backups. Without it, backups can't be opened.");
    return 0;
  }
  const key = backupKey(env.VF_BACKUP_KEY);
  console.error(`Key fingerprint: ${keyFingerprint(key)}`);
  const dir = env.VF_BACKUP_DIR;
  if (command === "now") {
    const dbPath = env.VF_DB ?? "data/site.db";
    if (!dir) throw new Error("Set VF_BACKUP_DIR (the folder on the backup storage).");
    if (!existsSync(dbPath)) throw new Error(`No database at ${dbPath} (set VF_DB).`);
    const db = new DatabaseSync(dbPath);
    try {
      const r = await backupDatabase(db, dir, key, { keep: Number(env.VF_BACKUP_KEEP ?? DEFAULT_KEEP) });
      console.log(`Backup written: ${dir}/${r.file} (${r.bytes} bytes, ${r.ms} ms; ${r.removedOld} old removed).`);
    } finally {
      db.close();
    }
    return 0;
  }
  if (command === "check") {
    if (!dir) throw new Error("Set VF_BACKUP_DIR.");
    const r = await checkLatestBackup(dir, key);
    console.log(`Restore drill passed: ${r.file}: integrity ${r.integrity}, schema ${r.schemaVersion} of ${r.latestVersion}, ${r.rows.users} users, ${r.rows.transactions} payments.`);
    return 0;
  }
  if (command === "restore") {
    const [file, dest] = args;
    if (!file || !dest) throw new Error("Usage: npm run backup:restore -- BACKUP_FILE NEW_DATABASE_FILE");
    const r = await restoreBackup(file, dest, key);
    console.log(`Restored into ${dest}: integrity ${r.integrity}, schema ${r.schemaVersion} of ${r.latestVersion}, ${r.rows.users} users, ${r.rows.transactions} payments.`);
    console.log("To use it: stop the app, move the old database aside, put this file at VF_DB, start the app.");
    return 0;
  }
  console.error("Commands: key | now | check | restore FILE NEWFILE");
  return 2;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
