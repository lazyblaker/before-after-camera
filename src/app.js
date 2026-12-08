import { captureFile, captureFrame, startRearCamera, stopStream } from "./camera.js";
import { renderComparison } from "./composite.js";
import { createPair, deletePair, getPair, getSetting, listPairs, setSetting, updatePair } from "./db.js";
import { comparisonFileName, formatWhen } from "./format.js";
import { esc } from "./html.js";
import { parseRoute } from "./router.js";
import { shareOrDownload } from "./share.js";
import { tiltDelta, tiltMatched, tiltNeedsPermission, tiltSupported } from "./tilt.js";

let renderGen = 0;
let stream = null;
let pendingShot = null;
let shotMode = "live";
let ghostOpacity = 35;
let alignMode = "overlay";
let savedTilt = null;
let latestTilt = null;
let tiltThisSession = false;
let tiltListening = false;
let tiltPermitted = false;
let pendingConfirm = null;
let acceptBusy = false;
let route = { name: "home", which: "before", pairId: null };
let toastTimer = 0;
let saveChain = Promise.resolve();
const urls = new Set();

function enqueueSave(task) {
  saveChain = saveChain.then(task).catch((error) => {
    console.error(error);
  });
}

const BROKEN_PHOTO = "這張沒存好，請重拍";

function blobUrl(blob) {
  if (!blob) return "";
  const url = URL.createObjectURL(blob);
  urls.add(url);
  return url;
}

function stillHtml(blob, broken, { alt = "", className = "", brokenText = BROKEN_PHOTO } = {}) {
  if (blob) {
    const classes = className ? ` class="${className}"` : "";
    return `<img${classes} alt="${esc(alt)}" src="${blobUrl(blob)}" data-photo>`;
  }
  const classes = ["missing", className].filter(Boolean).join(" ");
  return `<span class="${classes}">${esc(broken ? brokenText : alt)}</span>`;
}

function watchPhotos() {
  for (const img of document.querySelectorAll("img[data-photo]")) {
    const fail = () => {
      if (!img.isConnected) return;
      const note = document.createElement("span");
      note.className = "missing";
      note.textContent = BROKEN_PHOTO;
      img.replaceWith(note);
    };
    img.addEventListener("error", fail);
    if (img.complete && img.naturalWidth === 0) fail();
  }
}

function revokeUrls() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}

function stopCamera() {
  stopStream(stream);
  stream = null;
}

function stopTilt() {
  if (!tiltListening) return;
  tiltListening = false;
  window.removeEventListener("deviceorientation", onTilt);
}

function startTilt() {
  if (tiltListening || !tiltSupported()) return;
  tiltListening = true;
  window.addEventListener("deviceorientation", onTilt);
}

function onTilt(event) {
  if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
  latestTilt = { beta: event.beta, gamma: event.gamma };
  tiltThisSession = true;
  updateLevel();
}

function updateLevel() {
  const level = document.querySelector("[data-level]");
  if (!level) return;
  if (route.which !== "after" || !savedTilt || !latestTilt) {
    level.hidden = true;
    return;
  }
  const beta = tiltDelta(latestTilt.beta, savedTilt.beta);
  const gamma = tiltDelta(latestTilt.gamma, savedTilt.gamma);
  const matched = tiltMatched(savedTilt, latestTilt);
  level.hidden = false;
  level.classList.toggle("matched", matched);
  const readout = level.querySelector(".level-readout");
  if (readout) {
    readout.textContent = matched ? "水平對上了" : `左右 ${Math.round(gamma)}°  前後 ${Math.round(beta)}°`;
  }
  const bubble = level.querySelector(".level-bubble");
  if (bubble) {
    const shift = Math.max(-28, Math.min(28, gamma * 2));
    bubble.style.transform = `translateX(${shift}px)`;
  }
}

function setupTilt() {
  const permit = document.querySelector("[data-action=tilt-permit]");
  const level = document.querySelector("[data-level]");
  if (level) level.hidden = true;
  if (!tiltSupported()) {
    if (permit) permit.hidden = true;
    return;
  }
  if (tiltNeedsPermission() && !tiltPermitted) {
    const useful = route.which === "before" || Boolean(savedTilt);
    if (permit) permit.hidden = !useful;
    return;
  }
  if (permit) permit.hidden = true;
  startTilt();
}

