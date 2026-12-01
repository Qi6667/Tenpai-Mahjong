# 美术与声音来源

当前素材清单更新于 2026-12-01；外部音效来源与条款核查于 2026-11-30。

## 当前使用的插画与标题

页面使用以下六张 WebP，均由内置 `image_gen` 生成或编辑。同名 PNG 原图与下表中的实际提示词保留在 `public/art/`，供后续美术修改使用。

| 用途 | 页面使用文件（位于 `public/art/`） | 提示词文件 |
| --- | --- | --- |
| 首页散牌插画 | `lobby-scattered-tiles.webp` | `lobby-scattered-tiles-prompt.txt` |
| 首页「天听 · 友人麻将」标题 | `tianting-wordmark-v2.webp` | `tianting-wordmark-v2-prompt.txt` |
| 双人麻将入座页 | `waiting-two-players-v2.webp` | `waiting-two-players-v2-prompt.txt` |
| 组队麻将入座页 | `lobby-four-players.webp` | `prompt.txt` |
| 常规麻将入座页 | `waiting-standard-kokushi-v4.webp` | `waiting-standard-kokushi-v4-prompt.txt` |
| 闯关麻将入座页 | `waiting-challenge-five-yaku-v2.webp` | `waiting-challenge-five-yaku-v2-prompt.txt` |

WebP 使用 Pillow/libwebp 的 `lossless=True, exact=True` 编码，生成时已逐一比较 PNG 与 WebP 解码后的 RGBA 字节完全一致；转换只改变文件编码，保留像素与透明度。

首页散牌图按用户提供的散牌照片作为构图参考，呈现不规则散落、叠放的麻将牌，无人物且不复制参考照片水印。双人入座图中，两位成年人分别坐在横向长方麻将桌相对的两端。两图均为黑墨线配白底，网页通过 `grayscale(1) invert(1)` 与 `mix-blend-mode: screen` 显示白色笔触，未落墨区域透出深绿底色。

组队入座图为四位朋友围坐麻将桌的漫画白色线稿，保留透明背景，不套用反相样式。首页标题为淡金黄色「天听」大字与较小的「友人麻将」，使用自然且不整齐对齐的笔触，仅保留文字和透明背景。

常规入座图以前景十三张不同幺九牌为焦点：一筒、九筒、一索、九索、一万、九万、东、南、西、北、白、发、中，无雀头或第十四张。构图参考用户提供的麻将实战照片，保留连续双层牌山、取牌断口与围绕中央托盘的四方牌河，去掉转播字幕和人物。最终版本减少桌面、桌沿和中央托盘的密集排线、交叉阴影与黑块，保留精细轮廓和少量接触阴影；九筒与九索分别保留九个图案。

闯关入座图为麻将桌与四张空椅子，桌上散放正常尺寸麻将，无人物；背景墙面五幅挂轴以自然手写行书标示「三暗刻」「一气通贯」「三色同顺」「七对子」「混全带幺九」。常规与闯关插画同样使用黑线白底原图及网页反相、screen 混合样式。

## 麻将牌素材

来源：[FluffyStuff / riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)。素材由用户直接提供 ZIP，项目使用其中 `Regular/` 的 34 类普通牌、3 类赤五及 `Front.svg` 牌身，保留原牌面图案与颜色。文件存放在 `public/tiles/`；`m/p/s/z` 牌码分别映射至 `Man/Pin/Sou` 与 `Ton/Nan/Shaa/Pei/Haku/Hatsu/Chun` 原文件。

牌背使用本地衍生的 `Back-Orange.svg`，沿用原素材的 300 × 400 牌形和高光、阴影路径，替换为橙黄色填充并增加奶油色顶边；对手手牌、扣牌及回放中使用 `Tile.back` 的位置共用此牌背。CSS 补充侧边厚度和选中反馈。

