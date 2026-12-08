import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { expect, test } from "@playwright/test";

async function writeFixture(name, r, g, b) {
  const canvas = createCanvas(80, 80);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = `rgb(${r} ${g} ${b})`;
  ctx.fillRect(0, 0, 80, 80);
  const path = join(tmpdir(), `${name}.jpg`);
  await writeFile(path, canvas.toBuffer("image/jpeg"));
  return path;
}

async function phoneContext(browser, baseURL, initScript) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    permissions: ["camera"],
  });
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  return { context, page };
}

async function waitShutter(page) {
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    const video = document.querySelector("video");
    return Boolean(button && !button.disabled && video && video.videoWidth > 0);
  });
}

async function shootBefore(page, next) {
  await waitShutter(page);
  await page.getByRole("button", { name: "拍照", exact: true }).click();
  const label = next === "after" ? "接著拍後" : "再拍前";
  await page.getByRole("button", { name: label, exact: true }).click();
}

async function shootAfter(page) {
  await waitShutter(page);
  await page.getByRole("button", { name: "拍照", exact: true }).click();
  await page.getByRole("button", { name: "用這張", exact: true }).click();
}

async function photoDigest(page, which) {
  return page.evaluate(async (side) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("before-after");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const pairs = await new Promise((resolve, reject) => {
      const request = db.transaction("pairs").objectStore("pairs").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const photo = pairs.at(-1)?.[side];
    const bytes = photo?.bytes || (typeof photo?.arrayBuffer === "function" ? await photo.arrayBuffer() : null);
    if (!bytes) return "";
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, which);
}

test("opening the app is the before camera", async ({ page }) => {
  await page.goto("./");
  await waitShutter(page);
  await expect(page.getByRole("heading", { name: "前", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "拍照", exact: true })).toBeEnabled();
  await expect(page.getByRole("link", { name: "新增工作" })).toHaveCount(0);
  await expect(page.getByLabel("客戶名稱（可留空）")).toHaveCount(0);
  await expect(page.getByLabel("店名浮水印")).toHaveCount(0);
  await expect(page.getByText("清潔前")).toHaveCount(0);
  await expect(page.getByText("清潔後")).toHaveCount(0);
  await page.screenshot({ path: "tests/screenshots/camera-open.png" });
});

test("several before photos wait in a strip, and an after can be taken later", async ({ page }) => {
  await page.goto("./");
  await shootBefore(page, "before");
  await shootBefore(page, "before");
  await shootBefore(page, "before");
  await expect(page.getByRole("link", { name: "缺後" })).toHaveCount(3);
  await waitShutter(page);
  await page.screenshot({ path: "tests/screenshots/queue.png" });

  await page.reload();
  await waitShutter(page);
  await expect(page.getByRole("link", { name: "缺後" })).toHaveCount(3);

  await page.getByRole("link", { name: "缺後" }).first().click();
  await expect(page.getByRole("heading", { name: "後", exact: true })).toBeVisible();
  await shootAfter(page);
  await expect(page.getByRole("heading", { name: "對照", exact: true })).toBeVisible();
  await expect(page.locator(".shot img[alt='前']")).toBeVisible();
  await expect(page.locator(".shot img[alt='後']")).toBeVisible();

  await page.getByRole("link", { name: "返回", exact: true }).click();
  await expect(page.getByRole("link", { name: /缺後/ })).toHaveCount(2);
  await expect(page.getByRole("link", { name: /可以分享/ })).toHaveCount(1);
  await page.screenshot({ path: "tests/screenshots/list.png", fullPage: true });
});

test("before shot uses the camera, and a file input when the camera is blocked", async ({ browser, baseURL }) => {
  const live = await phoneContext(browser, baseURL, () => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) => {
      window.__cameraConstraints = constraints;
      return original(constraints);
    };
  });
  const camera = live.page;
  await camera.goto("./");
  await camera.waitForFunction(() => {
    const video = document.querySelector("video");
    return Boolean(video && video.videoWidth > 0);
  });
  const constraints = await camera.evaluate(() => window.__cameraConstraints);
  expect(constraints.audio).toBe(false);
  expect(constraints.video.facingMode).toEqual({ ideal: "environment" });
  await camera.screenshot({ path: "tests/screenshots/camera-before.png" });
  await shootBefore(camera, "after");
  await expect(camera.getByRole("heading", { name: "後", exact: true })).toBeVisible();
  await live.context.close();

  const blocked = await phoneContext(browser, baseURL, () => {
    const deny = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {} });
    }
    navigator.mediaDevices.getUserMedia = deny;
  });
  const fallback = blocked.page;
  await fallback.goto("./");
  const input = fallback.locator("input[type=file]");
  await expect(fallback.getByText("開啟相機拍照")).toBeVisible();
  await expect(input).toHaveAttribute("capture", "environment");
  await expect(input).toHaveAttribute("accept", "image/*");
  const fixture = await writeFixture("red", 220, 20, 20);
  await input.setInputFiles(fixture);
  await fallback.getByRole("button", { name: "接著拍後", exact: true }).click();
  await expect(fallback.getByRole("heading", { name: "後", exact: true })).toBeVisible();
  await fallback.getByRole("link", { name: "返回", exact: true }).click();
  await expect(fallback.getByRole("link", { name: "缺後" })).toHaveCount(1);
  await blocked.context.close();
});

