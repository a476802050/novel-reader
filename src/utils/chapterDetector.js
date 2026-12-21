import { CHAPTER_PATTERNS } from './constants.js';

// 中文数字：「零」有零 / 〇 / ○ 三种写法
const CHINESE_DIGITS = {
  '零': 0, '〇': 0, '○': 0,
  '一': 1, '二': 2, '两': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};

const CHINESE_UNITS = { '十': 10, '百': 100, '千': 1000 };

// 中文数字字符集，供正则复用
const CN_NUMBER = '[一二三四五六七八九十百千零两〇○]+';

/**
 * 从章节标题中提取章节号
 * @param {string} title - 章节标题
 * @returns {number|null} 章节号，如果无法提取则返回 null
 */
export function extractChapterNumber(title) {
  if (!title) return null;

  // 尝试匹配 "第X章 / 第X回 / 第X节" 格式（阿拉伯数字）
  let match = title.match(/第(\d+)[章回節节幕]/);
  if (match) {
    return parseInt(match[1], 10);
  }

  // 尝试匹配 "第X章" 格式（中文数字）
  match = title.match(new RegExp(`第(${CN_NUMBER})[章回節节幕]`));
  if (match) {
    return chineseToNumber(match[1]);
  }

  // 尝试匹配 "Chapter X" 格式
  match = title.match(/Chapter\s+(\d+)/i);
  if (match) {
    return parseInt(match[1], 10);
  }

  // 尝试匹配 "Chapter IV" 这类罗马数字（英文公版书常见）
  match = title.match(/Chapter\s+([IVXLCDM]+)\b/i);
  if (match) {
    const value = romanToNumber(match[1]);
    if (value !== null) return value;
  }

  // 尝试匹配开头的数字 "1. xxx" 或 "1、xxx" 或 "001 xxx"
  match = title.match(/^(\d+)[\.、\s]/);
  if (match) {
    return parseInt(match[1], 10);
  }

  return null;
}

/**
 * 罗马数字转阿拉伯数字
 * @param {string} roman
 * @returns {number|null}
 */
function romanToNumber(roman) {
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const text = roman.toUpperCase();

  let total = 0;
  for (let i = 0; i < text.length; i += 1) {
    const current = values[text[i]];
    const next = values[text[i + 1]] || 0;
    total += current < next ? -current : current;
  }

  return total > 0 ? total : null;
}

/**
 * 将中文数字转换为阿拉伯数字
 *
 * 需要同时支持两种习惯写法：
 *   - 带单位：「十二」「一百二十」「第一千零一」
 *   - 逐位直书：「一二○」（= 120），古籍与港台排版常见
 *
 * @param {string} chinese - 中文数字字符串
 * @returns {number|null} 阿拉伯数字，无法识别时返回 null
 */
function chineseToNumber(chinese) {
  if (!chinese) return null;

  // 不含单位：按位拼接
  if (!/[十百千]/.test(chinese)) {
    let digits = '';
    for (const char of chinese) {
      const digit = CHINESE_DIGITS[char];
      if (digit === undefined) return null;
      digits += String(digit);
    }
    return digits === '' ? null : parseInt(digits, 10);
  }

  // 含单位：按 千 / 百 / 十 逐段累加
  let total = 0;
  let section = 0;
  let number = 0;

  for (const char of chinese) {
    if (CHINESE_DIGITS[char] !== undefined) {
      number = CHINESE_DIGITS[char];
      continue;
    }

    const unit = CHINESE_UNITS[char];
    if (unit === undefined) return null;

    // 「十二」这类省略了前导一的写法
    section += (number === 0 ? 1 : number) * unit;
    number = 0;
  }

  return total + section + number;
}

/**
 * 检测文本中的章节
 * @param {string} content - 小说文本内容
 * @returns {Array} 章节列表 [{title, startIndex, endIndex, content, chapterNum}]
 */
export function detectChapters(content) {
  if (!content || typeof content !== 'string') {
    return [];
  }

  const lines = content.split('\n');
  const chapters = [];
  let currentChapterStart = 0;
  let currentChapterTitle = '开始';

  lines.forEach((line, index) => {
    const trimmedLine = line.trim();

    // 检查是否匹配任何章节模式
    const isChapter = CHAPTER_PATTERNS.some(pattern => pattern.test(trimmedLine));

    if (isChapter && trimmedLine.length > 0 && trimmedLine.length < 50) {
      // 保存上一章节
      if (chapters.length > 0 || currentChapterStart === 0) {
        const chapterContent = lines.slice(currentChapterStart, index).join('\n').trim();
        if (chapterContent.length > 0) {
          const chapterNum = extractChapterNumber(currentChapterTitle);
          chapters.push({
            title: currentChapterTitle,
            startLine: currentChapterStart,
            endLine: index - 1,
            content: chapterContent,
            chapterNum: chapterNum,
          });
        }
      }

      // 开始新章节
      currentChapterStart = index;
      currentChapterTitle = trimmedLine;
    }
  });

  // 添加最后一章
  const lastChapterContent = lines.slice(currentChapterStart).join('\n').trim();
  if (lastChapterContent.length > 0) {
    const chapterNum = extractChapterNumber(currentChapterTitle);
    chapters.push({
      title: currentChapterTitle,
      startLine: currentChapterStart,
      endLine: lines.length - 1,
      content: lastChapterContent,
      chapterNum: chapterNum,
    });
  }

  // 如果没有检测到章节，将整本书作为一章
  if (chapters.length === 0) {
    chapters.push({
      title: '全文',
      startLine: 0,
      endLine: lines.length - 1,
      content: content.trim(),
      chapterNum: null,
    });
  }

  return chapters;
}

/**
 * 获取章节摘要（用于显示章节列表）
 * @param {Array} chapters - 章节列表
 * @returns {Array} 章节摘要 [{index, title, lineCount}]
 */
export function getChapterSummaries(chapters) {
  return chapters.map((chapter, index) => ({
    index,
    title: chapter.title,
    lineCount: chapter.endLine - chapter.startLine + 1,
  }));
}
