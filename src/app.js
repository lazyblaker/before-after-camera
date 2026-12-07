import { captureFrame, startRearCamera, stopStream } from "./camera.js";
import { renderCollage, renderComparison } from "./composite.js";
import {
  createJob,
  createPair,
  deleteJob,
  deletePair,
  getJob,
  getPair,
  getSetting,
  listJobs,
  listPairs,
  setSetting,
  updateJob,
  updatePair,
} from "./db.js";
import { collageFileName, comparisonFileName, displayCustomer, formatJobDate } from "./format.js";
import { esc } from "./html.js";
import { parseRoute } from "./router.js";
import { shareOrDownload } from "./share.js";
import { tiltDelta, tiltMatched, tiltNeedsPermission, tiltSupported } from "./tilt.js";

const CHIPS = ["落地窗", "冷氣濾網", "紗窗", "浴室玻璃", "洗衣機", "抽油煙機"];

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
let route = { name: "home" };
let toastTimer = 0;
let saveChain = Promise.resolve();
const urls = new Set();

function enqueueSave(task) {
  saveChain = saveChain.then(task).catch((error) => {
    console.error(error);
  });
}

function blobUrl(blob) {
  if (!blob) return "";
  const url = URL.createObjectURL(blob);
  urls.add(url);
  return url;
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

function homeHtml(jobs) {
  const list = jobs.length
    ? `<ul class="rows">${jobs
        .map((job) => {
          const address = job.address.trim();
          return `<li><a class="row" href="#/job/${job.id}">
            <span class="row-title">${esc(displayCustomer(job.customerName))}</span>
            ${address ? `<span class="row-sub">${esc(address)}</span>` : ""}
            <span class="row-meta"><span>${esc(formatJobDate(job.createdAt))}</span><span>${job.pairCount} 組</span></span>
          </a></li>`;
        })
        .join("")}</ul>`
    : `<div class="empty">
        <div class="split-mark" aria-hidden="true"><span></span><span></span></div>
        <p>拍清潔前，做完從同一個角度拍清潔後，合成一張圖傳到 LINE。</p>
      </div>`;
  return `${topbar({
    title: "前後對照",
    trailing: '<a class="top-link" href="#/settings">設定</a>',
  })}
    <main class="screen">${list}</main>
    ${dock('<a class="btn btn-primary" href="#/new">新增工作</a>')}
    ${dialogHtml()}`;
}

function newJobHtml() {
  return `${topbar({ back: "#/", title: "新的工作" })}
    <main class="screen">
      <form class="stack" data-form="job">
        <label class="field">客戶名稱（可留空）
          <input name="customerName" autocomplete="name" enterkeyhint="next">
        </label>
        <label class="field">地址（可留空）
          <input name="address" autocomplete="street-address" enterkeyhint="done">
        </label>
        <button class="btn btn-primary" type="submit">建立工作</button>
      </form>
    </main>`;
}

function jobHtml(job, pairs, complete) {
  const rows = pairs.length
    ? `<ul class="rows">${pairs
        .map((pair) => {
          const status = pair.before && pair.after ? "可以分享" : pair.before ? "缺清潔後" : "還沒拍";
          const before = pair.before
            ? `<img alt="" src="${blobUrl(pair.before)}">`
            : '<span class="ph ph-before"></span>';
          const after = pair.after
            ? `<img alt="" src="${blobUrl(pair.after)}">`
            : '<span class="ph ph-after"></span>';
          return `<li><a class="row pair-row" href="#/job/${job.id}/pair/${pair.id}">
            <span class="split-thumb">${before}${after}</span>
            <span class="row-text">
              <span class="row-title">${esc(pair.label)}</span>
              <span class="row-meta">${status}</span>
            </span>
          </a></li>`;
        })
        .join("")}</ul>`
    : `<p class="note">這份工作還沒有對照。先拍清潔前。</p>`;
  return `${topbar({ back: "#/", title: displayCustomer(job.customerName) })}
    <main class="screen tall-dock">
      <p class="note">${esc(formatJobDate(job.createdAt))}</p>
      <label class="field">客戶名稱（可留空）
        <input name="customerName" data-save="job" value="${esc(job.customerName)}" autocomplete="name">
      </label>
      <label class="field">地址（可留空）
        <input name="address" data-save="job" value="${esc(job.address)}" autocomplete="street-address">
      </label>
      ${rows}
      <button type="button" class="btn btn-quiet danger-text" data-action="delete-job">刪除這份工作</button>
    </main>
    ${dock(`<button type="button" class="btn btn-quiet" data-action="collage" ${complete ? "" : "disabled"}>分享全部對照</button>
      <a class="btn btn-primary" href="#/job/${job.id}/new-pair">新增一組</a>`)}
    ${dialogHtml()}`;
}

function newPairHtml(job) {
  const chips = CHIPS.map(
    (chip) => `<button type="button" data-action="chip" data-chip="${esc(chip)}">${esc(chip)}</button>`,
  ).join("");
  return `${topbar({ back: `#/job/${job.id}`, title: "這一組是哪裡？" })}
    <main class="screen">
      <form class="stack" data-form="pair">
        <label class="field">位置
          <input name="label" placeholder="例如：客廳落地窗" enterkeyhint="done">
        </label>
        <div class="chips">${chips}</div>
        <button class="btn btn-primary" type="submit">拍清潔前</button>
      </form>
    </main>`;
}

function shotFigure(which, caption, blob, pairId) {
  const verb = blob ? "重拍" : "拍";
  const media = blob
    ? `<img alt="${esc(caption)}" src="${blobUrl(blob)}">`
    : `<span class="missing">${esc(caption)}</span>`;
  return `<figure class="shot">
    ${media}
    <figcaption>${esc(caption)}</figcaption>
    <a class="btn btn-quiet" href="#/camera/${pairId}/${which}">${verb}${esc(caption)}</a>
  </figure>`;
}

function pairHtml(job, pair) {
  const ready = Boolean(pair.before && pair.after);
  const wipe = ready
    ? `<div class="wipe" style="--cut: 50%">
        <img class="wipe-before" alt="清潔前" src="${blobUrl(pair.before)}">
        <img class="wipe-after" alt="清潔後" src="${blobUrl(pair.after)}">
        <div class="wipe-line" aria-hidden="true"></div>
      </div>
      <label class="field range-field">拖曳看前後
        <input type="range" min="0" max="100" value="50" data-wipe>
      </label>`
    : "";
  return `${topbar({ back: `#/job/${job.id}`, title: pair.label })}
    <main class="screen">
      <label class="field">位置名稱
        <input name="label" data-save="pair" value="${esc(pair.label)}">
      </label>
      ${wipe}
      <div class="shot-grid">
        ${shotFigure("before", "清潔前", pair.before, pair.id)}
        ${shotFigure("after", "清潔後", pair.after, pair.id)}
      </div>
      <div class="segment" role="group" aria-label="分享的排法">
        <button type="button" data-action="layout" data-layout="side" aria-pressed="${pair.layout === "stack" ? "false" : "true"}">左右並排</button>
        <button type="button" data-action="layout" data-layout="stack" aria-pressed="${pair.layout === "stack" ? "true" : "false"}">上下排列</button>
      </div>
      <button type="button" class="btn btn-quiet danger-text" data-action="delete-pair">刪除這組</button>
    </main>
    ${dock(`<button type="button" class="btn btn-primary" data-action="share" ${ready ? "" : "disabled"}>分享給客戶</button>`)}
    ${dialogHtml()}`;
}

function cameraHtml(pair, which) {
  const title = which === "after" ? "清潔後" : "清潔前";
  const back = `#/job/${pair.jobId}/pair/${pair.id}`;
  if (shotMode === "review" && pendingShot) {
    return `<div class="camera">
      <div class="finder">
        <img class="review-still" alt="剛拍的照片" src="${blobUrl(pendingShot)}">
        <header class="cam-top">
          <a class="back" href="${back}">返回</a>
          <div class="cam-titles"><h1>${title}</h1><p>${esc(pair.label)}</p></div>
        </header>
      </div>
      ${dock(
        `<button type="button" class="btn btn-quiet light" data-action="retake">再拍一張</button>
         <button type="button" class="btn btn-primary" data-action="accept">用這張</button>`,
        "dock-dark",
      )}
    </div>`;
  }

  const split = which === "after" && alignMode === "split";
  const ghost =
    which === "after" && pair.before
      ? `<img class="ghost" alt="" src="${blobUrl(pair.before)}" style="--ghost:${ghostOpacity / 100}">`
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
  return `<div class="camera">
    <div class="finder${split ? " is-split" : ""}">
      <video autoplay playsinline muted></video>
      ${ghost}
      <p class="cam-status">正在開啟相機…</p>
      <header class="cam-top">
        <a class="back" href="${back}">返回</a>
        <div class="cam-titles"><h1>${title}</h1><p>${esc(pair.label)}</p></div>
      </header>
      <button type="button" class="level-permit" data-action="tilt-permit" hidden>看水平</button>
      <div class="level" data-level hidden>
        <span class="level-track" aria-hidden="true"><span class="level-bubble"></span></span>
        <span class="level-readout">水平</span>
      </div>
      ${align}
    </div>
    <div class="shutter-row" data-live-controls>
      <button type="button" class="shutter" data-action="shutter" disabled aria-label="拍照"></button>
    </div>
    <div class="shutter-row" data-file-controls hidden>
      <label class="btn btn-primary file-btn">開啟相機拍照
        <input type="file" accept="image/*" capture="environment">
      </label>
    </div>
  </div>`;
}

function missingHtml(message) {
  return `<main class="screen">
    <p>${esc(message)}</p>
    <a class="btn btn-primary" href="#/">回工作列表</a>
  </main>`;
}

function settingsHtml(shopName) {
  return `${topbar({ back: "#/", title: "設定" })}
    <main class="screen">
      <label class="field">店名浮水印
        <input name="shopName" data-save="shop" value="${esc(shopName)}" placeholder="例如：大里清潔" autocomplete="organization">
      </label>
      <p class="note">會印在分享給客戶的圖上。照片只存在這支手機，不會上傳。</p>
      <h2>加到主畫面</h2>
      <p class="note">用 Chrome 打開這個網頁，點選單裡的「加到主畫面」或「安裝應用程式」。加完之後，沒有網路也能拍。</p>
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
  if (route.name === "home") return { html: homeHtml(await listJobs()) };
  if (route.name === "new-job") return { html: newJobHtml() };
  if (route.name === "settings") return { html: settingsHtml(await getSetting("shopName", "")) };

  if (route.name === "job" || route.name === "new-pair") {
    const job = await getJob(route.jobId);
    if (!job) return { html: missingHtml("找不到這份工作") };
    if (route.name === "new-pair") return { html: newPairHtml(job) };
    const pairs = await listPairs(job.id);
    const complete = pairs.some((pair) => pair.before && pair.after);
    return { html: jobHtml(job, pairs, complete) };
  }

  if (route.name === "pair" || route.name === "camera") {
    const pair = await getPair(route.pairId);
    if (!pair) return { html: missingHtml("找不到這組對照") };
    const job = await getJob(pair.jobId);
    if (!job) return { html: missingHtml("找不到這份工作") };
    if (route.name === "pair") return { html: pairHtml(job, pair) };
    savedTilt =
      pair.tilt && Number.isFinite(pair.tilt.beta) && Number.isFinite(pair.tilt.gamma) ? pair.tilt : null;
    if (route.which === "after") {
      const stored = await getSetting("alignMode", "overlay");
      alignMode = stored === "split" ? "split" : "overlay";
    }
    if (route.which === "after" && !pair.before) {
      go(`#/camera/${pair.id}/before`);
      return { redirected: true, html: "" };
    }
    return {
      html: cameraHtml(pair, route.which),
      mount: shotMode === "review" ? null : mountCamera,
    };
  }

  return { html: homeHtml(await listJobs()) };
}

