/**
 * EPUB 解析自测脚本
 *
 * 运行：node tests/epub.test.mjs
 *
 * 覆盖三类样本：
 *   1. 真实 EPUB（古登堡《爱丽丝梦游仙境》，EPUB3 + NCX，含大量 HTML 实体）
 *   2. 合成中文 EPUB（EPUB2 + 嵌套 NCX 多卷，store / deflate 混合压缩）
 *   3. 合成中文 EPUB（EPUB3 nav 目录，无 NCX）
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import zlib from 'node:zlib';

import { parseEpub } from '../src/utils/epubParser.js';

const here = dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* 断言工具                                                            */
/* ------------------------------------------------------------------ */

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

/* ------------------------------------------------------------------ */
/* 极简 ZIP 打包器（仅测试用），用于合成样书                            */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let j = 0; j < 8; j += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

/**
 * 打包成 ZIP
 * @param {Array<{name: string, data: Buffer|string, deflate?: boolean}>} files
 * @returns {Buffer}
 */
function buildZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const file of files) {
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8');
    const nameBuffer = Buffer.from(file.name, 'utf8');
    const isDeflate = file.deflate !== false && file.name !== 'mimetype';
    const stored = isDeflate ? zlib.deflateRawSync(raw) : raw;
    const method = isDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 文件名 UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);

    locals.push(local, nameBuffer, stored);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);

    centrals.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + stored.length;
  }

  const centralBuffer = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, centralBuffer, eocd]);
}

/* ------------------------------------------------------------------ */
/* 校验工具                                                            */
/* ------------------------------------------------------------------ */

/**
 * 按解析结果切出章节内容，并与预期首段比对
 */
function sliceChapter(result, index) {
  const lines = result.text.split('\n');
  const chapter = result.chapters[index];
  return lines.slice(chapter.startLine, chapter.endLine + 1).join('\n').trim();
}

/**
 * 通用结构校验：行号必须严格递增且不重叠
 */
function validateStructure(result) {
  let ok = true;
  for (let i = 0; i < result.chapters.length; i += 1) {
    const chapter = result.chapters[i];
    if (!(chapter.startLine >= 0 && chapter.endLine >= chapter.startLine)) ok = false;
    if (i > 0 && chapter.startLine <= result.chapters[i - 1].endLine) ok = false;
    if (!chapter.title) ok = false;
  }
  return ok;
}

/* ------------------------------------------------------------------ */
/* 样书 1：真实 EPUB                                                   */
/* ------------------------------------------------------------------ */

