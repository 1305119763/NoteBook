# 应用图标生成与排查

打包用图标由 **`public/screen.png`** 经 `npm run icons:rebuild` 在本地裁切为正方形、缩放至 1024 后调用 `tauri icon` 生成（中间文件在系统临时目录，不提交仓库；脚本依赖 macOS 的 sips）。

该命令会：裁正方形 → `tauri icon` 生成 `src-tauri/icons/*` → 同步 `docs/readme-hero.png`。界面内 logo 直接使用 `public/screen.png`。

`docs/readme-hero.png` 与 `public/screen.png` 一致，由重建脚本覆盖，供 README 配图。

## macOS 程序坞图标四角出现「棋盘格」或方形白底

那是导出 PNG 时把设计软件里表示透明的棋盘格**栅格化进了像素**（假透明），系统会当真颜色画出来。

处理方式（按优先级）：

1. 换成**带 Alpha 通道、四角无杂色**的源图覆盖 `public/screen.png`，然后在项目根目录执行：

   ```bash
   npm run icons:rebuild
   ```

2. 拿不到新源图时，可先执行 `npm run icons:normalize`（从图像四边 flood-fill，把近似无彩的灰/白「假透明」背景改为真透明，只处理与边框连通的像素，不影响主体彩色），再执行 `npm run icons:rebuild`。处理后请确认图标主体未被误伤。

重建后需重新构建应用（`npm run build:mac`）并重启才能在程序坞看到新图标，旧图标可能被 macOS 缓存。
