<script setup>
import { ref, onMounted, computed } from 'vue';
import { getCurrentWindow, PhysicalPosition, PhysicalSize, availableMonitors } from '@tauri-apps/api/window';
import BookShelf from './views/BookShelf.vue';
import Reader from './views/Reader.vue';
import { storage } from './utils/storage.js';
import { hideToTray, setWindowAlwaysOnTop } from './utils/windowActions.js';
import { applyBackgroundMode, pauseDragEffect } from './utils/windowEffects.js';

const currentView = ref('bookshelf');
const currentBookId = ref(null);
const settings = ref(storage.getSettings());

// 全局背景样式
const globalStyle = computed(() => {
  const rawOpacity = settings.value.backgroundOpacity / 100;
  // 毛玻璃/云母模式下，页面色层只作为色调叠加，避免遮住系统模糊
  const bgOpacity = settings.value.backgroundMode === 'solid'
    ? rawOpacity
    : Math.min(rawOpacity, 0.35);
  const textOpacity = settings.value.textOpacity / 100;
  const isBlurMode = settings.value.backgroundMode !== 'solid';

  // 悬浮菜单 / 设置抽屉的独立磨砂底色：比主背景更实，保证控件清晰
  const panelOpacity = isBlurMode
    ? Math.min(Math.max(rawOpacity, 0.55) + 0.22, 0.85)
    : Math.min(rawOpacity + 0.1, 0.96);

  // 将hex颜色转换为RGB
  const bgRgb = hexToRgb(settings.value.backgroundColor);
  const textRgb = hexToRgb(settings.value.textColor);

  return {
    '--bg-color': `rgba(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}, ${bgOpacity})`,
    '--text-color': `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, ${textOpacity})`,
    '--bg-opacity': bgOpacity,
    '--panel-bg': `rgba(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}, ${panelOpacity})`,
    '--panel-blur': isBlurMode ? 'blur(18px) saturate(1.2)' : 'blur(10px)',
    '--panel-border': isBlurMode ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 0, 0, 0.1)',
  };
});

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : { r: 0, g: 0, b: 0 };
}

// 窗口状态管理
let saveWindowStateTimer = null;
let unlistenMove = null;
let unlistenResize = null;
let unlistenCloseRequested = null;
let keyBindingsPanelOpen = false;
let appliedAlwaysOnTop = null;

// Windows 在窗口被最小化/隐藏时，会把 outerPosition 报成 -32000,-32000、
// outerSize 报成 160x28。这不是真实的窗口几何，绝不能存下来。
function isHiddenGeometry(state) {
  if (!state) return true;
  const { x, y, width, height } = state;
  if (![x, y, width, height].every(Number.isFinite)) return true;
  return x < -30000 || y < -30000 || width < 200 || height < 100;
}

// 判断窗口是否至少有一部分落在某块显示器内（坐标均为物理像素，
// 与 outerPosition / outerSize 一致，也支持负坐标的副屏）
async function isPositionValid(x, y, width, height) {
  if (![x, y, width, height].every(Number.isFinite)) return false;
  if (x < -30000 || y < -30000) return false;

  try {
    const monitors = await availableMonitors();
    if (monitors && monitors.length > 0) {
      const margin = 100;
      return monitors.some((monitor) => {
        const mx = monitor.position.x;
        const my = monitor.position.y;
        const mw = monitor.size.width;
        const mh = monitor.size.height;
        return (
          x + width > mx + margin &&
          x < mx + mw - margin &&
          y + height > my + margin &&
          y < my + mh - margin
        );
      });
    }
  } catch (error) {
    console.warn('获取显示器信息失败，回退到主屏判断:', error);
  }

  // 回退：只用 webview 提供的主屏 CSS 尺寸做宽松判断
  const screenWidth = window.screen.width;
  const screenHeight = window.screen.height;
  return !(x + width < 100 || x > screenWidth - 100 || y + height < 100 || y > screenHeight - 100);
}

async function restoreWindowState() {
  try {
    const appWindow = getCurrentWindow();
    const savedState = storage.getWindowState();

    console.log('尝试恢复窗口状态:', savedState);

    if (!savedState || isHiddenGeometry(savedState)) {
      console.log('没有可用的窗口状态，保持默认窗口');
      return;
    }

    // 尺寸和位置分开判断：位置失效（换了显示器、外接屏拔了）不应该连尺寸一起丢掉
    const width = Math.max(320, Math.round(savedState.width));
    const height = Math.max(100, Math.round(savedState.height));
    await appWindow.setSize(new PhysicalSize(width, height));

    if (await isPositionValid(savedState.x, savedState.y, width, height)) {
      await appWindow.setPosition(new PhysicalPosition(savedState.x, savedState.y));
      console.log('窗口状态已恢复:', { ...savedState, width, height });
    } else {
      console.log('保存的窗口位置无效，只恢复尺寸');
    }
    // 注意：无效状态保留不删。启动时偶发的事件可能写进临时假坐标，
    // 删掉会把用户上次真正调整过的尺寸也一起抹掉。
  } catch (error) {
    console.error('恢复窗口状态失败:', error);
  }
}

