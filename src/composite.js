export const FRAME = {
  cell: 960,
  footer: 96,
  stripe: 8,
  labelBand: 88,
  collageHeader: 148,
  collageLabel: 76,
  collageCell: 760,
  maxEdge: 4096,
  quality: 0.86,
};

export const COLORS = {
  ink: "#142420",
  footer: "#083E3C",
  vest: "#FFE14A",
  paper: "#F7FBFA",
  glass: "#E7F0EE",
  labelScrim: "rgba(8, 36, 34, 0.72)",
};

export const FONT =
  '"Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

export function sideSize() {
  return { w: FRAME.cell * 2, h: FRAME.cell + FRAME.footer };
}

export function stackSize() {
  return { w: FRAME.cell, h: FRAME.cell * 2 + FRAME.footer };
}

export function collageMetrics(count) {
  const row = FRAME.collageLabel + FRAME.collageCell;
  return {
    w: FRAME.collageCell * 2,
    h: FRAME.collageHeader + row * count + FRAME.footer,
    header: FRAME.collageHeader,
    row,
    label: FRAME.collageLabel,
    cell: FRAME.collageCell,
    footer: FRAME.footer,
  };
}

export function fitCanvas(w, h, max = FRAME.maxEdge) {
  const scale = Math.min(1, max / Math.max(w, h));
  return {
    w: Math.max(1, Math.round(w * scale)),
    h: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

function browserEnv() {
  return {
    async load(blob) {
      return createImageBitmap(blob);
    },
    canvas(w, h) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      return canvas;
    },
    toBlob(canvas, type, quality) {
      return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("無法輸出圖片"));
        }, type, quality);
      });
    },
    release(image) {
      image.close?.();
    },
  };
}

function coverDraw(ctx, image, x, y, w, h) {
  const iw = image.width;
  const ih = image.height;
  if (!iw || !ih) return;
  const imageRatio = iw / ih;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imageRatio > boxRatio) {
    sw = ih * boxRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / boxRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
}

function trimText(ctx, text, maxWidth) {
  const raw = String(text ?? "");
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let trimmed = raw;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function paintLabel(ctx, text, x, y, w, h) {
  ctx.fillStyle = COLORS.labelScrim;
  ctx.fillRect(x, y + h - FRAME.labelBand, w, FRAME.labelBand);
  ctx.fillStyle = COLORS.vest;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText(trimText(ctx, text, w - 56), x + 28, y + h - FRAME.labelBand / 2);
}

function paintFooter(ctx, { x, y, w, h, dateText, detail, shopName }) {
  ctx.fillStyle = COLORS.vest;
  ctx.fillRect(x, y, w, FRAME.stripe);
  ctx.fillStyle = COLORS.footer;
  ctx.fillRect(x, y + FRAME.stripe, w, h - FRAME.stripe);

  const textY = y + FRAME.stripe + (h - FRAME.stripe) / 2;
  const shop = String(shopName ?? "").trim();
  ctx.textBaseline = "middle";
  ctx.font = `700 32px ${FONT}`;

  let shopWidth = 0;
  if (shop) {
    const shopText = trimText(ctx, shop, w * 0.42);
    shopWidth = ctx.measureText(shopText).width;
    ctx.fillStyle = COLORS.vest;
    ctx.textAlign = "right";
    ctx.fillText(shopText, x + w - 28, textY);
  }

  const leftMax = Math.max(40, w - 56 - (shop ? shopWidth + 24 : 0));
  const left = trimText(ctx, detail ? `${dateText}  ${detail}` : dateText, leftMax);
  ctx.fillStyle = COLORS.paper;
  ctx.textAlign = "left";
  ctx.fillText(left, x + 28, textY);
}

function paintPhoto(ctx, image, x, y, w, h, label) {
  coverDraw(ctx, image, x, y, w, h);
  paintLabel(ctx, label, x, y, w, h);
}

function prepare(ctx, fitted) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (fitted.scale !== 1) ctx.scale(fitted.scale, fitted.scale);
}

