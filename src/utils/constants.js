// 常量配置

// 章节识别正则表达式
// 中文数字里「零」有多种写法：零 / 〇(U+3007) / ○(U+25CB)，古籍与电子书都很常见
const CN_NUM = '[一二三四五六七八九十百千零两〇○]';

export const CHAPTER_PATTERNS = [
  // 中文章节：第一章、第1章、第一百章、第一回、第3节 等
  new RegExp(`^第${CN_NUM}*[\\d]*[章回節节幕].*`),
  // 英文章节：Chapter 1、Chapter One等
  /^Chapter\s+[\dA-Za-z]+.*/i,
  // 纯数字章节：001、1.、1、等
  /^\d{1,4}[\.、\s].*/,
  // 卷+章节：第一卷 第一章
  new RegExp(`^第${CN_NUM}+卷\\s*第${CN_NUM}+[章回節节幕].*`),
];

// 默认字体配置
export const DEFAULT_FONTS = [
  { label: '霞鹜文楷 GB（内置）', value: "'霞鹜文楷 GB', 'LXGW WenKai GB', '霞鹜文楷 GB 轻便版', 'LXGW WenKai GB Lite', 'NR WenKai GB Lite', KaiTi, serif" },
  { label: '宋体', value: 'SimSun, serif' },
  { label: '黑体', value: 'SimHei, sans-serif' },
  { label: '楷体', value: 'KaiTi, serif' },
  { label: '微软雅黑', value: 'Microsoft YaHei, sans-serif' },
  { label: '系统默认', value: 'system-ui, -apple-system, sans-serif' },
];

// 默认背景颜色预设
export const DEFAULT_BG_COLORS = [
  { label: '米白', value: '#F5F5DC' },
  { label: '护眼绿', value: '#C7EDCC' },
  { label: '淡黄', value: '#FFF8DC' },
  { label: '浅灰', value: '#F0F0F0' },
  { label: '纯白', value: '#FFFFFF' },
  { label: '深灰', value: '#2F2F2F' },
  { label: '纯黑', value: '#000000' },
];

// 默认字体颜色预设
export const DEFAULT_TEXT_COLORS = [
  { label: '黑色', value: '#000000' },
  { label: '深灰', value: '#333333' },
  { label: '中灰', value: '#666666' },
  { label: '浅灰', value: '#999999' },
  { label: '白色', value: '#FFFFFF' },
  { label: '深蓝', value: '#1E3A8A' },
  { label: '深绿', value: '#166534' },
];

// 默认阅读设置
export const DEFAULT_SETTINGS = {
  fontSize: 18,
  fontFamily: 'Microsoft YaHei, sans-serif',
  fontWeight: 'normal',
  lineHeight: 1.8,
  paragraphSpacing: 15,
  backgroundColor: '#F5F5DC',
  backgroundMode: 'solid', // solid 纯色半透明 / blur 轻量毛玻璃 / acrylic 强毛玻璃 / mica 云母
  backgroundOpacity: 100,
  textColor: '#333333', // 文字颜色
  textOpacity: 100, // 文字透明度
  booksPath: './books', // 默认小说存储路径
  windowTitle: '摸鱼神器', // 窗口标题
  alwaysOnTop: false, // 窗口是否置顶
  shelfSort: 'recent', // 书架排序方式：recent 最近打开 / added 添加顺序 / title 书名
};

// 书架排序方式选项
export const SHELF_SORT_OPTIONS = [
  { label: '最近打开', value: 'recent' },
  { label: '添加顺序', value: 'added' },
  { label: '书名', value: 'title' },
];

// 背景模式选项（毛玻璃由 Windows DWM 系统合成，拖动时自动暂停以保证流畅）
export const BACKGROUND_MODE_OPTIONS = [
  { label: '纯色半透明（零开销）', value: 'solid' },
  { label: '轻量毛玻璃（推荐，拖动流畅）', value: 'blur' },
  { label: '强毛玻璃（效果更浓，拖动可能掉帧）', value: 'acrylic' },
  { label: '云母（Win11 最省电，Win10 回退轻量模糊）', value: 'mica' },
];

// 默认快捷键配置
export const DEFAULT_KEYBINDINGS = {
  prevChapter: 'ArrowLeft',
  nextChapter: 'ArrowRight',
  bossKey: 'Escape',
  toggleOpacity: '',
  pageUp: 'PageUp',
  pageDown: 'PageDown'
};

// 快捷键显示名称映射
export const KEY_DISPLAY_NAMES = {
  'ArrowLeft': '←',
  'ArrowRight': '→',
  'ArrowUp': '↑',
  'ArrowDown': '↓',
  'Escape': 'Esc',
  'Enter': 'Enter',
  'Space': 'Space',
  'Tab': 'Tab',
  'Backspace': 'Backspace',
  'Delete': 'Delete',
  'Home': 'Home',
  'End': 'End',
  'PageUp': 'Page Up',
  'PageDown': 'Page Down',
  '': '未绑定'
};

// 存储键名
export const STORAGE_KEYS = {
  BOOKS: 'novel_reader_books',
  SETTINGS: 'novel_reader_settings',
  READING_PROGRESS: 'novel_reader_progress',
  KEYBINDINGS: 'novel_reader_keybindings',
  OPACITY_STATE: 'novel_reader_opacity_state',
  WINDOW_STATE: 'novel_reader_window_state',
  LAST_OPENED: 'novel_reader_last_opened',
};
