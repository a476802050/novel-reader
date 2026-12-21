/**
 * 便携版数据存储
 *
 * 目标：整个程序「拷贝走就能用」——数据文件放在 exe 同级的 data 目录，
 * 不写系统 AppData，也不依赖 WebView2 的 localStorage。
 *
 * 结构：
 *   <程序所在目录>/data/store.json     阅读进度、设置、快捷键、窗口状态（小，写得很频繁）
 *   <程序所在目录>/data/library.json   书架清单（含章节索引，可能上 MB，只在书目变化时写）
 *   <程序所在目录>/data/books/*.txt    导入时落盘的正文
 *
 * 书目单独成文件的原因：章节索引很大（几千章的书就是几百 KB 到上 MB），
 * 而滚动阅读时进度每几百毫秒就可能变一次，混在一起会导致频繁重写大文件。
 *
 * 兼容：
 *   - 首次运行时会把旧版 localStorage 里的 novel_reader_* 键迁移过来
 *     （旧书的绝对路径仍然有效，不会丢书）。
 *   - 如果程序目录不可写（比如装在 Program Files），自动退回 AppData + localStorage，
 *     功能不受影响，只是不再便携。
 */

const LS_PREFIX = 'novel_reader_';

// 体积可能很大、写入频率很低的键，单独放一个文件
const SEPARATE_FILE_KEYS = new Set(['novel_reader_books']);

let cache = new Map();
let baseDir = null;
let dataDir = null;
let storeFile = null;
let libraryFile = null;
let usingFile = false;
let saveTimer = null;
let flushing = Promise.resolve();
const dirtyFiles = new Set();
const lastWritten = new Map();

/** 存储是否已切到程序同级的 data 目录 */
export function isPortable() {
  return usingFile;
}

/** 数据目录（便携模式下是 <程序目录>/data，否则是 null） */
export function getPortableDataDir() {
  return dataDir;
}

/** 数据文件路径，调试用 */
export function getStoreFilePath() {
  return storeFile;
}

function fileForKey(key) {
  return SEPARATE_FILE_KEYS.has(key) ? libraryFile : storeFile;
}

function collectFor(file) {
  const result = {};
  for (const [key, value] of cache) {
    if (fileForKey(key) === file) result[key] = value;
  }
  return result;
}

function serialize(file) {
  return JSON.stringify(collectFor(file), null, 2);
}

/**
 * 启动时调用一次，必须在挂载 Vue 之前 await 完成。
 * 读取数据文件到内存，并接管后续读写。
 */
export async function initStore() {
  let step = 'start';
  try {
    step = 'import';
    const { resourceDir, join } = await import('@tauri-apps/api/path');
    const { exists, mkdir, readTextFile, writeTextFile } = await import('@tauri-apps/plugin-fs');

    // 注意：不能用 executableDir()，dirs 库在 Windows 上对它返回 "unknown path"。
    // resourceDir() 在便携 exe 与 NSIS 安装下都指向程序所在目录。
    step = 'resourceDir';
    baseDir = await resourceDir();
    dataDir = await join(baseDir, 'data');
    storeFile = await join(dataDir, 'store.json');
    libraryFile = await join(dataDir, 'library.json');

    step = 'mkdir';
    if (!(await exists(dataDir))) {
      await mkdir(dataDir, { recursive: true });
    }

    step = 'read';
    let loaded = {};
    for (const file of [storeFile, libraryFile]) {
      if (!(await exists(file))) continue;
      try {
        const raw = await readTextFile(file);
        const parsed = raw ? JSON.parse(raw) : {};
        loaded = { ...loaded, ...parsed };
      } catch (error) {
        console.error('[store] 数据文件解析失败:', file, error);
      }
    }

    // 合并旧版 localStorage 数据：文件里的键优先，缺的从 localStorage 补
    const migrated = diffFromLocalStorage(loaded);
    for (const [key, value] of Object.entries(loaded)) {
      cache.set(key, value);
    }
    for (const [key, value] of Object.entries(migrated)) {
      cache.set(key, value);
    }

    // 旧版正文散落在 AppData，搬进 data/books，这样整个文件夹才能真的带走
    step = 'migrate-books';
    try {
      await migrateBooksToPortable(dataDir);
    } catch (error) {
      console.warn('[store] 旧书迁移失败，保留原路径:', error);
      try {
        localStorage.setItem('debug_migrate_error', String((error && error.message) || error));
      } catch (e) {
        /* 忽略 */
      }
    }

    // 先做一次真实写入：目录不可写（比如装在 Program Files）时这里会抛错，
    // 直接回退到 localStorage，避免「看起来在存、实际没写进去」
    step = 'write';
    for (const file of [storeFile, libraryFile]) {
      const payload = serialize(file);
      await writeTextFile(file, payload);
      lastWritten.set(file, payload);
    }

    usingFile = true;
    console.log('[store] 便携数据目录就绪:', dataDir);
  } catch (error) {
    usingFile = false;
    cache = new Map();
    console.warn('[store] 程序目录不可写，回退到 AppData + localStorage:', error);
    // 排障用：记录失败环节，可在 WebView2 的 localStorage 里查到 debug_init_error
    try {
      localStorage.setItem(
        'debug_init_error',
        JSON.stringify({
          step,
          message: String((error && error.message) || error),
          dataDir,
        })
      );
    } catch (e) {
      /* 忽略 */
    }
  }

  // 关窗 / 切后台时补一次落盘，减少进度丢失
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }
}

