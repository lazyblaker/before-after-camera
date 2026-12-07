import { existsSync } from "node:fs";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import {
  COLORS,
  fitCanvas,
  FRAME,
  PHOTO_LABELS,
  renderComparison,
  sideSize,
  stackSize,
} from "../../src/composite.js";

const FONT_CANDIDATES = [
  "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
  "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
];

let fontReady = false;

function ensureFont() {
  if (fontReady) return;
  for (const path of FONT_CANDIDATES) {
    if (!existsSync(path)) continue;
    GlobalFonts.registerFromPath(path, "Noto Sans CJK TC");
    fontReady = true;
    return;
  }
  throw new Error("找不到 Noto Sans CJK，無法確認圖上的中文");
}

function nodeEnv() {
  ensureFont();
  return {
    async load(blob) {
      return loadImage(Buffer.from(await blob.arrayBuffer()));
    },
    canvas(width, height) {
      return createCanvas(width, height);
    },
    async toBlob(canvas) {
      return new Blob([canvas.toBuffer("image/jpeg", 92)], { type: "image/jpeg" });
    },
    release() {},
  };
}

function solidBlob(r, g, b, width = 400, height = 300) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = `rgb(${r} ${g} ${b})`;
  ctx.fillRect(0, 0, width, height);
  return new Blob([canvas.toBuffer("image/jpeg", 95)], { type: "image/jpeg" });
}

async function pixels(blob) {
  const image = await loadImage(Buffer.from(await blob.arrayBuffer()));
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return {
    width: image.width,
    height: image.height,
    at(x, y) {
      const { data } = ctx.getImageData(x, y, 1, 1);
      return [data[0], data[1], data[2]];
    },
    count(region, match) {
      let hits = 0;
      for (let y = region.y; y < region.y2; y += 2) {
        for (let x = region.x; x < region.x2; x += 2) {
          const { data } = ctx.getImageData(x, y, 1, 1);
          if (match(data[0], data[1], data[2])) hits += 1;
        }
      }
      return hits;
    },
  };
}

function near(pixel, expected, tolerance = 28) {
  return expected.every((channel, index) => Math.abs(pixel[index] - channel) <= tolerance);
}

describe("comparison image", () => {
  it("places before and after side by side with 前 and 後", async () => {
    expect(PHOTO_LABELS).toEqual({ before: "前", after: "後" });
    const env = nodeEnv();
    const before = solidBlob(220, 30, 30);
    const after = solidBlob(30, 40, 210);
    const blob = await renderComparison({
      beforeBlob: before,
      afterBlob: after,
      layout: "side",
      dateText: "2026年12月7日",
      env,
    });
    const size = sideSize();
    const image = await pixels(blob);
    expect(image.width).toBe(size.w);
    expect(image.height).toBe(size.h);
    expect(near(image.at(480, 400), [220, 30, 30])).toBe(true);
    expect(near(image.at(1440, 400), [30, 40, 210])).toBe(true);

    const bandY = FRAME.cell - Math.round(FRAME.labelBand / 2);
    const scrim = image.at(860, bandY);
    expect(scrim[0]).toBeLessThan(170);
    expect(scrim[0]).toBeGreaterThan(40);

    const yellowLabels = image.count(
      { x: 20, y: FRAME.cell - FRAME.labelBand + 8, x2: 420, y2: FRAME.cell - 8 },
      (r, g, b) => r > 200 && g > 160 && b < 130,
    );
    expect(yellowLabels).toBeGreaterThan(20);

    expect(near(image.at(120, FRAME.cell + 4), [255, 225, 74], 36)).toBe(true);
    expect(near(image.at(12, FRAME.cell + 50), [8, 62, 60], 20)).toBe(true);
    expect(COLORS.vest).toBe("#FFE14A");
  });

  it("stacks before over after", async () => {
    const env = nodeEnv();
    const blob = await renderComparison({
      beforeBlob: solidBlob(210, 20, 20),
      afterBlob: solidBlob(20, 30, 200),
      layout: "stack",
      dateText: "2026年12月7日",
      env,
    });
    const size = stackSize();
    const image = await pixels(blob);
    expect({ w: image.width, h: image.height }).toEqual(size);
    expect(near(image.at(480, 400), [210, 20, 20])).toBe(true);
    expect(near(image.at(480, FRAME.cell + 400), [20, 30, 200])).toBe(true);
    expect(fitCanvas(size.w, size.h).scale).toBe(1);
  });

  it("refuses to export until both photos exist", async () => {
    await expect(
      renderComparison({
        beforeBlob: solidBlob(0, 0, 0),
        afterBlob: null,
        dateText: "2026年12月7日",
        env: nodeEnv(),
      }),
    ).rejects.toThrow(/兩張/);
  });
});
