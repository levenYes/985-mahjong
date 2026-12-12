import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import { readFileSync } from 'node:fs'
import { features } from './view.mjs'
const model = JSON.parse(readFileSync(new URL('./risk.json', import.meta.url)))
function predict(x) {
  for (let k = 0; k < model.length; k += 2) {
    const w = model[k],
      y = model[k + 1].slice()
    for (let i = 0; i < y.length; i++) {
      const row = w[i]
      for (let j = 0; j < row.length; j++) y[i] += row[j] * x[j]
      y[i] = k === 4 ? 1 / (1 + Math.exp(-y[i])) : Math.max(0, y[i])
    }
    x = y
  }
  return x
}

export function danger(v, i) {
  let loss = 0,
    feed = 0
  for (const p of v.rivals) {
    const [ron, pair] = predict(features(v, p, i))
    if (!p.passed.has(tiles.TILE_IDS[i])) loss += ron * (p.ready ? 20 : 11)
    if (v.live[i] >= 2 && !p.ready && v.left >= 5) feed += pair * (p.n === 3 ? 2.5 : 0.8)
  }
  return { loss, feed }
}
