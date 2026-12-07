# Task: Before/After comparison photo app (mobile)

## Who / why
Owner: Blaker, Taichung, Taiwan. He does window-glass and air-conditioner / washing-machine cleaning.
He needs to shoot a "before" photo of a spot, clean it, then shoot an "after" photo from the same angle,
and send customers a clean side-by-side comparison image (LINE etc.). He uses an Android phone.

## Product decisions (already made)
- Build it as a PWA (installable from the phone browser, works offline). No native toolchain.
- Static site only: no server, no accounts, no analytics. Photos never leave the phone
  except when the user exports/shares. Store data on-device (IndexedDB).
- Deploy with GitHub Pages from this repo (GitHub account: lazyblaker, repo: before-after-camera).
- All UI text in Traditional Chinese (Taiwan). Big buttons, usable one-handed with wet/gloved hands.

## Must have
1. Jobs: create a job (customer name/address optional, date auto). Each job holds multiple before/after pairs (e.g. "客廳落地窗", "冷氣濾網").
2. Before shot: open rear camera (getUserMedia, fall back to file input with capture), take photo.
3. After shot: camera view shows the before photo as a semi-transparent overlay (adjustable opacity slider) so the angle can be matched. Take photo.
4. Composite export: side-by-side (landscape) or top/bottom (portrait) image with labels 「清潔前」「清潔後」, date, optional shop name/watermark text set in settings. Export as JPEG; share via Web Share API (so it can go to LINE), with download fallback.
5. Retake either photo; delete pairs/jobs (with confirmation).
6. Works offline after first load (service worker), manifest + icons so it can be added to the home screen.

## Nice to have (only after must-haves pass)
- Slider/wipe preview between before and after.
- Export all pairs of a job as one collage.

## Engineering
- Keep it simple: plain HTML/CSS/JS or Vite + vanilla/TS. Whatever you choose, the deployed output must be static.
- Put a GitHub Actions workflow that builds and deploys to GitHub Pages on push to main.
- Track progress in progress.json: one entry per must-have item with "passes": false; only set true after you verified it (tests or a headless browser check). Do not delete or merge entries.
- Commit in small steps with clear messages; push to origin main.
- README.md in Traditional Chinese: what it is, how to open it on the phone, how to add to home screen.
- Do not read or print any token/credential files. Do not use sudo.

## Done when
All must-haves in progress.json are true, the Pages workflow is pushed, and README explains the phone URL
(https://lazyblaker.github.io/before-after-camera/). Finish with a short summary of what works,
what you could not verify (e.g. real camera on a phone), and anything Blaker must do by hand
(e.g. enabling Pages in repo settings).

## Amendment (added by Blaker while you were working) — must have
7. Second alignment mode for the after shot, because the semi-transparent overlay is sometimes hard to see:
   a left/right split view — the before photo on one half and the live camera on the other half, at the same scale,
   so he can match the angle by comparing edges. Let him switch between "疊圖" (overlay) and "左右" (split) modes
   with one tap, and remember the last mode used. Add it to progress.json like the other must-haves.
8. (Nice to have, after must-haves) Tilt level helper: when the before photo is taken, save the phone's tilt
   (DeviceOrientation beta/gamma; ignore compass heading, it is unreliable indoors near metal AC units).
   During the after shot, show a simple level indicator comparing current tilt to the saved tilt.
   Keep it forgiving: anything within about ±5° counts as matched (turn green); it is only a rough guide,
   never block the shutter. Handle iOS permission prompt and devices without sensors gracefully (just hide it).

## Amendment 2 (2026-12-07, from Blaker) — simplify; overrides earlier items where they conflict
This is a general before/after photo app, not only for cleaning jobs.
9. Remove jobs entirely: no customer, address, date-entry or scene/job fields, no job list. Remove the optional shop name.
10. Opening the app goes straight to the live camera, ready to take a "before" photo with one tap. No forms, no setup screens.
11. Flexible flow: after a before shot the user can take its after shot immediately, OR keep shooting more before photos (e.g. 10 in a row) and do the after shots later. Keep a simple strip/list of pairs showing which still need an after; tapping one opens the after-shot screen for it. Pairs persist offline (IndexedDB).
12. Labels everywhere (UI and exported image) are 「前」 and 「後」, never 「清潔前」「清潔後」.
13. Left/right split mode: the before photo must be shown COMPLETE and uncropped (object-fit: contain, letterboxed) so the whole before frame can be compared; the live camera fills the other half. Overlay mode stays available.
Keep: retake/delete, export/share, offline PWA, the tilt guide (±5°, never blocks shutter). Update progress.json (remove/rename job-related items, add these), tests, and README (zh-TW) to match.

## Working principles (apply to every round)
- Subtract before you add: for Amendment 2, first delete the job/customer/scene/shop-name code, UI, storage fields, tests and docs that are no longer needed (dead code, unused state, obsolete progress.json items), confirm tests still pass, and only then build the new flow. Prefer the smallest diff that meets the spec; no new abstractions or layers unless removing code made them necessary.
- Prove it works on the real artifact before declaring done: run the full unit and Playwright suites, then load the built site (and the deployed Pages URL after push) in a headless browser and walk the actual user flows — open app straight to camera, take several befores, take an after later, split mode shows the whole before photo uncropped, export labeled 前/後 — and capture screenshots as evidence. Report anything that could not be verified (real camera, real sensors, LINE share) explicitly instead of assuming it works.
