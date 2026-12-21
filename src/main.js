import { createApp } from "vue";
import App from "./App.vue";
import { initStore } from "./utils/persist.js";

// 先把数据文件读进内存，再挂载界面：
// storage.js 的读写是同步的，必须在第一次 getSettings() 之前完成初始化
initStore()
  .catch((error) => console.warn("[store] 初始化异常，使用 localStorage:", error))
  .finally(() => {
    createApp(App).mount("#app");
  });