async function testRealEpub() {
  console.log('\n[1] 真实 EPUB：古登堡《Alice\'s Adventures in Wonderland》');
  const path = join(here, 'fixtures', 'alice.epub');
  let result;
  try {
    result = await parseEpub(readFileSync(path));
  } catch (error) {
    check('解析成功', false, error.message);
    return;
  }

  check('解析成功', true);
  check(`识别书名（实际：${result.title}）`, /Alice/i.test(result.title));
  check(`识别作者（实际：${result.author}）`, result.author.length > 0);
  check(`章节数 >= 10（实际：${result.chapters.length}）`, result.chapters.length >= 10);
  check('行号结构合法', validateStructure(result));

  const first = result.chapters[0];
  console.log(`      首章标题：${first.title}`);
  console.log(`      首章首段：${sliceChapter(result, 0).split('\n')[0].slice(0, 70)}`);

  check('首章标题不是编号兜底', !/^第\d+章$/.test(first.title));
  check('章节内容不含下一章标题', !sliceChapter(result, 0).includes(result.chapters[1].title));
  check('正文中没有残留 HTML 标签', !/<[a-z!/][^>]*>/i.test(result.text));
  check('正文中没有未解码实体', !/&(amp|lt|gt|quot|nbsp|#\d+);/.test(result.text));
}

/* ------------------------------------------------------------------ */
/* 样书 2：EPUB2 + 嵌套 NCX + 混合压缩                                  */
/* ------------------------------------------------------------------ */

function buildEpub2Fixture() {
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>第九十九次回眸</dc:title>
    <dc:creator>测试作者</dc:creator>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="cover" href="cover.html" media-type="application/xhtml+xml"/>
    <item id="c1" href="text/ch1.html" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.html" media-type="application/xhtml+xml"/>
    <item id="c3" href="text/ch3.html" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="cover" linear="no"/>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
    <itemref idref="c3"/>
  </spine>
</package>`;

  // 嵌套 navPoint：第一卷下挂三章，检验栈式解析
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="n1">
      <navLabel><text>第一卷 山雨</text></navLabel>
      <content src="text/ch1.html"/>
      <navPoint id="n1-1">
        <navLabel><text>第一章 少年</text></navLabel>
        <content src="text/ch2.html"/>
      </navPoint>
      <navPoint id="n1-2">
        <navLabel><text>第二章 &amp; 归途</text></navLabel>
        <content src="text/ch3.html"/>
      </navPoint>
    </navPoint>
    <navPoint id="n2">
      <navLabel><text>第三章 尾声</text></navLabel>
      <content src="text/ch3.html#end"/>
    </navPoint>
  </navMap>
</ncx>`;

  const xhtml = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title>
<style>p { text-indent: 2em; }</style></head>
<body><h2>${title}</h2>${body}</body></html>`;

  return buildZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: container },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/toc.ncx', data: ncx },
    { name: 'OEBPS/cover.html', data: xhtml('封面', '<p>仅封面文字</p>'), deflate: false },
    { name: 'OEBPS/text/ch1.html', data: xhtml('开场', '<p>雨下了整夜。</p><p>天光初亮时，山道上多了一个人。</p>') },
    {
      name: 'OEBPS/text/ch2.html',
      data: xhtml(
        '第一章 少年',
        '<p>少年背着旧书箱，<em>鞋</em>上全是泥。</p><p>他要去山那边。<br/>据说那里有不熄的灯。</p><!-- 注释应被丢弃 -->'
      ),
      deflate: false,
    },
    {
      name: 'OEBPS/text/ch3.html',
      data: xhtml(
        '第二章 归途',
        '<p>很多年以后他才明白，&ldquo;回去&rdquo;是最难的事&mdash;&mdash;比出发更难。</p>'
      ),
    },
  ]);
}

async function testEpub2Fixture() {
  console.log('\n[2] 合成 EPUB2：嵌套 NCX + store/deflate 混合');
  const result = await parseEpub(buildEpub2Fixture());

  check('解析成功', true);
  check(`元数据书名（实际：${result.title}）`, result.title === '第九十九次回眸');
  check(`元数据作者（实际：${result.author}）`, result.author === '测试作者');
  check(`跳过 linear="no" 的封面页（章节数 ${result.chapters.length}，期望 3）`, result.chapters.length === 3);
  check(
    `章节标题取自 NCX（实际：${result.chapters.map((c) => c.title).join(' | ')}）`,
    result.chapters[0].title === '第一卷 山雨' &&
      result.chapters[1].title === '第一章 少年' &&
      result.chapters[2].title === '第二章 & 归途'
  );
  check('实体 &amp; 已解码', result.chapters[2].title.includes('&'));
  check('行号结构合法', validateStructure(result));

  const ch2 = sliceChapter(result, 1);
  console.log(`      第二章正文：${ch2.replace(/\n+/g, ' / ').slice(0, 80)}`);
  check('行内标签 <em> 不影响中文衔接', ch2.includes('少年背着旧书箱，鞋上全是泥。'));
  check('<br/> 转为段落分隔', ch2.includes('据说那里有不熄的灯。'));
  check('HTML 注释被清除', !ch2.includes('注释应被丢弃'));
  check('&ldquo; &mdash; 等实体已解码', sliceChapter(result, 2).includes('“回去”是最难的事——比出发更难。'));
  check('章节内容不含标题行（不重复显示）', !ch2.startsWith('第一章 少年'));
}

/* ------------------------------------------------------------------ */
/* 样书 3：EPUB3 nav 目录                                              */
/* ------------------------------------------------------------------ */

function buildEpub3Fixture() {
  const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title> 灯下集 </dc:title>
    <dc:creator>某人</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="p1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="p2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="cover.svg" media-type="image/svg+xml" properties="cover-image"/>
  </manifest>
  <spine>
    <itemref idref="img"/>
    <itemref idref="p1"/>
    <itemref idref="p2"/>
  </spine>
</package>`;

  const nav = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body>
  <nav epub:type="landmarks"><ol><li><a href="ch1.xhtml">正文</a></li></ol></nav>
  <nav epub:type="toc" id="toc">
    <ol>
      <li><a href="ch1.xhtml">第一章 灯</a></li>
      <li><a href="ch2.xhtml">第二章 影</a></li>
    </ol>
  </nav>
</body></html>`;

  const page = (body) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;

  return buildZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: container },
    { name: 'content.opf', data: opf },
    { name: 'nav.xhtml', data: nav },
    { name: 'cover.svg', data: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' },
    { name: 'ch1.xhtml', data: page('<h1>灯</h1><p>灯在窗上。</p>') },
    { name: 'ch2.xhtml', data: page('<h1>影</h1><p>影在灯下。</p><div><p>一行</p><p>两行</p></div>') },
  ]);
}

async function testEpub3Fixture() {
  console.log('\n[3] 合成 EPUB3：nav 目录 + 非 HTML 条目过滤');
  const result = await parseEpub(buildEpub3Fixture());

  check('解析成功', true);
  check(`书名去空格（实际：${JSON.stringify(result.title)}）`, result.title === '灯下集');
  check(`章节数 2（实际：${result.chapters.length}）`, result.chapters.length === 2);
  check(
    `标题取自 nav（实际：${result.chapters.map((c) => c.title).join(' | ')}）`,
    result.chapters[0].title === '第一章 灯' && result.chapters[1].title === '第二章 影'
  );
  check('SVG 封面条目被跳过', result.chapters.length === 2);
  check('嵌套 div/p 正确分段', sliceChapter(result, 1).includes('一行') && sliceChapter(result, 1).includes('两行'));
  check('行号结构合法', validateStructure(result));

  // 还原阅读器的取值方式，确认能读出正确内容
  const lines = result.text.split('\n');
  const restored = lines
    .slice(result.chapters[1].startLine, result.chapters[1].endLine + 1)
    .join('\n')
    .trim();
  check('模拟 Reader 切片后内容正确', restored === '影在灯下。\n\n一行\n\n两行');
}

/* ------------------------------------------------------------------ */

(async () => {
  console.log('EPUB 解析自测开始');
  await testRealEpub();
  await testEpub2Fixture();
  await testEpub3Fixture();

  console.log(`\n结果：通过 ${passed} 项，失败 ${failed} 项`);
  process.exit(failed === 0 ? 0 : 1);
})();
