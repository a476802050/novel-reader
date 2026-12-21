/**
 * 真实 EPUB 体检脚本
 *
 * 用法：node tests/check-epub-files.mjs <file.epub> [more.epub ...]
 *
 * 对指定 EPUB 逐本解析，并按 Reader.vue 的取值方式逐章还原内容，检查：
 *   - 元数据、章节数是否合理
 *   - 行号是否单调不重叠，切片后是否非空
 *   - 是否出现乱码（U+FFFD）、残留 HTML 标签/实体
 *   - 章节正文里是否混入了别的章节标题
 */

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import { parseEpub } from '../src/utils/epubParser.js';

const files = process.argv.slice(2);

if (files.length === 0) {
  console.log('用法：node tests/check-epub-files.mjs <file.epub> [...]');
  process.exit(1);
}

let failures = 0;

for (const file of files) {
  console.log(`\n=== ${basename(file)} ===`);

  const startedAt = Date.now();
  let result;
  try {
    result = await parseEpub(readFileSync(file));
  } catch (error) {
    failures += 1;
    console.log(`  ✗ 解析失败：${error.message}`);
    continue;
  }
  const cost = Date.now() - startedAt;

  const lines = result.text.split('\n');
  const chapters = result.chapters;

  const problems = [];

  if (!result.title) problems.push('缺少书名元数据');
  if (chapters.length < 2) problems.push(`章节数偏少（${chapters.length}）`);
  if (/\ufffd/.test(result.text)) problems.push('正文含乱码字符 U+FFFD');
  if (/<[a-z!/][^>]*>/i.test(result.text)) problems.push('正文残留 HTML 标签');
  if (/&(amp|lt|gt|quot|nbsp|#\d+);/.test(result.text)) problems.push('正文残留未解码实体');

  let emptyChapter = 0;
  let duplicatedTitle = 0;
  let overlapped = 0;
  let leakedTitle = 0;

  for (let i = 0; i < chapters.length; i += 1) {
    const chapter = chapters[i];
    if (i > 0 && chapter.startLine <= chapters[i - 1].endLine) overlapped += 1;

    const body = lines.slice(chapter.startLine, chapter.endLine + 1).join('\n').trim();
    if (!body) emptyChapter += 1;
    if (body.startsWith(chapter.title)) duplicatedTitle += 1;

    const next = chapters[i + 1];
    if (next && next.title.length > 4 && body.includes(next.title)) leakedTitle += 1;
  }

  if (overlapped) problems.push(`${overlapped} 处章节行号重叠`);
  if (emptyChapter) problems.push(`${emptyChapter} 章正文为空`);
  if (duplicatedTitle) problems.push(`${duplicatedTitle} 章正文开头重复标题`);
  if (leakedTitle) problems.push(`${leakedTitle} 处章节混入他章标题`);

  const sample = chapters[0];
  console.log(`  书名：${result.title}`);
  console.log(`  作者：${result.author || '(无)'}`);
  console.log(`  章节：${chapters.length} 章，${result.text.length} 字，耗时 ${cost}ms`);
  console.log(`  首章：${sample.title}`);
  console.log(`  首段：${lines.slice(sample.startLine, sample.endLine + 1).join('\n').trim().split('\n')[0].slice(0, 60)}`);
  console.log(`  末章：${chapters[chapters.length - 1].title}`);

  if (problems.length === 0) {
    console.log('  ✓ 全部检查通过');
  } else {
    failures += 1;
    for (const problem of problems) console.log(`  ✗ ${problem}`);
  }
}

console.log('');
console.log(failures === 0 ? '全部文件通过' : `${failures} 个文件存在问题`);
process.exit(failures === 0 ? 0 : 1);
