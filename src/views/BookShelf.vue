<template>
  <div class="bookshelf">
    <!-- 标题栏：整条都是拖动区，窗口再窄也保留固定高度，鼠标随便按住哪里都能拖 -->
    <div class="titlebar" data-tauri-drag-region>
      <div class="window-controls">
        <button class="window-btn minimize-btn" @click="minimizeWindow" title="最小化">−</button>
        <button class="window-btn maximize-btn" @click="toggleMaximize" title="最大化">□</button>
        <button class="window-btn close-btn" @click="closeWindow" title="关闭">×</button>
      </div>
    </div>

    <!-- 工具栏：置顶、导入、设置放在标题栏下方，不占用拖动区 -->
    <div class="toolbar">
      <h1 class="page-title">我的书架</h1>
      <div class="header-actions">
        <button class="opacity-toggle-btn" @click="toggleOpacity" :title="isFullOpacity ? '恢复透明度' : '完全不透明'">
          ☀️
        </button>
        <button
          class="pin-btn"
          :class="{ active: isAlwaysOnTop }"
          @click="toggleAlwaysOnTop"
          :title="isAlwaysOnTop ? '取消窗口置顶' : '窗口置顶'"
        >
          📌
        </button>
        <button class="import-btn" @click="importBook" title="导入小说">
          <span class="btn-icon">+</span><span class="btn-label">导入小说</span>
        </button>
        <button class="settings-btn" @click="toggleSettings" title="设置">
          <span class="btn-icon">⚙</span><span class="btn-label">设置</span>
        </button>
      </div>
    </div>

    <!-- 独立的滚动区域：窗口再小也能用滚轮上下浏览书架 -->
    <div class="shelf-body">
      <div v-if="books.length === 0" class="empty-state">
        <div class="empty-icon">📚</div>
        <p>书架空空如也</p>
        <p class="empty-hint">点击"导入小说"添加你的第一本书</p>
      </div>

      <div v-else class="book-grid">
        <BookCard
          v-for="book in books"
          :key="book.id"
          :book="book"
          @open="openBook"
          @delete="deleteBook"
        />
      </div>
    </div>

    <div v-if="loading" class="loading-overlay">
      <div class="loading-spinner"></div>
      <p>正在解析小说...</p>
    </div>

    <SettingsPanel
      :is-open="showSettings"
      @close="showSettings = false"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import { getCurrentWindow } from '@tauri-apps/api/window';
import BookCard from '../components/BookCard.vue';
import SettingsPanel from '../components/SettingsPanel.vue';
import { storage } from '../utils/storage.js';
import { openFileDialog } from '../utils/fileParser.js';
import { detectChapters } from '../utils/chapterDetector.js';
import { setWindowAlwaysOnTop } from '../utils/windowActions.js';
import { resolveStoredPath } from '../utils/persist.js';
import { sortBooks, getRecentTime } from '../utils/bookSorter.js';

const emit = defineEmits(['openReader']);

const books = ref([]);
const loading = ref(false);
const showSettings = ref(false);
const isFullOpacity = ref(false);
const previousOpacity = ref(null);
const isAlwaysOnTop = ref(storage.getSettings().alwaysOnTop);

onMounted(() => {
  loadBooks();
  loadOpacityState();
  updateWindowTitle();
  window.addEventListener('booksCleared', loadBooks);
  window.addEventListener('windowTitleChanged', handleWindowTitleChange);
  window.addEventListener('settingsChanged', handleSettingsChange);
});

onUnmounted(() => {
  window.removeEventListener('booksCleared', loadBooks);
  window.removeEventListener('windowTitleChanged', handleWindowTitleChange);
  window.removeEventListener('settingsChanged', handleSettingsChange);
});

function handleSettingsChange() {
  isAlwaysOnTop.value = storage.getSettings().alwaysOnTop;
  // 排序方式可能在设置里被改过，重新排一次
  loadBooks();
}

async function toggleAlwaysOnTop() {
  const next = !isAlwaysOnTop.value;
  const success = await setWindowAlwaysOnTop(next);

  if (!success) return;

  isAlwaysOnTop.value = next;
  const settings = storage.getSettings();
  settings.alwaysOnTop = next;
  storage.saveSettings(settings);
  window.dispatchEvent(new Event('settingsChanged'));
}

function loadOpacityState() {
  const state = storage.getOpacityState();
  isFullOpacity.value = state.isFullOpacity;
  previousOpacity.value = state.previousOpacity;
}

function loadBooks() {
  const all = storage.getBooks();
  const lastOpened = storage.getLastOpenedMap();
  const progress = storage.getAllProgress();
  const mode = storage.getSettings().shelfSort || 'recent';

  // 展示用的时间挂在副本上，不回写含章节索引的书目文件。
  // 旧书可能只有阅读进度、没有新的打开记录，两者取较新的那个。
  books.value = sortBooks(
    all.map(book => ({
      ...book,
      lastOpenedAt: Math.max(
        Number(lastOpened[book.id]) || 0,
        Number(progress[book.id] && progress[book.id].updatedAt) || 0
      ),
      recentTime: getRecentTime(book, lastOpened, progress),
    })),
    { mode, lastOpened, progress }
  );
}

