/**
 * Scores that haven't reached Rally yet, and nothing else. A court often has no signal, so a score is
 * saved on this phone first and sent when it can be: on save, on start, on coming back, on a tap. The
 * key and the bytes are made once, in the same write, so sending again after a lost answer is safe.
 */
import { newKey, Refused, type Api } from "./api.js";

type Entry = {
  /** Counts up for ever: the order they were entered in. */
  n: number;
  key: string;
  /** Whose sign-in it was entered under. It is never sent under another. */
  owner: string;
  matchId: string; path: string;
  /** JSON exactly as entered, so an app updated in between can't change what it means. */
  body: string;
  /** What to call it while it waits: who it was against, and the score in words. */
  name: string; words: string;
  savedAt: number;
  reqId: string | null;
  /** The server said no. It waits here for the Player to put right. */
  refused: { code: string; say: string } | null;
};
/** `late`: a day of trying hasn't worked. It is still being tried. */
export type Unsent = Entry & { late: boolean };
export type Outbox = {
  /** Resolves once it is safe on this phone; sending carries on by itself. Replaces anything still waiting for that match. */
  put(e: { matchId: string; path: string; body: object; name: string; words: string }): Promise<void>;
  /** This person's, oldest first. */
  list(): Promise<Unsent[]>;
  /** Tries everything that is waiting. */
  flush(): Promise<void>;
  drop(n: number): Promise<void>;
  sending(): boolean;
  watch(changed: () => void, until: AbortSignal): void;
  /** Lets go of anything on its way, because they are signing out. It stays saved. */
  stop(): void;
};
export type Store = {
  all(): Promise<Entry[]>;
  add(e: Omit<Entry, "n">): Promise<void>;
  /** Does nothing if it has gone. */
  change(n: number, to: Partial<Entry>): Promise<void>;
  remove(n: number): Promise<void>;
};
const DAY = 86_400_000;
const replaces = (e: Omit<Entry, "n">, old: Entry) => old.owner === e.owner && old.matchId === e.matchId;

export function outbox(o: { api: Pick<Api, "post">; who(): string | null; store: Promise<Store>; now?: () => number }): Outbox {
  const now = o.now ?? Date.now, watchers = new Set<() => void>(), changed = () => watchers.forEach((f) => f());
  let leaving = new AbortController(), running = Promise.resolve(), next: Promise<void> | null = null, busy = false;

  async function run() {
    const store = await o.store, owner = o.who(), { signal } = leaving;
    while (owner && !signal.aborted && o.who() === owner) {
      const e = (await store.all()).find((x) => x.owner === owner && !x.refused);
      if (!e) return;
      if (!busy) { busy = true; changed(); }
      try { await o.api.post(e.path, JSON.parse(e.body) as object, { key: e.key, signal }); await store.remove(e.n); }
      catch (x) {
        if (!(x instanceof Refused)) return;
        // These say nothing about the score, only that now is a bad moment.
        const later = x.status >= 500 || x.status === 429 || x.status === 401;
        await store.change(e.n, { reqId: x.reqId, ...(!later && { refused: { code: x.code, say: x.message } }) });
        if (later) return;
      }
      changed();
    }
  }
  // One at a time, so a correction can never overtake what it corrects.
  const flush = () => (next ??= running = running.then(async () => { next = null; await run(); }).catch(() => {}).finally(() => { if (busy) { busy = false; changed(); } }));
  return {
    flush, sending: () => busy,
    async put(e) {
      const owner = o.who();
      if (!owner) throw new Error("Please sign in again.");
      await (await o.store).add({ ...e, body: JSON.stringify(e.body), key: newKey(), owner, savedAt: now(), reqId: null, refused: null });
      changed(); void flush();
    },
    list: async () => (await (await o.store).all()).filter((e) => e.owner === o.who()).map((e) => ({ ...e, late: now() - e.savedAt >= DAY })),
    async drop(n) { await (await o.store).remove(n); changed(); },
    watch(f, until) { watchers.add(f); until.addEventListener("abort", () => watchers.delete(f), { once: true }); },
    stop() { leaving.abort(); leaving = new AbortController(); },
  };
}

/** Never background sync: phones don't promise it. The clock is for a weak signal, which never says it is back. */
export function sendWhenever(box: Outbox): void {
  const go = () => { if (!document.hidden) void box.flush(); };
  addEventListener("online", go); document.addEventListener("visibilitychange", go);
  setInterval(go, 60_000); go();
}

export function inMemory(): Store {
  let all: Entry[] = [], n = 0;
  return {
    all: async () => [...all],
    async add(e) { all = [...all.filter((x) => !replaces(e, x)), { ...e, n: ++n }]; },
    async change(at, to) { all = all.map((x) => (x.n === at ? { ...x, ...to } : x)); },
    async remove(at) { all = all.filter((x) => x.n !== at); },
  };
}

/** On this phone's disk; in memory if it won't let us, so a score can at least be sent now. */
export async function onThisPhone(): Promise<Store> {
  // Opened each time: iPhones quietly cut a connection held open behind another app.
  const open = () => new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("rally-outbox", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("unsent", { keyPath: "n", autoIncrement: true }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((ok, no) => {
        const t = db.transaction("unsent", mode, { durability: "strict" }), r = act(t.objectStore("unsent"));
        t.oncomplete = () => ok(r?.result as T); t.onabort = () => no(t.error);
      });
    } finally { db.close(); }
  }
  try { await run("readonly", (s) => s.count()); } catch { return inMemory(); }
  return {
    all: () => run<Entry[]>("readonly", (s) => s.getAll()),
    add: (e) => run<void>("readwrite", (s) => { const was: IDBRequest<Entry[]> = s.getAll(); was.onsuccess = () => { for (const x of was.result) if (replaces(e, x)) s.delete(x.n); s.add(e); }; }),
    change: (n, to) => run<void>("readwrite", (s) => { const was: IDBRequest<Entry | undefined> = s.get(n); was.onsuccess = () => { if (was.result) s.put({ ...was.result, ...to }); }; }),
    remove: (n) => run<void>("readwrite", (s) => { s.delete(n); }),
  };
}
