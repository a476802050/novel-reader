/**
 * 书架排序（纯函数，不依赖 Vue / Tauri，便于单独测试）
 *
 * 「最近打开」时间戳单独存在 store.json 里，不写进书目文件：
 * 书目含章节索引，动辄上 MB，不该因为点开一本书就重写。
 */

/**
 * 取一本书用于「最近打开」排序的时间。
 * 优先用打开时间戳，其次用旧版阅读进度里的 updatedAt（升级后不丢历史），
 * 两者都没有时用添加时间——刚导入的书自然排在最前。
 */
export function getRecentTime(book, lastOpened = {}, progress = {}) {
  if (!book || !book.id) return 0;
  const opened = Number(lastOpened[book.id]) || 0;
  const saved = Number(progress[book.id] && progress[book.id].updatedAt) || 0;
  const active = Math.max(opened, saved);
  return active > 0 ? active : (Number(book.addedAt) || 0);
}

/**
 * @param {Array} books 书籍列表（不会被修改）
 * @param {Object} opts { mode, lastOpened, progress }
 *   mode: 'recent' 最近打开 | 'added' 添加顺序（保持原数组顺序） | 'title' 书名
 * @returns {Array} 新的已排序数组
 */
export function sortBooks(books, { mode = 'recent', lastOpened = {}, progress = {} } = {}) {
  const list = Array.isArray(books) ? books.slice() : [];
  if (list.length < 2 || mode === 'added') return list;

  if (mode === 'title') {
    return list.sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    );
  }

  return list
    .map((book, index) => ({ book, index, time: getRecentTime(book, lastOpened, progress) }))
    .sort((a, b) =>
      b.time - a.time ||
      (Number(b.book.addedAt) || 0) - (Number(a.book.addedAt) || 0) ||
      a.index - b.index
    )
    .map(entry => entry.book);
}
