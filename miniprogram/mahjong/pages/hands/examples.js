const {parseCompactTiles,tileLabel}=require('../../engine/tiles')
const {scoreWinningHand}=require('../../engine/scoring')

// Spaces separate the groups that the player should see. Fixed melds come first.
const ordinary='123m 123p 234s 567m 55p'
const same='123m 123p 123s 567m 55p'
const treasures='345m 444p 678s 123p 东东'
function hand(code,tiles,rule,options={}) {
  return {code,tiles,rule,...options}
}
const groups=[
  {title:'常见牌型',items:[
    hand('three-color-straight',same,'万、筒、索各有一组数字相同的顺子。看前三组，都是一二三。',{focus:[0,1,2]}),
    hand('straight','123m 456m 789m 345p 东东','同一门分成一二三、四五六、七八九。还要有另一组牌和一对将。',{focus:[0,1,2]}),
    hand('all-triplets','222m 555p 666s 东东东 白白','四组刻子或杠，加一对将。本例二万已碰出，其他三组也是刻子。',{fixed:['pon'],focus:[0,1,2,3]}),
    hand('half-flush','123p 345p 888p 中中中 北北','数牌只用一门，还要有字牌。本例只有筒子、红中和北风。'),
    hand('full-flush','123m 345m 567m 888m 22m','全部是同一门数牌，不能有字牌。只收齐一门，没组成完整牌形也不能胡。')
  ]},
  {title:'七对与国士',items:[
    hand('seven-pairs','11m 55m 22p 88p 33s 东东 白白','七个对子，无碰杠。不用凑四组一对，也不再另加门清。'),
    hand('dragon-seven-pairs','11m 11m 22p 88p 33s 东东 白白','七对中有一种牌拿齐四张，算两对。四张要留在手里，不能开杠。',{focus:[0,1]}),
    hand('double-dragon-seven-pairs','11m 11m 22p 22p 33s 东东 白白','七对中有两种牌各四张。这里一万和二筒各占两对。',{focus:[0,1,2,3]}),
    hand('triple-dragon-seven-pairs','11m 11m 22p 22p 33s 33s 白白','七对中有三种牌各四张，再加一个对子。',{focus:[0,1,2,3,4,5]}),
    hand('kokushi','19m 19p 19s 东南西北 中发白 东','三门的一和九、七种字牌各一张，再重复其中任意一张。无碰杠。13 番加两骰较大点数。',{focus:[5],context:{redDie:3,whiteDie:5},fan:'14–19 番',note:'本例骰子 3 和 5'})
  ]},
  {title:'幺九与字牌',items:[
    hand('mixed-outside','123m 789p 111s 东东东 99m','每一组和将都含一、九或字牌，数牌和字牌都有。顺子只能是一二三或七八九。'),
    hand('pure-outside','123m 789p 111s 999m 99s','每一组和将都有一或九，全手没有字牌。顺子里可以有二三或七八。'),
    hand('mixed-terminals','111m 999p 111s 东东东 白白','全手只用一、九和字牌，两类都要有。与混全带幺九的区别是没有二到八。'),
    hand('pure-terminals','111m 999p 111s 999m 99s','整手只有数牌的一和九，不能有字牌，也不能有二到八。'),
    hand('all-honors','东东东 西西西 中中中 发发发 南南','全部是风牌或中、发、白，不能有万、筒、索。')
  ]},
  {title:'刻子与字牌',items:[
    hand('small-three-dragons','中中中 发发发 白白 345m 678p','中、发、白中两种做刻子或杠，剩下一种做将。',{focus:[0,1,2]}),
    hand('big-three-dragons','中中中 发发发 白白白 345m 66p','中、发、白三种都做刻子或杠。把小三元的那对将也凑成一组，另找一对将。',{focus:[0,1,2]}),
    hand('small-four-winds','东东东 555p 南南南 西西西 北北','三种风做刻子或杠，另一种做将。小四喜不另计混一色，本例另计对对胡。',{fixed:['pon','pon'],focus:[0,2,3,4]}),
    hand('big-four-winds','东东东 南南南 西西西 北北北 66p','东南西北四种都做刻子或杠，再配一对将。',{focus:[0,1,2,3]}),
    hand('tycoon','222m 555p 666s 东东东 白白','四组都是暗刻或暗杠。985 允许吃胡补成第四个暗刻，不再另加对对胡和门清。',{win:'east',focus:[0,1,2,3],short:'四暗刻'})
  ]},
  {title:'特殊资格',items:[
    hand('pure-nine-gates','111m 2345678m 999m 5m','胡前必须是同门的 1112345678999，再来同门任意一张。不能碰杠。本例胡五万。',{focus:[3]}),
    hand('eighteen-arhats','2222m 5555p 6666s 东东东东 白白','四组都要实际开杠，再配一对将。只把四张相同的牌留在手中不算。',{fixed:['openKan','openKan','openKan','openKan'],focus:[0,1,2,3]}),
    hand('three-dora',treasures,'指示牌三筒，四筒是宝牌。本手有三张，每张 1 番。达到三张就有资格，仍须成形。',{indicators:['3p'],focus:[1],short:'三宝牌',fan:'每张 1 番'}),
    hand('heavenly',ordinary,'庄家换完牌就已成形，未出牌、未碰杠，直接自摸。即使没有其他资格也能胡。',{context:{heavenly:true,winMethod:'tsumo'}}),
    hand('earthly',ordinary,'闲家用庄家打出的第一张牌成形，之前没有碰杠。本例吃胡五筒。',{context:{earthly:true}})
  ]}
]

