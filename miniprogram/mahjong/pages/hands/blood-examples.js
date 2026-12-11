const {prepare}=require('./examples')

// 全部牌例定缺索。普通点炮、自摸和抢杠的胡牌张均放在最后。
const plain='123m 456m 345p 678p 55m'
function hand(label,tiles,rule,options={}) {
  return {label,tiles,rule,...options}
}
const groups=[
  {title:'基础牌型',items:[
    hand('平胡',plain,'定缺索，手里已没有索子。四组顺子或刻子加一对将，0 番也能胡。',{focus:[4]}),
    hand('碰碰胡','222m 666m 333p 888p 55m','四组都是刻子或杠，另加一对将。可以碰，也可以自己摸齐。'),
    hand('金钩钓','222m 666m 333p 888p 55m','前四组都已碰出或开杠，手里只剩一张五万，再来五万就胡。',{fixed:['pon','pon','pon','pon'],focus:[4]}),
    hand('带幺九','123m 789m 111p 789p 99m','每组和将都要有一或九。顺子只能用一二三或七八九。'),
    hand('将对','222m 555m 888m 222p 55p','只用二、五、八组成四组刻子或杠和一对将。取将对，不再加碰碰胡。')
  ]},
  {title:'七对',items:[
    hand('七对','11m 33m 55m 88m 22p 66p 99p','手里凑齐七个对子，不能碰过或开过杠。'),
    hand('龙七对','11m 11m 33m 88m 22p 66p 99p','四张一万当两对，不开杠。这一根已经算进龙七对，不再加番。',{focus:[0,1]}),
    hand('双根七对','11m 11m 33m 88m 66p 66p 99p','一万、六筒各有四张。第一根算龙七对，第二根再加 1 番。',{focus:[0,1,4,5]})
  ]},
  {title:'清一色',items:[
    hand('清一色','123m 345m 567m 888m 22m','全手只有一门，碰、杠也算在内。先成胡牌形，再加 2 番。'),
    hand('清碰碰胡','111p 333p 555p 777p 99p','全是筒子，又都是刻子和将。清一色可以和碰碰胡叠加。'),
    hand('清七对','11m 22m 44m 55m 66m 88m 99m','七个对子全部是万子。清一色和七对各算 2 番。'),
    hand('清龙七对','11p 11p 33p 44p 66p 77p 99p','清一色加龙七对。四张一筒已计入龙七对，算分时还要看本桌封顶。',{focus:[0,1]})
  ]},
  {title:'根与杠',items:[
    hand('一根','222m 234m 345p 678p 55m','三张二万成刻，另一张放进顺子。凑齐四张就算一根，不用开杠。',{focus:[0,1]}),
    hand('杠上花','2222m 456m 345p 678p 55m','杠二万后补到五万自摸。根、自摸和杠上花各加 1 番，杠分另算。',{fixed:['concealedKan'],context:{self:true,kong:true},focus:[0,4]}),
    hand('杠上炮',plain,'别人开杠补牌后打出五万，你接这张牌胡。由点炮者付分。',{context:{kong:true},focus:[4]}),
    hand('抢杠胡','123m 456m 345p 88p 567p','别人把碰出的七筒加杠，你用这张七筒胡牌。只能抢加杠，被抢的杠不计杠分。',{context:{rob:true},focus:[4]})
  ]},
  {title:'自摸与海底',items:[
    hand('自摸',plain,'自己摸到五万成对。其余还没胡的玩家各付一份，已胡的玩家不用付。',{context:{self:true},focus:[4]}),
    hand('海底捞月',plain,'摸到牌墙最后一张五万，正好自摸。海底和自摸各加 1 番。',{context:{last:true,self:true},focus:[4]}),
    hand('海底炮',plain,'牌墙摸空后，别人打出五万让你胡。只由点炮者付分。',{context:{last:true},focus:[4]})
  ]}
]
const bonuses=[
  ['清一色','+2 番','手牌连同碰杠全是同一门。'],
  ['根','每根 +1 番','四张相同算一根，龙七对扣除第一根。'],
  ['自摸','+1 番','自己摸到胡牌张，其余未胡者各付一份。'],
  ['杠上花 / 杠上炮','+1 番','杠后补牌胡算杠上花，接别人杠后打出的牌胡算杠上炮。'],
  ['抢杠胡','+1 番','只能抢加杠，由加杠者付分。'],
  ['海底捞月 / 海底炮','+1 番','牌墙摸空时胡牌，自己摸到还加自摸。']
].map(([label,fan,rule])=>({code:label,label,fan,rule}))

function evaluate(item,engine,cap,missing='s') {
  const {groups,input}=prepare(item)
  const score=engine.score({melds:input.melds,missing},input.concealedTiles,cap,input.context)
  return {groups,input,score}
}
function example(item,engine,cap) {
  const {groups,score,input}=evaluate(item,engine,cap)
  const {rawFan,totalFan,pointsPerPayer}=score
  const bill=score.qualifications.concat(score.bonuses).map(e=>(e.code==='root'?'根':e.label)+' '+e.fan).join(' ＋ ')
  const limit=rawFan>totalFan?'，封顶按 '+totalFan+' 番':''
  const payer=input.context.self?'其余未胡者各付':input.context.rob?'加杠者付':'点炮者付'
  return {label:item.label,rule:item.rule,groups,wide:input.melds.some(m=>m.kind!=='pon'),fan:rawFan+' 番',
    summary:bill+' ＝ '+rawFan+' 番'+limit+' · '+payer+' '+pointsPerPayer+' 分'}
}
function demo(index,engine,cap) {
  const {groups:sets,score}=evaluate(groups[0].items[0],engine,cap,['m','p','s'][index])
  return {groups:sets,index,label:score?'可以胡':'不能胡',rule:score?'手里没有索子，四组顺子加一对将，平胡 0 番也能胡。':
    '牌形已经齐了，但手里还有定缺的'+['万子','筒子'][index]+'，必须先打光。'}
}
module.exports={groups,bonuses,evaluate,example,demo}
