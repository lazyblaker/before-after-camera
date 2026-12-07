export function formatWhen(timestamp) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function comparisonFileName(layout, timestamp) {
  const layoutName = layout === "stack" ? "上下" : "左右";
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `對照-${layoutName}-${stamp}.jpg`;
}
