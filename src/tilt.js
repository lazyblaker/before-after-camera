export const TILT_TOLERANCE = 5;

export function tiltDelta(current, saved) {
  if (typeof current !== "number" || typeof saved !== "number") return Number.NaN;
  if (!Number.isFinite(current) || !Number.isFinite(saved)) return Number.NaN;
  let delta = current - saved;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

export function tiltMatched(saved, current, tolerance = TILT_TOLERANCE) {
  if (!saved || !current) return false;
  const beta = tiltDelta(current.beta, saved.beta);
  const gamma = tiltDelta(current.gamma, saved.gamma);
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return false;
  return Math.abs(beta) <= tolerance && Math.abs(gamma) <= tolerance;
}

export function tiltSupported() {
  return typeof DeviceOrientationEvent !== "undefined";
}

export function tiltNeedsPermission() {
  return tiltSupported() && typeof DeviceOrientationEvent.requestPermission === "function";
}
