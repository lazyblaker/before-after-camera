export function parseRoute(hash) {
  const parts = String(hash || "")
    .replace(/^#/, "")
    .split("/")
    .filter(Boolean);

  if (parts.length === 0) return { name: "home" };
  if (parts[0] === "new") return { name: "new-job" };
  if (parts[0] === "settings") return { name: "settings" };
  if (parts[0] === "job" && parts[1] && parts[2] === "new-pair") {
    return { name: "new-pair", jobId: parts[1] };
  }
  if (parts[0] === "job" && parts[1] && parts[2] === "pair" && parts[3]) {
    return { name: "pair", jobId: parts[1], pairId: parts[3] };
  }
  if (parts[0] === "job" && parts[1]) return { name: "job", jobId: parts[1] };
  if (parts[0] === "camera" && parts[1]) {
    return {
      name: "camera",
      pairId: parts[1],
      which: parts[2] === "after" ? "after" : "before",
    };
  }
  return { name: "home" };
}
