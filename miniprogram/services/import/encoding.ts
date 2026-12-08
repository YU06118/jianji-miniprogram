/**
 * 字节 → 文本。
 *
 * 小程序逻辑层没有 TextDecoder，也没有 Buffer，所以两种编码都自己实现：
 *   UTF-8：手写解码 + 严格校验（用于判断「这是不是 UTF-8」）；
 *   GBK：查表（码表见 gbk.table.ts，由脚本从 ICU 生成）。
 *
 * 判定顺序固定为 BOM → UTF-8 严格校验 → GBK。
 * 顺序不能换：GBK 几乎能解开任何字节序列，先试 GBK 会把 UTF-8 文件解成乱码。
 */

import { GBK_TABLE, gbkIndex } from './gbk.table';

export type TextEncoding = 'utf-8' | 'gbk';

export interface DecodeResult {
  text: string;
  encoding: TextEncoding;
}

function readCodePoint(bytes: Uint8Array, index: number, need: number): number {
  let cp = need === 1 ? bytes[index] & 0x1f : need === 2 ? bytes[index] & 0x0f : bytes[index] & 0x07;
  for (let k = 1; k <= need; k += 1) {
    cp = (cp << 6) | (bytes[index + k] & 0x3f);
  }
  return cp;
}

function sequenceLength(byte: number): number {
  if (byte < 0x80) return 0;
  if (byte >= 0xc2 && byte <= 0xdf) return 1;
  if (byte >= 0xe0 && byte <= 0xef) return 2;
  if (byte >= 0xf0 && byte <= 0xf4) return 3;
  return -1;
}

/** 严格校验：拒绝超长编码、代理区、越界码点、截断序列。 */
export function isValidUtf8(bytes: Uint8Array): boolean {
  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    const need = sequenceLength(byte);
    if (need === 0) {
      i += 1;
      continue;
    }
    if (need < 0) return false;
    if (i + need >= bytes.length) return false;
    for (let k = 1; k <= need; k += 1) {
      if ((bytes[i + k] & 0xc0) !== 0x80) return false;
    }
    const cp = readCodePoint(bytes, i, need);
    const min = need === 1 ? 0x80 : need === 2 ? 0x800 : 0x10000;
    if (cp < min || cp > 0x10ffff) return false;
    if (cp >= 0xd800 && cp <= 0xdfff) return false;
    i += need + 1;
  }
  return true;
}

export function decodeUtf8(bytes: Uint8Array): string {
  // 用数组收集再 join：几十万字符的账单走 += 在部分 JS 引擎上是 O(n²)
  const out: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    const need = sequenceLength(byte);
    if (need === 0) {
      out.push(String.fromCharCode(byte));
      i += 1;
      continue;
    }
    if (need < 0 || i + need >= bytes.length) {
      out.push('\uFFFD');
      i += 1;
      continue;
    }
    let valid = true;
    for (let k = 1; k <= need; k += 1) {
      if ((bytes[i + k] & 0xc0) !== 0x80) valid = false;
    }
    if (!valid) {
      out.push('\uFFFD');
      i += 1;
      continue;
    }
    const cp = readCodePoint(bytes, i, need);
    if (cp < 0x10000) {
      out.push(String.fromCharCode(cp));
    } else {
      const hi = cp - 0x10000;
      out.push(String.fromCharCode(0xd800 + (hi >> 10), 0xdc00 + (hi & 0x3ff)));
    }
    i += need + 1;
  }
  return out.join('');
}

/** 单字节保持 ASCII，双字节查表，非法序列输出 U+FFFD 并前移一字节。 */
export function decodeGbk(bytes: Uint8Array): string {
  const out: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    if (byte < 0x80) {
      out.push(String.fromCharCode(byte));
      i += 1;
      continue;
    }
    const trail = i + 1 < bytes.length ? bytes[i + 1] : -1;
    if (byte >= 0x81 && byte <= 0xfe && trail >= 0x40 && trail <= 0xfe && trail !== 0x7f) {
      out.push(GBK_TABLE.charAt(gbkIndex(byte, trail)));
      i += 2;
      continue;
    }
    out.push('\uFFFD');
    i += 1;
  }
  return out.join('');
}

export function decodeBytes(input: ArrayBuffer | Uint8Array): DecodeResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: decodeUtf8(bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (isValidUtf8(bytes)) {
    return { text: decodeUtf8(bytes), encoding: 'utf-8' };
  }
  return { text: decodeGbk(bytes), encoding: 'gbk' };
}
