/** Encrypted backups (decision 8): made, refused with the wrong key or when damaged, restored, pruned. */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupDatabase, backupKey, checkLatestBackup, listBackups, msUntilHour, newBackupKey, restoreBackup, scheduleBackups } from "../src/db/backup.js";
import { openDatabase, type Database } from "../src/db/index.js";

let dir: string;
let db: Database;
const key = backupKey(newBackupKey());

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vf-backup-test-"));
  db = openDatabase(join(dir, "live.db"));
  db.prepare("INSERT INTO users (id, display_name, created_at, phone_e164) VALUES ('u1', 'Ama Mensah', '2026-12-18T00:00:00Z', '+233244000111')").run();
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("encrypted backups", () => {
  it("writes an encrypted file: no names or numbers readable in it", async () => {
    const r = await backupDatabase(db, join(dir, "backups"), key, { now: new Date("2026-12-18T01:00:00Z") });
    expect(r.file).toBe("vf-20261218T010000Z.vfbak");
    const bytes = readFileSync(join(dir, "backups", r.file));
    expect(bytes.subarray(0, 4).toString()).toBe("VFBK");
    expect(bytes.includes(Buffer.from("Ama Mensah"))).toBe(false);
    expect(bytes.includes(Buffer.from("+233244000111"))).toBe(false);
    expect(bytes.includes(Buffer.from("SQLite format"))).toBe(false);
    expect(statSync(join(dir, "backups", r.file)).mode & 0o077).toBe(0);
    expect(readdirSync(join(dir, "backups"))).toEqual([r.file]); // no readable or half-written copy left
  });

  it("restores to a new file that passes its checks, with the data in it", async () => {
    const r = await backupDatabase(db, join(dir, "backups"), key);
    const check = await restoreBackup(join(dir, "backups", r.file), join(dir, "restored.db"), key);
    expect(check).toMatchObject({ integrity: "ok", rows: { users: 1, transactions: 0 } });
    expect(check.schemaVersion).toBe(check.latestVersion);
    const restored = openDatabase(join(dir, "restored.db"));
    expect(restored.prepare("SELECT display_name FROM users").get()).toEqual({ display_name: "Ama Mensah" });
    restored.close();
  });

  it("refuses a wrong key or a damaged file, and leaves nothing behind", async () => {
    const r = await backupDatabase(db, join(dir, "backups"), key);
    const file = join(dir, "backups", r.file);
    await expect(restoreBackup(file, join(dir, "x.db"), backupKey(newBackupKey()))).rejects.toThrow(/wrong key, or the file is damaged/);
    const bytes = readFileSync(file);
    bytes[200] = bytes[200]! ^ 0xff;
    writeFileSync(join(dir, "damaged.vfbak"), bytes);
    await expect(restoreBackup(join(dir, "damaged.vfbak"), join(dir, "y.db"), key)).rejects.toThrow(/damaged/);
    expect(readdirSync(dir).filter((f) => f === "x.db" || f === "y.db")).toEqual([]);
  });

  it("never restores over an existing database", async () => {
    const r = await backupDatabase(db, join(dir, "backups"), key);
    await expect(restoreBackup(join(dir, "backups", r.file), join(dir, "live.db"), key)).rejects.toThrow(/already exists/);
  });

  it("keeps the newest backups only, and the restore drill opens the newest", async () => {
    for (let day = 1; day <= 5; day++) await backupDatabase(db, join(dir, "backups"), key, { now: new Date(`2026-12-0${day}T01:00:00Z`), keep: 3 });
    expect(listBackups(join(dir, "backups"))).toEqual(["vf-20261205T010000Z.vfbak", "vf-20261204T010000Z.vfbak", "vf-20261203T010000Z.vfbak"]);
    expect(await checkLatestBackup(join(dir, "backups"), key)).toMatchObject({ file: expect.stringContaining("vf-20261205T010000Z.vfbak"), integrity: "ok" });
  });

  it("records each run in the staff audit trail, without customer data", async () => {
    await backupDatabase(db, join(dir, "backups"), key);
    const rows = db.prepare("SELECT outcome, staff_id, detail FROM admin_audit WHERE action = 'database_backup'").all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: "ok", staff_id: null });
    expect(String(rows[0]!.detail)).not.toMatch(/Ama|\+233/);
  });

  it("a failed backup is recorded as failed (the server log says BACKUP FAILED)", async () => {
    writeFileSync(join(dir, "not-a-folder"), "x");
    await expect(backupDatabase(db, join(dir, "not-a-folder"), key)).rejects.toThrow();
    expect(db.prepare("SELECT outcome FROM admin_audit WHERE action = 'database_backup'").all()).toEqual([{ outcome: "failed" }]);
  });

  it("the nightly schedule makes a backup at the hour, then again the next night", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-18T00:59:00Z"));
      const lines: string[] = [];
      const stop = scheduleBackups(db, join(dir, "nightly"), key, { hour: 1, log: (l) => lines.push(l) });
      expect(listBackups(join(dir, "nightly"))).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(lines).toHaveLength(1), { timeout: 5_000 });
      expect(lines[0]).toMatch(/^Backup written: vf-20261218T010000Z\.vfbak/);
      await vi.advanceTimersByTimeAsync(24 * 3_600_000);
      await vi.waitFor(() => expect(lines).toHaveLength(2), { timeout: 5_000 });
      stop();
      expect(listBackups(join(dir, "nightly"))).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks the key and the schedule", () => {
    expect(() => backupKey("short")).toThrow(/32 random bytes/);
    expect(() => backupKey(undefined)).toThrow();
    expect(msUntilHour(1, new Date("2026-12-18T00:30:00Z"))).toBe(30 * 60_000);
    expect(msUntilHour(1, new Date("2026-12-18T01:00:00Z"))).toBe(24 * 3_600_000);
  });
});