async function render() {
  await saveChain;
  const token = ++renderGen;
  stopCamera();
  stopTilt();
  revokeUrls();
  route = parseRoute(location.hash);
  if (!location.hash.startsWith("#/camera")) {
    pendingShot = null;
    shotMode = "live";
  }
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

async function onAccept() {
  const blob = pendingShot;
  const which = route.which;
  const pairId = route.pairId;
  if (!blob) return;
  const patch = { [which]: blob };
  if (which === "before") {
    patch.tilt =
      tiltThisSession && latestTilt ? { beta: latestTilt.beta, gamma: latestTilt.gamma } : null;
  }
  pendingShot = null;
  shotMode = "live";
  await updatePair(pairId, patch);
  const pair = await getPair(pairId);
  if (which === "before" && pair && !pair.after) go(`#/camera/${pairId}/after`);
  else if (pair) go(`#/job/${pair.jobId}/pair/${pairId}`);
}

function onFile(file) {
  if (!file || !String(file.type).startsWith("image/")) {
    toast("請選一張照片");
    return;
  }
  pendingShot = file;
  shotMode = "review";
  return render();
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
    const job = await getJob(pair.jobId);
    if (!job) {
      toast("找不到這份工作");
      return;
    }
    const layout =
      document.querySelector("[data-layout][aria-pressed=true]")?.dataset.layout || pair.layout || "side";
    const shopName = await getSetting("shopName", "");
    const blob = await renderComparison({
      beforeBlob: pair.before,
      afterBlob: pair.after,
      layout,
      dateText: formatJobDate(job.createdAt),
      shopName,
      pairLabel: pair.label,
    });
    const filename = comparisonFileName({
      customerName: job.customerName,
      label: pair.label,
      layout,
    });
    const result = await shareOrDownload(blob, filename);
    if (result === "downloaded") toast("已下載圖片");
  } catch (error) {
    console.error(error);
    toast("沒辦法做出這張圖");
  } finally {
    exportBusy = false;
    if (button?.isConnected) button.disabled = false;
  }
}

