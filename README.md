# 摸鱼阅读器 · 增强分支 (Novel Reader+)

一款基于 Tauri + Vue 3 的本地小说阅读器。在保留原版「摸鱼」特色（窗口透明、老板键、自定义快捷键）的基础上，这个分支补齐了 EPUB 导入、真便携存储、内置霞鹜文楷、书架最近打开排序和毛玻璃背景模式，更适合放在 U 盘里随身带着看。

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform](https://img.shields.io/badge/platform-Windows-lightgrey.svg)
![Tauri](https://img.shields.io/badge/Tauri-2.x-blue.svg)
![Vue](https://img.shields.io/badge/Vue-3.x-green.svg)

## 关于本分支

> 本仓库是 [02liu/novel-reader](https://github.com/02liu/novel-reader) `v1.0.6`（2026-10-18）的**个人增强分支（非官方）**，由 a476802050 维护，当前版本 `v1.1.0`。原项目由 Vionkashi 开发，采用 MIT License（`Copyright (c) 2026 Vionkashi`）；原 LICENSE 与版权声明完整保留，本分支新增代码同样按 MIT 许可提供。本分支与上游作者无关联，也不代表官方版本。

相对上游 `v1.0.6`，我在这里做了这些改动：

| 改动 | 说明 |
|---|---|
| EPUB 导入 | 新增零依赖 ZIP / EPUB 解析器，支持 EPUB 2/3、OPF / NCX / nav 目录、编码自动识别与硬折行合并 |
| 真·便携模式 | 书架、进度与书籍正文改存 exe 同级 `data/`，旧版 localStorage 数据自动迁移 |
| 内置霞鹜文楷 GB | 内置轻便版 Regular 字体（SIL OFL 1.1，官方原文件未修改），许可见下方「第三方资源」 |
| 书架按最近打开排序 | 轻量时间戳存 `store.json`，不改动含章节索引的书目文件；可在设置里切回添加顺序或按书名排 |
| 背景模糊模式 | 调用 Windows DWM 系统合成，提供轻量毛玻璃 / 强毛玻璃 / 云母；拖动缩放时自动暂停模糊，保证流畅 |
| 悬浮菜单与面板磨砂 | 顶部工具栏、阅读器顶栏、设置抽屉、目录抽屉和快捷键弹窗均有独立磨砂底色与边框，不再与正文混色 |
| 窗口与布局 | 修复最小化时写入伪坐标导致窗口尺寸不记忆；置顶 / 导入 / 设置下移到标题栏下方；书架改为独立滚动区 |
| 章节识别与测试 | 扩展章节正则（回 / 節 / 幕、`○` 作零等）；新增 `tests/` 下的解析单测与体检脚本 |

## 特色功能

- 🎭 **窗口透明 / 毛玻璃** - 支持背景透明度调节，可开启系统级毛玻璃模糊背后窗口，复杂背景上也能清晰阅读
- 🚨 **老板键** - 一键隐藏/最小化窗口，快速切换
- ⌨️ **自定义快捷键** - 所有操作均可自定义快捷键
- 📖 **智能章节识别** - 自动识别多种章节格式
- 📚 **EPUB 支持** - 直接导入 EPUB 电子书，按书籍自带目录切分章节
- 💾 **阅读进度记忆** - 自动保存阅读位置，下次打开继续阅读
- 🎨 **高度可定制** - 字体、颜色、间距等均可自由调整
- 🪟 **无边框窗口** - 简洁美观，可自由调整大小

## 功能详解

### 📚 书架管理

| 功能 | 说明 |
|------|------|
| 导入小说 | 支持导入 `.txt` 与 `.epub` 格式的小说文件 |
| 书籍列表 | 显示所有已导入的书籍，包含书名和章节数 |
| 删除书籍 | 支持删除单本书籍（同时删除本地缓存文件） |
| 清除缓存 | 一键清除所有已导入的小说文件 |

### 📖 阅读功能

| 功能 | 说明 |
|------|------|
| 章节导航 | 左侧滑出式章节目录，支持快速跳转 |
| 上/下一章 | 支持按钮点击和快捷键切换章节 |
| 翻页 | 支持 Page Up / Page Down 快速翻页 |
| 进度保存 | 自动记录当前章节和滚动位置 |

### ⚙️ 设置选项

#### 字体设置

| 设置项 | 范围/选项 | 默认值 |
|--------|----------|--------|
| 字体大小 | 12px - 32px | 18px |
| 字体类型 | 霞鹜文楷 GB（内置）、宋体、黑体、楷体、微软雅黑、系统默认 | 微软雅黑 |
| 字体粗细 | 正常、加粗 | 正常 |
| 行间距 | 1.0 - 3.0 | 1.8 |
| 段落间距 | 0px - 30px | 15px |

#### 颜色设置

| 设置项 | 预设选项 | 默认值 |
|--------|----------|--------|
| 背景颜色 | 米白、护眼绿、淡黄、浅灰、纯白、深灰、纯黑 + 自定义 | 米白 (#F5F5DC) |
| 字体颜色 | 黑色、深灰、中灰、浅灰、白色、深蓝、深绿 + 自定义 | 深灰 (#333333) |

#### 透明度设置

| 设置项 | 范围 | 说明 |
|--------|------|------|
| 背景透明度 | 0% - 100% | 控制整体窗口背景的透明程度 |
| 字体透明度 | 0% - 100% | 控制文字的透明程度 |

> 💡 **提示**：将背景透明度调低可以透视到桌面或其他窗口，适合"摸鱼"场景

#### 背景模式（v1.0.6-plus-blur 新增）

在「设置 → 背景模式」中选择，模糊由 Windows 系统 DWM 合成，应用自身不抓屏、不逐帧计算：

| 模式 | 说明 |
|------|------|
| 纯色半透明（零开销） | 原来的行为，仅按透明度透出背后内容 |
| 轻量毛玻璃（推荐） | DWM BlurBehind，真正模糊背后其他窗口，Win10 / Win11 均可用，拖动流畅 |
| 强毛玻璃 | DWM Acrylic，模糊更浓，Win10 v1903+ / Win11 22000 拖动或缩放时可能掉帧 |
| 云母 | Win11 专属最省电，只模糊壁纸不模糊其他窗口；Win10 自动回退到轻量毛玻璃 |

拖动或缩放窗口时会自动暂停模糊、停手约 0.26 秒后恢复，避免 DWM 每帧重算造成卡顿。开启模糊后「背景透明度」滑杆变为色调浓度（上限 35%，避免盖住模糊），正文会加轻微阴影提升可读性。

**悬浮菜单与设置面板磨砂（v1.1.0 新增）**：顶部工具栏、阅读器顶栏、设置抽屉、目录抽屉与快捷键弹窗都使用独立的半透明磨砂底色、细边框和阴影，由 WebView 内部 GPU 合成模糊下层书架与正文，不抓屏、不增加系统级开销。毛玻璃模式下为 18px 强磨砂，纯色模式为 10px 轻磨砂。

### ⌨️ 快捷键

| 功能 | 默认快捷键 | 说明 |
|------|-----------|------|
| 上一章 | `←` (左方向键) | 切换到上一章节 |
| 下一章 | `→` (右方向键) | 切换到下一章节 |
| 老板键 | `Esc` | 最小化窗口 |
| 透明切换 | 未绑定 | 快速切换透明/不透明状态 |
| 向上翻页 | `Page Up` | 向上滚动一屏 |
| 向下翻页 | `Page Down` | 向下滚动一屏 |

> 所有快捷键均可在设置面板的「快捷键绑定」中自定义修改

### 📑 章节识别规则

软件支持自动识别以下章节标题格式：

| 格式类型 | 示例 |
|----------|------|
| 中文数字 | `第一章`、`第十二章`、`第一百章` |
| 中文回目 | `第一回`、`第一二○回`、`第3节`（零的 `〇` / `○` 写法都认） |
| 阿拉伯数字 | `第1章`、`第12章`、`第100章` |
| 英文格式 | `Chapter 1`、`Chapter 12`、`Chapter IV`（罗马数字） |
| 纯数字 | `001 标题`、`1. 标题`、`1、标题` |
| 卷+章节 | `第一卷 第一章` |

> 章节目录中的序号会根据章节标题自动提取，无法识别的章节（如"序章"、"作者的话"）显示为 ★
>
> 导入 `.epub` 时不依赖这些规则：章节直接取自书籍自带目录，标题与顺序和官方阅读器一致。
> 只有目录缺失、或整本书只有一章时，才会用上述规则兜底。

## 文件存储

### 便携模式（默认）

程序优先把数据放在**自己所在的目录**，整个文件夹拷到别的电脑 / U 盘也能直接接着用：

```
<exe 所在目录>/
├── novel-reader.exe
└── data/
    ├── store.json      # 阅读进度、设置、快捷键、窗口状态（高频写，体积小）
    ├── library.json    # 书目与章节索引（只在书目变化时写）
    └── books/          # 导入时落盘的正文
        └── 1793753439923_猎魔人.txt
```

首次运行会自动创建 `data/`。如果从旧版本升级，旧的 `localStorage` 数据会自动迁移进数据文件，
留在 AppData 里的旧书也会被复制一份到 `data/books`（源文件保留不删），之后整个文件夹拷到
别的电脑 / U 盘，书架、进度、正文都在。

### 回退模式

如果程序目录不可写（例如装在 `C:\Program Files` 下且没有管理员权限），会自动退回系统目录：

```
Windows: C:\Users\<用户名>\AppData\Roaming\com.mrl.novel-reader\books\
```

此时书目与进度仍写在 WebView2 的 `localStorage` 里，功能不受影响，只是不再便携。

### 配置数据

| 存储键 | 内容 |
|--------|------|
| `novel_reader_books` | 书籍列表信息（含章节索引） |
| `novel_reader_settings` | 阅读器设置 |
| `novel_reader_progress` | 阅读进度 |
| `novel_reader_keybindings` | 快捷键配置 |

## 导入文件规范

### 支持的文件格式

#### `.txt` 纯文本

- **编码**：自动识别 UTF-8 / GBK / GB2312 / UTF-16（无需手动转码）
- **章节来源**：由程序按下方「章节识别规则」用正则匹配

#### `.epub` 电子书

- **兼容版本**：EPUB 2（`toc.ncx` 目录）与 EPUB 3（`nav` 导航文档）
- **章节来源**：优先读取书籍自带的目录，标题与顺序与官方阅读器一致；
  目录缺失时回退到文档内标题，再回退到正则识别
- **导入行为**：解析后会把正文抽成纯文本保存在 `books` 目录（`.txt`），
  原始 EPUB 不会复制，删除书籍时一并清理
- **不支持的**：图片、音视频、脚注弹窗、DRM 加密的电子书（后者本就无法解析）

### 文件要求

1. **文件大小**：建议单个文件不超过 50MB
2. **章节格式**：`.txt` 的章节标题需独占一行，符合上述章节识别规则（`.epub` 不要求）
3. **文件命名**：`.txt` 以文件名作为书籍名称；`.epub` 优先使用书内元数据中的书名

### 示例文件结构

```
第一章 开始的地方

    这是第一章的正文内容...

第二章 新的旅程

    这是第二章的正文内容...
```

## 安装与使用

### 普通用户

本仓库提供**免安装便携版**，源码和构建脚本都在仓库里，可自行构建：

```bash
npm install
npm run tauri build -- --no-bundle
```

构建完成后，把 `src-tauri/target/release/novel-reader.exe` 拷到任意文件夹，双击即可运行
（字体已内置在 exe 中，无需额外文件）；数据会写在 exe 同级的 `data/`，整个文件夹拷到 U 盘或另一台电脑也能接着用。

不想自己构建的话，可以直接下载 [最新 Release](https://github.com/a476802050/novel-reader/releases/latest)
里的便携版 zip（如 `novel-reader-1.1.0-win64-portable.zip`），解压即用。

> 运行环境：Windows 10 1809（build 17763）及以上 64 位系统，需预装
> [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。

### 开发者

如果你想参与开发或自行构建，需要以下环境：

#### 环境要求

- **Node.js** 18.x 或更高版本
- **Rust** 1.70 或更高版本
- **Windows 10/11**

#### 安装 Rust

访问 [Rust 官网](https://www.rust-lang.org/learn/get-started) 下载并安装。

Windows 用户下载 `rustup-init.exe` 运行即可。

安装完成后验证：

```bash
rustc --version
```

#### 开发运行

```bash
# 克隆项目
git clone https://github.com/a476802050/novel-reader.git

# 进入项目目录
cd novel-reader

# 安装依赖
npm install

# 启动开发服务器
npm run tauri dev
```

#### 构建发布版本

```bash
npm run tauri build
```

构建产物位置：

| 类型 | 路径 |
|------|------|
| 可执行文件 | `src-tauri/target/release/novel-reader.exe` |
| MSI 安装包 | `src-tauri/target/release/bundle/msi/` |
| NSIS 安装包 | `src-tauri/target/release/bundle/nsis/` |

#### 测试

EPUB 解析逻辑有独立的 Node 测试，不需要启动 Tauri：

```bash
# 单元测试：真实 EPUB（古登堡）+ 两种合成样书，共 29 项检查
npm test

# 体检脚本：可传入任意 epub 文件，逐本检查章节与正文质量
node tests/check-epub-files.mjs 我的书.epub 另一本.epub
```

## 技术栈

| 技术 | 用途 |
|------|------|
| [Tauri 2.x](https://tauri.app/) | 桌面应用框架 |
| [Vue 3](https://vuejs.org/) | 前端框架 |
| [Vite](https://vitejs.dev/) | 构建工具 |
| [Vue Router](https://router.vuejs.org/) | 路由管理 |
| data/store.json | 便携存储（不可写时回退 localStorage） |

## 项目结构

```
novel-reader/
├── src/                          # Vue 前端代码
│   ├── views/                    # 页面组件
│   │   ├── BookShelf.vue         # 书架页面
│   │   └── Reader.vue            # 阅读器页面
│   ├── components/               # 通用组件
│   │   ├── BookCard.vue          # 书籍卡片
│   │   ├── ChapterNav.vue        # 章节导航
│   │   ├── SettingsPanel.vue     # 设置面板
│   │   ├── KeyBindingsPanel.vue  # 快捷键设置
│   │   └── TitleBar.vue          # 自定义标题栏
│   ├── utils/                    # 工具函数
│   │   ├── constants.js          # 常量配置
│   │   ├── fileParser.js         # 文件解析（txt / epub 导入）
│   │   ├── epubParser.js         # EPUB 解析（OPF / NCX / nav / 正文抽取）
│   │   ├── zipReader.js          # 极简 ZIP 读取器（零依赖解压）
│   │   ├── chapterDetector.js    # 章节识别
│   │   ├── persist.js            # 便携存储（exe 同级 data 目录）
│   │   ├── storage.js            # 数据存储
│   │   ├── bookSorter.js         # 书架排序（最近打开 / 添加顺序 / 书名）
│   │   └── windowEffects.js      # Windows DWM 背景特效与拖动暂停
│   ├── router/                   # 路由配置
│   │   └── index.js
│   ├── App.vue                   # 主组件
│   └── main.js                   # 入口文件
├── src-tauri/                    # Tauri 后端代码
│   ├── src/
│   │   └── main.rs               # Rust 主程序
│   ├── icons/                    # 应用图标
│   └── tauri.conf.json           # Tauri 配置
├── package.json                  # npm 依赖配置
└── README.md                     # 项目说明
```

## 使用截图

![截图1](screenshots/img.png)
![截图2](screenshots/img_1.png)
![截图3](screenshots/img_2.png)
![截图4](screenshots/img_3.png)
![截图5](screenshots/img_4.png)

## 常见问题

### Q: 导入的小说乱码怎么办？

A: 程序会自动识别 UTF-8 / GBK / GB2312 / UTF-16，正常情况无需处理。
如果仍有乱码，多半是文件本身混用了多种编码（例如中转站拼接的 txt），
可以用 [Notepad++](https://notepad-plus-plus.org/) 打开后「转为 UTF-8 编码」再另存。

### Q: 支持 EPUB 吗？导入后为什么没有插图？

A: 支持 EPUB 2 / EPUB 3。本阅读器只渲染纯文本，所以导入时会把 EPUB 的正文
（含书籍自带目录结构）抽成文本保存，插图、样式、脚注弹窗都不会保留。
带 DRM 加密的电子书无法解析（这是加密本身的限制）。

### Q: 导入 EPUB 提示「解析失败」怎么办？

A: 常见原因是文件不完整或加密。可以先确认文件能被其他阅读器（如 Calibre）正常打开；
如果只是想在本书里看，也可以用 Calibre 转成 txt：
`ebook-convert 书名.epub 书名.txt`。

### Q: 章节识别不正确怎么办？

A: 请检查小说的章节标题格式是否符合识别规则。章节标题需要独占一行，且符合常见的章节命名格式。

### Q: 如何完全卸载？

A:
1. 删除应用程序
2. 便携版：删除程序目录下的 `data` 文件夹；回退模式：删除 `C:\Users\<用户名>\AppData\Roaming\com.mrl.novel-reader\`
3. 清除浏览器 localStorage（可选）

### Q: 支持 macOS / Linux 吗？

A: 目前仅在 Windows 上测试，理论上 Tauri 支持跨平台，但可能需要调整部分代码。

## 后续计划

- [ ] 全文搜索功能
- [ ] 书签管理
- [ ] 阅读统计
- [ ] 多主题支持
- [ ] macOS / Linux 支持
- [ ] 自动更新功能

## 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建特性分支：`git checkout -b feature/your-feature`
3. 提交更改：`git commit -m 'Add some feature'`
4. 推送分支：`git push origin feature/your-feature`
5. 提交 Pull Request

> 如果你的改动对原项目也有价值，可以直接向上游 [02liu/novel-reader](https://github.com/02liu/novel-reader) 提 PR。

## 许可证

本分支代码基于 [MIT License](LICENSE) 开源，原作者 Vionkashi 的版权声明 `Copyright (c) 2026 Vionkashi` 完整保留；本分支新增代码同样以 MIT 许可提供，可自由使用、修改和分发。字体与测试样书的许可见下方「第三方资源」。

### 第三方资源

| 资源 | 文件 | 许可 | 说明 |
|---|---|---|---|
| 霞鹜文楷 GB 轻便版 v1.530 | `public/fonts/LXGWWenKaiGBLite-Regular.ttf` | [SIL OFL 1.1](public/fonts/OFL.txt) | 来自 [lxgw/LxgwWenKaiGB-Lite](https://github.com/lxgw/LxgwWenKaiGB-Lite)，许可证全文随字体一同分发；字体为官方原文件，未改名、未修改源码、未转换格式 |
| Alice's Adventures in Wonderland | `tests/fixtures/alice.epub` | 公共领域 | Project Gutenberg 文本，仅作 EPUB 解析测试样本 |

## 致谢

感谢所有为本项目提供建议和反馈的用户！

---

**免责声明**：本软件按 MIT 许可提供，不附带任何担保；使用风险由使用者自行承担。请合理安排阅读时间，注意劳逸结合。
