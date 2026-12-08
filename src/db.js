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

function isBlob(value) {
  return typeof Blob === "function" && value instanceof Blob;
}

// iOS Safari keeps IndexedDB Blobs as file handles. After the photo is shown,
// or when this record is written back to add the other photo, that handle dies
// (WebKitBlobResource error 1) even though a brand-new Blob still decodes.
// Copy the bytes out before the transaction finishes, and only ever put those bytes back.
function startRead(value) {
  if (value == null) return Promise.resolve(null);
  if (isBlob(value)) {
    const type = value.type || "image/jpeg";
    if (value.size === 0) return Promise.resolve({ bytes: new ArrayBuffer(0), type });
    return value.arrayBuffer().then(
      (bytes) => ({ bytes, type }),
      () => ({ bytes: new ArrayBuffer(0), type }),
    );
  }
  const raw = value.bytes;
  if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) {
    const bytes = raw instanceof ArrayBuffer ? raw : raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    return Promise.resolve({ bytes, type: value.type || "image/jpeg" });
  }
  return Promise.resolve({ bytes: new ArrayBuffer(0), type: "image/jpeg" });
}

function viewPhoto(packed) {
  if (!packed) return { blob: null, broken: false };
  if (!packed.bytes || packed.bytes.byteLength === 0) return { blob: null, broken: true };
  return {
    blob: new Blob([new Uint8Array(packed.bytes)], { type: packed.type || "image/jpeg" }),
    broken: false,
  };
}

function packedField(packed) {
  if (!packed) return null;
  return { bytes: packed.bytes ?? new ArrayBuffer(0), type: packed.type || "image/jpeg" };
}

function recordFrom(row, beforePacked, afterPacked) {
  return {
    id: row.id,
    layout: row.layout || "side",
    tilt: row.tilt ?? null,
    before: packedField(beforePacked),
    after: packedField(afterPacked),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function pairFrom(row, beforePacked, afterPacked) {
  const before = viewPhoto(beforePacked);
  const after = viewPhoto(afterPacked);
  return {
    id: row.id,
    layout: row.layout || "side",
    tilt: row.tilt ?? null,
    before: before.blob,
    after: after.blob,
    beforeBroken: before.broken,
    afterBroken: after.broken,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function heal(db, row, beforePacked, afterPacked) {
  const stale = isBlob(row.before) || isBlob(row.after);
  if (!stale) return;
  if (!beforePacked?.bytes?.byteLength && !afterPacked?.bytes?.byteLength) return;
  const next = recordFrom(row, beforePacked, afterPacked);
  if (!beforePacked?.bytes?.byteLength) next.before = row.before ?? null;
  if (!afterPacked?.bytes?.byteLength) next.after = row.after ?? null;
  await db.put("pairs", next);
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
  return { ...pair, beforeBroken: false, afterBroken: false };
}

export async function listPairs() {
  const db = await openDatabase();
  const tx = db.transaction("pairs", "readonly");
  const rows = await tx.store.getAll();
  const pending = rows.map((row) => ({ row, before: startRead(row.before), after: startRead(row.after) }));
  await tx.done;
  const loaded = await Promise.all(
    pending.map(async (item) => ({
      row: item.row,
      before: await item.before,
      after: await item.after,
    })),
  );
  const pairs = [];
  for (const item of loaded) {
    await heal(db, item.row, item.before, item.after);
    pairs.push(pairFrom(item.row, item.before, item.after));
  }
  pairs.sort((a, b) => a.createdAt - b.createdAt);
  return pairs;
}

export async function getPair(pairId) {
  const db = await openDatabase();
  const tx = db.transaction("pairs", "readonly");
  const row = await tx.store.get(pairId);
  if (!row) {
    await tx.done;
    return undefined;
  }
  const before = startRead(row.before);
  const after = startRead(row.after);
  await tx.done;
  const beforePacked = await before;
  const afterPacked = await after;
  await heal(db, row, beforePacked, afterPacked);
  return pairFrom(row, beforePacked, afterPacked);
}

export async function updatePair(pairId, patch) {
  const db = await openDatabase();
  const tx = db.transaction("pairs", "readonly");
  const row = await tx.store.get(pairId);
  if (!row) {
    await tx.done;
    return null;
  }
  const beforeSource = Object.prototype.hasOwnProperty.call(patch, "before") ? patch.before : row.before;
  const afterSource = Object.prototype.hasOwnProperty.call(patch, "after") ? patch.after : row.after;
  const before = startRead(beforeSource);
  const after = startRead(afterSource);
  await tx.done;
  const beforePacked = await before;
  const afterPacked = await after;
  const next = recordFrom(
    {
      ...row,
      layout: patch.layout ?? row.layout,
      tilt: Object.prototype.hasOwnProperty.call(patch, "tilt") ? patch.tilt : row.tilt,
      updatedAt: now(),
    },
    beforePacked,
    afterPacked,
  );
  await db.put("pairs", next);
  return pairFrom(next, beforePacked, afterPacked);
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
