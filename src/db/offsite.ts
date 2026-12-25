/**
 * Off-site copy of the database, for a server with no lasting disk (Render's free plan wipes
 * the database on every restart and redeploy).
 *
 * The copy is the same encrypted .vfbak as the daily backups (AES-256-GCM under VF_BACKUP_KEY),
 * kept as a file on one release of a PRIVATE GitHub repository of the owner's: GitHub never holds
 * readable data or the key. Release files are replaced, not committed, so the repository does not
 * grow with each copy. The newest KEEP copies stay; a new one is uploaded before old ones go.
 *
 * - At start, when the database file is missing, the newest copy is downloaded and restored.
 *   If the store can't be reached the server refuses to start: starting empty would later
 *   upload an empty database over the good copy.
 * - While running, a copy is uploaded every few minutes when the data changed, and once more
 *   when the server is told to stop (Render sends SIGTERM before a restart or redeploy).
 *
 * Settings: VF_OFFSITE_GITHUB_REPO (owner/name), VF_OFFSITE_GITHUB_TOKEN (a fine-grained token
 * for that one repository, Contents: read and write), VF_BACKUP_KEY, VF_OFFSITE_MINUTES (10).
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { encryptedSnapshot, restoreFromBytes, type RestoreCheck } from "./backup.js";
import type { Database } from "./database.js";

export type OffsiteStore = {
  name: string;
  /** The newest copy, or null when there is none yet. Throws if the store can't be reached. */
  latest(): Promise<Buffer | null>;
  /** Add a copy named `name`, then remove all but the newest `keep`. */
  put(name: string, data: Buffer, keep: number): Promise<void>;
};

export const OFFSITE_KEEP = 3;
export const COPY_PATTERN = /^vf-\d{8}T\d{6}Z\.vfbak$/;
const TAG = "database-copy";
const REPO_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;

type Fetch = typeof fetch;
type Asset = { id: number; name: string };