test("after shot overlays or shows the whole before photo, then exports", async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (data) => Array.isArray(data?.files);
    navigator.share = async (data) => {
      window.__shared.push({
        title: data.title,
        types: [...data.files].map((file) => file.type),
        names: [...data.files].map((file) => file.name),
      });
    };
  });
  await page.goto("./");
  await shootBefore(page, "after");

  const ghost = page.locator(".ghost");
  await expect(ghost).toBeVisible();
  await expect(page.getByRole("button", { name: "疊圖", exact: true })).toHaveAttribute("aria-pressed", "true");
  const initial = await ghost.evaluate((el) => getComputedStyle(el).opacity);
  expect(Number(initial)).toBeGreaterThan(0.2);
  expect(Number(initial)).toBeLessThan(0.7);

  await page.getByRole("button", { name: "左右", exact: true }).click();
  await expect(page.locator(".finder")).toHaveClass(/is-split/);
  const fit = await page.evaluate(() => {
    const ghostEl = document.querySelector(".ghost");
    const video = document.querySelector("video");
    const finder = document.querySelector(".finder");
    const ghostStyle = getComputedStyle(ghostEl);
    const videoStyle = getComputedStyle(video);
    const ghostBox = ghostEl.getBoundingClientRect();
    const videoBox = video.getBoundingClientRect();
    const finderBox = finder.getBoundingClientRect();
    return {
      ghostFit: ghostStyle.objectFit,
      videoFit: videoStyle.objectFit,
      ghostClip: ghostStyle.clipPath,
      videoClip: videoStyle.clipPath,
      ghostWidth: ghostBox.width,
      videoWidth: videoBox.width,
      ghostLeft: ghostBox.left,
      videoLeft: videoBox.left,
      finderWidth: finderBox.width,
    };
  });
  expect(fit.ghostFit).toBe("contain");
  expect(fit.videoFit).toBe("cover");
  expect(fit.ghostClip).toBe("none");
  expect(fit.videoClip).toBe("none");
  expect(fit.ghostWidth / fit.finderWidth).toBeGreaterThan(0.45);
  expect(fit.ghostWidth / fit.finderWidth).toBeLessThan(0.55);
  expect(fit.videoWidth / fit.finderWidth).toBeGreaterThan(0.45);
  expect(fit.videoWidth / fit.finderWidth).toBeLessThan(0.55);
  expect(fit.videoLeft).toBeGreaterThan(fit.ghostLeft);
  await page.screenshot({ path: "tests/screenshots/camera-split.png" });

  await page.getByRole("link", { name: "返回", exact: true }).click();
  await page.getByRole("link", { name: "缺後" }).click();
  await expect(page.getByRole("button", { name: "左右", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".finder")).toHaveClass(/is-split/);

  await page.getByRole("button", { name: "疊圖", exact: true }).click();
  await expect(page.locator(".finder")).not.toHaveClass(/is-split/);
  await page.getByLabel("前後對齊").fill("10");
  await expect.poll(async () => ghost.evaluate((el) => getComputedStyle(el).opacity)).toBe("0.1");
  await page.screenshot({ path: "tests/screenshots/camera-after.png" });
  await shootAfter(page);

  await expect(page.getByRole("button", { name: "分享", exact: true })).toBeEnabled();
  await expect(page.getByText("清潔前")).toHaveCount(0);
  await expect(page.getByText("清潔後")).toHaveCount(0);
  await page.screenshot({ path: "tests/screenshots/pair.png", fullPage: true });

  await page.locator("[data-wipe]").fill("25");
  await expect(page.locator(".wipe")).toHaveAttribute("style", /--cut:\s*25%/);

  await page.getByRole("link", { name: "重拍前", exact: true }).click();
  await waitShutter(page);
  await page.getByRole("button", { name: "拍照", exact: true }).click();
  await page.getByRole("button", { name: "用這張", exact: true }).click();
  expect(await photoDigest(page, "before")).not.toBe("");
  await expect(page.getByRole("button", { name: "分享", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "上下排列", exact: true }).click();
  await expect(page.getByRole("button", { name: "上下排列", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "分享", exact: true }).click();
  await page.waitForFunction(() => window.__shared.length === 1);
  const shared = await page.evaluate(() => window.__shared[0]);
  expect(shared.title).toBe("前後對照");
  expect(shared.types).toEqual(["image/jpeg"]);
  expect(shared.names[0]).toMatch(/^對照-上下-\d{8}-\d{4}\.jpg$/);
});

test("download is the fallback when the phone cannot share a file", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.share = async () => {
      window.__shareCalled = true;
    };
    navigator.canShare = () => false;
  });
  await page.goto("./");
  await shootBefore(page, "after");
  await shootAfter(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "分享", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^對照-左右-\d{8}-\d{4}\.jpg$/);
  const bytes = readFileSync(await download.path());
  expect(bytes[0]).toBe(0xff);
  expect(bytes[1]).toBe(0xd8);
  await expect(page.locator("#toast")).toHaveText("已下載圖片");
  expect(await page.evaluate(() => window.__shareCalled)).not.toBe(true);
});

