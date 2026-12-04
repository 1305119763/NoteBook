---
name: disk-cleanup
description: >-
  NoteBook 项目磁盘占用清理规范。在项目体积过大、src-tauri/target 膨胀、
  用户要求清理 debug/构建缓存、或打包前腾空间时使用。
---

# NoteBook 磁盘清理

不要为了「看占用」去递归扫描整个 `src-tauri/target` 或把构建日志贴进对话——那会浪费大量 token。先按下面清单处理。

## 占用常识（不必每次再量）

| 路径 | 典型大小 | 可否删 |
|------|----------|--------|
| `src-tauri/target/`（尤其 `debug/`） | 数 GB～十余 GB | 可删，下次 `npm run dev:tauri` / `cargo build` 会重编 |
| `src-tauri/target/x86_64-pc-windows-*` | 交叉编译缓存 | 可删 |
| `node_modules/` | ~200MB | 一般保留；损坏时再 `rm -rf` + `npm install` |
| `dist/` | 很小 | 可删，前端会重打 |
| `.venv-tmp/` | 无用 | 可删（本仓库不是 Python 应用） |
| `src/`、`src-tauri/src/`、`public/`、`icons/` | 源码与资源 | **禁止删** |

应用运行数据（笔记库、媒体）在系统目录 `com.tal.notebook`，**不在本仓库里**，清理 target 不会丢用户笔记。

## 推荐清理命令

在仓库根目录：

```bash
# 释放 Rust 构建缓存（主因）
(cd src-tauri && cargo clean)

# 可选：前端产物
rm -rf dist

# 可选：误建的 Python venv
rm -rf .venv-tmp
```

不要默认删除 `node_modules`，除非用户明确要求或依赖已坏。

## 代理注意事项

1. **不要**把 `target/`、`node_modules/` 大目录内容读进上下文。
2. 量体积用：`du -sh src-tauri/target node_modules dist`（有限几项），不要 `find target` 全量列表。
3. `.gitignore` 必须包含 `src-tauri/target`，避免误提交。
4. 清理后提醒用户：下次开发/打包会重新编译，首次变慢属正常。
5. 交叉编译 Windows（`cargo-xwin`）后再清理，可去掉数 GB 的 `x86_64-pc-windows-*`。

## 与业务代码无关

清理构建缓存不影响：

- 笔记导入导出 `.tbook` / `.media`
- Tauri 命令与前端 `invoke`
- 局域网演示、设置、主题等源码行为
