import { mkdir, writeFile } from "node:fs/promises";
import { createCanvas } from "@napi-rs/canvas";

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(size, maskable) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFE14A";
  ctx.fillRect(0, 0, size, size);

  const inset = maskable ? size * 0.2 : size * 0.12;
  const x = inset;
  const y = inset;
  const w = size - inset * 2;
  const h = size - inset * 2;
  const frame = Math.max(4, size * 0.035);

  ctx.fillStyle = "#142420";
  roundRect(ctx, x, y, w, h, size * 0.04);
  ctx.fill();

  ctx.save();
  roundRect(ctx, x + frame, y + frame, w - frame * 2, h - frame * 2, size * 0.02);
  ctx.clip();
  const innerX = x + frame;
  const innerY = y + frame;
  const innerW = w - frame * 2;
  const innerH = h - frame * 2;
  ctx.fillStyle = "#8A9184";
  ctx.fillRect(innerX, innerY, innerW / 2, innerH);
  ctx.fillStyle = "#F7FBFA";
  ctx.fillRect(innerX + innerW / 2, innerY, innerW / 2, innerH);
  ctx.strokeStyle = "rgba(60, 64, 54, 0.7)";
  ctx.lineWidth = Math.max(2, size * 0.012);
  for (let i = 0; i < 4; i += 1) {
    const lineY = innerY + innerH * (0.24 + i * 0.15);
    ctx.beginPath();
    ctx.moveTo(innerX + innerW * 0.08, lineY);
    ctx.lineTo(innerX + innerW * 0.42, lineY + innerH * 0.025);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-0.45);
  ctx.fillStyle = "#083E3C";
  ctx.fillRect(-size * 0.028, -size * 0.3, size * 0.056, size * 0.6);
  ctx.fillStyle = "#142420";
  ctx.fillRect(-size * 0.05, -size * 0.34, size * 0.1, size * 0.07);
  ctx.restore();

  return canvas.toBuffer("image/png");
}

await mkdir("public/icons", { recursive: true });
await writeFile("public/icons/icon-192.png", draw(192, false));
await writeFile("public/icons/icon-512.png", draw(512, false));
await writeFile("public/icons/icon-maskable-512.png", draw(512, true));