async function onCollage() {
  if (exportBusy) return;
  exportBusy = true;
  const button = document.querySelector("[data-action=collage]");
  if (button) button.disabled = true;
  try {
    await saveChain;
    const job = await getJob(route.jobId);
    if (!job) {
      toast("找不到這份工作");
      return;
    }
    const pairs = await listPairs(route.jobId);
    const complete = pairs.filter((pair) => pair.before && pair.after);
    if (!complete.length) {
      toast("還沒有拍完的對照");
      return;
    }
    const blob = await renderCollage({
      pairs: complete.map((pair) => ({
        label: pair.label,
        beforeBlob: pair.before,
        afterBlob: pair.after,
      })),
      dateText: formatJobDate(job.createdAt),
      customerName: displayCustomer(job.customerName),
      shopName: await getSetting("shopName", ""),
    });
    const result = await shareOrDownload(blob, collageFileName(job.customerName));
    const skipped = pairs.length - complete.length;
    if (result === "downloaded") {
      toast(skipped ? `已下載，略過 ${skipped} 組還沒拍完的` : "已下載全部對照");
    } else if (result === "shared" && skipped) {
      toast(`已分享，略過 ${skipped} 組還沒拍完的`);
    }
  } catch (error) {
    console.error(error);
    toast("沒辦法做出全部對照");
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
    await onAccept();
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
  if (action === "collage") {
    await onCollage();
    return;
  }
  if (action === "chip") {
    const input = document.querySelector("[name=label]");
    if (input) {
      input.value = el.dataset.chip || "";
      input.focus();
    }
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
        const pair = await getPair(pairId);
        await deletePair(pairId);
        go(pair ? `#/job/${pair.jobId}` : "#/");
      },
    });
    return;
  }
  if (action === "delete-job") {
    const jobId = route.jobId;
    await askConfirm({
      title: "刪除這份工作？",
      body: "裡面的照片都會從這支手機移除。",
      confirm: "刪除",
      run: async () => {
        await deleteJob(jobId);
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

async function onSubmit(event) {
  const form = event.target.closest("form");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    const data = new FormData(form);
    if (form.dataset.form === "job") {
      const job = await createJob({
        customerName: String(data.get("customerName") || ""),
        address: String(data.get("address") || ""),
      });
      go(`#/job/${job.id}`);
      return;
    }
    if (form.dataset.form === "pair") {
      const pair = await createPair(route.jobId, String(data.get("label") || ""));
      shotMode = "live";
      pendingShot = null;
      go(`#/camera/${pair.id}/before`);
    }
  } catch (error) {
    console.error(error);
    toast("沒有存起來");
    if (button) button.disabled = false;
  }
}

async function onChange(event) {
  const el = event.target;
  if (el.type === "file") {
    await onFile(el.files?.[0]);
    el.value = "";
  }
}

async function onInput(event) {
  const el = event.target;
  if (el.dataset.opacity != null) {
    ghostOpacity = Number(el.value);
    const ghost = document.querySelector(".ghost");
    if (ghost && alignMode !== "split") ghost.style.setProperty("--ghost", String(ghostOpacity / 100));
    return;
  }
  if (el.dataset.wipe != null) {
    document.querySelector(".wipe")?.style.setProperty("--cut", `${el.value}%`);
    return;
  }
  if (el.dataset.save === "job") {
    if (el.name === "customerName") {
      const heading = document.querySelector(".top h1");
      if (heading) heading.textContent = displayCustomer(el.value);
    }
    const name = el.name;
    const value = el.value;
    const jobId = route.jobId;
    enqueueSave(() => updateJob(jobId, { [name]: value }));
    return;
  }
  if (el.dataset.save === "pair") {
    const heading = document.querySelector(".top h1");
    if (heading) heading.textContent = el.value.trim() || "未命名位置";
    const value = el.value;
    const pairId = route.pairId;
    enqueueSave(() => updatePair(pairId, { label: value }));
    return;
  }
  if (el.dataset.save === "shop") {
    const value = el.value;
    enqueueSave(() => setSetting("shopName", value));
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
  app.addEventListener("submit", (event) => {
    void onSubmit(event);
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