async function grantTilt() {
  const permit = document.querySelector("[data-action=tilt-permit]");
  try {
    const result = await DeviceOrientationEvent.requestPermission();
    if (result !== "granted") {
      if (permit) permit.hidden = true;
      return;
    }
    tiltPermitted = true;
    if (permit) permit.hidden = true;
    startTilt();
  } catch {
    if (permit) permit.hidden = true;
  }
}

function toast(message) {
  const el = document.querySelector("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function go(hash) {
  if (location.hash === hash) return render();
  location.hash = hash;
  return Promise.resolve();
}

function sameShot(next) {
  return route.name === next.name && route.pairId === next.pairId && route.which === next.which;
}

function topbar({ back = "", title, trailing = "" }) {
  return `<header class="top">
    ${back ? `<a class="back" href="${esc(back)}">返回</a>` : '<span class="back-spacer"></span>'}
    <h1>${esc(title)}</h1>
    ${trailing || '<span class="back-spacer"></span>'}
  </header>`;
}

function dialogHtml() {
  if (!pendingConfirm) return "";
  return `<div class="dialog-back" data-action="dialog-cancel">
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-action="stop">
      <h2 id="dialog-title">${esc(pendingConfirm.title)}</h2>
      <p id="dialog-body">${esc(pendingConfirm.body)}</p>
      <button type="button" class="btn btn-danger" data-action="dialog-confirm">${esc(pendingConfirm.confirm)}</button>
      <button type="button" class="btn btn-quiet" data-action="dialog-cancel">取消</button>
    </div>
  </div>`;
}

function dock(inner, extra = "") {
  return `<div class="dock ${extra}">${inner}</div>`;
}

function listHtml(pairs) {
  const rows = pairs.length
    ? `<ul class="rows">${pairs
        .map((pair) => {
          const pending = (pair.before || pair.beforeBroken) && !pair.after;
          const href = pending ? `#/camera/${pair.id}/after` : `#/pair/${pair.id}`;
          const status = pending ? "缺後" : "可以分享";
          const before = thumbHtml(pair.before, pair.beforeBroken, "ph ph-before");
          const after = thumbHtml(pair.after, pair.afterBroken, "ph ph-after");
          return `<li><a class="row pair-row" href="${href}">
            <span class="split-thumb">${before}${after}</span>
            <span class="row-text">
              <span class="row-title">${status}</span>
              <span class="row-meta">${esc(formatWhen(pair.createdAt))}</span>
            </span>
          </a></li>`;
        })
        .join("")}</ul>`
    : `<div class="empty"><p>還沒有對照。先拍一張前。</p></div>`;
  return `${topbar({ back: "#/", title: "全部對照" })}
    <main class="screen">${rows}</main>
    ${dock('<a class="btn btn-primary" href="#/">拍前</a>')}
    ${dialogHtml()}`;
}

function thumbHtml(blob, broken, placeholder) {
  if (blob || broken) return stillHtml(blob, broken, { brokenText: "沒存好" });
  return `<span class="${placeholder}"></span>`;
}

function shotFigure(which, caption, blob, broken, pairId) {
  const verb = blob || broken ? "重拍" : "拍";
  const media = stillHtml(blob, broken, { alt: caption });
  return `<figure class="shot">
    ${media}
    <figcaption>${esc(caption)}</figcaption>
    <a class="btn btn-quiet" href="#/camera/${pairId}/${which}">${verb}${esc(caption)}</a>
  </figure>`;
}

function pairHtml(pair) {
  const ready = Boolean(pair.before && pair.after);
  const wipe = ready
    ? `<div class="wipe" style="--cut: 50%">
        ${stillHtml(pair.before, false, { alt: "前", className: "wipe-before" })}
        ${stillHtml(pair.after, false, { alt: "後", className: "wipe-after" })}
        <div class="wipe-line" aria-hidden="true"></div>
      </div>
      <label class="field range-field">拖曳看前後
        <input type="range" min="0" max="100" value="50" data-wipe>
      </label>`
    : "";
  return `${topbar({ back: "#/list", title: "對照" })}
    <main class="screen">
      <p class="note">${esc(formatWhen(pair.createdAt))}</p>
      ${wipe}
      <div class="shot-grid">
        ${shotFigure("before", "前", pair.before, pair.beforeBroken, pair.id)}
        ${shotFigure("after", "後", pair.after, pair.afterBroken, pair.id)}
      </div>
      <div class="segment" role="group" aria-label="分享的排法">
        <button type="button" data-action="layout" data-layout="side" aria-pressed="${pair.layout === "stack" ? "false" : "true"}">左右並排</button>
        <button type="button" data-action="layout" data-layout="stack" aria-pressed="${pair.layout === "stack" ? "true" : "false"}">上下排列</button>
      </div>
      <button type="button" class="btn btn-quiet danger-text" data-action="delete-pair">刪除這組</button>
    </main>
    ${dock(`<button type="button" class="btn btn-primary" data-action="share" ${ready ? "" : "disabled"}>分享</button>`)}
    ${dialogHtml()}`;
}

function choosingNext(pair, which) {
  return which === "before" && !(pair && pair.after);
}

function queueHtml(pairs) {
  const pending = (pairs || []).filter((pair) => (pair.before || pair.beforeBroken) && !pair.after);
  if (!pending.length) return "";
  const items = pending
    .map(
      (pair) =>
        `<a class="queue-item" href="#/camera/${pair.id}/after">${stillHtml(pair.before, pair.beforeBroken, { brokenText: "沒存好" })}<span>缺後</span></a>`,
    )
    .join("");
  return `<nav class="queue" aria-label="還沒拍後">${items}</nav>`;
}

function cameraHtml(pair, which, pairs) {
  const title = which === "after" ? "後" : "前";
  const back =
    route.name === "home" ? '<span class="back-spacer"></span>' : '<a class="back" href="#/">返回</a>';
  const trailing =
    which === "before"
      ? '<a class="back" href="#/list">全部</a>'
      : pair
        ? '<button type="button" class="back" data-action="delete-pair">刪除</button>'
        : '<span class="back-spacer"></span>';
  if (shotMode === "review" && pendingShot) {
    const actions = choosingNext(pair, which)
      ? `<button type="button" class="btn btn-quiet light" data-action="retake">再拍</button>
         <button type="button" class="btn btn-quiet light" data-action="accept" data-next="before">再拍前</button>
         <button type="button" class="btn btn-primary" data-action="accept" data-next="after">接著拍後</button>`
      : `<button type="button" class="btn btn-quiet light" data-action="retake">再拍一張</button>
         <button type="button" class="btn btn-primary" data-action="accept" data-next="pair">用這張</button>`;
    return `<div class="camera">
      <div class="finder">
        <img class="review-still" alt="剛拍的照片" src="${blobUrl(pendingShot)}" data-photo>
        <header class="cam-top">${back}<div class="cam-titles"><h1>${title}</h1></div>${trailing}</header>
      </div>
      ${dock(actions, "dock-dark")}
      ${dialogHtml()}
    </div>`;
  }

  const split = which === "after" && alignMode === "split";
  const ghost =
    which !== "after"
      ? ""
      : pair?.before
        ? `<img class="ghost" alt="" src="${blobUrl(pair.before)}" style="--ghost:${ghostOpacity / 100}" data-photo>`
        : pair?.beforeBroken
          ? `<p class="photo-broken">${BROKEN_PHOTO}</p>`
          : "";
  const align =
    which === "after"
      ? `<div class="align">
          <div class="segment align-modes" role="group" aria-label="對齊方式">
            <button type="button" data-action="align-mode" data-mode="overlay" aria-pressed="${split ? "false" : "true"}">疊圖</button>
            <button type="button" data-action="align-mode" data-mode="split" aria-pressed="${split ? "true" : "false"}">左右</button>
          </div>
          <label class="align-slider" ${split ? "hidden" : ""}>前後對齊
            <input type="range" min="0" max="70" value="${ghostOpacity}" data-opacity>
          </label>
        </div>
        <div class="split-line" aria-hidden="true"></div>`
      : "";
  const queue = which === "before" ? queueHtml(pairs) : "";
  return `<div class="camera">
    <div class="finder${split ? " is-split" : ""}">
      <video autoplay playsinline muted></video>
      ${ghost}
      <p class="cam-status">正在開啟相機…</p>
      <header class="cam-top">${back}<div class="cam-titles"><h1>${title}</h1></div>${trailing}</header>
      <button type="button" class="level-permit" data-action="tilt-permit" hidden>看水平</button>
      <div class="level" data-level hidden>
        <span class="level-track" aria-hidden="true"><span class="level-bubble"></span></span>
        <span class="level-readout">水平</span>
      </div>
      ${align}
    </div>
    ${queue}
    <div class="shutter-row" data-live-controls>
      <button type="button" class="shutter" data-action="shutter" disabled aria-label="拍照"></button>
    </div>
    <div class="shutter-row" data-file-controls hidden>
      <label class="btn btn-primary file-btn">開啟相機拍照
        <input type="file" accept="image/*" capture="environment">
      </label>
    </div>
    ${dialogHtml()}
  </div>`;
}

function missingHtml(message) {
  return `<main class="screen">
    <p>${esc(message)}</p>
    <a class="btn btn-primary" href="#/">回相機</a>
  </main>`;
}

function applyAlignMode() {
  const finder = document.querySelector(".finder");
  if (!finder) return;
  finder.classList.toggle("is-split", alignMode === "split");
  const slider = document.querySelector(".align-slider");
  if (slider) slider.hidden = alignMode === "split";
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", button.dataset.mode === alignMode ? "true" : "false");
  }
  const ghost = document.querySelector(".ghost");
  if (ghost && alignMode !== "split") ghost.style.setProperty("--ghost", String(ghostOpacity / 100));
}

function showFileFallback() {
  const status = document.querySelector(".cam-status");
  if (status) status.hidden = true;
  const live = document.querySelector("[data-live-controls]");
  const file = document.querySelector("[data-file-controls]");
  if (live) live.hidden = true;
  if (file) file.hidden = false;
}

async function mountCamera(token) {
  latestTilt = null;
  tiltThisSession = false;
  setupTilt();
  const video = document.querySelector("video");
  if (!video) return;
  const result = await startRearCamera(video);
  if (token !== renderGen) {
    stopStream(result.stream);
    return;
  }
  if (!result.ok) {
    showFileFallback();
    return;
  }
  stream = result.stream;
  const enable = () => {
    if (token !== renderGen || video.videoWidth <= 0) return;
    const button = document.querySelector("[data-action=shutter]");
    if (button) button.disabled = false;
    const status = document.querySelector(".cam-status");
    if (status) status.hidden = true;
  };
  video.addEventListener("loadeddata", enable);
  video.addEventListener("playing", enable);
  enable();
}

async function build() {
  if (route.name === "list") return { html: listHtml(await listPairs()) };

  if (route.name === "pair") {
    const pair = await getPair(route.pairId);
    if (!pair) return { html: missingHtml("找不到這組對照") };
    return { html: pairHtml(pair) };
  }

  const pair = route.pairId ? await getPair(route.pairId) : null;
  if (route.name === "camera" && !pair) return { html: missingHtml("找不到這組對照") };
  const which = route.name === "home" ? "before" : route.which;
  if (which === "after" && pair && !pair.before && !pair.beforeBroken) {
    go("#/");
    return { redirected: true, html: "" };
  }
  savedTilt =
    pair?.tilt && Number.isFinite(pair.tilt.beta) && Number.isFinite(pair.tilt.gamma) ? pair.tilt : null;
  if (which === "after") {
    const stored = await getSetting("alignMode", "overlay");
    alignMode = stored === "split" ? "split" : "overlay";
  }
  const pairs = which === "before" ? await listPairs() : [];
  return {
    html: cameraHtml(pair, which, pairs),
    mount: shotMode === "review" ? null : mountCamera,
  };
}

async function render() {
  await saveChain;
  const token = ++renderGen;
  stopCamera();
  stopTilt();
  revokeUrls();
  const next = parseRoute(location.hash);
  if (!sameShot(next)) {
    pendingShot = null;
    shotMode = "live";
  }
  route = next;
  let view;
  try {
    view = await build();
  } catch (error) {
    console.error(error);
    view = {
      html: `<main class="screen"><p>無法把資料存在這支手機。請用一般分頁打開，不要用無痕模式。</p></main>`,
    };
  }
  if (token !== renderGen || view.redirected) return;
  document.querySelector("#app").innerHTML = view.html;
  watchPhotos();
  document.querySelector("[data-action=dialog-cancel]")?.focus();
  if (view.mount) await view.mount(token);
}

function askConfirm(config) {
  pendingConfirm = config;
  return render();
}

async function onShutter() {
  const video = document.querySelector("video");
  try {
    pendingShot = await captureFrame(video);
    shotMode = "review";
    navigator.vibrate?.(12);
    await render();
  } catch (error) {
    toast(error.message || "沒拍到");
  }
}

async function onAccept(next) {
  if (acceptBusy || !pendingShot) return;
  acceptBusy = true;
  const blob = pendingShot;
  const which = route.name === "home" ? "before" : route.which;
  try {
    let pairId = route.pairId;
    if (!pairId) pairId = (await createPair()).id;
    const patch = { [which]: blob };
    if (which === "before") {
      patch.tilt =
        tiltThisSession && latestTilt ? { beta: latestTilt.beta, gamma: latestTilt.gamma } : null;
    }
    pendingShot = null;
    shotMode = "live";
    await updatePair(pairId, patch);
    if (which === "before" && next === "after") go(`#/camera/${pairId}/after`);
    else if (which === "before" && next === "before") go("#/");
    else go(`#/pair/${pairId}`);
  } catch (error) {
    console.error(error);
    toast("沒有存起來");
  } finally {
    acceptBusy = false;
  }
}

