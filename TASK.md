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
