const {scoreWinningHand} = require('../../engine/scoring')
const {tileLabel,nextDora,isClosedHand,physicalTilesForMeld} = require('../../engine/tiles')

function missingQualification(g,hand,tile,method) {
  const self=g.players[0]
  const score=scoreWinningHand({
    concealedTiles:hand, melds:self.melds, winTile:tile, doraIndicators:g.indicators,
    context:{winMethod:method==='自摸'?'tsumo':'ron',riichi:!!self.riichi,openRiichi:!!self.openHand}
  })
  if (score.legal || score.shape==='none') return null
  const bonuses=score.bonuses.map(b=>b.label+' '+b.fan+' 番').join('、')
  return {
    tile,method,title:(method==='自摸'?'自己摸到':'他家打出')+tileLabel(tile),
    detail:bonuses ? '这手有'+bonuses+'。这些只能加番，还缺胡牌资格。' : '这手已经成形，但没有取得胡牌资格。',
    hint:score.doraCount===2 ? '当前有两张宝牌。保留完整牌形并凑到三张宝牌，也能取得资格。' :
      '可以做三色同顺、一条龙、对对胡等牌型，或在成牌时凑足三张宝牌。'
  }
}

// Only diagnose the visible completed shape. An actual win offer always takes
// precedence, including special wins that the public view cannot reconstruct.
function diagnosis(g) {
  if (!['turn','response'].includes(g.phase) || g.options?.some(o=>o.kind==='win')) return null
  const self=g.players[0], hand=self.hand
  const drawn=g.phase==='turn' && g.actor===0 && g.drawn
  if (drawn) {
    const issue=missingQualification(g,hand,drawn,'自摸')
    if (issue) return issue
  }
  const event=g.event
  if (!event?.tile || event.voice!==event.tile || event.seat===0) return null
  // A single snapshot can contain both the preceding discard and our draw.
  const before=drawn ? hand.slice(0,-1) : hand
  if (before.length!==13-3*self.melds.length) return null
  return missingQualification(g,before.concat(event.tile),event.tile,'吃胡')
}

function treasureTip(g) {
  const self=g.players[0]
  const cards=self.hand.concat(self.melds.flatMap(physicalTilesForMeld))
  const treasures=g.indicators.map(nextDora)
  const count=treasures.reduce((n,tile)=>n+cards.filter(c=>c===tile).length,0)
  const last=treasures.length-1
  const suffix=count>=3 ? '已有三宝牌资格，仍要凑齐牌形。' : '再有 '+(3-count)+' 张即可取得三宝牌资格。'
  return {id:'treasure',title:'宝牌',text:tileLabel(g.indicators[last])+' 指向 '+tileLabel(treasures[last])+'。你有 '+count+' 张宝牌，'+suffix}
}

function advice(g,players,ready,issue,muted) {
  const me=g.players[0]
  const can=kind=>g.options.some(o=>o.kind===kind)
  const tips=[]
  if (g.phase==='exchange' && !g.submitted) {
    tips.push({id:'exchange',title:'换三张',text:'选同一门的三张数牌，或三张一、九和字牌的任意组合。换完不用定缺。'})
  } else if (g.phase==='ended') {
    if (g.results.length) {
      const win=g.results.find(w=>w.seat===0) || g.results[0]
      const result=win.result
      tips.push({id:'bill',title:'读懂结算',text:result.totalFan+' 番 × 2 = 每份 '+result.pointsPerPayer+' 分。胡分、杠分和庄码分别结算，点头像可查每家账单。'})
    } else tips.push({id:'draw',title:'流局',text:'这把没人胡牌，本局不收杠分。庄家继续坐庄。'})
  } else if (g.phase==='turn' || g.phase==='response' || g.phase==='rob') {
    if (can('win')) tips.push({id:'win',title:'可以胡牌',text:g.phase==='turn'?'点「胡」即可自摸。普通自摸由其他三家各付一份。':'点「胡」即可胡牌。过胡后，自己下次摸牌前，只能吃胡更高番的牌。'})
    if (issue) tips.push({id:'qualification',title:'牌形已齐',text:issue.title+'还缺胡牌资格。点「为什么不能胡」查看明细。'})
    if (can('openKan')) tips.push({id:'openKan',title:'明杠',text:'有人胡牌时，放杠人付 3 分。杠后翻指示牌，再补摸一张。'})
    if (can('pon')) tips.push({id:'pon',title:'可以碰牌',text:isClosedHand(me.melds)?
      '碰牌会失去门清和立直机会。想保留门清就点「过」。':'碰后要打出一张牌。碰出的刻子也可组成对对胡。'})
    if (can('concealedKan')) tips.push({id:'concealedKan',title:'暗杠',text:'自己凑齐四张可以暗杠，保留门清，其他三家各付 2 分。'})
    if (can('addedKan')) tips.push({id:'addedKan',title:'公杠',text:'给碰出的刻子补一张，其他三家各付 1 分。若被抢杠胡，你要包三份。'})
    const risk=players.slice(1).find(p=>p.warning)?.warning
    if (risk) tips.push({id:'risk-'+risk.label,title:risk.label,text:risk.details.map(d=>d.text).join(' ')})
    if (can('riichi')) tips.push({id:'riichi',title:'立直',text:'普通立直加 2 番，明牌立直确认后亮牌、加 4 番。立直后自动摸打，放炮多付 2 番。'})
    if (ready) tips.push({id:'ready',title:'听牌',text:'点「听」看可胡的牌和番数。未见 '+ready.total+' 张，可能在牌墙，也可能在其他人手里。'})
    if (g.indicators.length) tips.push(treasureTip(g))
    if (g.actor===0 && g.phase==='turn') tips.push({id:'turn',title:'出牌',text:'点一下查看同牌，再点一次或上滑松手打出。985 可以碰、杠、胡，不能吃牌。'})
  }
  return tips.find(t=>!muted.includes(t.id)) || null
}
module.exports={diagnosis,advice}
