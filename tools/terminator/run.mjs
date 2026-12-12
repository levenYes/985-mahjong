import {deal, paired, play, summarize} from './experiment.mjs'
import {strategyName} from './strategy.mjs'

function integer(value, min, max) {
  const n = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw Error('整数参数范围 ' + min + '–' + max)
  }
  return n
}

const [mode = 'play', id = 'classic', split = 'dev', value, seatArg, ...rest] = process.argv.slice(2)
try {
  const strategy = strategyName(id)
  if (rest.length || (mode === 'compare' && seatArg !== undefined)) throw Error('参数过多')
  let report
  if (mode === 'play') {
    const index = integer(value ?? '38', 0, Number.MAX_SAFE_INTEGER)
    const seat = integer(seatArg ?? '3', 0, 3)
    const initial = deal(index, split)
    const {outcomes, change, protection, revision} = play(initial, id, seat)
    report = {index, seat, dealer:initial.dealer, outcomes, change:change ?? null, ...(revision ? {revision} : {}), ...(protection ? {protection} : {})}
  } else if (mode === 'compare') {
    const count = integer(value ?? '16', 1, 100000)
    const deals = Array.from({length:count}, (_, i) => paired(i, split, id))
    report = summarize(deals)
  } else throw Error('请选择 play 或 compare')
  console.log(JSON.stringify({mode, id, strategy, split, ...report}, null, 2))
} catch (error) {
  console.error(error.message)
  console.error('node tools/terminator/run.mjs play [classic|terminator|terminator-v2|terminator-v3|terminator-v4] [dev|eval|confirm|trial|fourth] [种子编号] [座位 0–3]')
  console.error('node tools/terminator/run.mjs compare [classic|terminator|terminator-v2|terminator-v3|terminator-v4] [dev|eval|confirm|trial|fourth] [从 0 开始的牌副数]')
  process.exitCode = 1
}
