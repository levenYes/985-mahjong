# 巅峰单排离线对照

Node.js 24，在项目根目录运行。换牌实验只接收非负整数起始种子和正整数局数，输出汇总 JSON。测试依赖 server 锁定包，使用临时本机房间和内存数据库。

```sh
npm ci --prefix server
node --test --test-concurrency=1 test/peak-audit*.test.mjs
node tools/peak-audit/experiment.mjs 0 512
node tools/peak-audit/experiment.mjs 10000 512
```

要重现输出中某个 `index` 的单局，将第一个参数设为该数字，第二个参数设为 1。每副使用独立种子、原版机器人和 20 张庄码。参考侧四家按机器人建议换牌。对照侧仅把 0 号位换牌改为按手牌顺序找到的第一组合法三张，之后决策策略完全相同。两侧都从发牌起重打，逐副核对庄家、骰子、牌山、初始指示牌和另外三家的换牌。局面变化会影响后续摸牌、胡家和翻码位置。这里测评分敏感度，不能据此估计真人水平。

## 指标和口径

- `comparison` 是 1000 分时各局单独结算的分布。`current` 调用 [peakDelta](../../server/mahjong-peak.mjs)。`rank` 是按四席本局净分排序的桌内名次，同分并列。独占第一仍扣分和第四仍涨分分别计数。榜单另按赛季当前分排名，测试包含定段与并列。
- `asDealer` 和 `asOther` 分开统计 0 号位坐庄与闲家。`maGapAtLeast240` 选两侧码分相差至少 240 分的局，240 为表现缩放参数 80 的三倍，仅作尾部分析。
- 候选 A 对应 `candidate`。用已结算的胡分、杠分和实际付款关系，逐席算单张命中对 0 号位的净影响。按翻码前剩余牌张加权求平均，再乘 20。若原牌不足，按整副新牌求平均。流局两项均为零。两侧各用「原分 + 0.5 ×（平均码分 − 实际码分）」算相对差，保留小数至现行公式取整。`reversals` 仅计一正一负，不计变成零。`rawGapReversals` 统计取整前分差反转。
- `sensitivity` 在每副的行牌和收付关系固定后重排 32 次。都取原墙时只重排双方均未用于行牌的交集，同一位置共享同一张牌。都另开新牌时共享同一批新牌。只有一侧另开时只重排新牌，另一侧不动。无可变牌时保留原结果。每副求评分变化的方差，跨副平均再开方。区间为按整副配对重抽 1000 次得到的波动降幅百分位区间，小于 40 副不输出。重排是敏感度实验，不代表 32 倍独立样本，也不生成验牌凭证。
- `samples` 从每批牌墙分别抽 10、40、100 局，每种长度 1000 组。组内不重复，组间可重叠。按抽取顺序与完全逆序从 1000 分逐局结算，比较末分差绝对值和段位变化。`candidateTierChanges` 比较相同顺序下 A 和现行算法。`duplicateStress` 只模拟同一最大绝对分差在十局重复出现，不代表接口能重复结算。
- 候选 B 对应 `slow`，独立于 A。前十局沿用现行算法，之后将更新因子和单局涨跌上限从 24 降到 12。`handsFrom1000To1120AfterPlacementAtPlus80` 从已定位 1000 分开始，每局固定超过参考 80 分，比较达到 1120 所需局数。

参考局工作线程的房间测试使用本机新发的随机牌，核对终局凭证、同策略四局分数、重启续打和重复请求。固定种子实验与该测试分开运行。两种候选均只在工具内计算，不写入任何比赛或参考分。

## 定段后的稳定水平和中途变强

```sh
node tools/peak-audit/trajectories.mjs 0 1 0
node tools/peak-audit/trajectories.mjs 0 1024 10
node tools/peak-audit/trajectories.mjs 10000 1024 20
node --test --test-concurrency=1 test/peak-audit-{trajectories,rating}.test.mjs
```

参数依次是起始种子、独立赛季数、噪声倍率。复跑单季时指定种子和倍率，赛季数设为 1。只生成每局相对同牌参考的分差，五人各自打单排，未模拟真实玩家或重打一整副牌。

- 每人 1000 分起步，十局定位。初始期望分差依次为 −40、−20、0、20、40。每人每局各抽两个独立的 0～16 均匀整数，用其差乘倍率后加到期望上。倍率 0 为无噪声对照，10、20 对应标准差 69.28、138.56。噪声为假设值，未用实绩校准。
- `current` 调用现行评分，`slow` 使用候选 B。每个种子的分差同时用于两种算法。第 80 局后，每种算法各自沿用之前的积分，同时计算稳定组和变强组。后者从第 81 局起仅把第二人的期望改为 60，后续噪声与稳定组逐人逐局一致。
- `stableLate` 与 `jumpLate` 为第 121～160 局，`jumpFirst20` 为第 81～100 局。`pairs` 是逐局按期望顺序排对的比例，每局十对，同分得一半。`first` 是期望最高者排第一的比例，并列时平分权重。`withinPlayerSd` 是各人窗口内积分总体标准差的均值，变强后会包含仍在追赶的趋势。
- `recovery` 从第 81 局重新计数，连续三局独占第一的第三局为确认时点。`by20` 为 20 局内确认比例，`unchangedBy20` 为同一人在水平未变时也达标的比例。`missed80` 为 80 局仍未确认的比例。`handsCapped81` 将未确认者计为 81 后求均值，无法推断其实际所需局数。
- 每季先聚合再比较。`slowMinusCurrent` 为 B 减现行，`ci95` 为赛季配对差均值 ±1.96 个标准误，少于 40 季省略。若样本从未观察到事件，零宽区间不能说明真实概率为零。区间只衡量合成样本的随机误差，未校正多项比较。

## 跨定段获星字段

用上面的 `rating` 测试和以下静态检索复核。页面测试调用本地 WXML 编译器和内存页面，缺编译器时仅跳过该项，可用 `WECHAT_COMPILERS` 指向包含 `wcc` 的目录。

```sh
git grep -n 'starsEarned' -- server deployed miniprogram test
git grep -n -E 'peak\.summary|peak\.result\.stars|board\.(mine\.stars|last\.delta)|result\.change' -- miniprogram/mahjong/pages
```

- [结算与旧房间转换](../../server/mahjong-peak.mjs) 的 `starChange` 在起点未定段时返回 0。`matchSummary` 取整场起点，`rankedResult` 取单局起点。从第 9 局开始的四局可能出现整场为 0、逐局净增非零。新版房间直接返回已保存字段，旧房间按当时起止分重算。[房间接口](../../server/mahjong.mjs) 通过 `peak.view` 传出。榜单按积分和局数计算段内星，`last` 从末局记录重算。
- [结算页](../../miniprogram/mahjong/pages/table/table.wxml) 读整场分差和起始段位，星数取 `peak.result.stars`。[榜单](../../miniprogram/mahjong/pages/peak/peak.wxml) 读 `board.mine.stars` 和 `board.last.delta`。[升降段动画](../../miniprogram/mahjong/pages/table/peak-ceremony.js) 读单局 `result.change`。测试把获星字段替换为哨兵值，再单独改变段内星作正对照。
- 当前仓库未见正式客户端直接消费 `summary.starsEarned`。旧的四局汇总断言只覆盖首场，四局均处于定位中。建议明确跨定段的语义后再对外使用该字段。若要表达定段后净增，应保留首次定段基准或逐局累计，末局段内星不能直接代替净增。仓库外、历史客户端未核验。
