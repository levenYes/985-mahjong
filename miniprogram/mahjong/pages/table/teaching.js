const {tileLabel,nextDora,isClosedHand,physicalTilesForMeld} = require('../../engine/tiles')

function treasureTip(g) {
  const self=g.players[0]
  const cards=self.hand.concat(self.melds.flatMap(physicalTilesForMeld))
  const treasures=g.indicators.map(nextDora)
  const count=treasures.reduce((n,tile)=>n+cards.filter(c=>c===tile).length,0)
  const last=treasures.length-1
  const suffix=count>=3 ? '已有三宝牌资格，仍要凑齐牌形。' : '再有 '+(3-count)+' 张即可取得三宝牌资格。'
  return {id:'treasure',title:'宝牌',text:tileLabel(g.indicators[last])+' 指向 '+tileLabel(treasures[last])+'。你有 '+count+' 张宝牌，'+suffix}
}

function advice(g,players,ready,muted) {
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
module.exports={advice}