async function importBook() {
  try {
    console.log('点击导入按钮');
    loading.value = true;

    console.log('调用 openFileDialog...');
    const { path, content, name, chapters: parsedChapters, author, format } = await openFileDialog();

    console.log('文件对话框返回:', { path, name, format, contentLength: content.length });

    // EPUB 自带目录与精确行号，直接使用；仅当解析结果不足两章时
    // （整本书塞进单个 XHTML 的情况）才回退到正则识别章节
    let chapters = parsedChapters || [];
    console.log(`解析得到的章节数: ${chapters.length}（格式 ${format || 'txt'}）`);

    if (chapters.length <= 1) {
      const detected = detectChapters(content);
      if (detected.length > chapters.length) {
        chapters = detected;
        console.log('回退到章节识别，章节数:', chapters.length);
      }
    }

    // 创建章节索引（不包含内容，只保存位置信息）
    const chapterIndex = chapters.map(ch => ({
      title: ch.title,
      startLine: ch.startLine,
      endLine: ch.endLine,
    }));

    // 创建书籍对象
    const book = {
      id: Date.now().toString(),
      title: name,
      path,
      format: format || 'txt',
      author: author || '',
      wordCount: content.length,
      chapterCount: chapters.length,
      addedAt: Date.now(),
      chapterIndex, // 只保存索引，不保存内容
    };

    console.log('保存书籍:', book.title);
    // 保存书籍
    storage.saveBook(book);

    // 刷新列表
    loadBooks();

    loading.value = false;
    console.log('导入成功！');
  } catch (error) {
    loading.value = false;
    console.error('导入过程出错:', error);
    console.error('错误详情:', {
      message: error.message,
      name: error.name,
      stack: error.stack
    });
    if (error.message !== '未选择文件') {
      alert('导入失败: ' + error.message);
    } else {
      console.log('用户取消了文件选择');
    }
  }
}

function openBook(book) {
  // 打开的瞬间就打点：即使随后强退、没有保存阅读进度，顺序也是对的
  storage.markBookOpened(book.id);
  emit('openReader', book.id);
}

async function deleteBook(bookId) {
  const { ask } = await import('@tauri-apps/plugin-dialog');

  const confirmed = await ask('确定要删除这本书吗？', {
    title: '删除确认',
    kind: 'warning'
  });

  if (!confirmed) {
    return;
  }

  // 获取书籍信息
  const book = storage.getBook(bookId);

  // 删除文件
  if (book && book.path) {
    try {
      const { remove } = await import('@tauri-apps/plugin-fs');
      await remove(await resolveStoredPath(book.path));
      console.log('文件已删除:', book.path);
    } catch (error) {
      console.error('删除文件失败:', error);
      // 即使文件删除失败，也继续删除书籍记录
    }
  }

  // 删除书籍记录
  storage.deleteBook(bookId);
  loadBooks();
}

function toggleSettings() {
  showSettings.value = !showSettings.value;
}

function toggleOpacity() {
  const settings = storage.getSettings();

  if (isFullOpacity.value) {
    // 恢复之前的透明度
    if (previousOpacity.value !== null) {
      settings.backgroundOpacity = previousOpacity.value;
      previousOpacity.value = null;
    }
    isFullOpacity.value = false;
  } else {
    // 保存当前透明度并设置为100%
    previousOpacity.value = settings.backgroundOpacity;
    settings.backgroundOpacity = 100;
    isFullOpacity.value = true;
  }

  // 保存透明度切换状态
  storage.saveOpacityState(isFullOpacity.value, previousOpacity.value);
  storage.saveSettings(settings);
  window.dispatchEvent(new Event('settingsChanged'));
}

async function updateWindowTitle() {
  const settings = storage.getSettings();
  const appWindow = getCurrentWindow();
  console.log('BookShelf - 设置窗口标题:', settings.windowTitle);
  await appWindow.setTitle(settings.windowTitle || '摸鱼神器');
}

async function handleWindowTitleChange(event) {
  const appWindow = getCurrentWindow();
  console.log('BookShelf - 接收到窗口标题更新事件:', event.detail.title);
  await appWindow.setTitle(event.detail.title || '摸鱼神器');
}

// 窗口控制函数
async function minimizeWindow() {
  const appWindow = getCurrentWindow();
  await appWindow.minimize();
}

async function toggleMaximize() {
  const appWindow = getCurrentWindow();
  await appWindow.toggleMaximize();
}

async function closeWindow() {
  const appWindow = getCurrentWindow();
  await appWindow.close();
}
</script>