export async function renderComparison(options) {
  const {
    beforeBlob,
    afterBlob,
    layout = "side",
    dateText,
    shopName = "",
    pairLabel = "",
    beforeLabel = "清潔前",
    afterLabel = "清潔後",
    env = browserEnv(),
  } = options;
  if (!beforeBlob || !afterBlob) throw new Error("兩張照片都要有才能合成");

  const before = await env.load(beforeBlob);
  const after = await env.load(afterBlob);
  try {
    const natural = layout === "stack" ? stackSize() : sideSize();
    const fitted = fitCanvas(natural.w, natural.h);
    const canvas = env.canvas(fitted.w, fitted.h);
    const ctx = canvas.getContext("2d");
    prepare(ctx, fitted);
    ctx.fillStyle = COLORS.footer;
    ctx.fillRect(0, 0, natural.w, natural.h);
    if (layout === "stack") {
      paintPhoto(ctx, before, 0, 0, FRAME.cell, FRAME.cell, beforeLabel);
      paintPhoto(ctx, after, 0, FRAME.cell, FRAME.cell, FRAME.cell, afterLabel);
      paintFooter(ctx, {
        x: 0,
        y: FRAME.cell * 2,
        w: FRAME.cell,
        h: FRAME.footer,
        dateText,
        detail: pairLabel,
        shopName,
      });
    } else {
      paintPhoto(ctx, before, 0, 0, FRAME.cell, FRAME.cell, beforeLabel);
      paintPhoto(ctx, after, FRAME.cell, 0, FRAME.cell, FRAME.cell, afterLabel);
      paintFooter(ctx, {
        x: 0,
        y: FRAME.cell,
        w: FRAME.cell * 2,
        h: FRAME.footer,
        dateText,
        detail: pairLabel,
        shopName,
      });
    }
    return await env.toBlob(canvas, "image/jpeg", FRAME.quality);
  } finally {
    env.release(before);
    env.release(after);
  }
}

export async function renderCollage(options) {
  const {
    pairs,
    dateText,
    customerName = "",
    shopName = "",
    beforeLabel = "清潔前",
    afterLabel = "清潔後",
    env = browserEnv(),
  } = options;
  const complete = (pairs || []).filter((pair) => pair.beforeBlob && pair.afterBlob);
  if (!complete.length) throw new Error("還沒有拍完的對照");

  const loaded = [];
  try {
    for (const pair of complete) {
      loaded.push({
        label: pair.label || "",
        before: await env.load(pair.beforeBlob),
        after: await env.load(pair.afterBlob),
      });
    }
    const metrics = collageMetrics(loaded.length);
    const fitted = fitCanvas(metrics.w, metrics.h);
    const canvas = env.canvas(fitted.w, fitted.h);
    const ctx = canvas.getContext("2d");
    prepare(ctx, fitted);
    ctx.fillStyle = COLORS.glass;
    ctx.fillRect(0, 0, metrics.w, metrics.h);
    ctx.fillStyle = COLORS.footer;
    ctx.fillRect(0, 0, metrics.w, metrics.header - FRAME.stripe);
    ctx.fillStyle = COLORS.vest;
    ctx.fillRect(0, metrics.header - FRAME.stripe, metrics.w, FRAME.stripe);

    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `700 44px ${FONT}`;
    ctx.fillText(trimText(ctx, customerName.trim() || "清潔對照", metrics.w - 56), 28, 52);
    ctx.font = `700 30px ${FONT}`;
    ctx.fillStyle = COLORS.vest;
    ctx.fillText(trimText(ctx, dateText, metrics.w - 56), 28, 104);

    loaded.forEach((pair, index) => {
      const top = metrics.header + index * metrics.row;
      ctx.fillStyle = COLORS.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = `700 34px ${FONT}`;
      ctx.fillText(trimText(ctx, pair.label || "未命名位置", metrics.w - 56), 28, top + metrics.label / 2);
      const photoY = top + metrics.label;
      paintPhoto(ctx, pair.before, 0, photoY, metrics.cell, metrics.cell, beforeLabel);
      paintPhoto(ctx, pair.after, metrics.cell, photoY, metrics.cell, metrics.cell, afterLabel);
    });

    paintFooter(ctx, {
      x: 0,
      y: metrics.h - metrics.footer,
      w: metrics.w,
      h: metrics.footer,
      dateText,
      detail: `${loaded.length} 組`,
      shopName,
    });
    return await env.toBlob(canvas, "image/jpeg", FRAME.quality);
  } finally {
    for (const pair of loaded) {
      env.release(pair.before);
      env.release(pair.after);
    }
  }
}
