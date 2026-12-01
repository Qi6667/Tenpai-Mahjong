# 直接部署到 Cloudflare Workers

这条部署路径使用自己的 Cloudflare 账号，发布普通的 `workers.dev` 链接。访客打开游戏不需要 GPT 或 Cloudflare 账号。它独立于现有的 Sites 发布配置，不会修改 `.openai/hosting.json` 或转移旧数据库。

当前游戏地址：https://tenpai-duel.tenpai-duel.workers.dev 。Worker 名称为 `tenpai-duel`，D1 数据库名称为 `tenpai-duel-db`，真实资源 ID 保存在忽略的 `.local/cloudflare/` 中。后续发布直接复用这些配置。

本项目已提供以下快捷命令：

```powershell
npm run cloudflare:check
npm run cloudflare:login
npm run cloudflare:deploy
```

登录使用 Cloudflare 官方设备授权流程和 Windows 凭据管理器，授权范围限于账号/用户读取、Worker 发布和 D1 数据库管理。

构建同时生成两套入口：`dist/server/index.js` 继续内嵌资源，供原 Sites 发布流程使用；`dist/server/cloudflare.js` 只包含服务端代码，供本部署脚本使用。Cloudflare 的 `ASSETS` 绑定从 `dist/static/` 交付前端文件，图片按原文件字节复制，组队和双人插画无需重新压缩或降低画质。生成目录不上传原始 PNG、插画提示词或已替换旧图。

静态请求仍先经过 Worker，再调用 `ASSETS.fetch()`，保留原来的安全响应头、带哈希脚本的长期缓存、页面与插画的重新验证，以及旧 PNG 路径到 WebP 的兼容。`/api/` 路由始终优先进入现有对局处理，数据库和登录方式保持不变。此方式与原内嵌方案一样，静态请求也会占用 Worker 请求额度；没有开通付费资源。

## 部署前准备

1. 注册 Cloudflare 账号并完成账号验证，使用 Workers Free。部署脚本不会升级套餐、添加支付信息或开通付费服务。
2. 在项目目录安装依赖，并使用本机 Wrangler 登录。登录授权保存在 Wrangler 自己的安全机制中，不需要把 API Token、密码或验证码发到聊天里。
3. 构建并先执行离线预检：

```powershell
cd D:\Majiang\tenpai-duel
npm ci
npm run build
node scripts/deploy-cloudflare.mjs --dry-run
```

离线预检不会登录、创建数据库或发布网站，也不会生成虚构的账号或数据库 ID。预检配置及打包结果位于已被 Git 忽略的 `.local/cloudflare/`。

## 发布

完成 Wrangler 登录后运行：

```powershell
node scripts/deploy-cloudflare.mjs
```

脚本依次检查登录账号、查找游戏数据库、仅在不存在时创建、应用待执行迁移，再发布构建好的 Worker。默认 Worker 名称为 `tenpai-duel`，数据库名称为 `tenpai-duel-db`。如果当前登录可访问多个账号，需要使用 `--account-id` 选择 `wrangler whoami` 返回的真实账号 ID。

首次发布可指定名称，后续执行会复用保存的资源，避免重复创建：

```powershell
node scripts/deploy-cloudflare.mjs --name my-tenpai-game --database-name my-tenpai-game-db
```

脚本不主动启动登录流程。未登录时它会停止，并提示先使用 Wrangler 登录。迁移或部署失败后可重试同一命令；真实数据库 ID 已保存在忽略的 `.local/cloudflare/wrangler.json` 中。数据库创建请求失败或超时后，脚本先重新查询同名资源，结果不确定时停止，不猜测 ID。不要在重试前删除 `.local/cloudflare/`，以免丢失对原资源的引用。

发布成功后，Wrangler 会打印实际 `https://…workers.dev` 地址；把该地址发给朋友即可。首次配置 `workers.dev` 子域名若需要账号侧操作，请在 Cloudflare 控制台完成后重试。后续修改代码时重新构建，再执行同一发布命令。单纯发布不会清空游戏数据。

## 免费使用与现有数据

Workers 和 D1 有免费额度，具体以 [Workers 定价](https://developers.cloudflare.com/workers/platform/pricing/) 与 [D1 定价](https://developers.cloudflare.com/d1/platform/pricing/) 为准。脚本没有任何支付、购买或升级操作；是否属于 Free 取决于所选账号的 Workers 套餐，部署配置不能把一个付费账号切换为免费。使用免费账号完成部署即可，无需为该游戏主动开通付费套餐。

新部署会使用自己的 D1 数据库，因此旧 Sites 地址上的座位、Cookie 和进行中的牌局不会自动转移。两位玩家应在同一个新地址入座；新地址中的座位恢复机制与游戏内规则保持一致。

参考：[Wrangler 配置](https://developers.cloudflare.com/workers/wrangler/configuration/)、[D1 命令](https://developers.cloudflare.com/d1/wrangler-commands/)、[Wrangler whoami](https://developers.cloudflare.com/workers/wrangler/commands/general/#whoami)。
