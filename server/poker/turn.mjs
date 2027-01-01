import { act, options } from './engine.mjs'

export const turnSeconds = 12

// 只按公开的发牌、转街留出动画时间，本人弃牌后仍逐个展示。
export function botDelay(hand, dealing = false) {
  return dealing || hand.history.at(-1).street !== hand.street ? 2400 : 1500
}

export function timeout(hand) {
  const action = options(hand).legal.includes('check') ? 'check' : 'fold'
  act(hand, hand.actor, { action })
  hand.history.at(-1).timeout = true
}
