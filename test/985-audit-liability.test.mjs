import assert from 'node:assert/strict'
import test from 'node:test'
import game from '../miniprogram/mahjong/engine/table.js'
import {checkTable, position, scores} from '../tools/985-audit/fixtures.mjs'

const discard = (g,tile) => game.takeTurn(g,{kind:'discard',tile})
function claim(g, kind) {
  game.respond(g,kind,1,true)
  while (g.pending) game.respond(g,'pass')
  checkTable(g)
}

for (const [family, pons, hand, tile, fourth, fan, totals] of [
  ['threeDragons',['red','green'],'PP 555m 6p 7s','white','5m',20,[-600,489,-6,117]],
  ['fourWinds',['east','south'],'WW NNN 6p 7s','west','north',25,[-750,609,-6,147]],
]) test(family+' 第三种供碰优先于另一家供第四副明杠和杠爆，国士免付逐笔判断', () => {
  // 庄 3，0 供第三种，2 供第四副。胡分为大三元 15 或大四喜 20，加对对胡 3 和杠开 2。
  // 六码中 0/1/2/3 各 2/1/2/1 次。包家付 3+6+3+3 份，其中庄家收 3 份。
  // 明杠另记 2→1 三分，中1时2付庄三分，中2两次庄付1六分。
  for (const exempt of [null,0,2]) {
    const orphan = '119m 19p 19s ESWCFP' // 缺北，单听
    const g = position({
      hands:[
        (exempt===0 ? orphan : '234789m 4578p 268s') + (tile==='white' ? ' P' : ' W'),
        hand,
        exempt===2 ? orphan : '13468m 137p 23489s',
        '2479m 2589p 13568s',
      ],
      pons:{1:pons}, indicator:'6s',
      head:(fourth==='5m' ? '5m' : 'N')+' 2p 6m 3s 48m 1s', tail:'6p 8s',
    })
    discard(g,tile)
    claim(g,'pon')
    assert.deepEqual(g.players[1].honorLiability,{payer:0,reason:family})
    discard(g,'7s')
    while (g.pending) game.respond(g,'pass')
    assert.equal(g.drawn,fourth)
    discard(g,fourth)
    // 0 听北时有胡牌优先权，过胡后才轮到明杠。
    if (game.responseOptions(g,0).includes('win')) game.respond(g,'pass',0)
    claim(g,'openKan')
    assert.equal(g.openKanPayer,2)
    assert.equal(g.players[1].fourthSetPayer,2)
    assert.ok(g.players[1].fourthSetWaits.includes('6p'))
    assert.deepEqual(scores(g),[0,0,0,0])
    assert.deepEqual(g.kongPayments[0].payers,exempt===2 ? [] : [2])
    game.takeTurn(g,{kind:'win'})
    const w = g.results[0]
    assert.equal(w.result.totalFan,fan)
    assert.deepEqual(w.liability,{reason:family,payer:0})
    assert.deepEqual(w.payers,exempt===0 ? [] : [0])
    assert.deepEqual(g.dealerMa.kongDelta,exempt===2 ? [0,0,0,0] : [0,6,-3,-3])
    const kong = [0,9,-6,-3]
    assert.deepEqual(scores(g),exempt===0 ? kong : exempt===2 ? totals.map((v,i)=>v-kong[i]) : totals)
    checkTable(g)
  }
})

test('第三种风牌明杠补摸小四喜，余两张可杠，余一张不可杠，流局不收杠分', () => {
  for (const left of [1,2]) {
    const g = position({
      hands:['234789m 4578p 268s W','WWW NN 45p','13468m 137p 23489s','2479m 2589p 13568s'],
      pons:{1:['east','south']}, indicator:'6s',head:'',tail:left===1 ? '8s' : '6p 8s', left, count:0,
    })
    discard(g,'west')
    if (left===1) {
      assert.deepEqual(g.players[1].melds.map(m=>m.tile),['east','south'])
      assert.equal(g.drawn,'8s')
      assert.equal(g.players[1].honorLiability,undefined)
    } else {
      assert.deepEqual(game.responseOptions(g),['openKan'])
      claim(g,'openKan')
      assert.equal(g.wall.length,0)
      const draw = structuredClone(g)
      discard(draw,'6p')
      while (draw.pending) game.respond(draw,'pass')
      assert.equal(draw.phase,'ended')
      assert.deepEqual(scores(draw),[0,0,0,0])
      assert.deepEqual(draw.kongPayments,[])
      checkTable(draw)
      game.takeTurn(g,{kind:'win'})
      // 小四喜 15 + 混一色 3 + 杠开 2 + 海捞 2，三份共 132，另付明杠 3。
      assert.deepEqual(g.results[0].liability,{reason:'fourWinds',payer:0})
      assert.equal(g.results[0].result.totalFan,22)
      assert.deepEqual(scores(g),[-135,135,0,0])
    }
    checkTable(g)
  }
})