const bonuses=[
  ['closed-hand','门清','没有碰、明杠或公杠。暗杠保留门清。'],
  ['dora','宝牌 1–2 张','每张加 1 番。满三张才取得资格。'],
  ['riichi','普通立直','门清听牌后宣告立直，保留暗手。'],
  ['open-riichi','明牌立直','门清听牌后确认亮牌。加 4 番，与普通立直不叠加。'],
  ['riichi-discarder','立直放炮','胡了已经立直的人打出的牌。'],
  ['first-ron','初炮','立直后，自己首次摸牌前吃胡。'],
  ['first-tsumo','初摸','立直后第一次摸牌就自摸。'],
  ['kan-discard','杠炮','胡了别人杠后补摸再打出的牌。'],
  ['rinshan','杠上开花','开杠后的补牌正好自摸。'],
  ['robbing-kan','抢杠胡','抢别人补的公杠。只有国士可抢暗杠。'],
  ['haitei','海底捞月','自摸后牌墙剩 0 至 3 张。']
].map(([code,label,rule])=>({code,label,rule,fan:code==='dora'?'每张 +1':code==='open-riichi'?'+4':'+2'}))

const compare=[
  {tiles:'123m 123p 235s 567m 55p',win:'5s',focus:[2],prompt:'把五索换成小鸟（一索），能胡吗？',rule:'二、三、五索凑不成顺子。其余三组和将都齐了，仍然差一组。'},
  {tiles:ordinary,win:'4s',focus:[2],prompt:'把四索换成五索，还能成顺子吗？',rule:'二三四索是顺子，牌形齐了。但只有门清加 2 番，缺少胡牌资格。'},
  {tiles:same,win:'1s',focus:[0,1,2],prompt:'把小鸟（一索）换成四索，还能胡吗？',rule:'万、筒、索都有一二三，组成三色同顺。它给胡牌资格，门清再加 2 番。'}
]
const drills=[
  {tiles:ordinary,win:'4s',context:{riichi:true,winMethod:'tsumo'},note:'门清，已立直，普通自摸四索，无宝牌',rule:'四组一对已齐。门清和立直共加 4 番，仍没有胡牌资格。'},
  {tiles:'234m 678m 234p 234s 东东',note:'门清，无宝牌',rule:'三门各有二三四，三色同顺给资格，门清再加番。'},
  {tiles:'123m 456m 789m 35p 东东',note:'门清，无宝牌',rule:'万子虽有一到九，但三筒和五筒缺四筒，整手没有成形。'},
  {tiles:'11m 33m 44p 77p 33s 南南 中中',note:'没有碰杠，无宝牌',rule:'七个对子是独立完成形，七对本身就给资格。'},
  {tiles:treasures,note:'指示牌一筒，二筒是宝牌',indicators:['1p'],rule:'只有一张二筒。宝牌不足三张只加番，这手也没有其他资格。'},
  {tiles:treasures,note:'同一手牌，改为三筒指示四筒',indicators:['3p'],rule:'三张四筒都是宝牌。四组一对也已齐，所以能胡。'},
  {tiles:'345m 444p 678s 12p 东东 南',note:'指示牌三筒，四筒是宝牌',indicators:['3p'],rule:'已有三张宝牌，但一、二筒和南风凑不成一组。宝牌不能替你补齐牌形。'},
  {tiles:'19m 19p 19s 东南西北 中发白 白',note:'无碰杠，无宝牌',rule:'十三种幺九字牌齐全，白板有两张。国士无双也能胡。',context:{redDie:2,whiteDie:4}}
]


function prepare(item) {
  const fixed=item.fixed || []
  const groups=item.tiles.split(' ').map((part,key)=>{
    const tiles=parseCompactTiles(part)
    return {key,focus:!!item.focus?.includes(key),cards:tiles.map((tile,i)=>({key:i,tile,label:tileLabel(tile)}))}
  })
  const concealedTiles=groups.slice(fixed.length).flatMap(g=>g.cards.map(c=>c.tile))
  const input={concealedTiles,winTile:item.win || concealedTiles[concealedTiles.length-1],
    melds:fixed.map((kind,i)=>({kind,tile:groups[i].cards[0].tile})),
    context:item.context || {},doraIndicators:item.indicators || []}
  return {groups,input}
}
function evaluate(item) {
  const {groups,input}=prepare(item)
  const score=scoreWinningHand(input)
  const verdict=score.legal?2:score.shape==='none'?0:1
  return {groups,input,score,verdict}
}

function overview() {
  return groups.map(({title,items})=>({title,names:items.map(item=>{
    if (item.short) return item.short
    return evaluate(item).score.qualifications.find(q=>q.code===item.code).label
  }).join('　')}))
}
module.exports={groups,bonuses,compare,drills,prepare,evaluate,overview}