async function saveCurrentWindowState() {
  try {
    const appWindow = getCurrentWindow();
    const [position, size, visible, minimized] = await Promise.all([
      appWindow.outerPosition(),
      appWindow.outerSize(),
      appWindow.isVisible().catch(() => true),
      appWindow.isMinimized().catch(() => false),
    ]);

    const state = {
      x: position.x,
      y: position.y,
      width: size.width,
      height: size.height
    };

    // 隐藏 / 最小化 / 启动过渡期间的事件一律不写入，避免污染已保存的状态
    if (!visible || minimized || isHiddenGeometry(state)) {
      console.log('窗口处于隐藏或最小化状态，跳过保存:', state);
      return;
    }

    storage.saveWindowState(state);
    console.log('窗口状态已保存:', state);
  } catch (error) {
    console.error('保存窗口状态失败:', error);
  }
}

// 重置窗口到默认位置和大小
async function resetWindowPosition() {
  try {
    const appWindow = getCurrentWindow();

    // 计算屏幕中心位置
    const screenWidth = window.screen.width;
    const screenHeight = window.screen.height;
    const defaultWidth = 1200;
    const defaultHeight = 800;
    const centerX = Math.floor((screenWidth - defaultWidth) / 2);
    const centerY = Math.floor((screenHeight - defaultHeight) / 2);

    await appWindow.setPosition(new PhysicalPosition(centerX, centerY));
    await appWindow.setSize(new PhysicalSize(defaultWidth, defaultHeight));

    // 保存新的窗口状态
    await saveCurrentWindowState();

    console.log('窗口已重置到默认位置');
  } catch (error) {
    console.error('重置窗口位置失败:', error);
  }
}

function handleWindowStateChange() {
  // 拖动/缩放期间先暂停模糊，避免 DWM 每帧重算导致掉帧
  pauseDragEffect();
  if (saveWindowStateTimer) {
    clearTimeout(saveWindowStateTimer);
  }
  saveWindowStateTimer = setTimeout(() => {
    saveCurrentWindowState();
  }, 500);
}

async function setupWindowListeners() {
  try {
    const appWindow = getCurrentWindow();

    // 监听窗口移动事件
    unlistenMove = await appWindow.onMoved(() => {
      console.log('窗口移动事件触发');
      handleWindowStateChange();
    });

    // 监听窗口大小变化事件
    unlistenResize = await appWindow.onResized(() => {
      console.log('窗口大小变化事件触发');
      handleWindowStateChange();
    });

    // 监听窗口关闭请求事件：隐藏到托盘，不退出应用
    unlistenCloseRequested = await appWindow.onCloseRequested(async (event) => {
      console.log('窗口关闭事件触发,隐藏到托盘');
      event.preventDefault();
      await saveCurrentWindowState();
      await appWindow.hide();
    });

    console.log('窗口事件监听已设置');
  } catch (error) {
    console.error('设置窗口监听失败:', error);
  }
}

// 设置窗口置顶状态，避免重复调用
async function applyAlwaysOnTop(enabled, force = false) {
  if (!force && appliedAlwaysOnTop === enabled) {
    return;
  }

  const success = await setWindowAlwaysOnTop(enabled);
  if (success) {
    appliedAlwaysOnTop = enabled;
  }
}

function isTypingTarget(target) {
  if (!target) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
}

function handleKeyBindingsPanelState(event) {
  keyBindingsPanelOpen = Boolean(event.detail?.isOpen);
}

async function hideWindowToTray() {
  await saveCurrentWindowState();
  await hideToTray();
}

// 监听快捷键
async function handleGlobalKeyPress(event) {
  // Ctrl+Shift+R: 重置窗口位置
  if (event.ctrlKey && event.shiftKey && event.key === 'R') {
    event.preventDefault();
    resetWindowPosition();
    return;
  }

  // 阅读页的快捷键由 Reader.vue 处理，这里只补书架页的老板键
  if (currentView.value !== 'bookshelf') {
    return;
  }

  // 快捷键录制中或正在输入时，不触发老板键
  if (keyBindingsPanelOpen || isTypingTarget(event.target)) {
    return;
  }

  const keyBindings = storage.getKeyBindings();
  if (keyBindings.bossKey && event.key === keyBindings.bossKey) {
    event.preventDefault();
    if (!event.repeat) {
      await hideWindowToTray();
    }
  }
}

