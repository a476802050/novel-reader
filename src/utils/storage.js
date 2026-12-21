import { STORAGE_KEYS, DEFAULT_SETTINGS, DEFAULT_KEYBINDINGS } from './constants.js';
import { getItem, setItem, removeItem } from './persist.js';

/**
 * 存储管理类
 */
class StorageManager {
  /**
   * 获取所有书籍
   * @returns {Array} 书籍列表
   */
  getBooks() {
    const data = getItem(STORAGE_KEYS.BOOKS);
    return data ? JSON.parse(data) : [];
  }

  /**
   * 保存书籍
   * @param {Object} book - 书籍对象
   */
  saveBook(book) {
    const books = this.getBooks();
    const existingIndex = books.findIndex(b => b.id === book.id);

    if (existingIndex >= 0) {
      books[existingIndex] = book;
    } else {
      books.push(book);
    }

    setItem(STORAGE_KEYS.BOOKS, JSON.stringify(books));
  }

  /**
   * 删除书籍
   * @param {string} bookId - 书籍ID
   */
  deleteBook(bookId) {
    const books = this.getBooks();
    const filtered = books.filter(b => b.id !== bookId);
    setItem(STORAGE_KEYS.BOOKS, JSON.stringify(filtered));

    // 同时删除该书的阅读进度与最近打开记录
    this.deleteProgress(bookId);
    const lastOpened = this.getLastOpenedMap();
    if (lastOpened[bookId]) {
      delete lastOpened[bookId];
      setItem(STORAGE_KEYS.LAST_OPENED, JSON.stringify(lastOpened));
    }
  }

  /**
   * 清除所有书籍记录
   */
  clearAllBooks() {
    setItem(STORAGE_KEYS.BOOKS, JSON.stringify([]));
    setItem(STORAGE_KEYS.READING_PROGRESS, JSON.stringify({}));
    setItem(STORAGE_KEYS.LAST_OPENED, JSON.stringify({}));
  }

  /**
   * 获取书籍
   * @param {string} bookId - 书籍ID
   * @returns {Object|null} 书籍对象
   */
  getBook(bookId) {
    const books = this.getBooks();
    return books.find(b => b.id === bookId) || null;
  }

  /**
   * 获取阅读设置
   * @returns {Object} 设置对象
   */
  getSettings() {
    const data = getItem(STORAGE_KEYS.SETTINGS);
    return data ? { ...DEFAULT_SETTINGS, ...JSON.parse(data) } : DEFAULT_SETTINGS;
  }

  /**
   * 保存阅读设置
   * @param {Object} settings - 设置对象
   */
  saveSettings(settings) {
    setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  }

  /**
   * 获取全部阅读进度
   * @returns {Object} { [bookId]: {chapterIndex, scrollPosition, updatedAt} }
   */
  getAllProgress() {
    const data = getItem(STORAGE_KEYS.READING_PROGRESS);
    if (!data) return {};
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
      console.warn('阅读进度解析失败:', error);
      return {};
    }
  }

  /**
   * 获取每本书的最近打开时间
   * @returns {Object} { [bookId]: timestamp }
   */
  getLastOpenedMap() {
    const data = getItem(STORAGE_KEYS.LAST_OPENED);
    if (!data) return {};
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      console.warn('最近打开记录解析失败:', error);
      return {};
    }
  }

  /**
   * 记录一本书被打开。时间戳存在 store.json（小而高频），
   * 不写进含章节索引的 library.json，避免每次点书都重写 MB 级文件。
   * @param {string} bookId - 书籍ID
   */
  markBookOpened(bookId) {
    if (!bookId) return;
    const map = this.getLastOpenedMap();
    map[bookId] = Date.now();
    setItem(STORAGE_KEYS.LAST_OPENED, JSON.stringify(map));
  }

  /**
   * 获取阅读进度
   * @param {string} bookId - 书籍ID
   * @returns {Object|null} 进度对象 {chapterIndex, scrollPosition}
   */
  getProgress(bookId) {
    return this.getAllProgress()[bookId] || null;
  }

  /**
   * 保存阅读进度
   * @param {string} bookId - 书籍ID
   * @param {number} chapterIndex - 章节索引
   * @param {number} scrollPosition - 滚动位置
   */
  saveProgress(bookId, chapterIndex, scrollPosition = 0) {
    const allProgress = this.getAllProgress();

    allProgress[bookId] = {
      chapterIndex,
      scrollPosition,
      updatedAt: Date.now(),
    };

    setItem(STORAGE_KEYS.READING_PROGRESS, JSON.stringify(allProgress));
  }

  /**
   * 删除阅读进度
   * @param {string} bookId - 书籍ID
   */
  deleteProgress(bookId) {
    const allProgress = this.getAllProgress();
    delete allProgress[bookId];
    setItem(STORAGE_KEYS.READING_PROGRESS, JSON.stringify(allProgress));
  }

  /**
   * 获取最近阅读的书籍
   * @returns {Object|null} 书籍对象
   */
  getLastReadBook() {
    const entries = Object.entries(this.getAllProgress());
    if (entries.length === 0) return null;

    // 找到最近更新的进度
    const [bookId] = entries.reduce((latest, current) => {
      return current[1].updatedAt > latest[1].updatedAt ? current : latest;
    });

    return this.getBook(bookId);
  }

  /**
   * 获取快捷键配置
   * @returns {Object} 快捷键配置对象
   */
  getKeyBindings() {
    const data = getItem(STORAGE_KEYS.KEYBINDINGS);
    return data ? { ...DEFAULT_KEYBINDINGS, ...JSON.parse(data) } : DEFAULT_KEYBINDINGS;
  }

  /**
   * 保存快捷键配置
   * @param {Object} keyBindings - 快捷键配置对象
   */
  saveKeyBindings(keyBindings) {
    setItem(STORAGE_KEYS.KEYBINDINGS, JSON.stringify(keyBindings));
  }

  /**
   * 获取透明度切换状态
   * @returns {Object} 透明度状态对象 {isFullOpacity, previousOpacity}
   */
  getOpacityState() {
    const data = getItem(STORAGE_KEYS.OPACITY_STATE);
    return data ? JSON.parse(data) : { isFullOpacity: false, previousOpacity: null };
  }

  /**
   * 保存透明度切换状态
   * @param {boolean} isFullOpacity - 是否为完全不透明
   * @param {number|null} previousOpacity - 之前的透明度值
   */
  saveOpacityState(isFullOpacity, previousOpacity) {
    setItem(STORAGE_KEYS.OPACITY_STATE, JSON.stringify({
      isFullOpacity,
      previousOpacity
    }));
  }

  /**
   * 获取窗口状态
   * @returns {Object|null} 窗口状态对象 {x, y, width, height}
   */
  getWindowState() {
    const data = getItem(STORAGE_KEYS.WINDOW_STATE);
    return data ? JSON.parse(data) : null;
  }

  /**
   * 保存窗口状态
   * @param {Object|null} state - 窗口状态对象 {x, y, width, height} 或 null 清除状态
   */
  saveWindowState(state) {
    if (state === null) {
      removeItem(STORAGE_KEYS.WINDOW_STATE);
    } else {
      setItem(STORAGE_KEYS.WINDOW_STATE, JSON.stringify(state));
    }
  }
}

// 导出单例
export const storage = new StorageManager();
