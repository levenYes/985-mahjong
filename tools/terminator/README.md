# 985 麻将同牌实验

这是仓库根目录下用 Node.js 运行的离线入口。省略策略时使用经典档 `classic`。研究档「麻将终结者」可显式选择第一版 `terminator`、第二版 `terminator-v2`、第三版 `terminator-v3` 或第四版 `terminator-v4`。没有更改小程序、服务端或任何已有对局。

```sh
# 六手离线同牌演示，打开命令输出的 HTML 路径
node tools/terminator/showcase.mjs

# 同一副牌、同一座位，从换牌后跑到结算
node tools/terminator/run.mjs play classic dev 38 3
node tools/terminator/run.mjs play terminator dev 38 3

# 第二版，含防守换打与可改听牌例
node tools/terminator/run.mjs play terminator-v2 dev 319 2
node tools/terminator/run.mjs play terminator-v2 dev 71 1

# 第三版首次拦截可查 protection。第 47 副先和经典分歧，随后才与第二版分歧
node tools/terminator/run.mjs play terminator-v3 trial 47 3
node tools/terminator/guard-trial.mjs 0 64

# 两版和经典的同牌对照。完整确认集可分批并行，单进程运行耗时较长
node tools/terminator/study.mjs dev 64
node tools/terminator/study.mjs confirm 16384
node tools/terminator/bench.mjs terminator-v2

# 与原引擎核对动作序列及完整终局
node tools/terminator/run.mjs compare classic dev 64

# 冻结的独立评测和本机决策计时
node tools/terminator/run.mjs compare terminator eval 4096
node tools/terminator/bench.mjs
node --test --test-concurrency=1 test/terminator*.test.mjs
```

`play` 的参数依次是策略、分集、种子编号、座位（0–3）。其余三家沿用经典档。输出的 `change` 是研究档与经典档第一次决策不同的时刻，内含本人手牌、原决定和新决定。改为立直时有听口和未见数，第二版防守换打时有两种出牌的风险和向听估算。如与经典全局一致则为空，即使它与第一版不同。`outcomes` 按座位列出含庄码净分、扣除庄码后的净分、是否胡牌、是否放铳、是否立直。

## 分档与信息范围

`strategy.mjs` 的 `chooseAction(g, seat, options, responding, id)` 兼容原四参数。传入本次行动座位和引擎给该座位的合法选项。旧存档无需新增字段。未知 ID 会报错。各档都调用原 `bot.chooseAction`，只提供本人手牌、本人当前摸牌、公开牌河与副露、立直和公开过牌记录、指示牌、弃牌计数、牌墙长度，以及本座可响应牌和动作。换三张统一由原 `suggestExchange` 只用各自手牌完成。

第一版仅在经典档准备普通弃牌、打同一张能合法立直、无人已立直、余墙至少 24 张且合法听口还有未见张时改为立直。未见张包含对手暗手里的牌。该规则检验提前锁定立直收益与保留改听、防守选择之间的取舍。它不会主动改换弃牌、开副或放弃胡牌。

### 第二版如何取舍

第二版也读取公开庄家和买码数。沿用经典已经做出的胡牌、立直、碰杠和响应决定。对普通弃牌再作两项判断。

- 第一版建议提前立直时，只复核七对单听。保留六个对子，枚举能换成更宽听口且立直吃胡番数不减的摸牌，扣掉摸入的那一张。若当前未见不足两张、可改良牌占全部未见牌至少四分之一或带庄码风险值达到 0.06，沿用经典。未覆盖的牌形也沿用经典。
- 有人立直或牌墙余八张以内，经典弃牌后还没听牌时，比较其他弃牌。要求普通向听和成牌资格路线距离都不增加，包牌成本估计不增加，原始和含码风险均降低。带码风险降幅至少 0.21，余墙 16 张以内放宽至 0.11，四张以内放宽至 0.045。保住向听不保证保住相同进张、番数或胡牌率。

风险值是相对排序量。用已有放铳模型估计各家风险，再按每家普通吃胡一分的预计实付倍数折算。未见牌估计中码分布，若当下余墙不够则按整副估计。未来摸牌、立直额外翻牌、抢杠与包牌可能改变实际收付。阈值是实验假设。

### 第三版如何选择

当第二版考虑把经典弃牌换成一张风险较低的牌，且两条路线都为一向听、余墙至少四张时，检查所有未见摸牌。如果换打后没有一步有效进张而经典仍有，改回经典。其余选择沿用第二版。`trial` 的种子域为 `985-terminator-v3`。对照命令末两项为起始编号和牌副数。`vsSecond` 与 `vsClassic` 各自的 `classic` 列表示该组的对照值，按 `reference` 区分。

[第三轮设计](005-V3-PLAN.md) · [第三轮结果](006-V3-RESULTS.md) · [重洗与抢杠付款边界](BOUNDARY.md)

### 第四版的攻守对照

在第三版保住进张时加入巡目与代价比较，加杠前估计被抢的额外付款。用 `node tools/terminator/fourth-study.mjs 0 64` 查看第四版与第三版、经典的配对差异。新组 `fourth` 与旧三轮分开。详见[设计](007-V4-PLAN.md)、[结果](008-V4-RESULTS.md)和[独立复验](INDEPENDENT.md)。

## 怎么读配对结果

- `compare` 的最后一个参数是从编号 0 开始的牌副数。用 `fair.hash(['985-terminator-v1', split, index])` 在本地生成专用种子。开发集 `dev` 和第一轮评测集 `eval` 独立。第二轮的 `confirm` 改用 `985-terminator-v2` 种子域，三条策略均使用该批同牌。重复运行同一批编号仅用于复核。
- 每副独立开局、原引擎定庄、庄买 20 码。四家经典打出基准线，再分别只替换其中一座。从第一次决策分歧前的完整副本执行该座的新选择并跑到结算。没有分歧就共用整局。牌序、起手、交换、座位、庄家与随机源均一致。后续动作不同可能导致实际摸到的牌不同。
- `pairs` 是座位配对数。`changed` 是有决策分歧的配对数，`changedDeals` 是涉及的不同牌副数。`delta` 为新档减经典。主指标 `net` 含庄码，`withoutMa` 单列去庄码净分。胡牌、放铳、立直均为比例，乘 100 得到百分点差。每副四座经典净分之和为零，所以全部座位的经典均值恒为零。
- 先在每副内对四座差值取均值，再按独立牌副计算均值与正态近似 95% 区间（均值 ± 1.96 × 样本标准差 / √牌副数）。单副不计算区间。分歧稀少时区间只供探索，零分歧不证明两档等效。固定对手的模拟结果不能外推真人桌或比赛。
- `study.mjs` 同时输出相较经典的 `vsClassic` 和相较第一版的 `vsFirst`。每组的 `classic` 字段表示该组对照值，具体策略由 `reference` 标明。
- 计时使用开发集 96 副，先预热，再逐副交换测量顺序。两档都沿经典路径取相同状态，分别重新开局清理向听缓存。只计可见信息提取和策略决策。未计发牌、枚举合法选项、模拟和结算。

[首批设计和验收约定](001-PROJECT-BRIEF.md) · [首批结果](002-DELIVERY-RECEIPT.md)

[第二轮设计](003-V2-PLAN.md) · [第二轮结果和局限](004-V2-RESULTS.md)
