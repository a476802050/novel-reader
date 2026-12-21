/**
 * 极简 ZIP 读取器（零依赖）
 *
 * EPUB 本质上就是一个 ZIP 包，这里只实现「读取」所需的最小能力：
 *   1. 定位 EOCD（含 ZIP64 兼容）
 *   2. 遍历中央目录，拿到每个条目的名称、压缩方式、数据偏移
 *   3. 按条目名取出原始字节（store / deflate 两种方式）
 *
 * 解压复用运行环境自带的 DecompressionStream('deflate-raw')：
 * Tauri 在 Windows 上使用 WebView2（Chromium 103+），Node 18+ 同样支持，
 * 因此不需要引入 jszip / fflate 之类的第三方库。
 */

const SIG_LOCAL_FILE = 0x04034b50; // PK\x03\x04
const SIG_CENTRAL_DIR = 0x02014b50; // PK\x01\x02
const SIG_EOCD = 0x06054b50; // PK\x05\x06
const SIG_EOCD64 = 0x06064b50; // PK\x06\x06
const SIG_EOCD64_LOCATOR = 0x07064b50; // PK\x06\x07

const MAX_COMMENT_LENGTH = 0xffff;
const EOCD_MIN_SIZE = 22;

/**
 * 把文本字节解码成字符串：先看 BOM，再按 UTF-8 严格解码，失败则退回 GB18030。
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeText(bytes) {
  if (!bytes || bytes.length === 0) return '';

  // BOM 探测
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // 严格 UTF-8：出现非法字节序列会抛错，此时尝试 GB18030（部分国产 EPUB 用 GBK 存文本）
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

/**
 * 统一 ZIP 内的路径：去掉查询串/锚点，反斜杠转正斜杠，处理 ./ 与 ../，去掉开头的 /
 * @param {string} path
 * @returns {string}
 */