/**
 * 把旧版留在 AppData 的正文复制进 data/books，并把书籍记录改成相对路径。
 * 这样「整个文件夹拷走」才算真的完整；源文件保留不删，出问题还能回退。
 */
async function migrateBooksToPortable(dataDir) {
  const raw = cache.get('novel_reader_books');
  if (!raw) return;

  let books;
  try {
    books = JSON.parse(raw);
  } catch (error) {
    return;
  }
  if (!Array.isArray(books) || books.length === 0) return;

  const { exists, mkdir, readFile, writeFile } = await import('@tauri-apps/plugin-fs');
  const { join, basename } = await import('@tauri-apps/api/path');

  const booksDir = await join(dataDir, 'books');
  let changed = false;

  for (const book of books) {
    const path = book && book.path;
    if (!path) continue;
    // 已经有相对路径（新导入的书）或本来就找不到，跳过
    if (!/^[a-zA-Z]:[\\/]/.test(path)) continue;
    if (!(await exists(path))) continue;

    const fileName = await basename(path);
    const target = await join(booksDir, fileName);

    if (!(await exists(booksDir))) await mkdir(booksDir, { recursive: true });
    if (!(await exists(target))) {
      const bytes = await readFile(path);
      await writeFile(target, bytes);
    }

    book.path = `data/books/${fileName}`;
    changed = true;
  }

  if (changed) {
    cache.set('novel_reader_books', JSON.stringify(books));
    console.log('[store] 已把旧书正文迁入 data/books，共', books.length, '本');
  }
}

/** 找出 localStorage 里存在、但数据文件里没有的键 */function diffFromLocalStorage(loaded) {
  const result = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(LS_PREFIX)) continue;
      if (key in loaded) continue;
      const value = localStorage.getItem(key);
      if (value !== null) result[key] = value;
    }
  } catch (error) {
    console.warn('[store] localStorage 不可读，跳过迁移');
  }
  return result;
}

export function getItem(key) {
  if (usingFile) {
    return cache.has(key) ? cache.get(key) : null;
  }
  return localStorage.getItem(key);
}

export function setItem(key, value) {
  if (usingFile) {
    cache.set(key, value);
    dirtyFiles.add(fileForKey(key));
    scheduleSave();
    return;
  }
  localStorage.setItem(key, value);
}

export function removeItem(key) {
  if (usingFile) {
    cache.delete(key);
    dirtyFiles.add(fileForKey(key));
    scheduleSave();
    return;
  }
  localStorage.removeItem(key);
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 250);
}

/** 立即落盘；写入串行化，且内容没变就跳过 */
export function flush() {
  if (!usingFile || !storeFile) return Promise.resolve();

  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  const targets = dirtyFiles.size > 0 ? Array.from(dirtyFiles) : [storeFile, libraryFile];
  dirtyFiles.clear();

  const payloads = targets.map((file) => [file, serialize(file)]);

  flushing = flushing
    .catch(() => {})
    .then(async () => {
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      for (const [file, payload] of payloads) {
        if (lastWritten.get(file) === payload) continue;
        try {
          await writeTextFile(file, payload);
          lastWritten.set(file, payload);
        } catch (error) {
          console.error('[store] 写入失败:', file, error);
          dirtyFiles.add(file); // 下次再试
        }
      }
    });

  return flushing;
}

/**
 * 正文目录：便携模式下是 <程序目录>/data/books，否则退回 AppData/books。
 */
export async function resolveBooksDir() {
  const { join, appDataDir } = await import('@tauri-apps/api/path');
  if (usingFile && dataDir) return join(dataDir, 'books');
  const appData = await appDataDir();
  return join(appData, 'books');
}

/**
 * 把书籍记录里的相对路径还原成绝对路径。
 * 便携版存的是 data/books/xxx.txt，这样整个文件夹拷到别的电脑也能找到书。
 */
export async function resolveStoredPath(path) {
  if (!path) return path;
  // Windows 盘符路径或 Unix 绝对路径，原样返回（兼容旧数据）
  if (/^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('/') || path.startsWith('\\\\')) {
    return path;
  }
  const { join, resourceDir } = await import('@tauri-apps/api/path');
  const base = baseDir || (await resourceDir());
  return join(base, path);
}
