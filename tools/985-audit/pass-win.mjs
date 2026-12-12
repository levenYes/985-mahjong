import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import {position, checkTable, scores} from './fixtures.mjs'

// Diagnostic, not a decision about whether declining a self-draw counts as 过胡.
// With a white dragon instead of a second east, the first discard is forced
// only by this script. In both runs the subsequent seven-pairs wait is identical.
export function firstOffer(declineSelf) {
  const g = position({
    hands:['1122m 3344p 5566s E'+(declineSelf ? 'E' : 'P'),
      '134789m 256p 347s E','2244m 5566p 7788s N','134679m 2379p 358s'],
    head:'8m E', tail:'8p', count:0,
  })
  assert.equal(game.turnOptions(g).some(a=>a.kind==='win'),declineSelf)
  if (declineSelf) {
    const won = structuredClone(g)
    game.takeTurn(won,{kind:'win'})
    assert.equal(won.results[0].result.totalFan,5)
  }
  game.takeTurn(g,{kind:'discard',tile:g.drawn})
  game.takeTurn(g,{kind:'discard',tile:'east'})
  checkTable(g)
  return g
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const g = firstOffer(true)
  const afterSelf = game.responseOptions(g,0)
  if (afterSelf.includes('win')) game.respond(g,'win',0)
  const other = firstOffer(false)
  game.respond(other,'pass',0)
  game.takeTurn(other,{kind:'discard',tile:'east'})
  checkTable(g)
  checkTable(other)
  console.log(JSON.stringify({afterSelf, scores:scores(g), afterRon:game.responseOptions(other,0)}))
}
