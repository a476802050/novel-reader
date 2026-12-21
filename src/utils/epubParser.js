/**
 * EPUB 解析器（零依赖）
 *
 * 把 .epub 解析成本阅读器可直接使用的结构：
 *   {
 *     title: '书名',            // 取自 OPF 元数据，缺失时由调用方回退到文件名
 *     author: '作者',
 *     text: '第一章 ...',       // 与 .txt 完全一致的纯文本，落盘后复用原有阅读逻辑
 *     chapters: [{ title, startLine, endLine }]  // 精确行号，不依赖正则猜章节
 *   }
 *
 * 解析流程遵循 EPUB 规范：
 *   META-INF/container.xml → OPF(rootfile) → manifest / spine / metadata
 *   目录优先取 EPUB3 的 nav 文档，其次取 EPUB2 的 toc.ncx（兼容嵌套层级）
 */

import { ZipReader } from './zipReader.js';
import { CHAPTER_PATTERNS } from './constants.js';

const CONTAINER_PATH = 'META-INF/container.xml';

// 古登堡（Project Gutenberg）电子书会在正文首尾插入说明页与许可证，
// 这些内容对阅读毫无意义，解析时按标记剔除
const PG_START_MARKER = /START OF THE PROJECT GUTENBERG EBOOK/i;
const PG_END_MARKER = /END OF THE PROJECT GUTENBERG EBOOK|THE FULL PROJECT GUTENBERG/i;

// 常见 HTML 实体，缺失时原样保留（多为生僻符号，不影响阅读）
const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  middot: '·',
  times: '×',
  divide: '÷',
  copy: '©',
  reg: '®',
  deg: '°',
};

/**
 * 解码 HTML/XML 实体
 * @param {string} text
 * @returns {string}
 */
function unescapeEntities(text) {
  if (!text || text.indexOf('&') === -1) return text || '';

  return text.replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, code) => {
    if (code[0] === '#') {
      const isHex = code[1] === 'x' || code[1] === 'X';
      const codePoint = parseInt(isHex ? code.slice(2) : code.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return match;
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }

    const value = NAMED_ENTITIES[code.toLowerCase()];
    return value === undefined ? match : value;
  });
}

/**
 * 从标签字符串中取出某个属性的值（支持单/双引号、无引号）
 * @param {string} tagText
 * @param {string} name
 * @returns {string}
 */
function getAttr(tagText, name) {
  if (!tagText) return '';
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = pattern.exec(tagText);
  if (!match) return '';
  return unescapeEntities(match[1] ?? match[2] ?? match[3] ?? '').trim();
}

/**
 * 清洗一段可能含标签的短文本（用于书名、章节标题）
 * @param {string} raw
 * @returns {string}
 */
function cleanInline(raw) {
  if (!raw) return '';
  return unescapeEntities(raw.replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\ufeff]/g, '')
    .replace(/[\s\u00a0\u3000]+/g, ' ')
    .trim();
}

/**
 * 目录名（不含文件名）
 * @param {string} path
 * @returns {string}
 */
