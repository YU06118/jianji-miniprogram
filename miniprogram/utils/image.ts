
import { reportError } from './logger';
import { ensurePrivacyForMedia } from './privacy';

export const MAX_IMAGE_BYTES = 200 * 1024;
export const MAX_IMAGE_COUNT = 3;

export interface PickedImage {
  path: string;
  size: number;
}

export function chooseImages(count: number): Promise<PickedImage[]> {
  return new Promise<PickedImage[]>((resolve) => {
    wx.chooseMedia({
      count,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles
          .filter((f) => f.fileType === 'image')
          .map((f) => ({ path: f.tempFilePath, size: f.size }));
        resolve(files);
      },
      fail: (err) => {
        reportError('chooseMedia', err);
        resolve([]);
      },
    });
  });
}

export function getFileSize(path: string): Promise<number> {
  return new Promise<number>((resolve) => {
    try {
      wx.getFileSystemManager().getFileInfo({
        filePath: path,
        success: (res) => resolve(res.size),
        fail: () => resolve(0),
      });
    } catch {
      resolve(0);
    }
  });
}

export async function compressToLimit(
  path: string,
  maxBytes: number = MAX_IMAGE_BYTES,
): Promise<string> {
  let current = path;
  let size = await getFileSize(current);
  if (size > 0 && size <= maxBytes) return current;

  let quality = 80;
  let scale = 1;
  for (let round = 0; round < 5; round += 1) {
    const compressed = await new Promise<string | null>((resolve) => {
      wx.compressImage({
        src: current,
        quality,
        ...(scale < 1 ? { compressedWidth: Math.round(1280 * scale) } : {}),
        success: (res) => resolve(res.tempFilePath),
        fail: (err) => {
          reportError('compressImage', err);
          resolve(null);
        },
      });
    });
    if (compressed === null) return current;
    current = compressed;
    size = await getFileSize(current);
    if (size > 0 && size <= maxBytes) return current;

    if (quality > 30) {
      quality = Math.max(30, quality - 15);
    } else {
      scale = Math.max(0.5, scale - 0.15);
    }
  }
  return current;
}

export async function pickAndCompressImages(remaining: number): Promise<string[]> {
  const granted = await ensurePrivacyForMedia();
  if (!granted) return [];
  const picked = await chooseImages(Math.min(remaining, MAX_IMAGE_COUNT));
  const results: string[] = [];
  for (const item of picked) {
    const compressed = await compressToLimit(item.path);
    results.push(compressed);
  }
  return results;
}
