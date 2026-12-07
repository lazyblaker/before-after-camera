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

function todayText() {
  const date = new Date();
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

async function shoot(page) {
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    const video = document.querySelector("video");
    return Boolean(button && !button.disabled && video && video.videoWidth > 0);
  });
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
    const blob = pairs.at(-1)?.[side];
    if (!blob) return "";
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, which);
}

test("jobs keep an automatic date and several labeled pairs", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "前後對照" })).toBeVisible();
  await page.screenshot({ path: "tests/screenshots/home.png", fullPage: true });

  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByRole("button", { name: "建立工作" }).click();
  await expect(page.getByRole("heading", { name: "未填客戶" })).toBeVisible();
  await expect(page.getByText(todayText()).first()).toBeVisible();

  await page.getByLabel("客戶名稱（可留空）").fill("王先生");
  await page.getByLabel("地址（可留空）").fill("台中市西屯區");
  await expect(page.getByRole("heading", { name: "王先生" })).toBeVisible();

  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "落地窗", exact: true }).click();
  await expect(page.getByLabel("位置")).toHaveValue("落地窗");
  await page.getByLabel("位置").fill("客廳落地窗");
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();

  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "冷氣濾網", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();

  await expect(page.getByRole("link", { name: /客廳落地窗/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /冷氣濾網/ })).toBeVisible();
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await expect(page.getByRole("link", { name: /王先生/ })).toContainText("2 組");
  await expect(page.getByRole("link", { name: /王先生/ })).toContainText(todayText());
  await page.screenshot({ path: "tests/screenshots/jobs.png", fullPage: true });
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
  await camera.getByRole("link", { name: "新增工作", exact: true }).click();
  await camera.getByLabel("客戶名稱（可留空）").fill("相機測試");
  await camera.getByRole("button", { name: "建立工作" }).click();
  await camera.getByRole("link", { name: "新增一組", exact: true }).click();
  await camera.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await camera.waitForFunction(() => {
    const video = document.querySelector("video");
    return Boolean(video && video.videoWidth > 0);
  });
  const constraints = await camera.evaluate(() => window.__cameraConstraints);
  expect(constraints.audio).toBe(false);
  expect(constraints.video.facingMode).toEqual({ ideal: "environment" });
  await camera.screenshot({ path: "tests/screenshots/camera-before.png" });
  await shoot(camera);
  await expect(camera.getByRole("heading", { name: "清潔後" })).toBeVisible();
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
  await fallback.getByRole("link", { name: "新增工作", exact: true }).click();
  await fallback.getByRole("button", { name: "建立工作" }).click();
  await fallback.getByRole("link", { name: "新增一組", exact: true }).click();
  await fallback.getByRole("button", { name: "拍清潔前", exact: true }).click();
  const input = fallback.locator("input[type=file]");
  await expect(fallback.getByText("開啟相機拍照")).toBeVisible();
  await expect(input).toHaveAttribute("capture", "environment");
  await expect(input).toHaveAttribute("accept", "image/*");
  const fixture = await writeFixture("red", 220, 20, 20);
  await input.setInputFiles(fixture);
  await fallback.getByRole("button", { name: "用這張", exact: true }).click();
  await expect(fallback.getByRole("heading", { name: "清潔後" })).toBeVisible();
  await fallback.getByRole("link", { name: "返回", exact: true }).click();
  await expect(fallback.locator(".shot img")).toHaveCount(1);
  await blocked.context.close();
});