function dirname(path) {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

/**
 * 把相对链接解析为压缩包内的绝对路径
 * @param {string} baseDir
 * @param {string} href
 * @param {(p: string) => string} normalize
 * @returns {string}
 */
function resolveHref(baseDir, href, normalize) {
  if (!href) return '';
  const clean = href.split('#')[0].split('?')[0];
  if (!clean) return ''; // 纯锚点链接（指向当前文档内部），不作为章节入口
  return normalize(baseDir ? `${baseDir}/${clean}` : clean);
}

/**
 * 把 XHTML/HTML 转成段落数组
 *
 * 注意：电子书源文件里的硬换行只是排版换行（一行四十字就断行），
 * 不能直接当作段落分隔，否则正文会被切得支离破碎。处理方式是：
 *   1. 块级标签 → 段落分隔符
 *   2. 段落内部的折行：中文直接相连，英文补空格
 *   3. 章节标题行永远单独成段，不与正文粘连
 *
 * @param {string} html
 * @returns {string[]}
 */
export function htmlToParagraphs(html) {
  if (!html) return [];

  const BLOCK_BREAK = '\u0000';

  let text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\?[\s\S]*?\?>/g, ' ')
    .replace(/<(script|style|head|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\b[^>]*\/?>/gi, BLOCK_BREAK)
    .replace(/<hr\b[^>]*\/?>/gi, BLOCK_BREAK)
    .replace(
      /<\/(p|div|h[1-6]|li|tr|blockquote|section|article|pre|dd|dt|figure|figcaption|table|ul|ol|caption)>/gi,
      BLOCK_BREAK
    )
    // 其余标签（含行内标签）直接去掉：中文行内标签之间不应插入空格
    .replace(/<[^>]*>/g, '');

  text = unescapeEntities(text);

  const paragraphs = [];
  for (const block of text.split(BLOCK_BREAK)) {
    paragraphs.push(...splitBlockIntoParagraphs(block));
  }
  return paragraphs;
}

// 中日韩字符与全角标点
const CJK_CHAR = /[\u2e80-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

/**
 * 把一个块（<p> 或 <div> 的内容）拆成段落，同时合并排版折行
 * @param {string} block
 * @returns {string[]}
 */
function splitBlockIntoParagraphs(block) {
  const lines = block
    .split('\n')
    .map((line) =>
      line
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\ufeff\ufffd]/g, '')
        .replace(/[\t\f\v\u00a0\u3000 ]+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  const paragraphs = [];
  let current = '';

  for (const line of lines) {
    if (!current) {
      current = line;
      continue;
    }

    // 章节标题必须独占一段，不能被折行合并进正文
    if (isChapterHeading(current) || isChapterHeading(line)) {
      paragraphs.push(current);
      current = line;
      continue;
    }

    const prevChar = current[current.length - 1];
    const nextChar = line[0];
    const separator = CJK_CHAR.test(prevChar) && CJK_CHAR.test(nextChar) ? '' : ' ';
    current += separator + line;
  }

  if (current) paragraphs.push(current);
  return paragraphs;
}

/**
 * 取文档里第一个标题文本（h1~h3），用于目录缺失时兜底命名章节
 * @param {string} html
 * @returns {string}
 */
function findFirstHeading(html) {
  const match = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/i.exec(html);
  if (!match) return '';
  const title = cleanInline(match[2]);
  return title.length > 80 ? '' : title;
}

/**
 * 解析 OPF 的 manifest / spine / metadata
 * @param {string} opfText
 * @param {string} opfPath
 * @param {(p: string) => string} normalize
 */
function parseOpf(opfText, opfPath, normalize) {
  const opfDir = dirname(opfPath);

  const manifest = new Map();
  for (const match of opfText.matchAll(/<item\b([^>]*?)\/?>/gi)) {
    const attrs = match[1];
    const id = getAttr(attrs, 'id');
    const href = getAttr(attrs, 'href');
    if (!id || !href) continue;
    manifest.set(id, {
      id,
      href,
      path: resolveHref(opfDir, href, normalize),
      mediaType: getAttr(attrs, 'media-type').toLowerCase(),
      properties: getAttr(attrs, 'properties').toLowerCase(),
    });
  }

  const spineTag = /<spine\b([^>]*)>/i.exec(opfText);
  const spineTocId = spineTag ? getAttr(spineTag[1], 'toc') : '';

  const spine = [];
  for (const match of opfText.matchAll(/<itemref\b([^>]*?)\/?>/gi)) {
    const attrs = match[1];
    const idref = getAttr(attrs, 'idref');
    const linear = getAttr(attrs, 'linear').toLowerCase();
    const item = manifest.get(idref);
    if (!item) continue;
    spine.push({ ...item, linear: linear !== 'no' });
  }

  const titleMatch = /<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opfText);
  const authors = [...opfText.matchAll(/<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/gi)]
    .map((m) => cleanInline(m[1]))
    .filter(Boolean);

  // 目录文件的三种来源：spine@toc → media-type → properties="nav"
  const ncxItem =
    (spineTocId && manifest.get(spineTocId)) ||
    [...manifest.values()].find((item) => item.mediaType === 'application/x-dtbncx+xml') ||
    null;
  const navItem = [...manifest.values()].find((item) => item.properties.split(/\s+/).includes('nav')) || null;

  return {
    opfDir,
    title: titleMatch ? cleanInline(titleMatch[1]) : '',
    author: authors.join(' / '),
    manifest,
    spine,
    ncxItem,
    navItem,
  };
}

/**
 * 解析 EPUB2 的 toc.ncx（按文档顺序扫描，兼容嵌套 navPoint）
 * @param {string} ncxText
 * @param {string} ncxPath
 * @param {(p: string) => string} normalize
 * @returns {Map<string, string>} 文档路径 → 目录标题
 */
function parseNcx(ncxText, ncxPath, normalize) {
  const titles = new Map();
  if (!ncxText) return titles;

  const baseDir = dirname(ncxPath);
  const stack = [];
  let labelStart = -1;
  let labelOwner = null;

  for (const match of ncxText.matchAll(/<(\/?)(navPoint|navLabel|text|content)\b([^>]*?)(\/?)>/gi)) {
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const selfClosing = match[4] === '/';

    if (tag === 'navpoint') {
      if (closing) {
        const point = stack.pop();
        if (point && point.src) {
          const key = resolveHref(baseDir, point.src, normalize);
          if (key && !titles.has(key)) titles.set(key, point.label);
        }
      } else if (!selfClosing) {
        stack.push({ src: '', label: '' });
      }
      continue;
    }

    if (tag === 'text') {
      if (!closing && !selfClosing) {
        labelStart = match.index + match[0].length;
        labelOwner = stack[stack.length - 1] || null;
      } else if (closing && labelStart >= 0) {
        const raw = ncxText.slice(labelStart, match.index);
        const label = cleanInline(raw);
        if (labelOwner && !labelOwner.label && label) labelOwner.label = label;
        labelStart = -1;
        labelOwner = null;
      }
      continue;
    }

    if (tag === 'content' && !closing) {
      const src = getAttr(match[3], 'src');
      const current = stack[stack.length - 1];
      if (current && src && !current.src) current.src = src;
    }
  }

  return titles;
}

/**
 * 解析 EPUB3 的 nav 文档
 * @param {string} navText
 * @param {string} navPath
 * @param {(p: string) => string} normalize
 * @returns {Map<string, string>}
 */
function parseNavDocument(navText, navPath, normalize) {
  const titles = new Map();
  if (!navText) return titles;

  const baseDir = dirname(navPath);
  const tocRegion =
    /<nav\b[^>]*epub:type\s*=\s*["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(navText) ||
    /<nav\b[^>]*>([\s\S]*?)<\/nav>/i.exec(navText);
  const region = tocRegion ? tocRegion[1] : navText;

  for (const match of region.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = getAttr(match[1], 'href');
    const label = cleanInline(match[2]);
    if (!href || !label) continue;
    const key = resolveHref(baseDir, href, normalize);
    if (key && !titles.has(key)) titles.set(key, label);
  }

  return titles;
}

/**
 * 在压缩包内找出 OPF 路径
 * @param {ZipReader} zip
 * @param {(p: string) => string} normalize
 * @returns {Promise<string>}
 */
async function findOpfPath(zip, normalize) {
  const containerText = await zip.readText(CONTAINER_PATH);
  if (containerText) {
    const match = /<rootfile\b[^>]*full-path\s*=\s*["']([^"']+)["']/i.exec(containerText);
    if (match) {
      const path = normalize(unescapeEntities(match[1]));
      if (path && zip.has(path)) return path;
    }
  }

  // container.xml 缺失或损坏时，兜底扫描 .opf
  const opf = zip.list().find((name) => name.toLowerCase().endsWith('.opf'));
  if (opf) return opf;

  throw new Error('EPUB 结构异常：找不到 OPF 文件');
}

/**
 * 归一化文本，用于判断「标题行」与「章节名」是否重复
 * @param {string} text
 * @returns {string}
 */
function normalizeForCompare(text) {
  return cleanInline(text)
    .replace(/[\s\u3000]+/g, '')
    .replace(/[.。·、:：]+$/, '')
    .toLowerCase();
}

/**
 * 判断一行文本是否像「章节标题」而不是正文
 * @param {string} text
 * @returns {boolean}
 */
function isChapterHeading(text) {
  if (!text) return false;
  if (text.length > 45) return false; // 标题不会太长
  if (/[。；;，,]$/.test(text)) return false; // 以句读结尾的多半是正文
  return CHAPTER_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 按章节标题把一个文档切成多章
 *
 * 很多电子书（例如古登堡的中文典籍）会把几十回塞进同一个 XHTML，
 * 每一回只是一个普通 <p>，只有靠文本特征才能切分出来。
 *
 * @param {string[]} paragraphs
 * @returns {Array<{title: string, paragraphs: string[]}>}
 */
function splitParagraphsByHeading(paragraphs) {
  const segments = [];
  let current = null;

  for (const paragraph of paragraphs) {
    if (isChapterHeading(paragraph)) {
      if (current) segments.push(current);
      current = { title: paragraph, paragraphs: [] };
      continue;
    }

    if (!current) current = { title: '', paragraphs: [] };
    current.paragraphs.push(paragraph);
  }

  if (current) segments.push(current);
  return segments;
}

/**
 * 合并没有标题的碎片段落
 *
 * 章节标题之前的零散内容（版权行、题记、卷首语）不应该单独成为一章，
 * 统一并入相邻章节，既保证正文不丢，也不让目录出现无意义的条目。
 *
 * @param {Array<{title: string, paragraphs: string[]}>} segments
 * @returns {Array<{title: string, paragraphs: string[]}>}
 */
function mergeUntitledSegments(segments) {
  const withContent = segments.filter((segment) => segment.paragraphs.length > 0 || segment.title);
  if (withContent.length === 0) return [];

  const merged = [];
  let pending = [];

  for (const segment of withContent) {
    if (!segment.title) {
      pending.push(...segment.paragraphs);
      continue;
    }
    merged.push({ title: segment.title, paragraphs: [...pending, ...segment.paragraphs] });
    pending = [];
  }

  if (pending.length > 0) {
    if (merged.length > 0) {
      merged[merged.length - 1].paragraphs.push(...pending);
    } else {
      merged.push({ title: '', paragraphs: pending });
    }
  }

  return merged;
}

/**
 * 判断一个文档是不是「目录页」
 *
 * 目录页的特征：整页都是短行，且大多数行都符合章节标题格式。
 * 这类文档在阅读器里会重复一遍目录，直接跳过。
 *
 * @param {string[]} paragraphs
 * @returns {boolean}
 */
function looksLikeTocPage(paragraphs) {
  if (paragraphs.length < 5) return false;

  const totalLength = paragraphs.reduce((sum, item) => sum + item.length, 0);
  if (totalLength > 5000) return false;

  const shortLines = paragraphs.filter((item) => item.length <= 45);
  if (shortLines.length / paragraphs.length < 0.9) return false;

  const headingLines = paragraphs.filter((item) => isChapterHeading(item));
  return headingLines.length >= 5 && headingLines.length / paragraphs.length >= 0.6;
}

/**
 * 解析 EPUB 字节流
 * @param {Uint8Array|ArrayBuffer} input - .epub 文件的完整字节
 * @returns {Promise<{title: string, author: string, text: string, chapters: Array<{title: string, startLine: number, endLine: number}>, documentCount: number}>}
 */
export async function parseEpub(input) {
  const zip = new ZipReader(input);
  zip.parse();

  const normalize = (path) => zip.findEntry(path)?.name || path;

  const opfPath = await findOpfPath(zip, normalize);
  const opfText = await zip.readText(opfPath);
  if (!opfText) throw new Error('EPUB 结构异常：OPF 文件读取失败');

  const opf = parseOpf(opfText, opfPath, normalize);

  // 目录：EPUB3 nav 优先，其次 NCX
  let tocTitles = new Map();
  if (opf.navItem && opf.navItem.path) {
    tocTitles = parseNavDocument(await zip.readText(opf.navItem.path), opf.navItem.path, normalize);
  }
  if (tocTitles.size === 0 && opf.ncxItem && opf.ncxItem.path) {
    tocTitles = parseNcx(await zip.readText(opf.ncxItem.path), opf.ncxItem.path, normalize);
  }

  const lines = [];
  const chapters = [];
  let documentCount = 0;
  let gutenbergStarted = false;
  let gutenbergEnded = false;
  let carryTitle = ''; // 跨文档接力的章节标题

  for (const item of opf.spine) {
    const isHtml =
      item.mediaType.includes('html') ||
      /\.x?html?$/i.test(item.path) ||
      (item.mediaType === '' && !/\.(jpe?g|png|gif|svg|css|js|ttf|otf|woff2?)$/i.test(item.path));
    if (!isHtml) continue;
    if (item.properties.split(/\s+/).includes('nav')) continue; // 跳过目录页本身
    if (!item.linear) continue; // linear="no" 多为封面、版权页

    // 目录页会重复一遍所有章节标题，跳过它（目录由阅读器自己生成）
    const docTocTitle = tocTitles.get(item.path) || tocTitles.get(item.path.split('/').pop()) || '';
    if (/^(contents|table of contents|目录|目次|目錄|總目|总目)$/i.test(docTocTitle.trim())) continue;

    const html = await zip.readText(item.path);
    if (!html) continue;

    if (gutenbergEnded) continue; // 许可证之后的内容不再需要

    let paragraphs = htmlToParagraphs(html);
    if (paragraphs.length === 0) continue;

    // 剔除古登堡模板文本：只保留 START 与 END 标记之间的正文
    if (!gutenbergStarted) {
      const startIndex = paragraphs.findIndex((p) => PG_START_MARKER.test(p));
      if (startIndex >= 0) {
        paragraphs = paragraphs.slice(startIndex + 1);
        // 标记之前的内容（说明页、版权页）可能已被前面的文档收录，这里整体丢弃
        lines.length = 0;
        chapters.length = 0;
        gutenbergStarted = true;
      }
    }
    const endIndex = paragraphs.findIndex((p) => PG_END_MARKER.test(p));
    if (endIndex >= 0) {
      paragraphs = paragraphs.slice(0, endIndex);
      gutenbergEnded = true;
    }
    if (paragraphs.length === 0) continue;
    if (looksLikeTocPage(paragraphs)) continue; // 目录页会重复一遍目录，跳过

    // 一个文档可能包含多章（按章节标题行再切分）
    const segments = splitParagraphsByHeading(paragraphs);

    // 上一文档末尾只有标题、正文落在本文件：把标题接力过来
    // （必须在合并碎片段落之前处理，否则正文会被并入下一章的标题之下）
    let carriedIntoFirst = false;
    if (carryTitle) {
      if (segments.length > 0 && !segments[0].title) {
        segments[0].title = carryTitle;
        carriedIntoFirst = true;
      }
      carryTitle = '';
    }

    const usable = mergeUntitledSegments(segments);
    if (usable.length === 0) continue;

    const tocTitle = tocTitles.get(item.path) || tocTitles.get(item.path.split('/').pop());
    const heading = findFirstHeading(html);
    const multiSegment = usable.length > 1;

    for (let segmentIndex = 0; segmentIndex < usable.length; segmentIndex += 1) {
      const segment = usable[segmentIndex];
      let body = segment.paragraphs;

      // 没有独立标题行时，正文开头的 <h1>/<h2> 会与阅读器顶部的章节名重复，去掉这一行
      if (!segment.title && body.length > 0 && body[0].length <= 50) {
        const firstLine = normalizeForCompare(body[0]);
        const expected = [tocTitle, heading].map(normalizeForCompare).filter(Boolean);
        if (expected.includes(firstLine)) body = body.slice(1);
      }

      // 只有标题、没有正文（正文在下一个文件里），把标题留给下一段
      if (body.length === 0) {
        if (segment.title && segmentIndex === usable.length - 1) carryTitle = segment.title;
        continue;
      }

      // 章节标题：文档内小节标题 > 目录 > 文档内首个标题 > 序号兜底
      const boilerplate = /project gutenberg/i;
      const safeTocTitle = boilerplate.test(tocTitle) ? '' : tocTitle;
      const safeHeading = boilerplate.test(heading) ? '' : heading;
      const preferSegmentTitle =
        (multiSegment && segment.title) || (carriedIntoFirst && segmentIndex === 0 && segment.title);
      const title = (
        preferSegmentTitle ||
        safeTocTitle ||
        segment.title ||
        safeHeading ||
        `第${chapters.length + 1}章`
      ).slice(0, 120);

      lines.push(title);
      const startLine = lines.length; // 正文从标题的下一行开始，避免标题重复显示
      for (const paragraph of body) {
        lines.push(paragraph);
        lines.push(''); // 段间空行，配合 pre-wrap 形成段落间距
      }
      const endLine = lines.length - 1;

      chapters.push({ title, startLine, endLine });
      lines.push(''); // 章节间空行
    }

    documentCount += 1;
  }

  if (chapters.length === 0) {
    throw new Error('EPUB 中没有可显示的文本内容（可能是纯图片漫画或格式异常）');
  }

  return {
    title: opf.title,
    author: opf.author,
    text: lines.join('\n'),
    chapters,
    documentCount,
  };
}

export default parseEpub;
