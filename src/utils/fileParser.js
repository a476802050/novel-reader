import { parseEpub } from './epubParser.js';
import { decodeText } from './zipReader.js';
import { isPortable, resolveBooksDir, resolveStoredPath } from './persist.js';

/**
 * 读取文件内容
 * @param {File} file - 文件对象
 * @returns {Promise<string>} 文件内容
 */
export async function readFileContent(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      let content = e.target.result;

      // 尝试检测编码并转换
      content = detectAndConvertEncoding(content);

      resolve(content);
    };

    reader.onerror = (e) => {
      reject(new Error('文件读取失败'));
    };

    // 先尝试以UTF-8读取
    reader.readAsText(file, 'UTF-8');
  });
}

/**
 * 检测并转换编码
 * @param {string} content - 原始内容
 * @returns {string} 转换后的内容
 */
function detectAndConvertEncoding(content) {
  // 检查是否有乱码（简单检测）
  const hasGarbledText = /[�\uFFFD]/.test(content);

  if (hasGarbledText) {
    console.warn('检测到乱码字符（导入时会自动识别 UTF-8 / GB18030 编码）');
  }

  return content;
}

/**
 * 以「UTF-8 优先、失败回退 GB18030」的方式解码文本字节。
 * Tauri 的 readTextFile 固定按 UTF-8 解码，GBK 编码的小说会变成乱码，
 * 这里改为读字节后自行判断编码。
 * @param {string} filePath
 * @returns {Promise<string>}
 */
async function readTextSmart(filePath) {
  const { readFile } = await import('@tauri-apps/plugin-fs');
  const bytes = await readFile(filePath);
  return decodeText(bytes);
}


/**
 * 从Tauri读取文件
 * @param {string} filePath - 文件路径
 * @returns {Promise<string>} 文件内容
 */
export async function readFileFromPath(filePath) {
  try {
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    // 便携版记的是 data/books/xxx.txt 这样的相对路径，读取前还原成绝对路径
    const absolutePath = await resolveStoredPath(filePath);
    const content = await readTextFile(absolutePath);
    return content;
  } catch (error) {
    console.error('读取文件失败:', error);
    throw error;
  }
}

/**
 * 打开文件选择对话框并保存到应用数据目录
 *
 * 支持 .txt 与 .epub：
 *   - .txt  直接按「UTF-8 优先、GB18030 兜底」读取全文
 *   - .epub 解析出纯文本与精确章节行号，正文统一落盘为 .txt，
 *           后续阅读、进度、目录逻辑与原生 txt 完全一致
 *
 * @returns {Promise<{path: string, content: string, name: string, chapters: Array|null, author: string, format: string}>}
 */
export async function openFileDialog() {
  try {
    console.log('开始导入文件...');

    const { open } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile, exists, mkdir } = await import('@tauri-apps/plugin-fs');
    const { join } = await import('@tauri-apps/api/path');

    console.log('插件加载成功，打开文件对话框...');

    const selected = await open({
      multiple: false,
      filters: [
        { name: '小说文件', extensions: ['txt', 'epub'] },
        { name: '纯文本', extensions: ['txt'] },
        { name: 'EPUB 电子书', extensions: ['epub'] },
      ],
    });

    console.log('选择的文件:', selected);

    if (!selected) {
      throw new Error('未选择文件');
    }

    const originalName = selected.split(/[/\\]/).pop();
    const extension = (originalName.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    const baseName = originalName.replace(/\.[^.]+$/, '');

    let content = '';
    let chapters = null;
    let author = '';
    let name = baseName;
    let format = extension || 'txt';

    if (extension === 'epub') {
      console.log('开始解析 EPUB...');
      const { readFile } = await import('@tauri-apps/plugin-fs');
      const bytes = await readFile(selected);

      let book;
      try {
        book = await parseEpub(bytes);
      } catch (error) {
        throw new Error(`EPUB 解析失败：${error.message}`);
      }

      content = book.text;
      chapters = book.chapters;
      author = book.author;
      if (book.title) name = book.title;
      format = 'epub';
      console.log(`EPUB 解析完成，共 ${chapters.length} 章，${content.length} 字`);
    } else if (extension === 'txt' || extension === '') {
      console.log('开始读取文件内容...');
      content = await readTextSmart(selected);
      console.log('文件读取成功，大小:', content.length, '字符');
      format = 'txt';
    } else {
      throw new Error(`暂不支持 .${extension} 格式，请导入 .txt 或 .epub 文件`);
    }

    if (!content || !content.trim()) {
      throw new Error('文件内容为空，无法导入');
    }

    // 便携版：正文和书目都放在 exe 同级的 data 目录，整个文件夹拷走就能用
    const booksDir = await resolveBooksDir();

    // 确保 books 目录存在
    const booksDirExists = await exists(booksDir);
    if (!booksDirExists) {
      console.log('创建 books 目录:', booksDir);
      await mkdir(booksDir, { recursive: true });
    }

    // 生成唯一的文件名（使用时间戳）；EPUB 统一存为解析后的纯文本
    const timestamp = Date.now();
    const savedFileName =
      format === 'epub'
        ? `${timestamp}_${sanitizeFileName(name)}.txt`
        : `${timestamp}_${originalName}`;
    const savedPath = await join(booksDir, savedFileName);

    // 将文件内容写入数据目录
    console.log('保存文件到:', savedPath);
    await writeTextFile(savedPath, content);
    console.log('文件保存成功');

    // 便携版存相对路径：换台电脑把文件夹拷过去，书还能找到
    const storedPath = isPortable() ? `data/books/${savedFileName}` : savedPath;

    return {
      path: storedPath,
      content,
      name,
      chapters,
      author,
      format,
    };
  } catch (error) {
    console.error('打开文件失败，详细错误:', error);
    console.error('错误类型:', error.constructor.name);
    console.error('错误消息:', error.message);
    console.error('错误堆栈:', error.stack);
    throw error;
  }
}

/**
 * 清理文件名中 Windows 不允许的字符
 * @param {string} name
 * @returns {string}
 */
function sanitizeFileName(name) {
  const cleaned = (name || '未命名')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || '未命名';
}

/**
 * 打开文件夹选择对话框
 * @returns {Promise<string>} 选择的文件夹路径
 */
export async function openFolderDialog() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');

    const selected = await open({
      directory: true,
      multiple: false,
    });

    if (!selected) {
      throw new Error('未选择文件夹');
    }

    return selected;
  } catch (error) {
    console.error('打开文件夹失败:', error);
    throw error;
  }
}

/**
 * 解析书籍信息
 * @param {string} content - 书籍内容
 * @param {string} fileName - 文件名
 * @returns {Object} 书籍信息
 */
export function parseBookInfo(content, fileName) {
  const lines = content.split('\n').filter(line => line.trim());
  const wordCount = content.length;

  return {
    title: fileName,
    wordCount,
    lineCount: lines.length,
    addedAt: Date.now(),
  };
}
