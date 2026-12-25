// Windows 系统级窗口背景特效（DWM 合成）
// 由 Windows 在系统合成层完成模糊，应用自身不抓屏、不逐帧计算。
// 拖动/缩放窗口时自动暂停特效，避免 DWM 每帧重算导致掉帧；停手后自动恢复。
import { getCurrentWindow, Effect } from '@tauri-apps/api/window';

let desiredMode = null; // 用户设置的模式：solid / blur / acrylic / mica
let activeMode = null;  // 当前实际生效的模式（拖动暂停时为 null）
let suspended = false;  // 是否处于拖动/缩放暂停状态
let queue = Promise.resolve();

async function applyEffect(mode) {
  // 串行化 IPC，避免暂停与恢复请求乱序
  queue = queue.then(async () => {
    const win = getCurrentWindow();
    switch (mode) {
      case 'blur':
        // 旧版 DWM BlurBehind：Win7/10/11(22H1) 支持，无噪点无放大采样，比 Acrylic 轻
        await win.setEffects({ effects: [Effect.Blur] });
        break;
      case 'acrylic':
        await win.setEffects({ effects: [Effect.Acrylic] });
        break;
      case 'mica':
        // Win11 用 Mica（只模糊壁纸、最省电），Win10 自动回退到轻量模糊
        await win.setEffects({ effects: [Effect.Mica, Effect.Blur] });
        break;
      default:
        await win.clearEffects();
        break;
    }
    activeMode = mode;
  }).catch((error) => {
    console.error('应用窗口背景特效失败:', error);
  });
  return queue;
}

function syncEffect() {
  const target = suspended ? null : desiredMode;
  if (activeMode === target) return queue;
  return applyEffect(target);
}

export async function applyBackgroundMode(mode, force = false) {
  desiredMode = mode;
  if (force) activeMode = null;
  return syncEffect();
}

// 由窗口 onMoved/onResized 事件调用：拖动/缩放期间暂停模糊，停手后恢复
// 复用现有窗口事件监听，不额外注册 IPC 订阅
let resumeTimer = null;
export function pauseDragEffect(resumeDelay = 260) {
  if (!suspended && desiredMode && desiredMode !== 'solid') {
    suspended = true;
    syncEffect(); // 拖动期间只调用一次 clearEffects，不做逐帧更新
  }
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    suspended = false;
    syncEffect();
  }, resumeDelay);
}