async function onFile(file) {
  try {
    pendingShot = await captureFile(file);
    shotMode = "review";
    await render();
  } catch (error) {
    toast(error.message || "請選一張照片");
  }
}

let exportBusy = false;

async function onShare() {
  if (exportBusy) return;
  exportBusy = true;
  const button = document.querySelector("[data-action=share]");
  if (button) button.disabled = true;
  try {
    await saveChain;
    const pair = await getPair(route.pairId);
    if (!pair?.before || !pair.after) {
      toast("兩張都拍了才能分享");
      return;
    }
    const layout =
      document.querySelector("[data-layout][aria-pressed=true]")?.dataset.layout || pair.layout || "side";
    const blob = await renderComparison({
      beforeBlob: pair.before,
      afterBlob: pair.after,
      layout,
      dateText: formatWhen(pair.createdAt),
    });
    const result = await shareOrDownload(blob, comparisonFileName(layout, pair.createdAt));
    if (result === "downloaded") toast("已下載圖片");
  } catch (error) {
    console.error(error);
    toast("沒辦法做出這張圖");
  } finally {
    exportBusy = false;
    if (button?.isConnected) button.disabled = false;
  }
}

async function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const action = el.dataset.action;
  if (action === "stop") return;
  if (action === "shutter") {
    await onShutter();
    return;
  }
  if (action === "accept") {
    await onAccept(el.dataset.next || "pair");
    return;
  }
  if (action === "retake") {
    pendingShot = null;
    shotMode = "live";
    await render();
    return;
  }
  if (action === "share") {
    await onShare();
    return;
  }
  if (action === "tilt-permit") {
    await grantTilt();
    return;
  }
  if (action === "align-mode") {
    alignMode = el.dataset.mode === "split" ? "split" : "overlay";
    applyAlignMode();
    enqueueSave(() => setSetting("alignMode", alignMode));
    return;
  }
  if (action === "layout") {
    for (const button of document.querySelectorAll("[data-layout]")) {
      button.setAttribute("aria-pressed", button === el ? "true" : "false");
    }
    const layout = el.dataset.layout;
    const pairId = route.pairId;
    enqueueSave(() => updatePair(pairId, { layout }));
    return;
  }
  if (action === "delete-pair") {
    const pairId = route.pairId;
    await askConfirm({
      title: "刪除這組對照？",
      body: "這兩張照片會從這支手機移除。",
      confirm: "刪除",
      run: async () => {
        await deletePair(pairId);
        go("#/");
      },
    });
    return;
  }
  if (action === "dialog-cancel") {
    pendingConfirm = null;
    await render();
    return;
  }
  if (action === "dialog-confirm") {
    const run = pendingConfirm?.run;
    pendingConfirm = null;
    if (run) await run();
  }
}

async function onChange(event) {
  const el = event.target;
  if (el.type === "file") {
    await onFile(el.files?.[0]);
    el.value = "";
  }
}

function onInput(event) {
  const el = event.target;
  if (el.dataset.opacity != null) {
    ghostOpacity = Number(el.value);
    const ghost = document.querySelector(".ghost");
    if (ghost && alignMode !== "split") ghost.style.setProperty("--ghost", String(ghostOpacity / 100));
    return;
  }
  if (el.dataset.wipe != null) {
    document.querySelector(".wipe")?.style.setProperty("--cut", `${el.value}%`);
  }
}

function onKeydown(event) {
  if (event.key === "Escape" && pendingConfirm) {
    pendingConfirm = null;
    void render();
  }
}

export function startApp() {
  const app = document.querySelector("#app");
  app.addEventListener("click", (event) => {
    void onClick(event);
  });
  app.addEventListener("change", (event) => {
    void onChange(event);
  });
  app.addEventListener("input", (event) => {
    void onInput(event);
  });
  window.addEventListener("hashchange", () => {
    void render();
  });
  document.addEventListener("keydown", onKeydown);
  if (!location.hash) location.hash = "#/";
  else void render();
}