<style scoped>
.bookshelf {
  /* 固定为一屏高，配合下面的 .shelf-body 形成「头固定、内容滚动」的分栏 */
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  background: transparent;
}

/* 唯一可滚动区域：滚轮、滚动条、触屏拖动都作用在这里 */
.shelf-body {
  flex: 1 1 auto;
  /* flex 子项默认 min-height:auto 会被内容撑开，必须归零才能出现滚动 */
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 24px 40px 40px;
  overscroll-behavior: contain;
}

/* 标题栏：只放窗口控制按钮，剩下横向空间全部是拖动区 */
.titlebar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 34px;
  flex-shrink: 0;
  padding: 0 4px;
  cursor: move;
  user-select: none;
  z-index: 100;
}

/* 工具栏：标题 + 功能按钮，位于标题栏下方，不参与拖动 */
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding: 2px 40px 12px;
  background: transparent;
  z-index: 90;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.page-title {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  color: #333;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.btn-icon {
  display: none;
}

.btn-label {
  white-space: nowrap;
}

.opacity-toggle-btn {
  padding: 12px 16px;
  background: #FFA726;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 20px;
  cursor: pointer;
  transition: background 0.3s, transform 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
}

.opacity-toggle-btn:hover {
  background: #FB8C00;
  transform: scale(1.05);
}

.opacity-toggle-btn:active {
  transform: scale(0.95);
}

.pin-btn {
  padding: 12px 14px;
  background: #FF7043;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 18px;
  cursor: pointer;
  transition: background 0.3s, transform 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pin-btn:hover {
  background: #F4511E;
  transform: scale(1.05);
}

.pin-btn:active {
  transform: scale(0.95);
}

.pin-btn.active {
  background: #D84315;
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.55);
}

.import-btn {
  padding: 12px 24px;
  background: #4CAF50;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 16px;
  cursor: pointer;
  transition: background 0.3s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.import-btn:hover {
  background: #45a049;
}

.settings-btn {
  padding: 12px 24px;
  background: #2196F3;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 16px;
  cursor: pointer;
  transition: background 0.3s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.settings-btn:hover {
  background: #1976D2;
}

.empty-state {
  text-align: center;
  padding: 100px 20px;
  color: #999;
}

.empty-icon {
  font-size: 80px;
  margin-bottom: 20px;
}

.empty-state p {
  font-size: 18px;
  margin: 10px 0;
}

.empty-hint {
  font-size: 14px;
  color: #ccc;
}

.book-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 24px;
}

.loading-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: white;
  z-index: 1000;
}

.loading-spinner {
  width: 50px;
  height: 50px;
  border: 4px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-overlay p {
  margin-top: 20px;
  font-size: 16px;
}

/* 窗口控制按钮 */
.window-controls {
  display: flex;
  align-items: center;
  gap: 0;
}

.window-btn {
  width: 46px;
  height: 32px;
  border: none;
  background: transparent;
  color: #333;
  font-size: 16px;
  cursor: pointer;
  transition: background 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Segoe UI', sans-serif;
}

.window-btn:hover {
  background: rgba(0, 0, 0, 0.1);
}

.minimize-btn {
  font-size: 20px;
  padding-bottom: 4px;
}

.maximize-btn {
  font-size: 14px;
}

.close-btn:hover {
  background: #e81123;
  color: white;
}

/* 窄窗口：优先保证设置、置顶和窗口控制按钮可见 */
@media (max-width: 760px) {
  .toolbar {
    padding: 8px 16px;
  }

  .shelf-body {
    padding: 16px 16px 24px;
  }

  .page-title {
    font-size: 20px;
  }

  .header-actions {
    gap: 8px;
  }

  .import-btn,
  .settings-btn {
    padding: 8px 12px;
    font-size: 14px;
  }

  .opacity-toggle-btn,
  .pin-btn {
    padding: 8px 10px;
    font-size: 16px;
  }

  .window-btn {
    width: 36px;
    height: 30px;
  }
}

@media (max-width: 720px) {
  .page-title {
    display: none;
  }
}

@media (max-width: 640px) {
  .header-actions {
    gap: 6px;
  }

  .btn-label {
    display: none;
  }

  .btn-icon {
    display: inline;
  }

  .import-btn,
  .settings-btn,
  .opacity-toggle-btn,
  .pin-btn {
    width: 34px;
    height: 34px;
    padding: 0;
    font-size: 16px;
  }

  .window-btn {
    width: 32px;
    height: 34px;
  }
}

@media (max-width: 360px) {
  .toolbar {
    padding: 6px 8px;
  }

  .header-actions {
    gap: 4px;
  }

  .import-btn,
  .settings-btn,
  .opacity-toggle-btn,
  .pin-btn {
    width: 30px;
    height: 30px;
    font-size: 15px;
  }

  .window-btn {
    width: 30px;
    height: 30px;
  }
}
</style>