onMounted(() => {
  // 监听设置变化
  window.addEventListener('settingsChanged', async () => {
    settings.value = storage.getSettings();
    await applyAlwaysOnTop(settings.value.alwaysOnTop);
    await applyBackgroundMode(settings.value.backgroundMode);
  });

  // 监听全局样式更新（由 toggleOpacity 触发）
  window.addEventListener('globalStyleUpdate', () => {
    settings.value = storage.getSettings();
  });

  // 监听快捷键面板状态，避免录制时误触老板键
  window.addEventListener('keyBindingsPanelState', handleKeyBindingsPanelState);

  // 监听全局快捷键
  window.addEventListener('keydown', handleGlobalKeyPress);

  // 延迟初始化窗口状态管理,避免阻塞主流程
  setTimeout(async () => {
    try {
      await restoreWindowState();
      await setupWindowListeners();
      await applyAlwaysOnTop(storage.getSettings().alwaysOnTop, true);
      await applyBackgroundMode(storage.getSettings().backgroundMode, true);
    } catch (error) {
      console.error('窗口状态管理初始化失败:', error);
    }
  }, 100);
});

function openReader(bookId) {
  currentBookId.value = bookId;
  currentView.value = 'reader';
}

function backToBookshelf() {
  currentView.value = 'bookshelf';
  currentBookId.value = null;
}
</script>

<template>
  <div id="app" :style="globalStyle" :class="{ 'blur-mode': settings.backgroundMode !== 'solid' }">
    <BookShelf
      v-if="currentView === 'bookshelf'"
      @open-reader="openReader"
    />
    <Reader
      v-else-if="currentView === 'reader' && currentBookId"
      :book-id="currentBookId"
      @back="backToBookshelf"
    />
  </div>
</template>

<style>
/* 随程序内置的霞鹜文楷 GB 轻便版（SIL OFL 1.1）。
   用自定义别名，系统若装了完整版会优先使用系统字体，没装才回退到内置字体。 */
@font-face {
  font-family: 'NR WenKai GB Lite';
  src: url('/fonts/LXGWWenKaiGBLite-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html,
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  background: transparent;
  overflow: hidden;
}

#app {
  width: 100%;
  min-height: 100vh;
  background-color: var(--bg-color);
}

/* 毛玻璃模式下给正文加轻微阴影，提高复杂背景上的可读性 */
#app.blur-mode .chapter-text {
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
}

/* 主界面使用全局背景色 */
.bookshelf,
.reader {
  background-color: var(--bg-color) !important;
}

/* 悬浮菜单（顶部工具栏 / 阅读器顶栏）：独立磨砂背景，滚动正文时不会与按钮混在一起 */
.reader-header,
.toolbar {
  background-color: var(--panel-bg) !important;
  backdrop-filter: var(--panel-blur);
  -webkit-backdrop-filter: var(--panel-blur);
  border-bottom: 1px solid var(--panel-border);
}

/* 设置抽屉：模糊下层书架与正文，GPU 合成，开销远低于系统级模糊 */
.settings-panel {
  background-color: var(--panel-bg) !important;
  backdrop-filter: var(--panel-blur);
  -webkit-backdrop-filter: var(--panel-blur);
  border-left: 1px solid var(--panel-border);
  box-shadow: -4px 0 20px rgba(0, 0, 0, 0.16);
}

/* 目录抽屉 */
.chapter-nav {
  background-color: var(--panel-bg) !important;
  backdrop-filter: var(--panel-blur);
  -webkit-backdrop-filter: var(--panel-blur);
  border-right: 1px solid var(--panel-border);
  box-shadow: 4px 0 20px rgba(0, 0, 0, 0.16);
}

/* UI元素使用半透明背景 */
.import-btn,
.action-btn,
.nav-btn {
  background-color: rgba(76, 175, 80, var(--bg-opacity)) !important;
  color: white !important;
}

.settings-btn {
  background-color: rgba(33, 150, 243, var(--bg-opacity)) !important;
  color: white !important;
}

.opacity-toggle-btn {
  background-color: rgba(255, 167, 38, var(--bg-opacity)) !important;
  color: white !important;
}

.keybindings-btn {
  background-color: rgba(33, 150, 243, var(--bg-opacity)) !important;
  color: white !important;
}

.back-btn,
.close-btn,
.reset-btn {
  background-color: rgba(245, 245, 245, var(--bg-opacity)) !important;
  color: #666 !important;
}

.book-card {
  background-color: rgba(255, 255, 255, var(--bg-opacity)) !important;
}

.chapter-item {
  background-color: transparent !important;
}

.chapter-item:hover {
  background-color: rgba(245, 245, 245, var(--bg-opacity)) !important;
}

.chapter-item.active {
  background-color: rgba(227, 242, 253, var(--bg-opacity)) !important;
  color: #1976d2 !important;
}

/* 按钮悬停效果 */
.import-btn:hover,
.action-btn:hover,
.nav-btn:hover:not(:disabled) {
  background-color: #45a049 !important;
}

.settings-btn:hover {
  background-color: #1976D2 !important;
}

.opacity-toggle-btn:hover {
  background-color: #FB8C00 !important;
}

.keybindings-btn:hover {
  background-color: #1976D2 !important;
}

.back-btn:hover,
.close-btn:hover,
.reset-btn:hover {
  background-color: #e0e0e0 !important;
}

/* 滚动条样式 */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: var(--bg-color);
}

::-webkit-scrollbar-thumb {
  background: rgba(136, 136, 136, 0.5);
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgba(85, 85, 85, 0.7);
}
</style>
