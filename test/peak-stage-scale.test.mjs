import test from 'node:test'
import assert from 'node:assert/strict'
import { drawFrame } from '../miniprogram/mahjong/pages/table/peak-stage.js'

// Capture the light and stars the canvas actually draws, in the 1600 × 800 design space.
function frame(rating, level = 1, before = level, previous = rating - 1, seconds = 2.4) {
  const labels = new Map(), stars = [], stack = []
  let origin = [0, 0], light
  const gradient = { addColorStop() {} }
  const ctx = new Proxy({
    globalAlpha: 1,
    save() { stack.push(origin) },
    restore() { origin = stack.pop() },
    translate(x, y) { origin = [x, y] },
    fillText(label, x) { labels.set(label, x) },
    createRadialGradient(x, y, r, X, Y, radius) {
      if (origin[1] === 696 && radius === 151) light = origin[0]
      return gradient
    },
    stroke() {
      if (this.strokeStyle === '#fff3aa') stars.push(origin[0])
    },
  }, { get: (o, k) => o[k] ?? (() => gradient) })
  const kind = before === level ? (rating < previous ? 'loss' : 'gain')
    : before < 0 ? 'place' : before > level ? 'down' : level === 6 ? 'king' : 'up'
  drawFrame(ctx, 1600, 800, { kind, level, before, previous, rating, delta: rating - previous }, [], seconds)
  return { labels, light, stars }
}

const silver = score => 482 + 636 * (score - 930) / 110
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, 'x = ' + actual + ', expected ' + expected)
}

test('白银保段区有真实长度，930、960、1040 和进度光点共用固定刻度', () => {
  for (const rating of [931, 944, 959, 959.75, 960, 961, 930, 1039.75]) {
    const { labels, light } = frame(rating)
    near(light, silver(rating))
    assert.equal(labels.get('保段线 930'), 482)
    near(labels.get('白银 960'), silver(960))
    assert.equal(labels.get('黄金 1040'), 1118)
  }
})

test('段内每 16 分一星，星标与光点在真实门槛重合，显示取整不提前亮星', () => {
  const marks = [976, 992, 1008, 1024]
  for (const [i, mark] of marks.entries()) {
    assert.equal(frame(mark - 0.25).stars.length, i)
    const { stars, light } = frame(mark)
    assert.equal(stars.length, i + 1)
    near(light, silver(mark))
    stars.forEach((x, n) => near(x, silver(marks[n])))
  }
})

test('升降段途中用原段刻度，结算与首次定段用新段刻度，极端分数不越界', () => {
  near(frame(967, 1, 0, 948, 3.65).light, 1118)
  near(frame(967, 1, 0, 948, 6).light, silver(967))
  near(frame(1009, 1, 2, 1015, 2.4).labels.get('黄金 1040'), 482 + 636 * 30 / 110)
  near(frame(1009, 1, 2, 1015, 4.5).light, silver(1009))
  near(frame(944, 1, -1, 900, 5).light, silver(944))
  near(frame(500, 0).light, 482)
  near(frame(920, 0).light, 800)
  near(frame(920, 1).light, 482)
  near(frame(1500, 5).light, 1118)
  near(frame(1328, 5).light, 482 + 636 * 78 / 110)
  assert.equal(frame(1400, 6).light, undefined)
  assert.equal(frame(1000, -1).light, undefined)
})