test("after shot shows an adjustable before overlay and exports a jpeg", async ({ page }) => {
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
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByLabel("店名浮水印").fill("清水玻璃");
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("before-after");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise((resolve, reject) => {
      const request = db.transaction("settings").objectStore("settings").get("shopName");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return row?.value === "清水玻璃";
  });
  await page.reload();
  await expect(page.getByLabel("店名浮水印")).toHaveValue("清水玻璃");
  await page.screenshot({ path: "tests/screenshots/settings.png", fullPage: true });
  await page.getByRole("link", { name: "返回", exact: true }).click();

  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByLabel("客戶名稱（可留空）").fill("林小姐");
  await page.getByRole("button", { name: "建立工作" }).click();
  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "紗窗", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await shoot(page);

  const ghost = page.locator(".ghost");
  await expect(ghost).toBeVisible();
  await expect(page.getByRole("button", { name: "疊圖", exact: true })).toHaveAttribute("aria-pressed", "true");
  const initial = await ghost.evaluate((el) => getComputedStyle(el).opacity);
  expect(Number(initial)).toBeGreaterThan(0.2);
  expect(Number(initial)).toBeLessThan(0.7);

  await page.getByRole("button", { name: "左右", exact: true }).click();
  await expect(page.locator(".finder")).toHaveClass(/is-split/);
  await expect.poll(async () => ghost.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  const clips = await page.evaluate(() => ({
    ghost: getComputedStyle(document.querySelector(".ghost")).clipPath,
    video: getComputedStyle(document.querySelector("video")).clipPath,
  }));
  expect(clips.ghost).toContain("50%");
  expect(clips.video).toContain("50%");
  expect(clips.ghost).not.toBe(clips.video);
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await page.getByRole("link", { name: "拍清潔後", exact: true }).click();
  await expect(page.getByRole("button", { name: "左右", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".finder")).toHaveClass(/is-split/);

  await page.getByRole("button", { name: "疊圖", exact: true }).click();
  await expect(page.locator(".finder")).not.toHaveClass(/is-split/);
  await page.getByLabel("前後對齊").fill("10");
  await expect.poll(async () => ghost.evaluate((el) => getComputedStyle(el).opacity)).toBe("0.1");
  await page.screenshot({ path: "tests/screenshots/camera-after.png" });
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await expect(page.getByRole("button", { name: "分享給客戶" })).toBeDisabled();

  await page.getByRole("link", { name: "拍清潔後", exact: true }).click();
  await expect(page.locator(".ghost")).toBeVisible();
  await shoot(page);
  await expect(page.getByRole("button", { name: "分享給客戶" })).toBeEnabled();
  await page.screenshot({ path: "tests/screenshots/pair.png", fullPage: true });

  await page.locator("[data-wipe]").fill("25");
  await expect(page.locator(".wipe")).toHaveAttribute("style", /--cut:\s*25%/);

  await page.getByRole("link", { name: "重拍清潔前", exact: true }).click();
  await shoot(page);
  expect(await photoDigest(page, "before")).not.toBe("");
  await expect(page.getByRole("button", { name: "分享給客戶" })).toBeEnabled();

  await page.getByRole("button", { name: "上下排列", exact: true }).click();
  await expect(page.getByRole("button", { name: "上下排列", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "分享給客戶" }).click();
  await page.waitForFunction(() => window.__shared.length === 1);
  const shared = await page.evaluate(() => window.__shared[0]);
  expect(shared.title).toBe("清潔前後對照");
  expect(shared.types).toEqual(["image/jpeg"]);
  expect(shared.names[0]).toMatch(/^對照-上下-林小姐-紗窗\.jpg$/);
});

test("download is the fallback when the phone cannot share a file", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.share = async () => {
      window.__shareCalled = true;
    };
    navigator.canShare = () => false;
  });
  await page.goto("./");
  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByLabel("客戶名稱（可留空）").fill("下載測試");
  await page.getByRole("button", { name: "建立工作" }).click();
  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "洗衣機", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await shoot(page);
  await shoot(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "分享給客戶" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.jpg$/);
  const path = await download.path();
  const bytes = readFileSync(path);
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
  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByRole("button", { name: "建立工作" }).click();
  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "浴室玻璃", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await shoot(page);
  await shoot(page);
  let downloaded = false;
  page.on("download", () => {
    downloaded = true;
  });
  await page.getByRole("button", { name: "分享給客戶" }).click();
  await expect(page.getByRole("button", { name: "分享給客戶" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "分享給客戶" })).toBeEnabled();
  expect(downloaded).toBe(false);
  await expect(page.locator("#toast")).not.toHaveText("已下載圖片");
});

test("delete asks before removing a pair or a job", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByLabel("客戶名稱（可留空）").fill("要刪的");
  await page.getByRole("button", { name: "建立工作" }).click();
  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "抽油煙機", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();

  await page.getByRole("button", { name: "刪除這組", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("從這支手機移除");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "抽油煙機" })).toBeVisible();

  await page.getByRole("button", { name: "刪除這組", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "刪除", exact: true }).click();
  await expect(page.getByRole("heading", { name: "要刪的" })).toBeVisible();
  await expect(page.getByRole("link", { name: /抽油煙機/ })).toHaveCount(0);

  await page.getByRole("button", { name: "刪除這份工作", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("heading", { name: "要刪的" })).toBeVisible();
  await page.getByRole("button", { name: "刪除這份工作", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "刪除", exact: true }).click();
  await expect(page.getByRole("heading", { name: "前後對照" })).toBeVisible();
  await expect(page.getByRole("link", { name: /要刪的/ })).toHaveCount(0);
});

