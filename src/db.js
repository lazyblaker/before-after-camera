import { deleteDB, openDB } from "idb";

const DB_NAME = "before-after";
const DB_VERSION = 2;

let dbPromise = null;
let lastTick = 0;

function now() {
  const tick = Math.max(Date.now(), lastTick + 1);
  lastTick = tick;
  return tick;
}

function openDatabase() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (!db.objectStoreNames.contains("pairs")) {
          db.createObjectStore("pairs", { keyPath: "id" });
        } else if (oldVersion < 2 && transaction.objectStore("pairs").indexNames.contains("by_job")) {
          transaction.objectStore("pairs").deleteIndex("by_job");
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        if (db.objectStoreNames.contains("jobs")) db.deleteObjectStore("jobs");
      },
    });
  }
  return dbPromise;
}

export async function resetDatabase() {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      /* The connection may already be closed. */
    }
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
  lastTick = 0;
}

export async function createPair() {
  const createdAt = now();
  const pair = {
    id: crypto.randomUUID(),
    layout: "side",
    before: null,
    after: null,
    tilt: null,
    createdAt,
    updatedAt: createdAt,
  };
  const db = await openDatabase();
  await db.put("pairs", pair);
  return pair;
}

export async function listPairs() {
  const db = await openDatabase();
  const pairs = await db.getAll("pairs");
  pairs.sort((a, b) => a.createdAt - b.createdAt);
  return pairs;
}

export async function getPair(pairId) {
  const db = await openDatabase();
  return db.get("pairs", pairId);
}

export async function updatePair(pairId, patch) {
  const db = await openDatabase();
  const pair = await db.get("pairs", pairId);
  if (!pair) return null;
  const next = {
    ...pair,
    ...patch,
    id: pair.id,
    createdAt: pair.createdAt,
    updatedAt: now(),
  };
  await db.put("pairs", next);
  return next;
}

export async function setPairPhoto(pairId, which, blob) {
  if (which !== "before" && which !== "after") throw new Error("未知的照片");
  return updatePair(pairId, { [which]: blob });
}

export async function deletePair(pairId) {
  const db = await openDatabase();
  await db.delete("pairs", pairId);
}

export async function getSetting(key, fallback = "") {
  const db = await openDatabase();
  const row = await db.get("settings", key);
  return row?.value ?? fallback;
}

export async function setSetting(key, value) {
  const db = await openDatabase();
  await db.put("settings", { key, value });
}
