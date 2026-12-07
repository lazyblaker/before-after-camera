import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createJob,
  createPair,
  deleteJob,
  deletePair,
  getJob,
  getPair,
  getSetting,
  listPairs,
  resetDatabase,
  setPairPhoto,
  setSetting,
} from "../../src/db.js";

beforeEach(async () => {
  await resetDatabase();
});

describe("jobs and pairs", () => {
  it("creates a job with an automatic date and optional name and address", async () => {
    const blank = await createJob({});
    expect(blank.customerName).toBe("");
    expect(blank.address).toBe("");
    expect(blank.pairCount).toBe(0);
    expect(Math.abs(blank.createdAt - Date.now())).toBeLessThan(5000);

    const named = await createJob({ customerName: " 王先生 ", address: " 西屯路 " });
    expect(named.customerName).toBe("王先生");
    expect(named.address).toBe("西屯路");
  });

  it("keeps several pairs on one job and deletes them", async () => {
    const job = await createJob({ customerName: "王先生", address: "台中市" });
    const windowPair = await createPair(job.id, "客廳落地窗");
    const filterPair = await createPair(job.id, "   ");
    const pairs = await listPairs(job.id);

    expect(pairs.map((pair) => pair.label)).toEqual(["客廳落地窗", "未命名位置"]);
    expect(pairs.map((pair) => pair.id)).toEqual([windowPair.id, filterPair.id]);
    expect((await getJob(job.id)).pairCount).toBe(2);

    await deletePair(windowPair.id);
    expect((await getJob(job.id)).pairCount).toBe(1);
    expect((await listPairs(job.id)).map((pair) => pair.id)).toEqual([filterPair.id]);

    await deleteJob(job.id);
    expect(await getJob(job.id)).toBeUndefined();
    expect(await listPairs(job.id)).toEqual([]);
  });

  it("replaces one photo without dropping the other", async () => {
    const job = await createJob({ customerName: "王先生" });
    const pair = await createPair(job.id, "冷氣濾網");
    const before = new Blob([Uint8Array.from([1, 2, 3])], { type: "image/jpeg" });
    const after = new Blob([Uint8Array.from([4, 5])], { type: "image/jpeg" });
    const retake = new Blob([Uint8Array.from([9, 9, 9, 9])], { type: "image/jpeg" });

    await setPairPhoto(pair.id, "before", before);
    await setPairPhoto(pair.id, "after", after);
    await setPairPhoto(pair.id, "before", retake);

    const stored = await getPair(pair.id);
    expect([...new Uint8Array(await stored.before.arrayBuffer())]).toEqual([9, 9, 9, 9]);
    expect([...new Uint8Array(await stored.after.arrayBuffer())]).toEqual([4, 5]);
    expect(stored.before.type).toBe("image/jpeg");
  });

  it("stores the shop name", async () => {
    expect(await getSetting("shopName", "")).toBe("");
    await setSetting("shopName", "清水玻璃");
    expect(await getSetting("shopName", "")).toBe("清水玻璃");
  });
});
