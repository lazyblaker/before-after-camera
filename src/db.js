import { deleteDB, openDB } from "idb";

const DB_NAME = "before-after";
const DB_VERSION = 1;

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
      upgrade(db) {
        const jobs = db.createObjectStore("jobs", { keyPath: "id" });
        jobs.createIndex("by_updated", "updatedAt");
        const pairs = db.createObjectStore("pairs", { keyPath: "id" });
        pairs.createIndex("by_job", "jobId");
        db.createObjectStore("settings", { keyPath: "key" });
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

export async function createJob({ customerName = "", address = "" } = {}) {
  const createdAt = now();
  const job = {
    id: crypto.randomUUID(),
    customerName: String(customerName).trim(),
    address: String(address).trim(),
    createdAt,
    updatedAt: createdAt,
    pairCount: 0,
  };
  const db = await openDatabase();
  await db.put("jobs", job);
  return job;
}

export async function listJobs() {
  const db = await openDatabase();
  const jobs = await db.getAll("jobs");
  jobs.sort((a, b) => b.updatedAt - a.updatedAt);
  return jobs;
}

export async function getJob(jobId) {
  const db = await openDatabase();
  return db.get("jobs", jobId);
}

export async function updateJob(jobId, patch) {
  const db = await openDatabase();
  const job = await db.get("jobs", jobId);
  if (!job) return null;
  const next = {
    ...job,
    ...patch,
    id: job.id,
    createdAt: job.createdAt,
    updatedAt: now(),
  };
  if (typeof next.customerName === "string") next.customerName = next.customerName.trim();
  if (typeof next.address === "string") next.address = next.address.trim();
  await db.put("jobs", next);
  return next;
}

export async function createPair(jobId, label) {
  const db = await openDatabase();
  const tx = db.transaction(["jobs", "pairs"], "readwrite");
  const job = await tx.objectStore("jobs").get(jobId);
  if (!job) {
    await tx.done;
    throw new Error("找不到這份工作");
  }
  const createdAt = now();
  const pair = {
    id: crypto.randomUUID(),
    jobId,
    label: String(label ?? "").trim() || "未命名位置",
    layout: "side",
    before: null,
    after: null,
    createdAt,
    updatedAt: createdAt,
  };
  await tx.objectStore("pairs").put(pair);
  job.pairCount = (job.pairCount || 0) + 1;
  job.updatedAt = createdAt;
  await tx.objectStore("jobs").put(job);
  await tx.done;
  return pair;
}

export async function listPairs(jobId) {
  const db = await openDatabase();
  const pairs = await db.getAllFromIndex("pairs", "by_job", jobId);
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
  const updatedAt = now();
  const next = {
    ...pair,
    ...patch,
    id: pair.id,
    jobId: pair.jobId,
    createdAt: pair.createdAt,
    updatedAt,
  };
  if (typeof next.label === "string") {
    next.label = next.label.trim() || "未命名位置";
  }
  await db.put("pairs", next);
  const job = await db.get("jobs", pair.jobId);
  if (job) {
    job.updatedAt = updatedAt;
    await db.put("jobs", job);
  }
  return next;
}

export async function setPairPhoto(pairId, which, blob) {
  if (which !== "before" && which !== "after") throw new Error("未知的照片");
  return updatePair(pairId, { [which]: blob });
}

export async function deletePair(pairId) {
  const db = await openDatabase();
  const tx = db.transaction(["jobs", "pairs"], "readwrite");
  const pair = await tx.objectStore("pairs").get(pairId);
  if (!pair) {
    await tx.done;
    return;
  }
  await tx.objectStore("pairs").delete(pairId);
  const job = await tx.objectStore("jobs").get(pair.jobId);
  if (job) {
    job.pairCount = Math.max(0, (job.pairCount || 0) - 1);
    job.updatedAt = now();
    await tx.objectStore("jobs").put(job);
  }
  await tx.done;
}

export async function deleteJob(jobId) {
  const db = await openDatabase();
  const tx = db.transaction(["jobs", "pairs"], "readwrite");
  const pairs = await tx.objectStore("pairs").index("by_job").getAll(jobId);
  await tx.objectStore("jobs").delete(jobId);
  for (const pair of pairs) {
    await tx.objectStore("pairs").delete(pair.id);
  }
  await tx.done;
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
