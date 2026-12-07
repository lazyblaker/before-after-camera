export function parseRoute(hash) {
  const parts = String(hash || "")
    .replace(/^#/, "")
    .split("/")
    .filter(Boolean);

  if (parts.length === 0) return { name: "home", which: "before", pairId: null };
  if (parts[0] === "list") return { name: "list" };
  if (parts[0] === "pair" && parts[1]) return { name: "pair", pairId: parts[1] };
  if (parts[0] === "camera" && parts[1]) {
    return {
      name: "camera",
      pairId: parts[1],
      which: parts[2] === "after" ? "after" : "before",
    };
  }
  return { name: "home", which: "before", pairId: null };
}