export function normalizeZipPath(path) {
  if (!path) return '';

  let result = String(path).trim().replace(/\\/g, '/');
  result = result.split('#')[0].split('?')[0];

  // 处理 URL 编码（部分 EPUB 的资源名带空格，写成 %20）
  if (/%[0-9a-f]{2}/i.test(result)) {
    try {
      result = decodeURIComponent(result);
    } catch {
      /* 保留原样 */
    }
  }

  const segments = [];
  for (const segment of result.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return segments.join('/');
}

/**
 * deflate 原始流解压
 * @param {Uint8Array} data
 * @returns {Promise<Uint8Array>}
 */
async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前系统不支持解压（DecompressionStream 缺失），请更新 Windows WebView2 运行时后重试');
  }

  const stream = new Response(data).body.pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export class ZipReader {
  /**
   * @param {Uint8Array|ArrayBuffer} input - ZIP 文件的完整字节
   */
  constructor(input) {
    if (input instanceof Uint8Array) {
      this.bytes = input;
    } else if (input instanceof ArrayBuffer) {
      this.bytes = new Uint8Array(input);
    } else {
      throw new Error('ZIP 数据格式不正确');
    }

    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    /** @type {Map<string, {name: string, method: number, compressedSize: number, uncompressedSize: number, localOffset: number}>} */
    this.entries = new Map();
    this.lowerCaseIndex = new Map();
    this.baseNameIndex = new Map();
    this.parsed = false;
  }

  /**
   * 解析中央目录，构造条目索引
   */
  parse() {
    if (this.parsed) return this;

    const eocdOffset = this.findEocd();
    if (eocdOffset < 0) {
      throw new Error('不是有效的 EPUB/ZIP 文件（找不到压缩包目录）');
    }

    let entryCount = this.view.getUint16(eocdOffset + 10, true);
    let centralOffset = this.view.getUint32(eocdOffset + 16, true);

    // ZIP64（条目数或偏移溢出 32 位时的扩展结构）
    if (entryCount === 0xffff || centralOffset === 0xffffffff) {
      const zip64 = this.readZip64Eocd(eocdOffset);
      if (zip64) {
        entryCount = zip64.entryCount;
        centralOffset = zip64.centralOffset;
      }
    }

    let pointer = centralOffset;
    const decoder = new TextDecoder('utf-8');

    for (let i = 0; i < entryCount; i += 1) {
      if (pointer + 46 > this.bytes.length) break;
      if (this.view.getUint32(pointer, true) !== SIG_CENTRAL_DIR) break;

      const flags = this.view.getUint16(pointer + 8, true);
      const method = this.view.getUint16(pointer + 10, true);
      let compressedSize = this.view.getUint32(pointer + 20, true);
      let uncompressedSize = this.view.getUint32(pointer + 24, true);
      const nameLength = this.view.getUint16(pointer + 28, true);
      const extraLength = this.view.getUint16(pointer + 30, true);
      const commentLength = this.view.getUint16(pointer + 32, true);
      let localOffset = this.view.getUint32(pointer + 42, true);

      const nameStart = pointer + 46;
      const rawName = this.bytes.subarray(nameStart, nameStart + nameLength);
      // 通用标志位 bit 11 表示文件名为 UTF-8 编码
      const name = flags & 0x0800 ? decoder.decode(rawName) : decodeText(rawName);

      // ZIP64 扩展字段：原始大小、压缩大小、本地头偏移依次存放
      if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
        const zip64Field = this.findExtraField(
          this.bytes.subarray(nameStart + nameLength, nameStart + nameLength + extraLength),
          0x0001
        );
        if (zip64Field) {
          let cursor = 0;
          const readU64 = () => {
            const value = Number(this.view.getBigUint64(zip64Field.byteOffset + cursor, true));
            cursor += 8;
            return value;
          };
          if (uncompressedSize === 0xffffffff) uncompressedSize = readU64();
          if (compressedSize === 0xffffffff) compressedSize = readU64();
          if (localOffset === 0xffffffff) localOffset = readU64();
        }
      }

      const normalized = normalizeZipPath(name);
      if (normalized && !normalized.endsWith('/')) {
        const entry = { name: normalized, method, compressedSize, uncompressedSize, localOffset };
        this.entries.set(normalized, entry);
        this.lowerCaseIndex.set(normalized.toLowerCase(), normalized);

        const baseName = normalized.split('/').pop().toLowerCase();
        if (baseName && !this.baseNameIndex.has(baseName)) {
          this.baseNameIndex.set(baseName, normalized);
        }
      }

      pointer = nameStart + nameLength + extraLength + commentLength;
    }

    this.parsed = true;
    return this;
  }

  /**
   * 从文件尾部向前搜索 EOCD 签名（EOCD 后可能跟着最长 65535 字节的注释）
   * @returns {number} 偏移，未找到返回 -1
   */
  findEocd() {
    const length = this.bytes.length;
    const lowest = Math.max(0, length - EOCD_MIN_SIZE - MAX_COMMENT_LENGTH);

    for (let offset = length - EOCD_MIN_SIZE; offset >= lowest; offset -= 1) {
      if (this.view.getUint32(offset, true) === SIG_EOCD) {
        return offset;
      }
    }
    return -1;
  }

  /**
   * 读取 ZIP64 的 EOCD 记录
   * @param {number} eocdOffset
   * @returns {{entryCount: number, centralOffset: number}|null}
   */
  readZip64Eocd(eocdOffset) {
    const locatorOffset = eocdOffset - 20;
    if (locatorOffset < 0) return null;
    if (this.view.getUint32(locatorOffset, true) !== SIG_EOCD64_LOCATOR) return null;

    const eocd64Offset = Number(this.view.getBigUint64(locatorOffset + 8, true));
    if (eocd64Offset < 0 || eocd64Offset + 56 > this.bytes.length) return null;
    if (this.view.getUint32(eocd64Offset, true) !== SIG_EOCD64) return null;

    return {
      entryCount: Number(this.view.getBigUint64(eocd64Offset + 32, true)),
      centralOffset: Number(this.view.getBigUint64(eocd64Offset + 48, true)),
    };
  }

  /**
   * 在扩展字段区里查找指定 ID 的字段
   * @param {Uint8Array} extra
   * @param {number} targetId
   * @returns {Uint8Array|null}
   */
  findExtraField(extra, targetId) {
    let cursor = 0;
    while (cursor + 4 <= extra.length) {
      const headerOffset = extra.byteOffset + cursor;
      const id = this.view.getUint16(headerOffset, true);
      const size = this.view.getUint16(headerOffset + 2, true);
      const contentStart = headerOffset + 4;

      if (id === targetId) {
        return extra.subarray(cursor + 4, cursor + 4 + size);
      }
      cursor += 4 + size;
    }
    return null;
  }

  /**
   * 查找条目（容忍大小写差异与仅给出文件名的写法）
   * @param {string} path
   * @returns {{name: string, method: number, compressedSize: number, uncompressedSize: number, localOffset: number}|null}
   */
  findEntry(path) {
    this.parse();

    const normalized = normalizeZipPath(path);
    if (!normalized) return null;

    if (this.entries.has(normalized)) return this.entries.get(normalized);

    const lower = this.lowerCaseIndex.get(normalized.toLowerCase());
    if (lower) return this.entries.get(lower);

    const baseName = normalized.split('/').pop().toLowerCase();
    const byBase = this.baseNameIndex.get(baseName);
    if (byBase) return this.entries.get(byBase);

    return null;
  }

  has(path) {
    return Boolean(this.findEntry(path));
  }

  /**
   * 列出全部条目名
   * @returns {string[]}
   */
  list() {
    this.parse();
    return [...this.entries.keys()];
  }

  /**
   * 读取条目的原始字节
   * @param {string} path
   * @returns {Promise<Uint8Array|null>}
   */
  async read(path) {
    const entry = this.findEntry(path);
    if (!entry) return null;

    if (this.view.getUint32(entry.localOffset, true) !== SIG_LOCAL_FILE) {
      throw new Error(`压缩包条目已损坏: ${entry.name}`);
    }

    // 本地文件头里的名称/扩展字段长度可能与中央目录不同，必须以本地头为准
    const localNameLength = this.view.getUint16(entry.localOffset + 26, true);
    const localExtraLength = this.view.getUint16(entry.localOffset + 28, true);
    const dataStart = entry.localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + entry.compressedSize;

    if (dataStart > this.bytes.length) {
      throw new Error(`压缩包条目已损坏: ${entry.name}`);
    }

    const raw = this.bytes.subarray(dataStart, Math.min(dataEnd, this.bytes.length));

    if (entry.method === 0) {
      return raw.slice();
    }
    if (entry.method === 8) {
      return inflateRaw(raw);
    }

    throw new Error(`不支持的压缩方式（method=${entry.method}）: ${entry.name}`);
  }

  /**
   * 读取条目并解码为文本
   * @param {string} path
   * @returns {Promise<string|null>}
   */
  async readText(path) {
    const bytes = await this.read(path);
    if (!bytes) return null;
    return decodeText(bytes);
  }
}

export default ZipReader;
