export async function startRearCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, reason: "unsupported" };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    return { ok: true, stream };
  } catch (error) {
    return { ok: false, reason: error?.name || "error" };
  }
}

export function stopStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

function jpegFromCanvas(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.size > 0) resolve(blob);
        else reject(new Error("無法存下這張照片"));
      },
      "image/jpeg",
      quality,
    );
  });
}

function drawToCanvas(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(source, 0, 0, width, height);
  return canvas;
}

export function captureFrame(video, quality = 0.9) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return Promise.reject(new Error("相機還沒準備好"));
  return jpegFromCanvas(drawToCanvas(video, width, height), quality);
}

export async function captureFile(file, quality = 0.9) {
  if (!file || !String(file.type).startsWith("image/")) throw new Error("請選一張照片");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("這張照片讀不起來");
  }
  try {
    if (!bitmap.width || !bitmap.height) throw new Error("這張照片讀不起來");
    return await jpegFromCanvas(drawToCanvas(bitmap, bitmap.width, bitmap.height), quality);
  } finally {
    bitmap.close?.();
  }
}