压缩包内的 `LICENSE.md` 声明全部素材属于 public domain，并引用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。原许可证保留在 `public/tiles/LICENSE.md`。牌面通过 SVG 路径呈现，不依赖设备中文字体；白板使用 `Haku.svg`，赤五使用 `*-Dora.svg`。

## 行书字体与桌面图标

进度挂轴使用 [Google Fonts 的 Zhi Mang Xing](https://fonts.google.com/specimen/Zhi+Mang+Xing) 字体，仅包含五个目标实际用字的子集，随应用离线分发为 `public/fonts/challenge-calligraphy.ttf`。版权为 Copyright 2018 The Zhi Mang Xing Project Authors，采用 SIL Open Font License 1.1；完整原许可保存在 `public/fonts/OFL-ZhiMangXing.txt`，来源记录在同目录 `SOURCE.txt`。这是可分发的开源字体，未复制本机商业字体文件。

`desktop/icon.ico` 以现有 CC0 牌素材 `Front.svg`、`Ton.svg` 叠加深绿圆角底座制作，包含 16 至 256 像素的七档图标。原始麻将素材没有改动；图标沿用其 CC0 许可。

## 当前声音

交互音效由浏览器 Web Audio 合成；报牌语音使用浏览器可用的日语 Web Speech 声音，实际效果依设备而异。未使用一姬的录音或漫画人物原画。

**未集成 T-STUDIO 录音文件。** 下载时 TLS 认证失败，后续下载未完成，项目没有这些录音素材。

## 备用录音来源与条款记录

以下为 2026-11-30 的核查记录，尚未下载或集成。

[T-STUDIO 麻将音效页](https://tnosite.com/en/board-game_casino_mahjong_sound-effects/) 列出日语吃、碰、杠、立直、自摸及落牌、洗牌、骰子、点棒音效。页面的 “Draw” 实际下载文件名为 `ツモ.mp3`，对应自摸报牌。

[作者 itch.io 素材包](https://t-studio-tst.itch.io/free-sound-mahjong-sound-pack) 提供 `Mahjong_Sound_Pack_2026_02_24.zip`，页面明确允许游戏开发与商业使用，并链接作者条款。

[T-STUDIO 使用条款](https://tnosite.com/en/agreement-4/) 允许把音效用于游戏等作品；版权仍属于作者。禁止把素材本身另行出售、作为素材库再次分发、冒充作者，以及登记至 Content ID 或版权管理组织。不要在网页中直接引用作者音频地址播放。将来下载并集成时，应保留作者来源和条款记录，并在游戏致谢中标注 `みんなの創作支援サイトＴスタ / T-STUDIO`。

预留本地文件映射：

| 游戏事件 | 作者文件名 | 预留本地路径 |
| --- | --- | --- |
| 吃 | チー.mp3 | `/audio/chi.mp3` |
| 碰 | ポン.mp3 | `/audio/pon.mp3` |
| 杠 | カン.mp3 | `/audio/kan.mp3` |
| 立直 | リーチ.mp3 | `/audio/riichi.mp3` |
| 自摸 | ツモ.mp3 | `/audio/tsumo.mp3` |
| 落牌 | 牌を置く_その１.mp3 | `/audio/tile.mp3` |

录音素材与音效本身应随游戏使用，不应在仓库或页面中提供独立素材下载入口。若未来公开源代码，应先确认作者对嵌入录音文件的源代码仓库分发方式是否接受，也可以让开发者从作者站点自行下载。

## 规则库与随包许可

日麻判型和算分使用 [`@kobalab/majiang-core`](https://github.com/kobalab/majiang-core)，采用 MIT 许可证；双人抢听与猜牌状态机由本项目独立实现。麻将内核、React 和 React DOM 的 MIT 许可，以及行书字体的许可声明保存在 `public/THIRD_PARTY_LICENSES.txt`，字体完整许可另存于上述 `OFL-ZhiMangXing.txt`，分发时一并保留。
