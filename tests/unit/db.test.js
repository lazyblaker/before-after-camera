import "fake-indexeddb/auto";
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
} from "../../src/db.js";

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
  });

  it("stores the last alignment mode", async () => {
    expect(await getSetting("alignMode", "overlay")).toBe("overlay");
    await setSetting("alignMode", "split");
    expect(await getSetting("alignMode", "overlay")).toBe("split");
  });
});
