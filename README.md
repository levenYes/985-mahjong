# 985 麻将

**公平承诺：绝无操控牌局的后台。** 我们不设控牌、指定赢家或暗改牌局分数的管理入口，也不为特定账号安排好牌。洗牌、发牌、机器人决策和结算逻辑在这里公开，接受玩家监督。欢迎在 [Issues](https://github.com/levenYes/985-mahjong/issues) 提出疑问或报告与规则不符的牌局。

## 玩家可以核对什么

| 想核对的问题 | 对应代码 |
| --- | --- |
| 起手牌和后续摸牌怎样产生？ | [牌桌引擎](miniprogram/mahjong/engine/table.js) 中，`shuffledWall` 将 34 种牌各取四张，用 Fisher–Yates 和 `Math.random()` 洗牌。`newRound` 给庄家发 14 张、闲家各发 13 张。 |
| 机器人怎么出牌？ | [机器人决策](miniprogram/mahjong/engine/bot.js) 与[防守判断](miniprogram/mahjong/engine/bot-defense.js) |
| 胡牌和分数怎么算？ | [胡牌计分](miniprogram/mahjong/engine/scoring.js)、[牌局结算](miniprogram/mahjong/engine/table.js)与[相关测试](test) |
| 谁能看我的手牌？ | [房间服务](server/mahjong.mjs)按座位返回牌局视图，结束时亮牌。[观战服务](server/mahjong-watch.mjs)要求被观战者本人同意，牌手可以撤销授权。 |

联机对局由 Node.js 服务保存完整牌局、执行摸打和结算，并用 SQLite 保存房间及回放。服务器运维者具有系统访问权限。当前版本没有为每局生成可供玩家独立验证的洗牌凭证。

## 线上版本记录

微信体验版 `2026.12.8.3` 加入循环播放的牌桌背景音乐。在牌桌菜单的设置中，可以分别调整背景音乐和音效音量，设置会保存在当前设备上。

上一版 `2026.12.8.2` 加入杠炮。明杠、暗杠或加杠补牌后，紧接着打出的第一张被胡，每位胡家加 2 番。立直放炮另加 2 番，两项合计加 4 番，庄码按加番后的胡分结算。

上一版 `2026.12.8.1` 在胡牌亮牌后、庄家开码前，按结算顺序在桌面中央逐张翻出额外的宝牌指示牌。每张显示两秒，注明胡家立直或放铳者立直，以及对应的宝牌。每张展示完会排进左上角的宝牌指示栏，留到本局结束，点开可查看来源。历史回放也会展示。

上一版 `2026.12.7` 加入四喜、三元自摸包牌。牌手已经碰或明杠两种风牌或两种三元牌，第三种由谁供碰或明杠，自摸相应四喜或大三元时就由谁包三份。与第四副满六番、杠爆重合时，供第三种的人优先。

本次发布对应的[线上麻将引擎打包文件](deployed/mahjong.mjs) 可直接下载。文件的 SHA-256 为 `919a1d0f39996a0fc071b7e7146d1430782c3ea2fd9a1039f0aeca28f766838f`。同次核对中，`server/` 下的 `start.mjs`、`rooms.mjs`、`settlement.mjs` 和 `wechat.mjs` 四个文件与部署文件逐字节一致。

用仓库锁定的 esbuild 将开发源码重新打包后，比对发现两处差异：换牌动画的高亮时长（线上 23 秒，开发源码 3 秒），以及出牌倒计时字段的位置、注释和数字写法。洗牌、发牌和结算部分相同。核对此次线上版本的行为，请以线上打包文件为准。

## 本地运行与测试

使用 Node.js 24，在仓库根目录执行以下命令。测试会创建临时数据库。

```sh
npm ci --prefix server
npm ci --prefix web
node --test test/*.test.mjs
```

运行房间服务可执行 `node server/start.mjs`，默认监听 `127.0.0.1:18463`。微信开发者工具可直接导入仓库根目录。联调自己的服务时，在 `miniprogram/config.js` 设置 API 地址，在项目配置和 `server/wechat.mjs` 配置自己的 AppID，并通过服务端环境变量 `WECHAT_APP_SECRET` 提供对应密钥。

`miniprogram/mahjong/` 是麻将小程序，`web/` 是配套记分页。构建网页需要微信开发者工具的 WXML 编译器，可通过 `WECHAT_WCC` 指定其路径，然后执行 `npm run build --prefix web`。