test("cancelling the share sheet does not also download", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async () => {
      throw new DOMException("abort", "AbortError");
    };
  });
  await page.goto("./");
  await shootBefore(page, "after");
  await shootAfter(page);
  let downloaded = false;
  page.on("download", () => {
    downloaded = true;
  });
  await page.getByRole("button", { name: "分享", exact: true }).click();
  await expect(page.getByRole("button", { name: "分享", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "分享", exact: true })).toBeEnabled();
  expect(downloaded).toBe(false);
  await expect(page.locator("#toast")).not.toHaveText("已下載圖片");
});

test("delete asks before removing a pair", async ({ page }) => {
  await page.goto("./");
  await shootBefore(page, "after");
  await shootAfter(page);
  await page.getByRole("button", { name: "刪除這組", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("從這支手機移除");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "對照", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "刪除這組", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "刪除", exact: true }).click();
  await expect(page.getByRole("heading", { name: "前", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "缺後" })).toHaveCount(0);
  await page.getByRole("link", { name: "全部", exact: true }).click();
  await expect(page.getByText("還沒有對照")).toBeVisible();
});

test("the installed app shell still opens offline", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration?.active?.state === "activated";
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifestResponse = await page.request.get(new URL(manifestHref, page.url()).href);
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest = await manifestResponse.json();
  expect(manifest.name).toBe("前後對照");
  expect(manifest.short_name).toBe("前後對照");
  expect(manifest.display).toBe("standalone");
  expect(manifest.lang).toBe("zh-TW");
  const startUrl = new URL(manifest.start_url, new URL(manifestHref, page.url()).href);
  expect(startUrl.pathname).toBe("/before-after-camera/");
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(new URL(icon.src, page.url()).href);
    expect(iconResponse.ok()).toBeTruthy();
    expect(iconResponse.headers()["content-type"]).toContain("png");
  }

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "前", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "拍照", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "新增工作" })).toHaveCount(0);
  await page.context().setOffline(false);
});

async function dispatchTilt(page, beta, gamma) {
  await page.evaluate(({ beta, gamma }) => {
    const event = new Event("deviceorientation");
    Object.defineProperty(event, "beta", { value: beta });
    Object.defineProperty(event, "gamma", { value: gamma });
    window.dispatchEvent(event);
  }, { beta, gamma });
}

async function openBeforeCamera(page) {
  await page.goto("./");
  await waitShutter(page);
}

test("the level turns green within about five degrees and does not block the shutter", async ({ page }) => {
  await page.addInitScript(() => {
    const sensor = window.DeviceOrientationEvent;
    if (!sensor || typeof sensor.requestPermission !== "function") return;
    Object.defineProperty(sensor, "requestPermission", { value: undefined, configurable: true });
  });
  await openBeforeCamera(page);
  await expect(page.locator("[data-action=tilt-permit]")).toBeHidden();
  await expect(page.locator("[data-level]")).toBeHidden();
  await dispatchTilt(page, 10, 2);
  await page.getByRole("button", { name: "拍照", exact: true }).click();
  await page.getByRole("button", { name: "接著拍後", exact: true }).click();
  await expect(page.getByRole("heading", { name: "後", exact: true })).toBeVisible();
  await waitShutter(page);
  await expect(page.locator("[data-level]")).toBeHidden();
  await dispatchTilt(page, 14, -2);
  await expect(page.locator("[data-level]")).toHaveClass(/matched/);
  await expect(page.locator(".level-readout")).toHaveText("水平對上了");
  await dispatchTilt(page, 30, 2);
  await expect(page.locator("[data-level]")).toBeVisible();
  await expect(page.locator("[data-level]")).not.toHaveClass(/matched/);
  await expect(page.getByRole("button", { name: "拍照", exact: true })).toBeEnabled();
});

