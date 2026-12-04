# NoteBook

<p align="center">
  <img src="docs/readme-hero.png" alt="NoteBook" width="280" />
</p>

<p align="center">
  一款注重隐私的<strong>本地笔记</strong>桌面应用，数据保存在本机，离线可用。
</p>

---

## 简介

**NoteBook** 使用 [Tauri 2](https://v2.tauri.app/) 与 [Vue 3](https://vuejs.org/) 构建，提供文件夹整理、富文本编辑、收藏、废纸篓与 `.tbook` 备份导入导出。无账号、无云端依赖，适合作为个人知识库与日常记录工具。

## 功能亮点

- **本地优先**：SQLite 存储，数据目录由系统应用数据路径管理（见下方「数据存储」）。
- **文件夹与排序**：根级文件夹、笔记拖拽排序、在文件夹间移动。
- **富文本**：基于 Tiptap 的编辑器，适合文章与轻量排版。
- **收藏与筛选**：星标收藏；列表支持按更新时间/标题排序，以及「仅显示有正文字数」等筛选（文件夹内默认保持手动排序）。
- **废纸篓**：删除先入篓，文件夹以单行展示并显示内含笔记数量；**30 天**后自动永久清除；支持恢复。
- **字数统计**：列表展示可统计正文字数（排除图片、音视频、嵌入页、代码块等后的纯文本，不计空白）。
- **备份格式 `.tbook`**：ZIP 包内 JSON，便于迁移；**导出不包含废纸篓**内容。

## 技术栈

| 层级 | 技术 |
|------|------|
| 桌面壳 | Tauri 2 |
| 前端 | Vue 3、TypeScript、Vite |
| 编辑器 | Tiptap 3 |
| 数据 | SQLite（`rusqlite`） |

## 环境要求

- **Node.js** ≥ 20
- **Rust** 稳定版（[`rustup`](https://rustup.rs/)）
- 平台相关依赖见 [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)

## 开发与构建

```bash
# 安装依赖
npm install

# 仅前端开发（浏览器）
npm run dev

# 桌面端开发（需本机 Rust 环境）
npm run dev:tauri

# 类型检查 + 前端生产构建
npm run build

# 打包桌面应用（macOS）
npm run build:mac

# 打包桌面应用（Windows，需在 Windows 系统上运行）
npm run build:win
```

**Windows 构建说明**：
- 在 Windows 系统上可直接运行 `npm run build:win`
- 在 macOS/Linux 上需要使用 GitHub Actions 或 Docker 交叉编译
- 详细构建指南见 [BUILD_WINDOWS.md](./BUILD_WINDOWS.md)

### 应用图标

打包图标由 `public/screen.png` 一键重建：`npm run icons:rebuild`。生成流程与 macOS 程序坞「棋盘格/白底」（假透明）排查见 [docs/ICONS.md](docs/ICONS.md)。

## 数据存储

- **macOS**：`~/Library/Application Support/com.tal.notebook/`（或对应 `data_local_dir` 下的 `com.tal.notebook/notebook.db`）。
- 卸载应用不会自动删除数据库；备份请使用应用内 **导出 .tbook**。

## 开源许可

本项目以 **MIT License** 开源（见仓库内 `LICENSE` 文件）。第三方依赖各自遵循其许可证。

## 致谢

- [Tauri](https://github.com/tauri-apps/tauri)
- [Vue.js](https://github.com/vuejs/core)
- [Tiptap](https://github.com/ueberdosis/tiptap)

---

<p align="center">
  若本项目对你有帮助，欢迎 Star 与 PR。
</p>
