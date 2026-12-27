const MAX_DIMENSION = 1600;
const QUALITY = 0.8;

export interface CompressedImageResult {
  file: File;
  width: number;
  height: number;
  compressed: boolean;
}

function replaceExtension(filename: string, newExt: string): string {
  const idx = filename.lastIndexOf('.');
  const base = idx > 0 ? filename.slice(0, idx) : filename;
  return `${base}.${newExt}`;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode image: ${file.name}`));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension = MAX_DIMENSION,
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const ratio = width > height ? maxDimension / width : maxDimension / height;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/**
 * Resizes images to <= 1600px on the longest edge and encodes as WebP (with JPEG fallback).
 * Non-image files (e.g. PDFs) are returned untouched.
 */
export async function compressImageIfNeeded(file: File): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    return { file, width: 0, height: 0, compressed: false };
  }

  let width = 0;
  let height = 0;
  let source: CanvasImageSource;

  try {
    if ('createImageBitmap' in window) {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      width = bitmap.width;
      height = bitmap.height;
      source = bitmap;
    } else {
      const img = await loadImage(file);
      width = img.naturalWidth;
      height = img.naturalHeight;
      source = img;
    }
  } catch {
    return { file, width: 0, height: 0, compressed: false };
  }

  const target = computeScaledDimensions(width, height, MAX_DIMENSION);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if ('close' in source && typeof source.close === 'function') source.close();
    return { file, width, height, compressed: false };
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.drawImage(source, 0, 0, target.width, target.height);

  if ('close' in source && typeof source.close === 'function') {
    source.close();
  }

  // Prefer WebP; fall back to JPEG if browser lacks WebP encoding
  let blob = await canvasToBlob(canvas, 'image/webp', QUALITY);
  let mimeType = 'image/webp';
  let ext = 'webp';

  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', QUALITY);
    mimeType = 'image/jpeg';
    ext = 'jpg';
  }

  if (!blob) {
    return { file, width: target.width, height: target.height, compressed: false };
  }

  // Only keep compressed output if it actually saves space or we had to resize
  const wasResized = target.width < width || target.height < height;
  if (!wasResized && blob.size >= file.size && file.type !== 'image/png') {
    return { file, width: target.width, height: target.height, compressed: false };
  }

  const compressedFile = new File([blob], replaceExtension(file.name, ext), {
    type: mimeType,
    lastModified: file.lastModified,
  });

  return {
    file: compressedFile,
    width: target.width,
    height: target.height,
    compressed: true,
  };
}

/**
 * Rotates an image file 90 degrees clockwise on a canvas (useful for sideways prescription snaps).
 */
export async function rotateImageFile90(file: File): Promise<CompressedImageResult> {
  const img = await loadImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { file, width: img.naturalWidth, height: img.naturalHeight, compressed: false };
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  const outputType = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const ext = outputType === 'image/webp' ? 'webp' : 'jpg';
  const blob = await canvasToBlob(canvas, outputType, QUALITY);
  if (!blob) {
    return { file, width: img.naturalWidth, height: img.naturalHeight, compressed: false };
  }

  const rotated = new File([blob], replaceExtension(file.name, ext), {
    type: outputType,
    lastModified: Date.now(),
  });
  return { file: rotated, width: canvas.width, height: canvas.height, compressed: true };
}
