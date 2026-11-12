# 天听 · 友人麻将

朋友之间使用的线上双人日麻游戏。当前开发第一阶段：抢听 → 猜两种听口 → 逐张连摸五张。四人过五关和双人人机模式保留入口，尚未开放。

## 本地运行

需要 Node.js 22.13 以上版本。

```powershell
cd D:\Majiang\tenpai-duel
npm ci
npm run dev
```

打开 http://localhost:5173。使用两个独立标签页即可测试两人联机；座位凭证保存在各标签页的 sessionStorage 中，刷新仍可恢复。同一局域网的其他设备可以访问本机的局域网 IP 和 5173 端口（需 Windows 防火墙允许）。朋友在外网游玩应使用部署链接。

第一位入座者设置总限时，两人入座后房主掷骰开局。每个模式只设一个房间。候场断线 90 秒、对局断线 5 分钟后释放座位；对局中失去玩家会中止比赛，留下的玩家可重置房间。

```powershell
npm test
npm run build
npm run preview
```

本地开发使用内存存储，并将牌局快照写入忽略的 `.local/room.json`。生产使用 Cloudflare D1 持久存储。构建同时产生浏览器静态资源和自包含 Worker，部署文件为 `dist/server/index.js`；`.openai/hosting.json` 声明 `DB` 绑定，迁移位于 `drizzle/`。

## 代码结构

| 目录                   | 职责                                       |
| ---------------------- | ------------------------------------------ |
| `src/game/`            | 纯规则引擎、状态类型、日麻规则库适配       |
| `src/server/api.ts`    | 房间、座位权限、动作校验与公开视图         |
| `src/server/store.ts`  | 内存 / D1 存储与乐观并发控制               |
| `src/server/dev.ts`    | 本地 HTTP + Vite 开发服务器                |
| `src/server/worker.ts` | 线上 Worker 入口                           |
| `src/client/`          | React 牌桌、SVG 牌面、音效与响应式样式     |
| `tests/`               | 规则、算分、联机隔离、并发与数据库迁移测试 |

客户端每秒同步一次状态；所有洗牌、摸打、鸣牌、听口、猜牌与和牌判定均在服务端完成。每个操作带版本号，数据库以 compare-and-set 提交，阻止重复或过期操作。对手暗手、牌山、里宝牌和真实听口在需要公开前不会发送到浏览器。SVG 牌面包含全部 34 类牌及赤五，CSS 表现厚度、倾斜、悬起与落牌。

## 规则和素材

以用户消息中的规则为主要依据；用户提供的 `日麻规则.md` 是空文件。详细约定见 [规则说明](docs/RULES.md)，素材来源与许可证见 [素材说明](docs/ASSETS.md)。日麻判型及役种算分使用 MIT 协议的 [@kobalab/majiang-core](https://github.com/kobalab/majiang-core)。

这是可继续迭代的朋友对局首版。未实现排行榜、账号、观战、付费项目或四人规则。临时断网重连和服务器持久存储已覆盖；浏览器关闭后新标签页不会自动继承座位凭证，旧座位在保留期后释放。
