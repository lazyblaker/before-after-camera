import "fake-indexeddb/auto";
import { openDB } from "idb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createPair,
  deletePair,
  getPair,
  getSetting,
  listPairs,
  resetDatabase,
  setPairPhoto,
  setSetting,
  updatePair,
} from "../../src/db.js";

async function rawPair(id) {
  const db = await openDB("before-after", 2);
  const row = await db.get("pairs", id);
  db.close();
  return row;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("pairs", () => {
  it("keeps several pairs and deletes one", async () => {
    const first = await createPair();
    const second = await createPair();
    expect(first.before).toBeNull();
    expect(first.after).toBeNull();
    expect((await listPairs()).map((pair) => pair.id)).toEqual([first.id, second.id]);

    await deletePair(first.id);
    expect(await getPair(first.id)).toBeUndefined();
    expect((await listPairs()).map((pair) => pair.id)).toEqual([second.id]);
  });

  it("replaces one photo without dropping the other", async () => {
    const pair = await createPair();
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

    const raw = await rawPair(pair.id);
    expect(raw.before).not.toBeInstanceOf(Blob);
    expect([...new Uint8Array(raw.before.bytes)]).toEqual([9, 9, 9, 9]);
    expect(raw.before.type).toBe("image/jpeg");
    expect([...new Uint8Array(raw.after.bytes)]).toEqual([4, 5]);
  });

  it("keeps the other photo when a record holding a blob is written again", async () => {
    const pair = await createPair();
    const db = await openDB("before-after", 2);
    await db.put("pairs", {
      ...pair,
      before: new Blob([Uint8Array.from([7, 8, 9])], { type: "image/jpeg" }),
      beforeBroken: undefined,
    });
    db.close();

    await updatePair(pair.id, { after: new Blob([Uint8Array.from([4, 4])], { type: "image/jpeg" }) });
    const stored = await getPair(pair.id);
    expect([...new Uint8Array(await stored.before.arrayBuffer())]).toEqual([7, 8, 9]);
    expect([...new Uint8Array(await stored.after.arrayBuffer())]).toEqual([4, 4]);
    const raw = await rawPair(pair.id);
    expect(raw.before).not.toBeInstanceOf(Blob);
    expect([...new Uint8Array(raw.before.bytes)]).toEqual([7, 8, 9]);
  });

  it("reports a photo that has no bytes instead of handing back an empty blob", async () => {
    const pair = await createPair();
    const db = await openDB("before-after", 2);
    await db.put("pairs", {
      ...pair,
      before: new Blob([], { type: "image/jpeg" }),
    });
    db.close();

    const stored = await getPair(pair.id);
    expect(stored.before).toBeNull();
    expect(stored.beforeBroken).toBe(true);
    expect(stored.afterBroken).toBe(false);
  });

  it("stores the last alignment mode", async () => {
    expect(await getSetting("alignMode", "overlay")).toBe("overlay");
    await setSetting("alignMode", "split");
    expect(await getSetting("alignMode", "overlay")).toBe("split");
  });
});
