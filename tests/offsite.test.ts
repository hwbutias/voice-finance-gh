/** Off-site copy on a private GitHub repository's release: upload, keep the newest, restore at start, refuse when unsure. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupKey, newBackupKey } from "../src/db/backup.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { githubReleaseStore, restoreIfMissing, startOffsiteSync } from "../src/db/offsite.js";

const TOKEN = "github_pat_test_0123456789abcdef";
const key = backupKey(newBackupKey());

/** A stand-in for the parts of GitHub's REST API the store uses. */
function fakeGitHub(options: { private?: boolean; repoExists?: boolean } = {}) {
  const state = { release: null as null | { id: number }, assets: [] as { id: number; name: string; data: Buffer }[], nextId: 1, calls: [] as string[] };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const auth = new Headers(init.headers).get("authorization");
    state.calls.push(`${method} ${url.pathname}`);
    if (auth !== `Bearer ${TOKEN}`) return json(401, { message: "Bad credentials" });
    const p = url.pathname;
    if (p === "/repos/owner/vf-backups") return options.repoExists === false ? json(404, {}) : json(200, { private: options.private ?? true });
    if (p === "/repos/owner/vf-backups/releases/tags/database-copy") return state.release ? json(200, state.release) : json(404, {});
    if (p === "/repos/owner/vf-backups/releases" && method === "POST") return json(201, (state.release = { id: 77 }));
    if (p === "/repos/owner/vf-backups/releases/77/assets" && method === "GET") return json(200, state.assets.map(({ id, name }) => ({ id, name })));
    if (p === "/repos/owner/vf-backups/releases/77/assets" && method === "POST") {
      const id = state.nextId++;
      state.assets.push({ id, name: url.searchParams.get("name")!, data: Buffer.from(init.body as Uint8Array) });
      return json(201, { id });
    }
    const asset = p.match(/^\/repos\/owner\/vf-backups\/releases\/assets\/(\d+)$/);
    if (asset) {
      const found = state.assets.find((a) => a.id === Number(asset[1]));
      if (!found) return json(404, {});
      if (method === "DELETE") {
        state.assets = state.assets.filter((a) => a !== found);
        return new Response(null, { status: 204 });
      }
      return new Response(new Uint8Array(found.data), { status: 200 });
    }
    return json(404, { message: `unexpected ${method} ${p}` });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

let dir: string;
let db: Database;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vf-offsite-test-"));
  db = openDatabase(join(dir, "live.db"));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const addUser = (id: string) =>
  db.prepare("INSERT INTO users (id, display_name, created_at, phone_e164) VALUES (?, 'Ama Mensah', '2026-12-22T00:00:00Z', ?)").run(id, `+23324400${id.padStart(4, "0")}`);

describe("off-site copy", () => {
  it("uploads an encrypted copy only when data changed, and restores it into a missing database", async () => {
    const gh = fakeGitHub();
    const store = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: gh.fetch });
    const lines: string[] = [];
    const sync = startOffsiteSync(db, store, key, { log: (l) => lines.push(l), now: () => new Date("2026-12-22T10:00:00Z") });
    expect(await sync.flush()).toBe(false); // nothing changed yet
    addUser("1");
    expect(await sync.flush()).toBe(true);
    expect(await sync.flush()).toBe(false); // no change since
    // Written to, but the data ends up the same (a row written back as it was): no new copy.
    db.prepare("UPDATE users SET display_name = display_name WHERE id = '1'").run();
    expect(await sync.flush()).toBe(false);
    sync.stop();
    expect(gh.state.assets.map((a) => a.name)).toEqual(["vf-20261222T100000Z.vfbak"]);
    const bytes = gh.state.assets[0]!.data;
    expect(bytes.subarray(0, 4).toString()).toBe("VFBK");
    expect(bytes.includes(Buffer.from("Ama Mensah"))).toBe(false);
    expect(lines.join("\n")).not.toContain(TOKEN);

    const restoredPath = join(dir, "after-restart.db");
    const r = await restoreIfMissing(restoredPath, store, key);
    expect(r.restored?.rows.users).toBe(1);
    const back = openDatabase(restoredPath);
    expect((back.prepare("SELECT display_name FROM users WHERE id = '1'").get() as { display_name: string }).display_name).toBe("Ama Mensah");
    back.close();
  });

  it("keeps the newest three copies, uploading the new one before removing old ones", async () => {
    const gh = fakeGitHub();
    const store = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: gh.fetch });
    for (let i = 1; i <= 5; i++) await store.put(`vf-2026122${i}T100000Z.vfbak`, Buffer.from(`copy ${i}`), 3);
    expect(gh.state.assets.map((a) => a.name).sort()).toEqual(["vf-20261223T100000Z.vfbak", "vf-20261224T100000Z.vfbak", "vf-20261225T100000Z.vfbak"]);
    expect((await store.latest())?.toString()).toBe("copy 5");
    const lastUpload = gh.state.calls.lastIndexOf("POST /repos/owner/vf-backups/releases/77/assets");
    const lastDelete = gh.state.calls.map((c) => c.startsWith("DELETE")).lastIndexOf(true);
    expect(lastUpload).toBeLessThan(lastDelete);
  });

  it("starts fresh when there is no copy yet, and leaves an existing database alone", async () => {
    const store = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: fakeGitHub().fetch });
    expect((await restoreIfMissing(join(dir, "new.db"), store, key)).note).toMatch(/no copy yet/);
    expect((await restoreIfMissing(join(dir, "live.db"), store, key)).note).toMatch(/present/);
  });

  it("refuses (throws) rather than start empty when the token or repository is wrong", async () => {
    const gh = fakeGitHub({ repoExists: false });
    const wrongRepo = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: gh.fetch });
    await expect(restoreIfMissing(join(dir, "x.db"), wrongRepo, key)).rejects.toThrow(/can't reach the repository/);
    const wrongToken = githubReleaseStore({ repo: "owner/vf-backups", token: "github_pat_wrong_000000000000", fetch: fakeGitHub().fetch });
    await expect(restoreIfMissing(join(dir, "x.db"), wrongToken, key)).rejects.toThrow(/token wrong or expired/);
  });

  it("won't use a public repository", async () => {
    const store = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: fakeGitHub({ private: false }).fetch });
    await expect(store.latest()).rejects.toThrow(/must be a private repository/);
  });

  it("refuses to restore a copy made with a different key", async () => {
    const gh = fakeGitHub();
    const store = githubReleaseStore({ repo: "owner/vf-backups", token: TOKEN, fetch: gh.fetch });
    const sync = startOffsiteSync(db, store, key, { log: () => {} });
    addUser("2");
    expect(await sync.flush()).toBe(true);
    sync.stop();
    await expect(restoreIfMissing(join(dir, "y.db"), store, backupKey(newBackupKey()))).rejects.toThrow(/wrong key|damaged/);
  });

  it("checks its settings", () => {
    expect(() => githubReleaseStore({ repo: "not a repo", token: TOKEN })).toThrow(/owner\/name/);
    expect(() => githubReleaseStore({ repo: "owner/vf-backups", token: "short" })).toThrow(/too short/);
  });
});