/** Copies kept as files on one release ("database-copy") of a private GitHub repository. */
export function githubReleaseStore(options: { repo: string; token: string; fetch?: Fetch; api?: string; uploads?: string }): OffsiteStore {
  if (!REPO_PATTERN.test(options.repo)) throw new Error("VF_OFFSITE_GITHUB_REPO must look like owner/name.");
  if (options.token.trim().length < 20) throw new Error("VF_OFFSITE_GITHUB_TOKEN looks too short.");
  const http = options.fetch ?? fetch;
  const api = options.api ?? "https://api.github.com";
  const uploads = options.uploads ?? "https://uploads.github.com";
  const headers = (extra: Record<string, string> = {}) => ({
    Authorization: `Bearer ${options.token.trim()}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "voice-finance-offsite",
    Accept: "application/vnd.github+json",
    ...extra,
  });
  const fail = async (what: string, res: Response) => {
    const hint = res.status === 401 ? " (token wrong or expired)" : res.status === 403 || res.status === 404 ? " (token can't reach the repository, or it doesn't exist)" : "";
    throw new Error(`GitHub ${what} failed: HTTP ${res.status}${hint}.`);
  };

  async function release(create: boolean): Promise<number | null> {
    const res = await http(`${api}/repos/${options.repo}/releases/tags/${TAG}`, { headers: headers() });
    if (res.ok) return ((await res.json()) as { id: number }).id;
    if (res.status !== 404) return fail("reading the release", res);
    // 404 is also what a token without access gets: check the repository itself before "no copy yet".
    const repo = await http(`${api}/repos/${options.repo}`, { headers: headers() });
    if (!repo.ok) return fail("opening the repository", repo);
    if (((await repo.json()) as { private?: boolean }).private !== true) throw new Error(`${options.repo} must be a private repository.`);
    if (!create) return null;
    const made = await http(`${api}/repos/${options.repo}/releases`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ tag_name: TAG, name: "Database copy", body: "Encrypted Voice Finance database copies (written by the server; do not edit).", draft: false, prerelease: true }),
    });
    if (!made.ok) return fail("creating the release", made);
    return ((await made.json()) as { id: number }).id;
  }

  async function assets(id: number): Promise<Asset[]> {
    const res = await http(`${api}/repos/${options.repo}/releases/${id}/assets?per_page=100`, { headers: headers() });
    if (!res.ok) return fail("listing copies", res);
    return ((await res.json()) as Asset[]).filter((a) => COPY_PATTERN.test(a.name)).sort((a, b) => b.name.localeCompare(a.name));
  }

  return {
    name: `GitHub ${options.repo}`,
    async latest() {
      const id = await release(false);
      if (id === null) return null;
      const newest = (await assets(id))[0];
      if (!newest) return null;
      const res = await http(`${api}/repos/${options.repo}/releases/assets/${newest.id}`, { headers: headers({ Accept: "application/octet-stream" }), redirect: "follow" });
      if (!res.ok) return fail("downloading the copy", res);
      return Buffer.from(await res.arrayBuffer());
    },
    async put(name, data, keep) {
      if (!COPY_PATTERN.test(name)) throw new Error(`Bad copy name ${name}.`);
      const id = (await release(true)) as number;
      const res = await http(`${uploads}/repos/${options.repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`, {
        method: "POST",
        headers: headers({ "Content-Type": "application/octet-stream" }),
        body: new Uint8Array(data),
      });
      if (!res.ok) return fail("uploading the copy", res);
      for (const old of (await assets(id)).slice(Math.max(1, keep))) {
        const gone = await http(`${api}/repos/${options.repo}/releases/assets/${old.id}`, { method: "DELETE", headers: headers() });
        if (!gone.ok && gone.status !== 404) return fail("removing an old copy", gone);
      }
    },
  };
}

const stamp = (now: Date) => `vf-${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}.vfbak`;

/**
 * Before the database is opened: if its file is missing, restore the newest off-site copy.
 * Returns what happened, for the start-up log. Throws if the store can't be reached.
 */
export async function restoreIfMissing(dbPath: string, store: OffsiteStore, key: Buffer): Promise<{ restored: RestoreCheck | null; note: string }> {
  if (existsSync(dbPath)) return { restored: null, note: "database file present; nothing restored" };
  const bytes = await store.latest();
  if (!bytes) return { restored: null, note: "no copy yet; starting with a new database" };
  const check = await restoreFromBytes(bytes, dbPath, key);
  return { restored: check, note: `restored the newest copy (${check.rows.users} users, ${check.rows.transactions} transactions)` };
}

/** How much this connection has written so far (the server keeps one connection open). */
const writes = (db: Database) => Number((db.prepare("SELECT total_changes() AS n").get() as { n: number }).n);

/**
 * A fingerprint of what the database holds (every table's rows). Writes that end up changing
 * nothing (a row written back as it was, a cleanup that found nothing) leave it the same, so the
 * same data isn't uploaded again and again.
 */
export function contentHash(db: Database): string {
  const hash = createHash("sha256");
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  for (const { name } of tables) {
    hash.update(`\u0000${name}\u0000`);
    for (const row of db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}" ORDER BY rowid`).iterate()) hash.update(JSON.stringify(row, (_k, v) => (typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v)));
  }
  return hash.digest("hex");
}

export type OffsiteSync = { flush(): Promise<boolean>; stop(): void };

/**
 * Upload a copy every `minutes` when the data changed since the last one. flush() uploads now
 * if anything changed (used on SIGTERM); it never runs two uploads at once.
 */
export function startOffsiteSync(db: Database, store: OffsiteStore, key: Buffer, options: { minutes?: number; keep?: number; now?: () => Date; log?: (line: string) => void } = {}): OffsiteSync {
  const log = options.log ?? ((line: string) => console.log(line));
  const now = options.now ?? (() => new Date());
  const keep = options.keep ?? OFFSITE_KEEP;
  let saved = writes(db);
  let savedHash = contentHash(db);
  let running: Promise<boolean> | null = null;
  const flush = (): Promise<boolean> => {
    if (running) return running;
    const before = writes(db);
    if (before === saved) return Promise.resolve(false);
    running = (async () => {
      try {
        const hash = contentHash(db);
        if (hash === savedHash) {
          // Written to, but nothing actually changed: no new copy.
          saved = before;
          return false;
        }
        const data = await encryptedSnapshot(db, key);
        await store.put(stamp(now()), data, keep);
        saved = before;
        savedHash = hash;
        log(`Off-site copy saved to ${store.name} (${data.length} bytes).`);
        return true;
      } catch (error) {
        log(`Off-site copy failed: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      } finally {
        running = null;
      }
    })();
    return running;
  };
  const timer = setInterval(() => void flush(), Math.max(1, options.minutes ?? 10) * 60_000);
  timer.unref();
  return { flush, stop: () => clearInterval(timer) };
}
