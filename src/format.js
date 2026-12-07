export function formatJobDate(timestamp) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function displayCustomer(name) {
  const trimmed = String(name ?? "").trim();
  return trimmed || "未填客戶";
}

export function safeFilePart(value) {
  const cleaned = String(value ?? "")
    .replace(/[\\/:*?"<>|\n\r]+/g, "")
    .trim();
  return cleaned || "未命名";
}

export function comparisonFileName({ customerName, label, layout }) {
  const layoutName = layout === "stack" ? "上下" : "左右";
  return `對照-${layoutName}-${safeFilePart(customerName)}-${safeFilePart(label)}.jpg`;
}

export function collageFileName(customerName) {
  return `對照全部-${safeFilePart(customerName)}.jpg`;
}
