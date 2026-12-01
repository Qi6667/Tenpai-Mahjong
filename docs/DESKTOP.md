# Windows 桌面版

双击 `Tenpai-Mahjong-0.1.0-win-x64.exe` 即可启动，不需要另装 Node.js 或浏览器。

默认连接线上大厅，与网页版使用同一房间服务，需要联网。菜单「牌桌 → 本机牌桌」可打开随 EXE 打包的当前前端及本机房间服务；本机房间和线上房间分别保存。线上连接失败时会转入本机牌桌，可在菜单返回线上大厅。

本机版本仍按原来的真人房间规则运行。程序不会自动补齐电脑玩家。本机服务只监听 `127.0.0.1`，邀请其他电脑对局请使用线上大厅。

本机数据位于 Windows 用户应用数据目录下 `天听 · 友人麻将/rooms`，浏览器会话由 Electron 用户目录保存。移动 EXE 不会覆盖这些数据。临时运行文件由便携版启动器解压；EXE 目录中不需要附带源码或运行时。

菜单支持复制、粘贴、缩放、刷新和全屏。线上与本机模式之间请在结束当前对局后切换。

此构建未配置商业代码签名证书。

## 从 JavaScript/TypeScript 源码重新构建

在 Windows x64、Node.js 22.12 以上的环境运行：

```powershell
npm ci
node node_modules/electron/install.js
npm run desktop:package
```

`desktop:package` 先完成类型检查、前端及服务器构建，再由 JavaScript 脚本 `scripts/build-desktop.mjs` 使用 esbuild 和 electron-builder 输出 `release/` 下的便携 EXE 和 SHA256 文件。`npm run desktop:build` 只生成可由 Electron 启动的暂存目录。

构建仅包含前端资源、打包后的游戏/API/桌面主进程代码及开源许可；不包含开发房间存档、Cloudflare 凭据、`.env` 或 `.local` 目录。

Electron 和 Chromium 的许可位于运行包的 `LICENSE*` 文件；麻将内核、React 和行书字体的许可分别随 `client/THIRD_PARTY_LICENSES.txt`、`client/fonts/OFL-ZhiMangXing.txt` 打包。
