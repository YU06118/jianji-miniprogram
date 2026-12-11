import { reportError } from './logger';
import { ensurePrivacyForMedia } from './privacy';

export const MAX_IMAGE_BYTES = 200 * 1024;
export const MAX_IMAGE_COUNT = 3;
export const IMAGE_DIR_NAME = 'jj-images';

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
  maxBytes: number = MAX_IMAGE_BYTES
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
    results.push(await persistImage(compressed));
  }
  return results;
}

function imageDir(): string {
  return `${wx.env.USER_DATA_PATH}/${IMAGE_DIR_NAME}`;
}

type FsManager = ReturnType<typeof wx.getFileSystemManager>;

function extensionOf(path: string): string {
  const matched = /\.([A-Za-z0-9]{1,5})$/.exec(path);
  return matched ? `.${matched[1].toLowerCase()}` : '.jpg';
}

function fileExists(fs: FsManager, path: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    fs.access({
      path,
      success: () => resolve(true),
      fail: () => resolve(false),
    });
  });
}

function ensureDir(fs: FsManager, dir: string): Promise<void> {
  return new Promise<void>((resolve) => {
    fs.mkdir({
      dirPath: dir,
      recursive: true,
      success: () => resolve(),
      fail: () => resolve(),
    });
  });
}

function copyInto(fs: FsManager, srcPath: string, destPath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    fs.copyFile({
      srcPath,
      destPath,
      success: () => resolve(),
      fail: (err: { errMsg?: string }) => reject(new Error(err?.errMsg ?? 'copyFile failed')),
    });
  });
}

async function copyToPersistentPath(fs: FsManager, src: string, dir: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const name = `img-${Date.now().toString(36)}-${Math.floor(Math.random() * 0x10000).toString(36)}`;
    const dest = `${dir}/${name}${extensionOf(src)}`;
    if (await fileExists(fs, dest)) continue;
    await copyInto(fs, src, dest);
    return dest;
  }
  throw new Error('持久文件重名');
}

// 临时路径重启即失效，记账前必须落到 USER_DATA_PATH；失败不能拖垮记账流程。
export async function persistImage(path: string): Promise<string> {
  try {
    const dir = imageDir();
    if (!path || path.startsWith(dir)) return path;
    const fs = wx.getFileSystemManager();
    await ensureDir(fs, dir);
    return await copyToPersistentPath(fs, path, dir);
  } catch (error) {
    reportError('persistImage', error, '凭证图片保存失败');
    return path;
  }
}