async function saveShot(page, buttonName) {
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    const video = document.querySelector("video");
    const fileRow = document.querySelector("[data-file-controls]");
    const cameraReady = Boolean(button && !button.disabled && video && video.videoWidth > 0);
    const fallback = Boolean(fileRow && !fileRow.hidden);
    return cameraReady || fallback;
  });
  const shutter = page.locator('[data-action="shutter"]');
  if (await shutter.isEnabled()) {
    await shutter.click();
  } else {
    const fixture = await writeFixture(`shot-${Date.now()}`, 180, 30, 40);
    await page.locator("input[type=file]").setInputFiles(fixture);
  }
  await page.getByRole("button", { name: buttonName, exact: true }).click();
}

async function loadedWidth(locator) {
  await expect.poll(async () => locator.evaluate((img) => (img.complete ? img.naturalWidth : 0))).toBeGreaterThan(0);
}

test("the before photo still shows after a reload", async ({ page }) => {
  await page.goto("./");
  await saveShot(page, "再拍前");
  await expect(page.getByRole("link", { name: "缺後" })).toBeVisible();
  await page.reload();
  await loadedWidth(page.locator(".queue-item img"));
  await page.getByRole("link", { name: "缺後" }).click();
  await loadedWidth(page.locator(".ghost"));
  await saveShot(page, "用這張");
  await expect(page.getByRole("heading", { name: "對照", exact: true })).toBeVisible();
  await loadedWidth(page.locator(".wipe-before"));
  await loadedWidth(page.locator(".shot img[alt='前']"));
  await loadedWidth(page.locator(".wipe-after"));
  await loadedWidth(page.locator(".shot img[alt='後']"));
});

test("a saved photo that cannot be read shows a message", async ({ page }) => {
  await page.goto("./");
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("before-after");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("pairs", "readwrite");
      tx.objectStore("pairs").put({
        id: "old-before",
        layout: "side",
        before: { bytes: new ArrayBuffer(0), type: "image/jpeg" },
        after: { bytes: new Uint8Array([1, 2, 3, 4]).buffer, type: "image/jpeg" },
        tilt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.goto("./#/pair/old-before");
  await expect(page.locator(".shot").nth(0)).toContainText("這張沒存好，請重拍");
  await expect.poll(async () => page.locator(".shot img").count()).toBe(0);
  await page.goto("./#/camera/old-before/after");
  await expect(page.locator(".photo-broken")).toHaveText("這張沒存好，請重拍");
});

test("iOS asks before reading tilt, and a denial hides the guide", async ({ browser, baseURL }) => {
  const granted = await phoneContext(browser, baseURL, () => {
    DeviceOrientationEvent.requestPermission = () => {
      window.__tiltAsked = (window.__tiltAsked || 0) + 1;
      return Promise.resolve("granted");
    };
  });
  await openBeforeCamera(granted.page);
  await granted.page.getByRole("button", { name: "看水平", exact: true }).click();
  expect(await granted.page.evaluate(() => window.__tiltAsked)).toBe(1);
  await expect(granted.page.getByRole("button", { name: "看水平", exact: true })).toBeHidden();
  await dispatchTilt(granted.page, 1, 1);
  await granted.page.getByRole("button", { name: "拍照", exact: true }).click();
  await granted.page.getByRole("button", { name: "接著拍後", exact: true }).click();
  await granted.page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    return Boolean(button && !button.disabled);
  });
  await expect(granted.page.getByRole("button", { name: "看水平", exact: true })).toBeHidden();
  await dispatchTilt(granted.page, 4, -3);
  await expect(granted.page.locator("[data-level]")).toHaveClass(/matched/);
  await granted.context.close();

  const denied = await phoneContext(browser, baseURL, () => {
    DeviceOrientationEvent.requestPermission = () => Promise.resolve("denied");
  });
  await openBeforeCamera(denied.page);
  await denied.page.getByRole("button", { name: "看水平", exact: true }).click();
  await expect(denied.page.getByRole("button", { name: "看水平", exact: true })).toBeHidden();
  await expect(denied.page.locator("[data-level]")).toBeHidden();
  await expect(denied.page.getByRole("button", { name: "拍照", exact: true })).toBeEnabled();
  await denied.context.close();
});
