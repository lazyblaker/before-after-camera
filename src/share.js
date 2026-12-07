export function canShareFile(file) {
  try {
    if (typeof navigator.share !== "function") return false;
    if (typeof navigator.canShare !== "function") return true;
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: "image/jpeg" });
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title: "清潔前後對照" });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "aborted";
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "downloaded";
}