test("a finished job can be shared as one collage", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByLabel("客戶名稱（可留空）").fill("整份");
  await page.getByRole("button", { name: "建立工作" }).click();
  await expect(page.getByRole("button", { name: "分享全部對照" })).toBeDisabled();

  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "落地窗", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await shoot(page);
  await shoot(page);
  await page.getByRole("link", { name: "返回", exact: true }).click();

  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "冷氣濾網", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await shoot(page);
  await page.getByRole("link", { name: "返回", exact: true }).click();
  await page.getByRole("link", { name: "返回", exact: true }).click();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "分享全部對照" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("對照全部-整份.jpg");
  const bytes = readFileSync(await download.path());
  expect(bytes[0]).toBe(0xff);
  expect(bytes[1]).toBe(0xd8);
  await expect(page.locator("#toast")).toContainText("略過 1 組");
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
  expect(manifest.name).toBe("清潔前後對照");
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
  await expect(page.getByRole("heading", { name: "前後對照" })).toBeVisible();
  await expect(page.getByRole("link", { name: "新增工作", exact: true })).toBeVisible();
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

async function openBeforeCamera(page, customer) {
  await page.goto("./");
  await page.getByRole("link", { name: "新增工作", exact: true }).click();
  await page.getByLabel("客戶名稱（可留空）").fill(customer);
  await page.getByRole("button", { name: "建立工作" }).click();
  await page.getByRole("link", { name: "新增一組", exact: true }).click();
  await page.getByRole("button", { name: "落地窗", exact: true }).click();
  await page.getByRole("button", { name: "拍清潔前", exact: true }).click();
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    return Boolean(button && !button.disabled);
  });
}

test("the level turns green within about five degrees and does not block the shutter", async ({ page }) => {
  await page.addInitScript(() => {
    const sensor = window.DeviceOrientationEvent;
    if (!sensor || typeof sensor.requestPermission !== "function") return;
    Object.defineProperty(sensor, "requestPermission", { value: undefined, configurable: true });
  });
  await openBeforeCamera(page, "水平測試");
  await expect(page.locator("[data-action=tilt-permit]")).toBeHidden();
  await expect(page.locator("[data-level]")).toBeHidden();
  await dispatchTilt(page, 10, 2);
  await page.getByRole("button", { name: "拍照", exact: true }).click();
  await page.getByRole("button", { name: "用這張", exact: true }).click();
  await expect(page.getByRole("heading", { name: "清潔後" })).toBeVisible();
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action="shutter"]');
    return Boolean(button && !button.disabled);
  });
  await expect(page.locator("[data-level]")).toBeHidden();
  await dispatchTilt(page, 14, -2);
  await expect(page.locator("[data-level]")).toHaveClass(/matched/);
  await expect(page.locator(".level-readout")).toHaveText("水平對上了");
  await dispatchTilt(page, 30, 2);
  await expect(page.locator("[data-level]")).toBeVisible();
  await expect(page.locator("[data-level]")).not.toHaveClass(/matched/);
  await expect(page.getByRole("button", { name: "拍照", exact: true })).toBeEnabled();
});

test("iOS asks before reading tilt, and a denial hides the guide", async ({ browser, baseURL }) => {
  const granted = await phoneContext(browser, baseURL, () => {
    DeviceOrientationEvent.requestPermission = () => {
      window.__tiltAsked = (window.__tiltAsked || 0) + 1;
      return Promise.resolve("granted");
    };
  });
  await openBeforeCamera(granted.page, "手機許可");
  await granted.page.getByRole("button", { name: "看水平", exact: true }).click();
  expect(await granted.page.evaluate(() => window.__tiltAsked)).toBe(1);
  await expect(granted.page.getByRole("button", { name: "看水平", exact: true })).toBeHidden();
  await dispatchTilt(granted.page, 1, 1);
  await granted.page.getByRole("button", { name: "拍照", exact: true }).click();
  await granted.page.getByRole("button", { name: "用這張", exact: true }).click();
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
  await openBeforeCamera(denied.page, "沒有感應");
  await denied.page.getByRole("button", { name: "看水平", exact: true }).click();
  await expect(denied.page.getByRole("button", { name: "看水平", exact: true })).toBeHidden();
  await expect(denied.page.locator("[data-level]")).toBeHidden();
  await expect(denied.page.getByRole("button", { name: "拍照", exact: true })).toBeEnabled();
  await denied.context.close();
});
