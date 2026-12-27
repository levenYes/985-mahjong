const kokushiStage=require('./kokushi-stage')
const peakSettlement=require('./peak-card')
const rankCeremony=require('./peak-ceremony')
const champion=require('./champion')
const {detail:proofDetail,copyReceipt}=require('../proofs/detail')
const settlement=require('../settlement')
const receipts=require('../../fair/receipts')
const {scoreTone} = require('../../score-tone')
const {avatarList,avatarUrl}=require('../../../profile-avatar')
const teaching = require('./teaching')
const {WinPresentation} = require('./win-presentation')
const { defaultMinDealerMa, legacyMinDealerMa } = require('../../match')
const { roundBills, roundDelta, validLiability, winPaymentLabel, winSourceAction, fourthSetNotes } = require('./round-bills')
const { waitHint, discardHints, unseenCopies } = require('../../engine/wait-hint')
const { foldDiscardIndex } = require('./fold-discard')
const game = require('../../engine/table')
const api = require('../../room')
const {roomGone,resolveExit,uncertain,alreadyApplied,staleAction}=require('../../../room-state')
const weather=require('./weather')
const emoteMotion = require('./emote-motion')
const {usage,tableGroup,observeMenu}=require('../../../usage')
const {newMeldWarnings, activeMeldWarning, honorDiscardRisks, assignedHonorPayer, assignedFourthPayer} = require('./meld-warnings')
const {expressions, interactions, quickPhrases} = require('../../emotes')
// Promote popular lines without hiding new recordings or moving targets mid-game.
const featured=['inspect','bad-draw','bad-swap','pass-hu','regret','going-home','heartburn']
const phraseOrder=kind=>featured.includes(kind)?featured.indexOf(kind):featured.length
const {
  tileLabel,
  isTileId,
  tileIndex,
  tileFromIndex,
  TERMINAL_HONOR_INDICES,
  countsFromTiles,
  nextDora,
} = require('../../engine/tiles')
const labels = {
  win: '胡牌',
  riichi: '立直',
  openRiichi: '明牌立直',
  openKan: '明杠',
  addedKan: '公杠',
  concealedKan: '暗杠',
  pon: '碰',
  pass: '过',
}
const progressLabels = {choosing:'未选好', chosen:'已选好', auto:'自动换牌'}
const botModes = [
  {mode:'follow',label:'跟打'},
  {mode:'compare',label:'对照'},
  {mode:'off',label:'关闭'},
]
const clock = require('../../exchange-clock')
const {buildMotion} = require('./exchange-motion')
const winds = ['东', '南', '西', '北']
function openKanSource(g, seat, index) {
  const melds=g.players[seat].melds
  const meld=melds[index]
  let from=meld.from
  // Old replays have bills in call order. Count even exempt calls so a
  // missing payer cannot shift the next badge onto the wrong set.
  if (from==null) {
    const calls=melds.filter(m=>m.kind==='openKan')
    const bills=(g.kongPayments || []).filter(b=>b.kind==='openKan' && b.to===seat)
    if (calls.length!==bills.length) return {}
    const payers=bills[calls.indexOf(meld)].payers
    if (payers?.length===1) from=payers[0]
  }
  if (!Number.isInteger(from) || from<0 || from>3 || from===seat) return {}
  const wind=winds[(from-g.dealer+4)%4]
  // Seats are already relative to the viewer, independent of the dealer.
  return {source:from,sourceDirection:['down','right','up','left'][from],
    label:'明杠 · '+g.names[from]+'（'+wind+'）放杠'}
}
function tablePhotos(page,g) {
  // Names and players are viewer-relative. Resolve ties and bot art by physical seat.
  const view=g.viewSeat ?? page.viewSeat ?? 0
  const bots=page.watchMode || page.replayRound ? page.viewerBots : page.scoreBots
  const isBot=(p,i)=>!!(p.botLabel || bots?.[i])
  // A tile selection, clock tick or replay step usually keeps the very same roster.
  const cache=page.portraitCache
  const same=cache && cache.view===view && cache.id===page.id && cache.round===g.round
  // Final snapshots retain the name but lose the avatar of a player who left.
  const key=(p,i)=>same && page.vacated?.[i] && !p.avatar && cache.rows[i].botSeat==null &&
    cache.rows[i].name===g.names[i] ? cache.rows[i].avatar : p.avatar
  if (same && cache.rows.every((row,i)=>
    row.name===g.names[i] && row.avatar===key(g.players[i],i) &&
    (row.botSeat!=null)===isBot(g.players[i],i))) return cache.photos
  const rows=g.players.map((p,i)=>{
    const tie=(view+i)%4
    return {name:g.names[i],avatar:key(p,i),tie,botSeat:isBot(p,i)?tie:null}
  })
  const photos=avatarList(rows)
  page.portraitCache={view,id:page.id,round:g.round,rows,photos}
  return photos
}
function tableSpeaker(speaker, seat) {
  if (speaker === 'ye') return 'dylan'
  return speaker || (seat % 2 ? 'dylan' : 'serena')
}
function signedScore(value) {
  return value > 0 ? '+' + value : String(value)
}
const riverLineSize = 7
function followsDeclaration(player, index) {
  const marker = player.riichiRiverIndex
  return Number.isInteger(marker) && index > marker &&
    Math.floor(index / riverLineSize) === Math.floor(marker / riverLineSize)
}
function riverCell(seat, index, groups) {
  const group = Math.floor(index / riverLineSize)
  const slot = index % riverLineSize
  switch (seat) {
    case 1: return { row: riverLineSize - slot, column: group + 1 }
    case 2: return { row: groups - group, column: riverLineSize - slot }
    case 3: return { row: slot + 1, column: groups - group }
    default: return { row: group + 1, column: slot + 1 }
  }
}
function tiles(list) {
  return list.map((tile, i) => ({ tile, key: i, label: tileLabel(tile) }))
}
// A replay may also have later frames and revealed hands. Project only the
// current screen's discards, in play order even for the three rotated rivers.
function riverPreview({seat,name,wind,river}) {
  if (!river.length) return null
  // WXS may receive an undefined nested length on a second press. Send both
  // layouts with the same public snapshot, including on a change of turn.
  const grid = limit => {
    const cols = Math.min(river.length,limit)
    return '--peek-cols:'+cols+';--peek-rows:'+Math.ceil(river.length/cols)+';'
  }
  return {seat,name,wind,count:river.length,grid:grid(river.length > 21 ? 8 : 7),compact:grid(river.length > 20 ? 6 : 5),
    river:river.map(({key,tile,declaration})=>({key,tile,declaration}))}
}
// The record sheet searches only the four displayed rows, independently of hand selection.
function recordMatches(players,tile) {
  if (!isTileId(tile) || !Array.isArray(players)) return null
  let total=0
  const seats=[]
  for (const player of players) {
    if (!Array.isArray(player?.river)) continue
    const count=player.river.filter(card=>card?.tile===tile).length
    if (!count) continue
    total+=count
    seats.push((player.wind ? player.wind+'家' : '座风未知')+(count>1?'×'+count:''))
  }
  if (!total) return null
  const name=tile==='white'?'白板':tile==='red'?'红中':tileLabel(tile).replace(/^[1-9]/,n=>'零一二三四五六七八九'[n])
  return {tile,label:name+' · 牌河 '+total+' 张 · '+seats.join('、')}
}
// Only reorder the flex items. Taps, wait hints and discards keep the engine's hand indices.
function sevenPairsOrder(hand) {
  const counts=countsFromTiles(hand)
  const entries=hand.map((tile,index)=>{
    const id=tileIndex(tile)
    const count=counts[id]
    // Four identical tiles form two pairs.
    return {index,id,group:count===4 ? 2 : count}
  })
  entries.sort((a,b)=>b.group-a.group || a.id-b.id || a.index-b.index)
  const positions=[]
  entries.forEach(({index},position)=>{positions[index]=position})
  return positions
}
function sevenPairsDiscardHint(hand,tile) {
  if (!tile) return null
  const counts=countsFromTiles(hand)
  const pairs=counts.reduce((sum,n)=>sum+Math.floor(n/2),0)
  const splits=counts[tileIndex(tile)]%2===0
  return {tile:tileLabel(tile),splits,text:splits?'拆1对，剩'+(pairs-1)+'对':'不拆对，仍有'+pairs+'对'}
}
function doraByTile(indicators) {
  const marked = {}
  for (const indicator of indicators) marked[nextDora(indicator)] = true
  return marked
}
const seatPositions = ['我','下家','对家','上家']

function personalReplay(p) {
  return p.replayRound && p.data.replayMode && p.data.replayReady && !p.watchMode && !p.data.watchMode &&
    !p.replayCode && !p.cupReplay && !p.data.sharedReplay && !p.data.cupReplay
}
function visibleReplayHands(p,replayIndex=p.data.replayIndex) {
  return p.data.godMode && personalReplay(p) && p.g?.round===p.replayRound &&
    p.frames?.[replayIndex]===p.g && p.replayHands?.[replayIndex]
}

const suitName={m:'万',p:'筒',s:'索'}
// A tournament replay still belongs to the entrant. The other shared
// route plays someone else's seat, as does a spectator at a live table.
function ownsView(page) {
  return !page.watchMode && (!page.data.sharedReplay || !!page.data.cupReplay)
}
function resultPosition(g, seat, self) {
  return self ? seatPositions[seat] : winds[(seat-g.dealer+4)%4]+'家'
}
function winSummary(g, self) {
  if (g.variant==='sichuan') return null
  const first = g.results[0]
  if (!first) return null
  const selfDraw = first.source === null
  const sourceAction = winSourceAction(g,first)
  const robbed = sourceAction === '被抢杠'
  const sourceName = selfDraw ? '' : g.names[first.source]
  const sourcePosition = selfDraw ? '' : resultPosition(g,first.source,self)
  const winners = g.results.map(r => resultPosition(g,r.seat,self)).join('、')
  const method = g.results.length > 1 ? (robbed ? '抢杠多响' : '一炮多响')
    : selfDraw ? '自摸' : robbed ? '抢杠胡' : '点炮胡'
  const headline = selfDraw ? winners+'自摸' : sourcePosition+sourceAction+' · '+winners+'胡'
  return {method, sourceName, sourcePosition, sourceAction, headline,
    callWord:selfDraw ? '自摸' : '吃胡', callCue:selfDraw ? 'self-draw' : 'discard-win',
    specialMethod:robbed || g.results.length>1 ? method : '',
    tile:first.tile, tileName:tileLabel(first.tile)}
}

// In a single reveal either the payer or the winner is shared by all transfers.
function winBillSides(g,bills,conflict) {
  if (conflict) {
    const seats=[...new Set(g.results.flatMap(w=>[w.source,w.seat]))].filter(i=>Number.isInteger(i) && bills[i])
    const roles=seats.map(seat=>({seat,role:'牌友',amount:''}))
    const mid=Math.ceil(roles.length/2)
    return {exact:false,conflict:true,sides:[roles.slice(0,mid),roles.slice(mid)],headline:'胡牌记录不一致',tileName:'查看账单',method:'待核实'}
  }
  const first=g.results[0], self=first.source===null
  const exact=bills.length===4 && bills.every(b=>b.winDelta!==null) && g.results.every(w=>w.result?.totalIncome===bills[w.seat].winDelta)
  const card=(seat,role,pays)=>({seat,role,amount:!exact?'':pays && !bills[seat].winDelta
    ? '免付' : signedScore(bills[seat].winDelta)})
  const listed=first.payers || (exact?bills.map((_,i)=>i):[])
  const from=!self?[first.source]:first.liability?[first.liability.payer]:Array.isArray(listed)?listed:[]
  const payers=[...new Set(from)].filter(i=>Number.isInteger(i) && bills[i] && i!==first.seat)
  return {exact,many:payers.length>1 || g.results.length>1,sides:[
    payers.map(i=>card(i,winSourceAction(g,first) || (first.liability?'包付':'付自摸'),true)),
    g.results.map(w=>card(w.seat,self?'自摸':'胡牌'))
  ]}
}

function riichiIndicatorCards(g) {
  const cards = []
  for (const win of g.results) {
    for (const [i, tile] of win.extra.entries()) {
      // The engine consumes the winner's draw first when both players declared.
      const tableDraw = win.source === null && i === 1
      const winnerDraw = i === 0 && g.players[win.seat].riichi
      cards.push({
        key: cards.length, tile, label: tileLabel(tile), dora: tileLabel(nextDora(tile)),
        reason: tableDraw ? '四家立直自摸' : winnerDraw ? '胡家立直' : '放铳者立直',
        player: g.names[winnerDraw || tableDraw ? win.seat : win.source],
        winner: g.names[win.seat],
      })
    }
  }
  return cards
}

function wallSettlement(g,names) {
  if (g.variant!=='sichuan' || g.event.drawReason!=='wall') return ''
  if (!g.adjustments.length) return '无额外收付'
  const lines=g.adjustments.map(a=>a.label+'　'+names[a.payers[0]]+' 付给 '+names[a.to]+' '+a.amount+' 分')
  return ['查牌收付 · 共 '+lines.length+' 笔',...lines].join('\n')
}

function drawLabel(g) {
  return g.event.drawReason === 'consent' || g.wallCount > 0 ? '协商流局' : '流局'
}

function riichiVoice(g, seat) {
  return g.players[seat].openHand ? 'open-riichi' : 'riichi'
}

function canAutoPlayTurn(g, folding) {
  if (g.phase!=='turn' || g.actor!==0) return false
  if (!folding) return !!g.drawn && g.options.every(o=>o.kind==='riichi')
  // Passing a concealed or added kong means discarding normally, never sending a response.
  const self=g.players[0]
  return self.hand.length+3*self.melds.length===14 &&
    g.options.every(o=>['riichi','concealedKan','addedKan'].includes(o.kind))
}

const discardLabels={manual:'手动出牌',fold:'弃胡自动舍牌',autoDraw:'自动摸打',riichiAuto:'立直后自动摸打'}
function ownDiscardCaption(g) {
  const {source,tile}=g.ownDiscard
  let label=discardLabels[source]
  if (typeof label!=='string' || !tile) return ''
  if (source==='manual' && (g.event.text==='立直' || g.event.text==='明牌立直')) label='手动'+g.event.text
  return '我 · '+label+' · '+tileLabel(tile)
}

function replayLandmarks(frames,self) {
  const marks = []
  for (let i = 1; i < frames.length; i++) {
    const before = frames[i-1], after = frames[i]
    const who=s=>{
      const names=after.names, name=names[s]
      return name && name.length<=4 && names.indexOf(name)===names.lastIndexOf(name) ? name : resultPosition(after,s,self)
    }
    let label
    if (before.phase === 'exchange' && ['turn','dingque'].includes(after.phase)) label = '换三张'
    else if (before.phase==='dingque' && after.phase==='turn') label='定缺完成'
    else if (after.variant==='sichuan' && after.results.length>before.results.length)
      label=after.results.slice(before.results.length).map(w=>who(w.seat)+(w.source===null?'自摸':'胡牌')).join('、')
    else if (before.phase !== 'ended' && after.phase === 'ended') label = after.variant==='sichuan'?'血战结算':winSummary(after,self)?.headline || drawLabel(after)
    else if (before.eventNumber !== after.eventNumber &&
      ['碰','明杠','加杠','暗杠','立直','明牌立直'].includes(after.event.text)) {
      label = who(after.event.seat) + after.event.text
    }
    if (label) marks.push({index:i-1,label})
  }
  return marks
}

// Only the thirteen public tile types appear in the reveal.
const kokushiFan = TERMINAL_HONOR_INDICES.map((index,position)=>{
  const offset=position-6
  const direction=position%2===0 ? -1 : 1
  return {tile:tileFromIndex(index),style:`--flight:${direction*(40+Math.abs(offset)*3)}vw;--spin:${direction*72}deg;--tilt:${offset*1.8}deg;--drop:${offset*offset*.47}%;--delay:${580+position*42}ms`}
})

function kokushiRollView(g) {
  const roll = g.kokushiRoll
  if (!roll) return null
  const name = g.names[roll.seat]
  if (!roll.dice) return {name, seat:roll.seat, fan:kokushiFan}
  const [red, white] = roll.dice
  const high = Math.max(red, white)
  return {
    name, seat:roll.seat,
    dice:roll.dice.map((value,i)=>({color:i===0?'red':'white', label:i===0?'红骰':'白骰', value, keep:value===high})),
    choice:red===white ? '同点，取一次' : red>white ? '取红骰' : '取白骰',
    high, fan:13+high,
  }
}

function fanParts(list) {
  return list.map((entry,i) => ({...entry, prefix:i ? '＋ ' : ''}))
}
function winningGroups(win) {
  const groups = handGroups(win)
  let hit
  for (const [i, group] of groups.entries()) {
    const m = win.result.decomposition?.melds?.[i]
    if (m && (m.type === 'kong' || m.concealed === false || (m.source && m.source !== 'hand'))) continue
    const card = group.cards.filter(c => c.tile === win.tile).pop()
    if (!card) continue
    if (hit) return groups // More than one possible group. Keep just the title tile.
    hit = card
  }
  if (hit) hit.winning = true
  return groups
}
function handGroups(win) {
  const group = (label, cards) => ({ label, cards: tiles(cards) })
  if (!win.result) return []
  if (win.result.shape === 'kokushi') return [group('国士无双', win.concealed)]
  if (win.result.shape === 'seven-pairs') {
    return win.concealed
      .filter((_, i) => i % 2 === 0)
      .map((t) => group('', [t, t]))
  }
  const { melds, pair } = win.result.decomposition || {}
  if (!Array.isArray(melds) || !Number.isInteger(pair)) return []
  const groups = melds.map((m) => {
    if (m.type === 'sequence') {
      return group(
        '顺子',
        [m.start, m.start + 1, m.start + 2].map(tileFromIndex),
      )
    }
    return group(
      labels[m.source] || '刻子',
      Array(m.type === 'kong' ? 4 : 3).fill(tileFromIndex(m.tile)),
    )
  })
  groups.push(group('将牌', Array(2).fill(tileFromIndex(pair))))
  return groups
}
// Regular draws consume the head. Indicators and replacement draws use the tail.
function visibleWall(g) {
  const supplements = g.players.reduce(
    (n, p) => n + p.melds.filter((m) => m.kind !== 'pon').length,
    0,
  )
  const extra = g.results.reduce((n, win) => n + win.extra.length, 0)
  const blood=g.variant==='sichuan'
  const end = (blood?108:136) - g.indicators.length - supplements - extra
  const start = end - g.wallCount
  return [1, 0, 3, 2].map((absoluteSeat, side) => {
    const seat = (absoluteSeat + 4 - g.viewSeat) % 4
    // Slots are painted left-to-right or top-to-bottom. The near and left walls
    // are traversed in the opposite direction when following the head of the wall.
    const length = blood?14-side%2:17
    const stacks = Array.from({ length }, (_, key) => {
      const offset = seat === 0 || seat === 3 ? length-1-key : key
      const first = (blood?[0,28,54,82][side]:side*34) + offset * 2
      return {
        key,
        layers: Math.max(0, Math.min(end, first + 2) - Math.max(start, first)),
      }
    })
    return { seat, stacks }
  })
}

function exchangeChoices(hand, picks, rules) {
  const selectable = new Set(picks)
  if (picks.length === 3) return selectable
  for (let a = 0; a < hand.length - 2; a++) {
    for (let b = a + 1; b < hand.length - 1; b++) {
      for (let c = b + 1; c < hand.length; c++) {
        if (picks.every(i => i === a || i === b || i === c) &&
            rules.validExchange([hand[a], hand[b], hand[c]])) {
          selectable.add(a)
          selectable.add(b)
          selectable.add(c)
        }
      }
    }
  }
  return selectable
}

function exchangeState(hand,picks,rules,selectable) {
  const exchangeSlots=[0,1,2].map(slot=>{
    const index=picks[slot],tile=hand[index]
    return {slot,index,tile:tile || '',label:tile ? tileLabel(tile) : ''}
  })
  let swapHint=''
  if (picks.length && selectable?.size>picks.length) {
    // Include the picked tiles: an honor can leave only 1/9 of one suit available.
    const faces=Array.from(selectable,i=>hand[i])
    const suit=t=>suitName[t.slice(1)]
    const first=suit(hand[picks[0]]), name=first?first+'子':'字牌'
    const count=(3-picks.length)+' 张'
    const range=faces.every(t=>suit(t)===first) ? name :
      faces.every(t=>TERMINAL_HONOR_INDICES.includes(tileIndex(t))) ? '幺九字牌' : name+'或 '+count+'幺九字牌'
    swapHint='再选 '+count+range
  }
  return {exchangeSlots,exchangeKey:picks.join('/'),picked:picks.length,swapHint,canExchange:rules.validExchange(picks.map(i=>hand[i]))}
}

// A position in the button row can become a different command while a
// finger is down. Other players answering the same win offer may, however,
// advance the version without changing our decision.
function moveKey(g,option,riichi) {
  return [g.round,g.phase,g.pending?.sinceVersion ?? g.eventNumber,g.pending?.source,
    g.pending?.tile || g.drawn,option.kind,option.tile,riichi || ''].join('/')
}

function readSetting(key, fallback) {
  try {
    const v = wx.getStorageSync(key)
    return v === '' ? fallback : v
  } catch (_) {
    return fallback
  }
}

function alreadyShown(data, patch) {
  return Object.keys(patch).every(key=>{
    const value=patch[key], shown=data[key]
    return value===shown || (value && typeof value==='object' && JSON.stringify(value)===JSON.stringify(shown))
  })
}

// Skip unchanged, callback-free status updates before drawing the next tile.
// Votes, viewers and connection state can change without a new game version.
function updateStatus(page, patch) {
  if (!alreadyShown(page.data, patch)) page.setData(patch)
}
function peakChanged(peak,error) {
  return peak?.rulesVersion===3 && error.status===409 && /刷新榜单/.test(error.message)
}

// Sweep obstacle edges for the nearest free slot.
function seatDetailPosition([felt,plate,card,blocks]=[],compact=0,seat) {
  if (!felt || !plate || !card?.width || !Array.isArray(blocks) || !blocks.length) return
  const {width:w,height:h}=card, x0=plate.left+(plate.width-w)/2, y0=plate.top+(plate.height-h)/2
  const edge=felt.width>=2*felt.height ? Math.min(38,felt.width*.04) : 5
  const left=felt.left+edge, right=felt.right-edge
  blocks=blocks.concat({left:right-102,right,top:felt.top,bottom:felt.top+45})
  blocks.sort((a,b)=>a.left-b.left)
  const pad=compact ? 2 : 3
  let best=(felt.width*(compact===2 ? .46 : compact ? .34 : seat===2 ? .16 : .24))**2, style
  for (const y of [y0,felt.top+4,felt.bottom-h-4,...blocks.flatMap(b=>[b.top-h-pad,b.bottom+pad])]) {
    if (y<felt.top+4 || y+h>felt.bottom-4 || (y-y0)**2>=best) continue
    let start=left
    function gap(end) {
      if (end-start<w) return
      const x=Math.max(start,Math.min(x0,end-w)), d=(x-x0)**2+(y-y0)**2
      if (d<best) {
        best=d
        style='left:'+(x-felt.left)+'px;top:'+(y-felt.top)+'px'
      }
    }
    for (const b of blocks) if (b.top<y+h+pad && b.bottom>y-pad) {
      gap(Math.min(right,b.left-pad))
      start=Math.max(start,b.right+pad)
    }
    gap(right)
  }
  return style
}

Page({
  ...require('../../../hall/pages/choice/cards'),
  data: {
    minDealerMa:defaultMinDealerMa,
    exchangeOrders:{下家:'下家→我→上家',对家:'我⇄对家',上家:'上家→我→下家'},
    exchangeTiming:'--roll:'+clock.diceEnd+'ms;--spin:'+(clock.diceEnd-120)+'ms;'+
      '--route:'+(clock.flightEnd-clock.diceEnd)+'ms;--flip:'+(clock.flipEnd-clock.flightEnd)+'ms;'+
      '--hold:'+(clock.revealEnd-clock.flipEnd)+'ms;--settle:'+(clock.landed-clock.revealEnd)+'ms;',
    round: 1,
    billSeat: 0,
    passWinDialog: null,
    waiting: false,
    turnSeconds: null,
    weekendTimeoutHints: ['下次免扣', '下次免扣', '下次扣 1 分', '下次扣 2 分', '下次扣 4 分'],
    noPon: false,
    sevenPairsMode: false,
    pendingDiscard: null,
    botModes,
    botArrow:-1,
    autoDiscardOn: false,
    autoDiscardAvailable: false,
    foldDiscardOn: false,
    autoWinAvailable: false,
    autoWinOn: false,
    riverPeek: null,
    recordLookup: null,
    seatDetail: null,
    players: [],
    hand: [],
    actions: [],
    indicators: [],
    sheet: '',
    sound: true,
    musicVolume: 30,
    effectsVolume: 100,
    riichiNotice: '',
    riichiThrows: {},
    meldNotice: null,
    weatherDefaultPhoto:avatarUrl(),weatherFailedPhoto:'',
    weather:null,weatherMode:0,weatherModes:weather.modes,weatherPreview:null,weatherCount:weather.samples.length,
    emoteEffects: [],
    emoteReplies: [],
    emoteCooldownSeconds: 0,
    quickPhrases:[...quickPhrases].sort((a,b)=>phraseOrder(a.kind)-phraseOrder(b.kind)),
    quickBubble: null,
  },
  updateWatchInfo(info) {
    if (!info) return
    updateStatus(this,{watchTarget:info.target,watchPending:info.pending,watchViewers:info.viewers,
      watchCounts:this.relativeCounts(info.counts)})
  },
  relativeCounts(counts) {
    return [0,1,2,3].map(i=>counts[(i+(this.viewSeat || 0))%4] || 0)
  },
  inspectWatchers(e) {
    if (!this.watchMode && !this.replayRound && Number(e.currentTarget.dataset.seat)===0) this.setData({sheet:'watch'})
  },
  async decideWatch(e) {
    if (this.watchMode || this.watchDeciding || this.exiting || this.leftRoom) return
    this.watchDeciding=true
    try {
      const {request,decision}=e.currentTarget.dataset
      const info=await api.call('mjwatchdecide',{id:this.id,request,decision})
      if(this.active && !this.leftRoom && !this.exiting) this.updateWatchInfo(info)
    } catch(error) {
      if (!this.active || this.exiting || this.leftRoom) return
      if (roomGone(error)) return this.problem(error)
      if (error.status===409) {
        this.resync()
        return wx.showToast({title:'观战申请已变更',icon:'none'})
      }
      wx.showToast({title:error.message,icon:'none'})
    }
    finally { this.watchDeciding=false }
  },
  onShareAppMessage() {
    if (!this.watchMode && !this.replayRound && this.data.watchTarget) return {
      title:'申请看'+this.data.watchOwner+'的985麻将牌桌',
      path:'/mahjong/pages/watch/watch?id='+encodeURIComponent(this.id)+'&target='+encodeURIComponent(this.data.watchTarget)}
    return {title:'985麻将馆',path:'/hall/pages/lobby/lobby'}
  },
  closeWatchView(watchMessage) {
    this.leftRoom=true
    this.stopReading()
    clearTimeout(this.watchActionTimer)
    clearTimeout(this.watchDrawTimer)
    clearTimeout(this.maRevealTimer)
    kokushiStage.stop(this)
    this.cancelWinShow()
    this.stopVoice()
    this.clearExchangeFeedback()
    this.g=null
    this.setData({watchVisible:false,watchAction:'',watchDraw:false,sheet:'',recordLookup:null,hand:[],players:[],received:'',watchMessage})
  },
  async readWatch() {
    const generation=this.watchGeneration
    const result=await api.call('mjwatchlive',{id:this.id,after:this.version || undefined})
    if (!this.active || this.leftRoom || generation!==this.watchGeneration) return
    if (result.status!=='active') {
      this.closeWatchView(result.outcome ? result.outcome+' · 本场已结束' :
        ({revoked:'牌友已收回观战授权',closed:'本场观战已结束',pending:'正在等待授权'})[result.status] || '观战已结束')
      if (result.status==='revoked') {
        wx.showToast({title:'牌友已收回观战授权',icon:'none'})
        this.returnToScore()
      }
      return
    }
    if (!this.watchRequest || result.request!==this.watchRequest) return this.closeWatchView('观战申请已变更，请重新确认')
    const frame=result.room || result.frames?.[0]
    if (frame) {
      const before=this.g, game=frame.game
      if (game?.drawn && before && (before.drawn!==game.drawn || before.phase!==game.phase || before.eventNumber!==game.eventNumber)) {
        clearTimeout(this.watchDrawTimer)
        this.setData({watchDraw:true})
        this.watchDrawTimer=setTimeout(()=>this.setData({watchDraw:false}),850)
      }
      this.accept(frame)
      if (frame.operation) {
        clearTimeout(this.watchActionTimer)
        const action=labels[frame.operation] || ({discard:'出牌',exchange:'换牌'})[frame.operation]
        this.setData({watchAction:action || ''})
        this.watchActionTimer=setTimeout(()=>this.setData({watchAction:''}),900)
      }
    }
    this.watchCatchUp=result.frames?.length>1
    this.setData({watchVisible:true,watchName:result.name,watchCounts:this.relativeCounts(result.counts),watchMessage:'',syncError:''})
  },
  async exitWatch() {
    if (this.watchExiting || this.returning) return
    const id=this.id,request=this.watchRequest
    if (this.leftRoom || !request) return this.completeExit()
    this.watchExiting=true
    this.watchExitPending=true
    this.stopReading()
    this.setData({watchVisible:false,sheet:'',watchMessage:'正在退出观战…'})
    try {
      await api.call('mjwatchstop',{id,request})
    } catch(e) {
      if (!roomGone(e)) {
        // Live reads can lock a seat. Check only the original request, without resubscribing.
        const r=await api.call('mjwatchfind',{id}).catch(err=>roomGone(err)?{status:'closed'}:null)
        if (r?.status!=='closed') {
          if (r?.id===id && r.request && r.request!==request)
            return this.closeWatchView('观战申请已变更，请重新确认')
          if (r?.id!==id || r?.request!==request)
            return this.setData({watchMessage:'退出结果未确认，请再点「退出观战」'})
          if (!['left','denied','revoked'].includes(r.status))
            return this.setData({watchMessage:'尚未退出，请再点「退出观战」'})
        }
      }
    } finally { this.watchExiting=false }
    this.completeExit()
  },
  stopReading() {
    this.closeSeatDetail()
    this.endRiverPeek()
    clearTimeout(this.timer)
    this.visibilityEpoch=(this.visibilityEpoch || 0)+1
    this.reading=false
    if (this.watchMode) this.watchGeneration++
  },
  resync() {
    this.stopReading()
    this.needsSnapshot=true
    return this.refresh()
  },
  completeExit() {
    this.leftRoom=true
    this.stopReading()
    if (this.motion || this.data.exchangeGlow) this.clearExchangeFeedback()
    if (this.active) this.returnToScore()
    else this.exitOnShow=true
  },
  returnToScore() {
    if (this.returning || this.exiting && !this.leftRoom) return
    this.endRiverPeek()
    this.returning=true
    const fallback=()=>wx.reLaunch({url:this.data.peak?.rulesVersion===3?'/mahjong/pages/peak/peak':'/hall/pages/lobby/lobby',fail:()=>{
      this.returning=false
      if (this.active) wx.showToast({title:'返回失败，请再点一次',icon:'none'})
    }})
    if (getCurrentPages().length > 1) wx.navigateBack({fail:fallback})
    else fallback()
  },
  onLoad(query) {
    this.emoteAfter = 0
    this.emoteSendCount = 0
    this.id = query.id
    this.watchMode=query.watch==='1'
    this.watchRequest=null
    if (this.watchMode && typeof query.request==='string') {
      try {
        const request=decodeURIComponent(query.request)
        if (request.trim()) this.watchRequest=request
      } catch (_) {}
    }
    this.watchGeneration=0
    this.setData({watchMode:this.watchMode,watchVisible:false,watchCounts:[],watchPending:[],watchViewers:[]})
    this.cupReplay=(query.king||query.weekend) && query.replay ? {event:Number(query.king||query.weekend),slot:Number(query.slot)||undefined,round:Number(query.replay)} : null
    this.cupAction=query.king?'mjkingreplay':'mjweekendreplay'
    this.replayCode=this.watchMode ? '' : query.code
    this.replayRound = this.watchMode ? 0 : this.replayCode ? 1 : Number(query.replay)
    if(!this.watchMode)usage.feature(this.replayRound?'replay':'table')
    this.setData({replayMode:!!this.replayRound,sharedReplay:!!this.replayCode || !!this.cupReplay,cupReplay:!!this.cupReplay,godMode:false})
    this.reviewSeat = query.fourth === undefined ? null : Number(query.fourth)
    this.initMusic()
    this.coachEnabled=readSetting('985-coach-enabled',false)===true
    const savedWeather=readSetting(weather.setting,0)
    const botMode=readSetting('985-bot-mode','compare')
    const muted=readSetting('985-coach-muted',[])
    this.mutedTips=Array.isArray(muted) ? muted : []
    this.picks = []
    this.highlight = -1
    this.inspectedIndex = -1
    this.version = 0
    this.setData({
      botMode:botModes.some(item=>item.mode===botMode) ? botMode : 'compare',
      weatherMode:[0,1,2].find(i=>i===savedWeather) || 0,
      sound:readSetting('practice-sound',true),
      vibration:readSetting('mahjong-turn-vibration',true),
      showNoPonButton:readSetting('mahjong-show-no-pon',true)!==false,
      showAutoDiscardButton:readSetting('mahjong-show-auto-discard',true)!==false,
      showExchangeOrder:readSetting('mahjong-show-exchange-order',false)===true,
      showUnseenCopies:readSetting('mahjong-show-unseen-copies',false)===true,
      musicVolume:readSetting('practice-music-volume',30),
      effectsVolume:readSetting('practice-effects-volume',100),
    })
  },
  onShow() {
    this.needsSnapshot = true
    this.active = true
    if (this.exitOnShow) return this.returnToScore()
    if (this.peakDestination) return this.enterPeakTable()
    this.prepareTableAudio()
    if (require.async) require.async('../../../effects/ready.js').catch(()=>{})
    this.syncMusic()
    this.scheduleMaReveal()
    if (this.replayRound) {
      if (!this.frames) this.loadReplay()
      return
    }
    this.refresh()
    kokushiStage.prepare(this)
  },
  measureTable() {
    if (typeof wx==='undefined' || typeof wx.createSelectorQuery!=='function') return
    const query=wx.createSelectorQuery().in(this)
    query.select('.felt').boundingClientRect()
    query.select('.hand').boundingClientRect()
    query.exec(([felt,hand])=>{
      if (!felt || !felt.width || !felt.height) return
      const safe=hand?.width ? {left:hand.left-felt.left,right:hand.right-felt.left,bottom:hand.bottom-felt.top} : null
      const old=this.tableSize
      if (old && old.windowWidth===felt.width && old.windowHeight===felt.height &&
          (!safe || safe.left===old.safeArea?.left && safe.right===old.safeArea?.right && safe.bottom===old.safeArea?.bottom)) return
      this.tableSize={windowWidth:felt.width,windowHeight:felt.height,...(safe?{safeArea:safe}:{})}
    })
  },
  onReady() { this.measureTable() },
  onResize() {
    this.closeSeatDetail()
    this.endRiverPeek()
    this.cancelSwipe()
    this.nextLanding=null
    this.tableSize=null
    this.measureTable()
  },
  onHide() {
    this.closeReplayRack()
    this.closeSeatDetail()
    this.endRiverPeek()
    clearTimeout(this.dissolveTimer)
    this.cancelFinalShare()
    this.nextLanding=null
    kokushiStage.stop(this)
    if (this.data.kokushiFlying) this.setData({kokushiFlying:false})
    rankCeremony.dismiss(this)
    champion.stop(this)
    this.cancelSwipe()
    this.pressedMove=null
    this.clearTileHint()
    this.resumePending=!!this.g && !this.watchMode && !this.replayRound
    this.visibilityEpoch=(this.visibilityEpoch || 0)+1
    if (!this.replayRound) this.reading=false
    this.inspectedIndex=-1
    this.highlight=-1
    if (this.practice && (this.data.discardIndex>=0 || this.data.botArrow>=0 || this.data.botCompare)) {
      this.setData({...this.selectionState('','',false,false),botArrow:-1,botCompare:null})
    }
    this.clearAutoResponse()
    this.clearPendingDiscard()
    this.clearReturnNotice()
    clearTimeout(this.tipTimer)
    this.setData({coachTip:null})
    this.cancelAutoDiscard()
    this.setData({autoDiscardOn:false,autoDiscardAvailable:false,foldDiscardOn:false})
    this.cancelWinShow()
    this.closePassWin()
    this.closeChoice()
    this.clearMeldWarnings()
    this.clearReplies()
    usage.flush()
    this.clearQuickPhrases()
    this.stopSocialAudio()
    if(this.data.sheet==='emotes')this.setData({sheet:''})
    if (this.watchMode) {
      this.watchGeneration++
      clearTimeout(this.watchActionTimer)
      clearTimeout(this.watchDrawTimer)
      this.setData({watchVisible:false,watchAction:'',watchDraw:false})
    }
    this.active = false
    this.syncMusic()
    clearTimeout(this.maRevealTimer)
    clearTimeout(this.turnTimer)
    this.stopCountVoice()
    this.needRiichiBaseline = true
    clearTimeout(this.bloodTimer)
    clearTimeout(this.riichiTimer)
    this.setData({riichiNotice:'',riichiThrows:{},bloodWin:''})
    clearTimeout(this.timer)
    this.stopVoice()
    if (this.replayRound) return this.pauseReplay()
    clearTimeout(this.flashTimer)
    const interrupted=this.motion && this.g
    this.clearExchangeFeedback()
    this.feedbackRound = null
    // The route overlay is gone. Do not leave three empty slots on resume
    // while waiting for the authoritative snapshot.
    if (interrupted) {
      this.setData({restoringExchange:true})
      this.render()
    }
    this.setData({flashTile:null,discardFlight:[]})
  },
  onUnload() {
    if (this.watchMode && !this.watchExitPending && !this.leftRoom && this.watchRequest) api.call('mjwatchstop',{id:this.id,request:this.watchRequest}).catch(()=>{})
    this.onHide()
  },
  schedule(delay=700) {
    clearTimeout(this.timer)
    if (!this.replayRound && this.active && !this.leftRoom && !this.exiting && !this.returning) this.timer = setTimeout(()=>this.refresh(true),this.watchMode && this.watchCatchUp ? 180 : delay)
  },
  voiceCursor() {
    if (this.active && this.data.sound && !this.needRiichiBaseline && this.g)
      return {round:this.g.round, voiceAfter:this.g.eventNumber}
    return {}
  },
  retryTable() {
    if (!this.reading && this.data.syncError) return this.resync()
  },
  async refresh(waitForChange=false) {
    // A later move keeps the subscription alive. Exchange is the only write
    // also settled by a same-round snapshot confirming this seat's submission.
    const canSubscribe=waitForChange && (this.confirmExchangeFromRead ||
      this.moveVersion!=null && this.version>this.moveVersion)
    if (!this.active || this.leftRoom || this.exiting || this.returning || this.redirecting || this.data.openingPeak || this.watchExitPending || this.reading || (this.sending && !this.needsSnapshot && !canSubscribe)) return
    if (this.watchMode && !this.watchRequest) return this.closeWatchView('观战申请已失效，请重新确认')
    this.reading = true
    const epoch=this.visibilityEpoch
    let delay=700, request
    try {
      if (this.watchMode) return await this.readWatch()
      const snapshot=this.needsSnapshot
      const acknowledged=this.exchangeAck
      const version=snapshot ? 0 : this.version
      const sendCount=this.emoteSendCount
      const wait=waitForChange && !!version && !snapshot && !this.data.syncError
      const previousWait=this.longPoll
      request=api.call('mjstate',{id:this.id,version,...(wait?{wait:true,cursor:this.paceCursor}:{}),...this.voiceCursor(),drawConsent:true,dissolveConsent:true,watchInfo:true,emoteAfter:this.emoteAfter})
      if (wait && !previousWait) this.longPoll=request
      const result=await request
      if (this.leftRoom || this.returning || epoch!==this.visibilityEpoch) return
      if (result.dissolved) return this.roomDissolved()
      if (result.liveWait) {
        this.paceCursor=result.cursor
        delay=0
      }
      if (this.active && result.room) {
        // A read started on return may have reached the server before our
        // exchange. Stay locked and read again only if it predates the ack.
        if (this.exchangeAck && result.room.version<this.exchangeAck && result.room.id===this.id) {
          delay=acknowledged ? 700 : 0
          return
        }
        this.exchangeAck=null
        this.needsSnapshot=false
        this.accept(result.room)
        this.confirmExchangeFromRead?.(result.room)
      }
      if (!waitForChange && (this.data.waiting || this.g?.phase==='ended')) delay=0
      if (this.active) {
        if (result.unchanged && this.version===version) {
          this.updateDrawConsent(result.drawConsent)
          this.updateDissolve(result.dissolveConsent)
        }
        this.updateWatchInfo(result.watchInfo)
        const cooling=this.data.emoteCooldownSeconds
        updateStatus(this,{syncError:'', emotesAvailable:Array.isArray(result.emotes),
          ...(sendCount===this.emoteSendCount && Number.isFinite(result.emoteCooldownMs)
            ? {emoteCooldownSeconds:Math.ceil(result.emoteCooldownMs/1000)} : {})})
        if (cooling && !this.data.emoteCooldownSeconds && this.data.sheet==='emotes') this.observeEmotes()
        if (result.emotes?.length) this.showEmoteEffects(result.emotes)
        if (snapshot && result.room?.game && this.version && !this.redirecting) delay=0
        // A pre-hide wait may still own the server's one slot for this seat.
        // Use its completion only to wake a fresh read, never apply its data.
        if (wait && previousWait && result.liveWait===false && result.unchanged) {
          previousWait.then(()=>{
            if (epoch===this.visibilityEpoch && this.version===version && !this.needsSnapshot && !this.data.syncError)
              this.refresh(true)
          },()=>{})
        }
      }
      return result.room
    } catch (error) {
      if (epoch===this.visibilityEpoch) this.problem(error)
    } finally {
      if (this.longPoll===request) this.longPoll=null
      if (epoch===this.visibilityEpoch) {
        this.reading=false
        this.schedule(delay)
      }
    }
  },
  closeSeatDetail() {
    if (this.data.seatDetail) this.setData({seatDetail:null})
  },
  showSeatName(e) {
    const d=this.data, seat=Number(e.currentTarget.dataset.seat), p=d.players[seat], base=d.players[0]
    const name=p?.botLabel || p?.name
    if (!name || this.leftRoom || this.returning || d.watchMode && !d.watchVisible || p.seat!==seat || seat===d.seatDetail?.seat || d.phase==='ended' || d.waiting ||
        d.sheet || d.motionStage || d.claim || d.winOffered || d.riverPeek ||
        (d.phase==='response' || d.phase==='rob') && d.actions.length) return this.closeSeatDetail()
    // Replays can contain unposted kong points. Compare the visible plates.
    const points=v=>(typeof v==='number' || typeof v==='string') && /^[+-]?\d+$/.test(v) && Number.isSafeInteger(+v) ? +v : NaN
    const delta=points(p.score)-points(base?.score)
    const view=d.replayMode || d.watchMode || !ownsView(this)
    const ref=view ? (base?.wind ? base.wind+'家' : '当前视角') : '我'
    const gap=!seat ? (view?'当前视角':'我的座位') : !Number.isSafeInteger(delta) ? '暂无分差' :
      !delta ? '与'+ref+'同分' : '比'+ref+(delta>0?'多 ':'少 ')+String(Math.abs(delta)).replace(/\B(?=(\d{3})+(?!\d))/g,',')+' 分'
    const id=this.seatDetailId=(this.seatDetailId || 0)+1
    const detail={id,seat,name,version:this.version || 0,wind:p.wind?p.wind+'家':'',gap,round:d.round}
    const measure=compact=>this.setData({seatDetail:{...detail,compact},...(d.replayRackSeat?{replayRackSeat:0}:{})},()=>{
      if (this.data.seatDetail?.id!==id) return
      if (!wx.createSelectorQuery) return this.closeSeatDetail()
      const q=wx.createSelectorQuery().in(this)
      q.select('.felt').boundingClientRect()
      q.select('.seat-'+seat+' .seat-id').boundingClientRect()
      q.select('.seat-detail').boundingClientRect()
      q.selectAll('.seat,.dealer-tag,.hub,.rack,.river .small,.stone,.wall-tile,.melds,.menu-trigger,.table-counters,.bot-shortcut,.round-label,.actions,.auto-controls,.replay-controls,.swap-notice,.rack-feedback').boundingClientRect()
      q.exec(rects=>{
        if (this.data.seatDetail?.id!==id) return
        const style=seatDetailPosition(rects || [],compact,seat)
        if (!style && compact<2 && rects?.[2]?.width) return measure(compact+1)
        this.setData({seatDetail:style ? {...detail,compact,style} : null})
      })
    })
    measure(0)
  },
  openEmotes(e) {
    this.closeSeatDetail()
    if (this.data.winOffered || this.watchMode || this.replayRound || !this.data.emotesAvailable || this.data.sheet || this.g?.phase==='ended') return
    const target = Number(e.currentTarget.dataset.seat)
    if (!this.g?.names[target]) return
    usage.count(tableGroup(this.socialSeats,target),'panel',target?'other':'self')
    this.setData({sheet:'emotes', emoteTarget:target, emoteName:this.g.names[target],
      emotePlayerId:target ? this.socialSeats?.[target] || '' : '',
      emoteMuted:this.isMuted(this.socialSeats?.[target]),
      emoteOptions:target===0 ? expressions : interactions},()=>this.observeEmotes())
  },
  observeEmotes(){
    if(this.data.sheet!=='emotes' || this.data.emoteCooldownSeconds || this.releaseObserver)return
    this.releaseObserver=observeMenu(this,usage,tableGroup(this.socialSeats,this.data.emoteTarget))
  },
  isMuted(playerId) {
    return !!playerId && !!this.mutedPlayers?.has(playerId)
  },
  togglePlayerMute() {
    const {sheet, emotePlayerId:id, emoteTarget:seat} = this.data
    if (sheet!=='emotes' || !seat || !id || id!==this.socialSeats?.[seat] || !this.muteStorageKey) return
    const muted = !this.isMuted(id)
    const next = new Set(this.mutedPlayers)
    if (muted) next.add(id)
    else next.delete(id)
    try { wx.setStorageSync(this.muteStorageKey,Array.from(next)) }
    catch (_) { wx.showToast({title:'未能保存，请重试',icon:'none'}); return }
    this.mutedPlayers = next
    weather.display(this)
    this.setData({emoteMuted:muted})
    if (muted) {
      this.stopSocialAudio(id)
      this.setData({emoteEffects:this.data.emoteEffects.filter(effect=>effect.sender!==id),
        emoteReplies:this.data.emoteReplies.filter(r=>r.sender!==id)})
      this.recentGifts=this.recentGifts?.filter(r=>r.from!==seat && r.target!==seat)
      this.scheduleEmoteCleanup()
      this.phraseQueue=(this.phraseQueue || []).filter(phrase=>phrase.sender!==id)
      if (this.data.quickBubble?.sender===id) {
        clearTimeout(this.phraseTimer)
        this.setData({quickBubble:null})
        this.nextQuickPhrase()
      }
    }
  },
  async sendEmote(e) {
    const {emoteTarget:target,emotePlayerId,sheet}=this.data
    if(sheet!=='emotes' || (target && emotePlayerId!==(this.socialSeats?.[target]||'')))return
    const {kind}=e.currentTarget.dataset
    const menu=target ? interactions : [...expressions,...quickPhrases]
    if(menu.some(o=>o.kind===kind))await this.transmitEmote(kind,target)
  },
  async replyEmote(e) {
    const id=Number(e.currentTarget.dataset.id)
    const reply=this.data.emoteReplies.find(r=>r.id===id)
    if(!reply || this.data.sheet || this.data.pendingDiscard || this.data.passWinDialog ||
       reply.expires<=Date.now() || reply.round!==this.g?.round || !reply.seat || !reply.sender ||
       this.socialSeats?.[reply.seat]!==reply.sender || this.isMuted(reply.sender) ||
       !interactions.some(o=>o.kind===reply.kind))return
    await this.transmitEmote(reply.kind,reply.seat,reply)
  },
  async transmitEmote(kind,target,reply) {
    if (!this.active || this.leftRoom || !this.data.emotesAvailable || !this.g || this.g.phase==='ended' ||
        this.data.winOffered || this.data.nextSeatWait || this.data.emoteCooldownSeconds ||
        this.emoteSending || this.watchMode || this.replayRound) return
    this.emoteSending = true
    const round=this.g.round, epoch=this.visibilityEpoch, cohort=tableGroup(this.socialSeats,target)
    const answered=reply || this.data.emoteReplies.find(r=>r.seat===target)
    usage.count(cohort,reply?'replyTap':'tap',kind)
    if(!reply){
      this.stopEmoteObserver()
      this.setData({sheet:''})
    }
    try {
      const result=await api.call('mjemote',{id:this.id,round,kind,target})
      usage.count(cohort,reply?'reply':'sent',kind)
      if(!this.active || epoch!==this.visibilityEpoch || round!==this.g?.round)return
      this.emoteSendCount++
      this.setData({emoteCooldownSeconds:Math.ceil((result.cooldownMs || 0)/1000),
        ...(answered?{emoteReplies:this.data.emoteReplies.filter(r=>r.id!==answered.id)}:{})})
      await this.refresh()
    } catch (error) {
      usage.count(cohort,'failed',kind)
      if (this.active && !this.leftRoom && !this.exiting && epoch===this.visibilityEpoch && round===this.g?.round && this.g?.phase!=='ended') {
        if (roomGone(error)) this.problem(error)
        else wx.showToast({title:error.message,icon:'none'})
      }
    } finally {
      this.emoteSending = false
    }
  },
  stopEmoteObserver(){
    this.releaseObserver?.()
    this.releaseObserver=null
  },
  clearReplies(){
    this.stopEmoteObserver()
    this.recentGifts=[]
    clearTimeout(this.emoteTimer)
    this.setData({emoteReplies:[],emoteEffects:[]})
  },
  noteGifts(effects,now,received){
    const alive=r=>r.expires>now && r.round===this.g.round
    const recent=(this.recentGifts||[]).filter(alive)
    for(const e of effects){
      if(!e.travel)continue
      const {from,target,kind,id,round,sender}=e
      const expires=received+8000
      e.paired=recent.some(r=>r.from===target && r.target===from && r.kind===kind && r.id<id)
      recent.push({from,target,kind,expires,round,id,showUntil:received+4000,pending:e,recipient:this.socialSeats?.[target]})
      if(target===0 && sender && this.socialSeats?.[from]===sender)
        usage.count(tableGroup(this.socialSeats,0),'received',kind)
    }
    this.recentGifts=recent
  },
  presentEmotes(effects=[],now=Date.now()){
    const g=this.g
    if(!this.active || this.leftRoom || !g || g.phase==='ended' || this.data.nextSeatWait)return
    // Use the existing eight-second pairing window. A decision never restarts a reply deadline.
    const deciding=g.actor===0 && g.options?.some(o=>['pon','openKan','addedKan','concealedKan','win'].includes(o.kind))
    let replies=this.data.emoteReplies
    if(!deciding) for(const gift of this.recentGifts || []){
      const {pending:e,expires,round,from,target,id,kind,recipient}=gift
      if(!e)continue
      delete gift.pending
      if(expires<=now || round!==g.round || this.isMuted(e.sender) ||
         this.socialSeats?.[from]!==e.sender || this.socialSeats?.[target]!==recipient)continue
      // Keep late replies available without replaying a stale four-second social event.
      if(gift.showUntil>now){
        e.expires=now+(kind==='bomb'?emoteMotion.bombDuration:emoteMotion.duration)
        effects.push(e)
      }
      if(target!==0 || !e.sender || replies.some(r=>r.seat===from && r.id>=id))continue
      replies=replies.filter(r=>r.seat!==from && r.expires>now && r.round===round)
      replies.push({id,seat:from,sender:e.sender,kind,round,expires,label:e.reply})
    }
    if(!effects.length && replies===this.data.emoteReplies)return
    effects.sort((a,b)=>a.id-b.id)
    const epoch=this.visibilityEpoch
    this.setData({emoteReplies:replies,emoteEffects:[...this.data.emoteEffects.filter(e=>e.expires>now),...effects]},()=>{
      if(this.visibilityEpoch!==epoch || this.g?.round!==g.round || this.g.phase==='ended')return
      for(const e of effects)this.playSocialAudio('/effects/emotes/'+e.kind+'.mp3',e.sender)
    })
    this.scheduleEmoteCleanup()
  },
  showEmoteEffects(events) {
    const fresh = events.filter(e=>e.id>this.emoteAfter && e.round===this.g?.round)
    this.emoteAfter = Math.max(this.emoteAfter,...events.map(e=>e.id))
    if (!fresh.length || this.g.phase==='ended' || this.data.nextSeatWait) return
    const animated = []
    for (const event of fresh) {
      const sender = this.socialSeats?.[event.from]
      if (this.isMuted(sender)) continue
      const phrase = event.from===event.to && quickPhrases.find(item=>item.kind===event.kind)
      if (phrase) {
        if (!this.phraseQueue) this.phraseQueue=[]
        this.phraseQueue.push({...phrase,sender,seat:event.from,round:event.round,received:Date.now()})
      } else animated.push({...event,sender})
    }
    if (this.phraseQueue?.length && !this.phraseTimer) this.nextQuickPhrase()
    if (!animated.length) return
    const epoch=this.visibilityEpoch, received=Date.now()
    const query=wx.createSelectorQuery().in(this)
    query.selectAll('.avatar').boundingClientRect()
    if (animated.some(e=>e.to===2)) query.select('.seat-2').boundingClientRect()
    query.exec(([rects,farSeat])=>{
      if (!this.active || this.visibilityEpoch!==epoch || this.g?.round!==fresh[0].round || this.g.phase==='ended' || rects?.length!==4) return
      const effects = []
      const now = Date.now()
      for (const event of animated) {
        const option = (event.from===event.to ? expressions : interactions).find(o=>o.kind===event.kind)
        const from = rects[event.from], to = rects[event.to]
        if (!option || !from || !to || this.isMuted(event.sender)) continue
        const duration=option.animated ? emoteMotion.animatedDuration
          : event.kind==='bomb' ? emoteMotion.bombDuration : emoteMotion.duration
        effects.push({...option,from:event.from,sender:event.sender,id:event.id,target:event.to,round:event.round,expires:now+duration,travel:event.from!==event.to,
          particles:emoteMotion.particles[event.kind] || [],style:emoteMotion.effectStyle(from,to,option.animated,event.to,event.to===2?farSeat:null,event.kind)})
      }
      if (!effects.length) return
      weather.interact(this,effects)
      this.noteGifts(effects,now,received)
      this.presentEmotes(effects.filter(e=>!e.travel),now)
    })
  },
  scheduleEmoteCleanup() {
    clearTimeout(this.emoteTimer)
    const pending=[...this.data.emoteEffects,...this.data.emoteReplies]
    if (!pending.length) return
    const nextExpiry=Math.min(...pending.map(effect=>effect.expires))
    this.emoteTimer=setTimeout(()=>{
      const now=Date.now()
      this.setData({emoteEffects:this.data.emoteEffects.filter(effect=>effect.expires>now),
        emoteReplies:this.data.emoteReplies.filter(r=>r.expires>now)})
      this.scheduleEmoteCleanup()
    },Math.max(0,nextExpiry-Date.now()))
  },
  nextQuickPhrase() {
    this.phraseTimer=null
    const now=Date.now()
    this.phraseQueue=this.phraseQueue.filter(p=>p.round===this.g?.round && now-p.received<8000)
    const phrase=this.phraseQueue.shift()
    if (!this.active || this.g?.phase==='ended' || !phrase) {
      this.clearQuickPhrases()
      return
    }
    this.setData({quickBubble:phrase},()=>{
      if (this.data.quickBubble?.kind===phrase.kind && this.data.quickBubble?.seat===phrase.seat)
        this.playSocialAudio(phrase.recording || '/table-audio/quick-voice/'+this.speakerAt(phrase.seat)+'/'+phrase.kind+'.mp3',phrase.sender)
    })
    this.phraseTimer=setTimeout(()=>this.nextQuickPhrase(),3900)
  },
  clearQuickPhrases() {
    clearTimeout(this.phraseTimer)
    this.phraseTimer=null
    this.phraseQueue=[]
    if (this.data.quickBubble) this.setData({quickBubble:null})
  },
  playSocialAudio(src, sender) {
    if (!this.active || !this.data.sound || !this.data.effectsVolume || this.isMuted(sender)) return
    if (!this.socialAudio) this.socialAudio=new Map()
    const audio=wx.createInnerAudioContext()
    this.socialAudio.set(audio,sender)
    const finish=()=>{if (this.socialAudio.delete(audio)) audio.destroy()}
    audio.onEnded(finish)
    audio.onError(finish)
    audio.volume=this.data.effectsVolume/100
    audio.src=src
    audio.play()
  },
  stopSocialAudio(sender) {
    for (const [audio, owner] of this.socialAudio || []) {
      if (sender && owner!==sender) continue
      this.socialAudio.delete(audio)
      audio.destroy()
    }
  },
  problem(error) {
    this.closeSeatDetail()
    if (!this.active || this.leftRoom || this.exiting || this.returning) return
    if (this.watchMode) {
      if (roomGone(error)) return this.closeWatchView('本场观战已结束')
      this.endRiverPeek()
      this.setData({watchVisible:false,sheet:'',watchMessage:error.message || '正在重新连接'})
      return
    }
    if (roomGone(error) || peakChanged(this.data.peak,error)) {
      if (this.data.dissolveConsent?.proposal) return this.roomDissolved()
      try { receipts.abandon(this.id) } catch (_) {}
      wx.showToast({title:this.data.peak?.rulesVersion===3?'牌桌有变，请在榜单核对进度':this.g?.matchFinished?'本桌已结束':'当前牌桌已关闭或座位已失效',icon:'none'})
      return this.completeExit()
    }
    this.setData({syncError:error.connection?'连接中断，正在重连…':error.message})
  },
  updateDrawConsent(consent) {
    const before=this.data.drawConsent
    if (consent && before?.round===consent.round && before.revision>=consent.revision &&
        (before.privateDraw?.revision || 0)>=(consent.privateDraw?.revision || 0)) return
    if (consent?.rejected && before?.proposal && before.round===consent.round)
      wx.showToast({title:'有玩家拒绝，本局继续',icon:'none'})
    if (before || consent) this.setData({drawConsent:consent || null})
  },
  setPrivateDraw(e) {
    const current=this.data.drawConsent?.privateDraw
    if (!current || this.sending || this.watchMode || this.replayRound) return
    const enabled=e.currentTarget.dataset.enabled
    if (current.enabled===enabled) return
    this.setData({sheet:''})
    return this.send('mjprivatedraw',{enabled,revision:current.revision})
  },
  requestDraw() {
    const consent=this.data.drawConsent
    if (!consent || consent.proposal || this.watchMode || this.replayRound) return
    this.openChoice({title:'申请本局流局？',content:'你申请即表示同意，补位机器人自动同意。全桌同意后本局立即流局，本局不收杠分。',confirmText:'申请流局'}, () => {
        if (!this.active || !this.data.drawConsent ||
            this.g?.round!==consent.round || this.data.drawConsent.revision!==consent.revision) return
        this.setData({sheet:''})
        return this.send('mjdrawrequest',{revision:consent.revision})
      })
  },
  voteDraw(e) {
    const {proposal,decision}=e.currentTarget.dataset
    if (!proposal || proposal!==this.data.drawConsent?.proposal || this.data.drawConsent.mine) return
    this.send('mjdrawvote',{proposal,agree:decision==='agree'})
  },
  async send(action, body) {
    const playing=['mjexchange','mjdingque','mjturn','mjrespond','mjkokushiroll'].includes(action)
    if (playing) {
      if (this.wallReceipt?.conflict) return wx.showToast({title:'验牌异常，已停止本机出牌',icon:'none'})
      if (this.data.syncError || this.resumePending) return this.retryTable()
    }
    if (this.leftRoom || this.returning || this.redirecting || this.watchMode || this.replayRound || this.sending || (!this.g && !this.data.waiting)) return
    const exiting=action==='mjleave'
    const ballot=action==='mjdissolverequest' || action==='mjdissolvevote'
    if (exiting) {
      this.cancelFinalShare()
      this.exiting=true
      this.stopReading()
    }
    this.sending=true
    if (this.data.sheet==='settings') this.setData({settingsSending:true})
    if (exiting || ballot || ['mjready','mjstart','mjnext','mjrematch','mjexchange'].includes(action)) this.setData({roomAction:action})
    const before=this.g, epoch=this.visibilityEpoch
    if (action==='mjdingque') this.setData({pendingSuit:body.suit})
    const move=(action==='mjrespond' || action==='mjturn' && !Number.isInteger(body.index)) &&
      this.data.actions?.find(o=>o.kind===body.kind && (!body.tile || o.tile===body.tile))
    const pending=move && setTimeout(()=>{
      if (this.active && this.data.actions?.some(o=>o.key===move.key)) this.setData({pendingMove:move.key})
    },220)
    let preview,rechecked=false
    if (this.data.waiting) this.setData({roomBusy:true})
    try {
      if (action==='mjturn' && ['discard','riichi','openRiichi'].includes(body.kind))
        preview=this.startPendingDiscard(body.index)
      if (playing) this.moveVersion=this.version
      const write=api.call(action,{...this.voiceCursor(),...body,id:this.id,version:this.version,round:this.g && this.g.round},(this.data.weekend || this.data.peak) ? {contest:true} : this.nextOffer)
      // Whichever reply proves the exchange first owns cleanup. The slower
      // write must never clear the sending lock of a subsequent discard.
      const confirmed=action==='mjexchange' && new Promise(resolve=>{
        this.confirmExchangeFromRead=room=>{
          if (room.id===this.id && room.version>this.moveVersion && room.version===this.version &&
              alreadyApplied(action,room,before,body)) resolve({})
        }
      })
      const result=await (confirmed ? Promise.race([write,confirmed]) : write)
      // Only the new snapshot knows how much time has passed off screen.
      // An earlier POST can confirm a version, but must not restart the roll.
      if (action==='mjexchange' && epoch!==this.visibilityEpoch) {
        if (result.room?.id===this.id && result.room?.version>this.version) this.exchangeAck=result.room.version
        return
      }
      if (result.dissolved) return this.roomDissolved()
      if (exiting && result.room===null) return this.completeExit()
      if (this.active && !this.leftRoom && !this.returning && result.room) this.accept(result.room)
    } catch (error) {
      if (action==='mjnext') this.nextOffer=null
      if (action==='mjexchange' && epoch!==this.visibilityEpoch) return
      if (this.leftRoom || this.returning || this.redirecting) return
      if (exiting) {
        const result=await resolveExit(api,this.id,error,!!this.data.rematch)
        if (result.left) {
          try { receipts.abandon(this.id) } catch (_) {}
          return this.completeExit()
        }
        if (result.next || result.unknown) {
          this.checkingExit=true
          this.needsSnapshot=true
          if (this.active && result.next) this.accept(result.next)
          else if (this.active) wx.showToast({title:'离桌结果未确认，正在核对牌桌',icon:'none'})
          return
        }
        if (result.stayed) {
          if (this.active) wx.showToast({title:'仍在原桌，请重新离桌',icon:'none'})
          return
        }
      }
      if (!this.active) return
      if (roomGone(error) || peakChanged(this.data.peak,error)) return this.problem(error)
      const stale=error.status===409 && /解散申请已|正在表决|牌桌已更新|入座人数已变|准备阶段已结束|这桌已经开局|换牌已结束|定缺已结束|原班续桌需要|流局申请已/.test(error.message)
      if (!exiting && (stale || uncertain(error))) {
        if (preview && this.confirmedDiscard===preview) return
        rechecked=true
        const room=await this.resync()
        if (!this.active || this.leftRoom || this.returning || this.redirecting) return
        if (!room) {
          if (this.data.sheet && this.data.syncError) wx.showToast({title:this.data.syncError,icon:'none'})
          return
        }
        if (ballot) {
          const vote=this.data.dissolveConsent
          if (action==='mjdissolverequest' ? vote?.revision!==body.revision :
              vote?.proposal!==body.proposal || body.agree && vote.mine) return
          return wx.showToast({title:'未确认提交，请重试',icon:'none'})
        }
        if (alreadyApplied(action,room,before,body) || preview && this.confirmedDiscard===preview) return
        const title=stale ? staleAction[action] || '牌桌有变化，请重新确认' : '已重新连接，请确认牌面后再操作'
        return wx.showToast({title,icon:'none'})
      }
      if (exiting) this.needsSnapshot=true
      wx.showToast({title:error.message,icon:'none'})
    } finally {
      if (action==='mjexchange') this.confirmExchangeFromRead=null
      if (pending) clearTimeout(pending)
      if (this.data.pendingMove) this.setData({pendingMove:''})
      if (this.data.pendingSuit) this.setData({pendingSuit:''})
      this.sending=false
      if (this.data.sheet==='settings') this.setData({settingsSending:false})
      this.exiting=false
      if (this.data.roomAction && !this.returning) this.setData({roomAction:''})
      const advanced=playing && this.version>this.moveVersion
      this.moveVersion=null
      this.confirmedDiscard=null
      if (preview && this.data.pendingDiscard?.key===preview && !this.data.pendingDiscard.confirmed) {
        this.clearPendingDiscard()
        this.needsSnapshot=true
      }
      if (this.data.roomBusy) this.setData({roomBusy:false})
      if (action==='mjexchange' && !rechecked && epoch!==this.visibilityEpoch &&
          this.g?.round===before.round && this.g.phase==='exchange' && !this.g.submitted) {
        if (this.reading && !this.needsSnapshot) this.stopReading()
        this.resumePending=true
        this.needsSnapshot=true
      }
      // Either reply can advance the table first. A short read here would
      // leave a 700 ms gap after a pass, meld or exchange.
      if ((preview || advanced) && !this.needsSnapshot && !this.data.syncError) this.schedule(0)
      else if (!rechecked) this.refresh()
    }
  },
  accept(room) {
    const checkingExit=this.checkingExit
    this.checkingExit=false
    if (room.peak && !room.peak.duel) rankCeremony.prepare()
    if (room.id && this.id && room.id!==this.id) {
      if (!this.redirecting) {
        this.redirecting=true
        this.stopReading()
        wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(room.id),
          success:()=>{if (checkingExit) wx.showToast({title:'全员已确认，新桌已开，未能离桌',icon:'none',duration:3000})},
          fail:()=>{
            this.redirecting=false
            if (this.active) wx.showToast({title:'新桌已开，请从大厅回到牌桌',icon:'none'})
            this.completeExit()
          }})
      }
      return
    }
    if (room.version<this.version) return
    if (this.handSwipe && this.handSwipe.version!==room.version) {
      const s=this.handSwipe, g=room.game
      // Another player confirming an exchange does not move our tiles.
      if (s.exchange && g?.phase==='exchange' && !g.submitted && g.round===s.round &&
          g.players[0].hand[s.index]===s.tile) s.version=room.version
      else this.cancelSwipe()
    }
    this.version=room.version
    this.quickBotTurns=room.quickBotTurns===true
    if (this.winPrompt && !this.sameWinOffer(room.game)) this.closePassWin()
    updateStatus(this,{blood:room.variant==='sichuan',cap:room.cap||0,weekend:room.weekend || null,peak:peakSettlement(room.peak,room.game) || null,practiceRoom:!!room.practice,rematch:room.rematch || null})
    if (this.data.choiceCard?.rematch && (!room.rematch || room.rematch.mine)) {
      this.closeChoice()
      if (!room.rematch) wx.showToast({title:staleAction.mjrematch,icon:'none'})
    }
    this.updateDissolve(room.dissolveConsent)
    this.updateDrawConsent(room.drawConsent)
    const self=room.seats.findIndex(s=>s.self)
    if (!this.watchMode && !this.replayRound && room.game) {
      try {
        this.wallReceipt=receipts.observe(room)
        const result=proofDetail(this.wallReceipt,{number:room.number,round:room.game.round})
        updateStatus(this,{wallStatus:result.title,...(this.data.proofOpen?{proofItem:result}:{})})
      } catch (_) {
        this.wallReceipt=room.game.wallProof ? {conflict:true,status:'incomplete',message:'本机凭证无法读取或保存'} : null
        this.setData({wallStatus:'未完成验证',...(this.data.proofOpen?{proofItem:proofDetail(this.wallReceipt)}:{})})
      }
    }
    this.viewSeat=self
    this.vacated=room.game?.matchFinished && room.game.phase==='ended' && !this.watchMode && !this.replayRound
      ? room.seats.map((_,i)=>!room.seats[(self+i)%4]?.name) : null
    this.socialSeats=room.seats.map((_,i)=>room.seats[(self+i)%4]?.playerId || '')
    // Final seats can be vacated. Capture roles only while the original
    // roster is intact (rematch disappears as soon as a player leaves).
    if (room.game && !this.watchMode && !this.replayRound &&
        (!room.game.matchFinished || room.rematch || room.peak || room.weekend || room.practice)) {
      this.scoreBots=this.socialSeats.map((id,i)=>!id && !room.seats[(self+i)%4].name)
    }
    if (room.game && this.watchMode) {
      this.viewerBots=room.game.players.map((_,i)=>!room.seats[(self+i)%4].name)
    }
    const owner=this.socialSeats[0]
    if (owner && this.muteStorageKey!=='mahjong-muted-'+owner) {
      this.muteStorageKey='mahjong-muted-'+owner
      const stored=readSetting(this.muteStorageKey,[])
      this.mutedPlayers=new Set(Array.isArray(stored) ? stored : [])
    }
    weather.sync(this,room)
    updateStatus(this,{watchOwner:room.seats[self]?.name || ''})
    this.updateWatchInfo(room.watchInfo)
    this.seatSpeakers=room.seats.map((s,i)=>tableSpeaker(s.speaker, i))
    updateStatus(this,{mySpeaker:this.seatSpeakers[self]})
    if (this.g && (room.game?.round!==this.g.round || (room.game.phase==='ended' && this.g.phase!=='ended'))) {
      this.endRiverPeek()
      this.clearReplies()
      usage.flush()
      this.clearQuickPhrases()
      this.clearMeldWarnings()
      this.stopSocialAudio()
    }
    let nextReadyLabel = ''
    if (room.game?.phase === 'ended' && !room.game.matchFinished) {
      const ready = room.nextReadySeats
      const last = ready ? ready.indexOf(false) : room.game.players.findIndex(p => p.progress === 'unready')
      const count = room.nextReadyCount ?? room.game.players.filter(p => p.progress === 'ready').length
      const name = ready ? room.seats[last]?.name : room.game.names[last]
      nextReadyLabel = (room.weekend || room.peak) ? '本场 '+room.game.round+'/'+room.roundLimit :
        count === 3 && name ? '等' + name : count + '/4 就绪'
    }
    const nextWait = room.selfNextReady && Array.isArray(room.nextReadySeats)
    if (!room.game || nextWait) {
      this.closeSeatDetail()
      this.endRiverPeek()
      this.clearAutoResponse()
      this.cancelAutoDiscard()
      this.setData({autoDiscardOn:false,autoDiscardAvailable:false,foldDiscardOn:false})
      const waitSeats=room.seats.map((_,position)=>{
        const seat=(self+position)%4
        const person=room.seats[seat]
        return {...person, photo:'', position, seatLabel:['一席','二席','三席','四席'][seat],
          name:nextWait ? person.name || room.game.players[position]?.botLabel || '机器人'+(seat+1) : person.name,
          ready:nextWait ? room.nextReadySeats[seat] : person.ready}
      })
      const occupied=waitSeats.filter(p=>p.name)
      const photos=avatarList(occupied.map(({name,avatar,position})=>{
        const tie=(self+position)%4
        return {name,avatar,tie,botSeat:room.seats[tie].name?null:tie}
      }))
      occupied.forEach((p,i)=>{p.photo=photos[i]})
      if (nextWait) {
        if (!this.data.nextSeatWait) {
          this.cancelWinShow()
          this.stopVoice()
          clearTimeout(this.maRevealTimer)
          this.clearExchangeFeedback()
          this.setData({sheet:'', flashTile:null})
        }
        this.g=room.game
        this.syncTurnClock(null)
        this.setData({waiting:false,nextSeatWait:true,selfNextReady:true,phase:'ended',round:room.game.round,
          number:room.number,waitSeats,nextReadyLabel,syncError:''})
        return
      }
      this.setData({waiting:true,nextSeatWait:false,selfNextReady:false,...(room.variant==='sichuan'?{bloodVersion:room.bloodVersion||1,guide:require('../../sichuan').get().guideFor(room.bloodVersion)}:{}),roundLimit:room.roundLimit,minDealerMa:room.minDealerMa ?? legacyMinDealerMa,number:room.number,host:room.host,selfReady:room.selfReady,
        allReady:room.allReady,waitSeats,emptySeats:waitSeats.filter(seat=>!seat.name).length,syncError:''})
      return
    }
    const previous = this.g, g = room.game
    this.practice=g.variant!=='sichuan' && !room.peak && !room.weekend && !this.replayRound && !this.watchMode && !!room.practice
    if (!previous || g.round!==previous.round) {
      this.cancelWinShow()
      this.stopVoice()
      clearTimeout(this.maRevealTimer)
      this.picks=[]
      this.inspectedIndex=-1
      this.highlight=-1
      this.choosingRiichi=false
      this.feedbackRound=null
      this.lastEvent=null
      this.lastPhase=null
      this.clearExchangeFeedback()
      clearTimeout(this.riichiTimer)
      this.dismissTip()
      this.shownTips=new Set()
      this.setData({sheet:'',winnerAnchor:'',billSeat:0,riichiNotice:'',riichiThrows:{}})
    }
    if (!this.watchMode && g.submitted && g.exchangeSelection) this.picks=g.exchangeSelection.indices.slice()
    if (this.data.tileHint && (g.round!==previous?.round || g.eventNumber!==previous.eventNumber ||
        g.phase!==previous.phase || g.actor!==previous.actor)) this.clearTileHint()
    if (previous && (previous.phase!==g.phase || previous.actor!==g.actor || previous.eventNumber!==g.eventNumber)) {
      if (this.highlight >= 0 && this.data.sheet === 'waits') this.setData({sheet:''})
      this.highlight=-1
      this.choosingRiichi=false
    }
    if (this.inspectedIndex>=0) {
      const hand=g.players[0].hand
      const ownTurn=g.phase==='turn' && g.actor===0
      const before=previous.players[0].hand
      const sameHand=before.length===hand.length-Number(ownTurn) && before.every((tile,i)=>tile===hand[i])
      if (ownTurn && sameHand && g.drawn && !g.players[0].riichi && g.event.voice!=='kong') {
        this.highlight=this.inspectedIndex
        this.manualDraw=g.eventNumber
      }
      if (ownTurn || !sameHand || g.phase==='ended') this.inspectedIndex=-1
    }
    this.g=g
    champion.sync(this,room)
    if (this.data.returnNotice && (g.phase!==previous?.phase || g.round!==previous?.round ||
        g.eventNumber!==previous?.eventNumber || g.actor!==previous?.actor)) this.clearReturnNotice()
    if (g.kokushiRoll && previous?.phase !== 'kokushiRoll') this.setData({sheet:''})
    this.syncTurnClock(room.turnRemainingMs)
    if (this.resumePending) {
      this.resumePending=false
      this.showReturnNotice(g)
    }
    const baseline = this.needRiichiBaseline ? null : previous
    const spokenRiichi = new Set()
    if (this.active && this.data.sound && baseline && baseline.round === g.round && g.phase !== 'ended') {
      const missed = (room.missedVoices || []).filter(e => e.number > baseline.eventNumber && e.number < g.eventNumber)
      const latestMissed = missed[missed.length-1]
      for (const e of missed) {
        if (e.riichi) {
          this.play(riichiVoice(g, e.seat), e.seat)
          spokenRiichi.add(e.seat)
        }
        if (!isTileId(e.voice) || (!g.event?.voice && e === latestMissed)) this.play(e.voice, e.seat)
      }
    }
    if (this.active && !this.watchMode && g.variant!=='sichuan') {
      const notices = newMeldWarnings(baseline, g)
      if (notices.length) {
        this.meldQueue = (this.meldQueue || []).concat(notices)
        if (!this.meldTimer) this.showNextMeldWarning()
      }
    }
    this.announceRiichi(baseline, g, spokenRiichi)
    const playCurrentVoice = this.active && this.data.sound && baseline && baseline.round === g.round &&
      baseline.eventNumber !== g.eventNumber && g.event?.voice && g.event.voice !== 'win'
    if (playCurrentVoice) this.play(g.event.voice, g.event.seat)
    if (g.variant==='sichuan' && this.active && baseline?.round===g.round && g.results.length>baseline.results.length) {
      const wins=g.results.slice(baseline.results.length)
      if(this.data.sound) this.play(wins[0].source===null?'self-draw':'discard-win',wins[0].seat)
      this.showBloodWin(g,wins)
    }
    this.needRiichiBaseline = false
    updateStatus(this,{waiting:false,nextSeatWait:false,number:room.number,host:room.host,selfNextReady:!!room.selfNextReady,
      nextReadyLabel,canReplayRound:g.matchFinished && !!room.replayAvailable,syncError:''})
    if (!room.weekend && !room.peak && this.active && !this.watchMode && !this.replayRound && g.phase==='ended' && !g.matchFinished && !room.selfNextReady) {
      if (!this.nextOffer || this.nextOffer.id!==this.id || this.nextOffer.round!==g.round) {
        // Only fetch the commitment. Generating and submitting our share requires a tap.
        const offer=api.call('mjwalloffer',{id:this.id,for:'mjnext',round:g.round}).catch(()=>null)
        this.nextOffer={id:this.id,round:g.round,offer}
      }
    } else this.nextOffer=null
    this.roundReplayAvailable = !!room.replayAvailable
    const age = Math.max(0,room.exchangeAge || 0)
    // Observer frames contain no selected indices. Only show the hand and
    // received marks authorized for that seat, never fabricate outgoing tiles.
    const fresh = !this.watchMode && g.eventNumber===1 && ['turn','dingque'].includes(g.phase)
    if (this.motion && (!fresh || age>=clock.landed || !g.received.length)) {
      this.clearExchangeFeedback()
      this.feedbackRound=null
    }
    if (g.received.length && this.feedbackRound!==g.round) {
      this.feedbackRound=g.round
      if (fresh && age<clock.landed) {
        const old = previous && previous.round===g.round && previous.phase==='exchange' ? previous.players[0].hand : []
        // Measurements taken at page entry can still include the old navigation
        // bar. A new reading can arrive during the roll without delaying a move.
        this.measureTable()
        let screen = this.tableSize
        if (!screen) {
          // The device safeArea is in screen coordinates. Only use in-table bounds after measurement.
          const {windowWidth,windowHeight} = typeof wx.getWindowInfo==='function' ? wx.getWindowInfo() : {windowWidth:844,windowHeight:390}
          // Match the minimum in .live-rack until the actual rack is measured.
          const foot=windowWidth>=2*windowHeight ? Math.min(22,Math.max(14,.048*windowHeight)) : 0
          screen = {windowWidth,windowHeight,safeArea:{left:0,right:windowWidth,bottom:windowHeight-foot}}
        }
        this.motion = buildMotion(g,old,this.picks,screen)
        // Only a visible panel can exit. A late join must never flash the
        // choices again or make the already confirmed action interactive.
        if (old.length && age<140 && (this.data.submitted || this.data.picked===3)) {
          this.motion.panel={waiting:!!this.data.submitted,slots:this.data.exchangeSlots}
        }
        this.setData({flightTiles:this.motion.packets,arrivals:this.motion.arrivals,exchangeSlides:this.motion.slides})
      }
      this.exchangeFeedback(fresh ? age : Math.max(age,clock.landed))
    }
    if (g.phase!=='exchange') this.picks=[]
    if (g.kokushiRoll || this.kokushiIntro) kokushiStage.announce(this)
    this.render()
    this.updateCoach()
    this.scheduleAutoResponse()
    if (this.recentGifts?.some(r=>r.pending)) this.presentEmotes()
    if (g.phase==='exchange' && (!previous || previous.phase!=='exchange' || !this.tableSize?.safeArea)) this.measureTable()
  },
  syncTurnClock(remaining) {
    clearTimeout(this.turnTimer)
    const g=this.g
    if (!this.active || this.watchMode || this.replayRound || g.phase!=='turn' || g.actor===null) {
      this.clockKey=null
      this.stopCountVoice()
      if (this.data.turnSeconds!==null) this.setData({turnSeconds:null})
      return
    }
    const key=[g.round,g.eventNumber,g.actor].join('/')
    const now=Date.now()
    if (key!==this.clockKey) {
      this.stopCountVoice()
      this.clockKey=key
      this.lastCount=null
      this.turnDeadline=now+(Number.isFinite(remaining) ? remaining : 10000)
    } else if (Number.isFinite(remaining)) {
      this.turnDeadline=Math.min(this.turnDeadline,now+remaining)
    }
    const tick=()=>{
      if (!this.active || this.clockKey!==key) return
      const left=this.turnDeadline-Date.now()
      const seconds=Math.max(0,Math.min(10,Math.ceil(left/1000)))
      if (this.data.turnSeconds!==seconds) this.setData({turnSeconds:seconds})
      if (seconds!==this.lastCount) {
        this.lastCount=seconds
        if (seconds>=1 && seconds<=3 && this.data.sound) this.playCountVoice(seconds,g.actor)
      }
      if (!seconds && g.actor===0 && this.expiredTurn!==key) {
        if (this.sending) {
          this.turnTimer=setTimeout(tick,200)
          return
        }
        this.expiredTurn=key
        if (this.data.sound && this.data.effectsVolume) this.playCountVoice(0,0)
        this.vibrateTurn(true)
      }
      if (seconds>0) this.turnTimer=setTimeout(tick,Math.max(1,left-(seconds-1)*1000))
    }
    tick()
  },
  stopCountVoice() {
    const audio=this.countAudio
    this.countAudio=null
    if (audio) audio.destroy()
  },
  playCountVoice(seconds,seat) {
    this.stopCountVoice()
    const audio=wx.createInnerAudioContext()
    audio.volume=this.data.effectsVolume/100
    this.countAudio=audio
    const finish=()=>{if (this.countAudio===audio) this.stopCountVoice()}
    audio.onEnded(finish)
    audio.onError(finish)
    const clip=seconds ? 'count-'+seconds : 'turn-reminder'
    audio.src='/mahjong/assets/voice/'+this.speakerAt(seat)+'/'+clip+'.mp3'
    audio.play()
  },
  vibrateTurn(long = false) {
    if (!this.data.vibration) return
    if (long && wx.vibrateLong) wx.vibrateLong({fail:()=>{}})
    else wx.vibrateShort?.({type:'heavy',fail:()=>{}})
  },
  toggleVibration() {
    const vibration=!this.data.vibration
    this.setData({vibration})
    wx.setStorageSync('mahjong-turn-vibration',vibration)
  },
  clearReturnNotice() {
    clearTimeout(this.returnNoticeTimer)
    if (this.data.returnNotice) this.setData({returnNotice:''})
  },
  showReturnNotice(g) {
    if (g.actor!==0 || !this.active || this.watchMode || this.replayRound) return
    let text
    if (g.phase==='turn') {
      text=g.drawn ? '你摸到'+tileLabel(g.drawn)+'，轮到你出牌' : '轮到你出牌'
    } else if (g.pending && (g.phase==='response' || g.phase==='rob')) {
      text=seatPositions[g.pending.source]+(g.phase==='rob'?'杠':'打出')+tileLabel(g.pending.tile)+'，等你选择'
    }
    if (!text) return
    this.clearReturnNotice()
    this.setData({returnNotice:text})
    this.returnNoticeTimer=setTimeout(()=>this.clearReturnNotice(),3500)
    if (g.phase!=='turn' || this.data.turnSeconds>0) this.vibrateTurn()
  },
  showNextMeldWarning() {
    const notice = this.meldQueue.shift()
    if (!notice) return this.clearMeldWarnings()
    this.setData({meldNotice:{...notice, key:notice.seat + notice.kind, position:seatPositions[notice.seat]}})
    if (this.data.sound && this.data.effectsVolume) this.playClip('/mahjong/assets/meld-warnings/'+notice.kind+'.mp3')
    this.meldTimer = setTimeout(() => this.showNextMeldWarning(), 1800)
  },
  clearMeldWarnings() {
    clearTimeout(this.meldTimer)
    this.meldTimer = null
    this.meldQueue = []
    if (this.data.meldNotice) this.setData({meldNotice:null})
  },
  announceRiichi(previous, g, spokenRiichi) {
    if (!previous || previous.round !== g.round || g.phase === 'ended') return
    const self = ownsView(this)
    const names = []
    const riichiThrows = {...this.data.riichiThrows}
    let lastSeat
    g.players.forEach((player, seat) => {
      if (!player.riichi || previous.players[seat].riichi) return
      lastSeat = seat
      riichiThrows[seat] = true
      names.push(self ? g.names[seat] : resultPosition(g,seat,false)+' · '+g.names[seat])
      if (this.data.sound && !spokenRiichi?.has(seat)) this.play(riichiVoice(g, seat), seat)
    })
    if (!names.length) return
    const callers = [this.data.riichiNotice, ...names].filter(Boolean)
    this.setData({riichiNotice:callers.join('、'), riichiSeat:lastSeat, riichiThrows,
      riichiPublic:!!g.players[lastSeat].openHand,
      riichiPosition:self && callers.length === 1 ? seatPositions[lastSeat] : ''})
    clearTimeout(this.riichiTimer)
    this.riichiTimer = setTimeout(() => this.setData({riichiNotice:'',riichiThrows:{}}), 2400)
  },
  chooseSpeaker() {
    if (this.replayRound || this.sending) return
    this.openChoice({title:'我的报牌声', content:'下次进房沿用这个声音。',
      options:[{value:'serena',label:'女声'},{value:'dylan',label:'男声'}]}, speaker => {
      if (this.active) return this.send('mjvoice',{speaker})
    })
  },
  prepare() {
    if (this.data.waiting && !this.data.selfReady) return this.send('mjready',{})
  },
  ...require('../../../hall/pages/choice/match'),
  copyRoom() { wx.setClipboardData({data:this.data.number}) },
  ...require('./dissolve')(title=>wx.showToast({title,icon:'none'})),
  roomDissolved() {
    if (this.leftRoom || this.returning) return
    clearTimeout(this.dissolveTimer)
    try { receipts.abandon(this.id) } catch (_) {}
    if (this.active) wx.showToast({title:'房间已解散',icon:'none'})
    return this.completeExit()
  },
  endPractice() {
    if (!this.data.practiceRoom || this.sending || this.watchMode || this.replayRound || this.g?.matchFinished) return
    const round=this.g?.round
    this.openChoice({title:'结束这场练习？',content:'已结算的战绩保留，结束后不能继续本场。',confirmText:'结束练习',danger:true},()=>{
      if (this.active && this.data.practiceRoom && this.g?.round===round) return this.send('mjleave',{})
    })
  },
  leaveWaitingRoom() {
    if (!this.data.waiting) return
    this.openChoice({title:'退出麻将房间？',content:'座位将留给其他牌友。',confirmText:'退出房间'}, () => {
      if (this.active && this.data.waiting) return this.send('mjleave',{})
    })
  },
  exchangeFeedback(age) {
    clearTimeout(this.exchangeTimer)
    const startedAt=Date.now()-Math.max(0,age || 0)
    const show=(renderBoard=true)=>{
      const elapsed=Math.max(0,Date.now()-startedAt)
      const boundaries=[clock.diceEnd,clock.flightEnd,clock.flipEnd,clock.revealEnd,clock.landed,clock.glowEnd]
      const index=boundaries.findIndex(end=>elapsed<end)
      const stage=['dice','flight','flip','hold','land'][index] || ''
      const prior=index>0 ? boundaries[index-1] : 0
      const beat={
        motionStage:stage, motionDelay:stage ? Math.min(0,prior-elapsed) : 0,
        openingRoll:stage==='dice' ? this.g.dice.map((value,i)=>({value,color:i===0?'red':'white'})) : null,
        exchangeFaces:stage==='hold' ? tiles(this.g.received) : null,
        exchangeGlow:index===5,
      }
      // Reconnect snapshots can precede onReady. Correct the geometry at a
      // stage boundary without restarting an in-flight transition.
      if (stage && this.motion && this.tableSize?.safeArea && this.motion.screen!==this.tableSize) {
        const next=buildMotion(this.g,this.motion.before,this.motion.indices,this.tableSize)
        next.panel=this.motion.panel
        this.motion=next
        if (stage==='flight' || stage==='dice') beat.flightTiles=next.packets
        beat.arrivals=next.arrivals
        beat.exchangeSlides=next.slides
      }
      if (stage==='dice' && this.active && this.data.sound) this.playDice(elapsed)
      else this.stopDice()
      // The animation and its empty hand slots change in one view update.
      // The hold and descent use the same slots as the preceding flip.
      const inPlace=(stage==='hold' || stage==='land') &&
        (this.data.motionStage==='flip' || this.data.motionStage==='hold')
      const redraw=this.motion && !inPlace
      if (!stage) this.motion=null
      if (redraw) {
        this.exchangeFrame=beat
        if (renderBoard) this.render()
      } else this.setData(beat)
      if (renderBoard && !stage) this.updateCoach()
      if (index>=0) this.exchangeTimer=setTimeout(show,Math.max(0,startedAt+boundaries[index]-Date.now()))
    }
    // accept renders the initial stage and updates tips after clearing picks.
    show(false)
  },
  playDice(elapsed) {
    if (this.diceAudio) return
    const audio=wx.createInnerAudioContext()
    audio.volume=this.data.effectsVolume/100
    this.diceAudio=audio
    const finish=()=>{ if (this.diceAudio===audio) this.stopDice() }
    audio.onEnded(finish)
    audio.onError(finish)
    audio.startTime=elapsed/1000
    audio.src='/mahjong/assets/dice/roll.mp3'
    audio.play()
  },
  stopDice() {
    const audio=this.diceAudio
    this.diceAudio=null
    if (audio) audio.destroy()
  },
  clearExchangeFeedback() {
    this.stopDice()
    clearTimeout(this.exchangeTimer)
    this.motion=null
    this.exchangeFrame=null
    this.setData({openingRoll:null,exchangeFaces:null,exchangeGlow:false,motionStage:'',flightTiles:[],arrivals:[],...(this.data.exchangeSlides?.length?{exchangeSlides:[]}:{})})
  },
  cancelAutoDiscard() {
    clearTimeout(this.autoDiscardTimer)
    this.autoDiscardTimer = null
  },
  setBotMode(e) {
    const mode=e.currentTarget.dataset.mode
    if (!this.practice || !botModes.some(item=>item.mode===mode)) return
    this.cancelSwipe()
    this.setData({botMode:mode,sheet:''})
    try { wx.setStorageSync('985-bot-mode',mode) } catch (_) {}
    this.render()
  },
  botArrowIndex(selected=this.highlight) {
    const g=this.g, mode=this.data.botMode
    if (!this.practice || mode==='off' || (mode==='compare' && selected<0) ||
        g?.phase!=='turn' || g.actor!==0 || !g.botDiscard || g.players[0].riichi) return -1
    const hand=g.players[0].hand, tile=g.botDiscard
    if (this.choosingRiichi && !g.options.some(o=>o.kind==='riichi' && o.tile===tile)) return -1
    // Honour the player's own copy first, then prefer the draw over an identical held tile.
    return hand[selected]===tile ? selected : hand.lastIndexOf(tile)
  },
  botPreview(selected=this.highlight) {
    const botArrow=this.botArrowIndex(selected)
    const patch=botArrow!==this.data.botArrow ? {botArrow} : {}
    const hand=this.g?.players?.[0]?.hand
    if (botArrow<0 || this.data.botMode!=='compare' || !isTileId(hand?.[selected])) {
      if (this.data.botCompare) patch.botCompare=null
      return patch
    }
    if (this.data.returnNotice) {
      clearTimeout(this.returnNoticeTimer)
      patch.returnNotice=''
    }
    const suit=t=>Math.floor(tileIndex(t)/9)
    const suits=[...new Set([suit(hand[selected]),suit(hand[botArrow])])].sort()
    const same=hand[selected]===hand[botArrow]
    const row=(i,other,who)=>{
      // Drop one physical tile. One copy of the opposite discard is the entire difference.
      const kept=hand.filter((t,k)=>k!==i && suits.includes(suit(t))).sort((a,b)=>tileIndex(a)-tileIndex(b))
      return {tile:hand[i],label:who+tileLabel(hand[i]),cards:tiles(kept),empty:!kept.length,diff:same?-1:kept.lastIndexOf(hand[other])}
    }
    const rows=[row(selected,botArrow,same?'你和机器人都打':'你打')]
    if (!same) rows.push(row(botArrow,selected,'机器人打'))
    patch.botCompare={same,rows,scope:suits.length===1?['万子','筒子','索子','字牌'][suits[0]]:suits.map(i=>['万','筒','索','字'][i]).join('、')}
    return patch
  },
  toggleCoach() {
    if (!this.practice || this.watchMode || this.replayRound) return
    this.coachEnabled=!this.coachEnabled
    try { wx.setStorageSync('985-coach-enabled',this.coachEnabled) } catch (_) {}
    this.shownTips.clear()
    this.dismissTip()
    this.setData({coachEnabled:this.coachEnabled,sheet:''})
    this.updateCoach()
  },
  dismissTip() {
    clearTimeout(this.tipTimer)
    if (this.data.coachTip) this.setData({coachTip:null})
  },
  masterTip() {
    const tip=this.data.coachTip
    if (!tip) return
    this.mutedTips.push(tip.id)
    this.setData({hasMutedTips:true})
    this.dismissTip()
    try { wx.setStorageSync('985-coach-muted',this.mutedTips) } catch (_) {}
  },
  resetTips() {
    this.mutedTips=[]
    this.shownTips.clear()
    try { wx.setStorageSync('985-coach-muted',[]) } catch (_) {}
    this.setData({sheet:'',hasMutedTips:false})
    this.updateCoach()
  },
  updateCoach() {
    if (!this.practice || !this.coachEnabled || !this.active || this.data.motionStage) return
    const exclude=[...this.mutedTips,...this.shownTips].filter(id=>id!==this.data.coachTip?.id)
    const tip=this.g.phase==='ended' && (this.data.winReveal?.exact===false || this.g.results.some(w=>!w.result)) ? null :
      teaching.advice(this.g,this.data.players,this.data.readyHint,exclude)
    if (this.data.coachTip?.id===tip?.id && this.data.coachTip?.text===tip?.text) return
    this.dismissTip()
    if (!tip) return
    this.shownTips.add(tip.id)
    this.setData({coachTip:tip})
    if (this.g.phase!=='ended') this.tipTimer=setTimeout(()=>this.dismissTip(),8500)
  },
  canOfferNoPon(showButton) {
    const g=this.g
    if (!showButton || this.watchMode || this.replayRound || !g ||
        !['turn','response','rob'].includes(g.phase)) return false
    const player=g.players[0]
    if (player.won || player.riichi || player.melds.length) return false
    return countsFromTiles(player.hand).reduce((pairs,n)=>pairs+Math.floor(n/2),0)>=4
  },
  toggleNoPonButton() {
    const showNoPonButton=!this.data.showNoPonButton
    this.setData({showNoPonButton,canToggleNoPon:this.canOfferNoPon(showNoPonButton),noPon:false,sevenPairsMode:false})
    this.scheduleAutoResponse()
    try { wx.setStorageSync('mahjong-show-no-pon',showNoPonButton) } catch (_) {}
  },
  toggleNoPon() {
    if (!this.active || !this.data.canToggleNoPon || this.watchMode || this.replayRound) return
    const regroup=this.data.sevenPairsMode
    if (regroup) this.cancelSwipe()
    this.setData({noPon:!this.data.noPon,sevenPairsMode:false})
    if (regroup) this.render()
    this.scheduleAutoResponse()
  },
  toggleSevenPairs() {
    if (!this.active || !this.data.noPon || !this.data.canToggleNoPon || this.watchMode || this.replayRound) return
    this.cancelSwipe()
    this.setData({sevenPairsMode:!this.data.sevenPairsMode})
    this.render()
  },
  clearAutoResponse() {
    clearTimeout(this.autoResponseTimer)
    this.lastAutoResponse=null
    this.setData({autoPassing:false,autoWinning:false,autoWinOn:false,autoWinAvailable:false})
  },
  toggleAutoWin() {
    if (!this.active || this.leftRoom || !this.canAutoWin() || this.winPrompt) return
    if (!this.data.autoWinOn && (this.sending || this.data.syncError)) return
    this.setData({autoWinOn:!this.data.autoWinOn})
    this.scheduleAutoResponse()
  },
  autoResponseKind() {
    const g=this.g
    if (!this.active || this.leftRoom || this.watchMode || this.replayRound || this.data.waiting ||
        g?.actor!==0 || this.winPrompt || this.data.syncError || this.wallReceipt?.conflict) return ''
    // A combined win/meld offer must never enter the automatic pass path.
    if (g.options.some(o=>o.kind==='win')) return this.data.autoWinOn && this.canAutoWin() ? 'win' : ''
    if (g.phase!=='response' || g.meldsAfterWin?.length || !g.options.some(o=>o.kind==='pass')) return ''
    const claims=g.options.filter(o=>o.kind!=='pass')
    if (this.isFolding() && claims.length && claims.every(o=>o.kind==='pon' || o.kind==='openKan')) return 'pass'
    return this.data.noPon && claims.length===1 && claims[0].kind==='pon' ? 'pass' : ''
  },
  scheduleAutoResponse() {
    clearTimeout(this.autoResponseTimer)
    const g=this.g, version=this.version, kind=this.autoResponseKind()
    // Other seats can change the room version while this same win is pending.
    const key=kind && [g.round,g.phase,g.pending?.sinceVersion ?? g.eventNumber,kind].join('/')
    if (!kind || this.lastAutoResponse===key) {
      if (this.data.autoPassing || this.data.autoWinning) this.setData({autoPassing:false,autoWinning:false})
      return
    }
    this.setData({autoPassing:kind==='pass',autoWinning:kind==='win'})
    this.autoResponseTimer=setTimeout(async()=>{
      if (this.g!==g || this.version!==version) return
      if (this.autoResponseKind()===kind) {
        if (this.sending) return this.scheduleAutoResponse()
        this.lastAutoResponse=key
        await this.send(g.phase==='turn'?'mjturn':'mjrespond',{kind})
      }
      // On a failed send expose manual actions instead of retrying the same decision.
      if (this.g===g && (this.data.autoPassing || this.data.autoWinning))
        this.setData({autoPassing:false,autoWinning:false})
    },180)
  },
  toggleAutoDiscardButton() {
    const showAutoDiscardButton=!this.data.showAutoDiscardButton
    this.cancelAutoDiscard()
    this.setData({showAutoDiscardButton,autoDiscardOn:false,autoDiscardAvailable:false})
    if (showAutoDiscardButton && this.g && !this.data.waiting && this.g.phase!=='ended') this.render()
    try { wx.setStorageSync('mahjong-show-auto-discard',showAutoDiscardButton) } catch (_) {}
  },
  toggleAutoDiscard() {
    if (!this.active || this.watchMode || this.replayRound || this.data.foldDiscardOn || !this.data.autoDiscardAvailable) return
    this.cancelAutoDiscard()
    // Enabling on a draw never plays the tile already in front of the player.
    this.manualDraw = this.g.phase === 'turn' && this.g.actor === 0 ? this.g.eventNumber : null
    this.setData({autoDiscardOn:!this.data.autoDiscardOn})
    this.render()
  },
  playingHand() {
    const g=this.g
    return !this.watchMode && !this.replayRound && !this.data.waiting &&
      ['turn','response','rob'].includes(g?.phase) && !g.players[0].won
  },
  canAutoWin() {
    return this.playingHand() && this.g.variant!=='sichuan' && !!this.g.players[0].riichi
  },
  canAutoDiscard() {
    return this.playingHand() && !this.g.players[0].riichi
  },
  isFolding() {
    return this.data.foldDiscardOn && this.canAutoDiscard() && this.autoRound===this.g.round
  },
  toggleFoldDiscard() {
    const enable=!this.data.foldDiscardOn
    if (enable && (this.data.sheet!=='settings' || !this.active || this.leftRoom || !this.canAutoDiscard() ||
        this.sending || this.winPrompt || this.choosingRiichi || this.data.syncError)) return
    this.cancelAutoDiscard()
    this.setData({foldDiscardOn:enable,autoDiscardOn:false,sheet:''})
    this.render()
    this.scheduleAutoResponse()
  },
  syncAutoDiscard(ready) {
    const g = this.g
    const autoWinAvailable = this.canAutoWin()
    const resetWin = this.data.autoWinOn && (!autoWinAvailable || this.autoRound!==g.round)
    const folding = this.isFolding()
    const normal = !folding && this.data.showAutoDiscardButton && this.canAutoDiscard()
    const ownTurn = g.phase === 'turn' && g.actor === 0
    const afterCall = ownTurn && (!g.drawn || (g.event.seat === 0 && g.event.voice === 'kong'))
    const openingDealer = ownTurn && g.event.text === '换牌完成'
    // Count all waits on the unchanged hand, even when a different discard is highlighted.
    const exhausted = g.variant !== 'sichuan' && ready?.total === 0
    const available = normal && !!ready && !exhausted && !this.choosingRiichi && !afterCall && !openingDealer
    // After a call the player must discard first, then check the resulting hand.
    const manualDecision = afterCall || this.choosingRiichi || g.phase === 'rob'
    const enabled = this.data.autoDiscardOn && this.autoRound === g.round &&
      normal && (available || manualDecision)
    if (exhausted && normal && this.active && this.autoRound === g.round && this.data.autoDiscardOn &&
        !manualDecision && !g.options.some(o => o.kind === 'win')) {
      wx.showToast({title:'听口已尽，自动摸打已关闭',icon:'none'})
    }
    if (this.autoRound !== g.round) this.manualDraw = null
    this.autoRound = g.round

    const ordinaryDraw = (folding || (available && enabled)) && canAutoPlayTurn(g,folding) &&
      !this.choosingRiichi && !this.data.motionStage && !this.data.exchangeFaces && this.manualDraw !== g.eventNumber
    if (!ordinaryDraw || this.autoDrawEvent !== g.eventNumber) this.cancelAutoDiscard()
    this.autoDrawEvent = g.eventNumber
    if (ordinaryDraw && this.active && !this.autoDiscardTimer) {
      const event = g.eventNumber
      this.autoDiscardTimer = setTimeout(() => {
        this.autoDiscardTimer = null
        const current = this.g
        if (!this.active || this.leftRoom || !this.canAutoDiscard() || this.sending ||
            !(folding ? this.data.foldDiscardOn : this.data.autoDiscardOn) ||
            this.data.sheet || this.data.syncError || this.winPrompt || this.highlight >= 0 ||
            this.manualDraw === event || this.choosingRiichi || this.data.pendingDiscard ||
            current.round !== g.round || current.eventNumber !== event || current.drawn !== g.drawn ||
            !canAutoPlayTurn(current,folding)) return
        const index = folding ? foldDiscardIndex(current,this.data.hand) : current.players[0].hand.lastIndexOf(current.drawn)
        if (folding && index < 0) {
          this.toggleFoldDiscard()
          wx.showToast({title:'都在明牌听口，请手动出牌',icon:'none'})
          return
        }
        if (index < 0) return
        this.manualDraw = event
        this.send('mjturn',{kind:'discard',index,discardSource:folding?'fold':'autoDraw'})
      }, 850 + Math.floor(Math.random() * 650))
    }
    return {autoDiscardAvailable:folding || available,autoDiscardOn:enabled,
      ...(autoWinAvailable!==!!this.data.autoWinAvailable ? {autoWinAvailable} : {}),
      ...(resetWin ? {autoWinOn:false} : {}),
      ...(this.data.foldDiscardOn && !folding ? {foldDiscardOn:false} : {})}
  },
  selectionState(tile,risk,sevenPairsMode,showWaits) {
    const g=this.g
    const discardIndex=g.phase==='turn' && g.actor===0 ? this.highlight : -1
    const ready=showWaits && discardIndex>=0 && this.discardWaits.length
      ? this.discardWaits[discardIndex] : showWaits && this.defaultWait
    let river=0,pon=0
    if (tile) for (const player of g.players) {
      for (const card of player.river) if (card===tile) river++
      for (const meld of player.melds) if (meld.kind==='pon' && meld.tile===tile) pon+=3
    }
    return {
      discardIndex, selectedRiverTile:tile, selectedRisk:risk || '',
      ...this.botPreview(this.data.swipeArmed ? this.data.swipeIndex : discardIndex),
      riverMatchLabel:tile ? (sevenPairsMode?'':tileLabel(tile)+' · ')+'牌河 '+river+' 张 · 碰牌 '+pon+' 张' : '',
      pairHint:sevenPairsMode ? sevenPairsDiscardHint(g.players[0].hand,tile) : null,
      readyHint:ready || null, selectedWait:discardIndex>=0 && !!ready?.discard,
      ...(this.data.waitCollapsed && (this.data.discardIndex!==discardIndex || !ready?.discard) ? {waitCollapsed:false} : {}),
      ...(this.data.sheet==='waits' && !ready ? {sheet:''} : {}),
    }
  },
  updateExchange() {
    const g=this.g, hand=g.players[0].hand
    const rules=g.variant==='sichuan'?require('../../sichuan').get():game
    const selectable=exchangeChoices(hand,this.picks,rules)
    this.setData({...exchangeState(hand,this.picks,rules,selectable),
      hand:this.data.hand.map((c,i)=>({...c,picked:this.picks.includes(i),dim:!selectable.has(i)}))})
  },
  resetExchange() {
    if (this.g?.phase!=='exchange' || this.g.submitted || !this.picks.length ||
        this.sending || this.replayRound || this.watchMode || this.data.medal) return
    this.cancelSwipe()
    this.picks=[]
    this.updateExchange()
  },
  inspectTile(index) {
    this.inspectedIndex=index
    const tile=this.g.players[0].hand[index] || ''
    this.setData({...this.selectionState(tile,'',this.data.sevenPairsMode,true),
      hand:this.data.hand.map((card,i)=>({...card,picked:i===index}))})
  },
  clearSelection() {
    if (!this.g || this.watchMode || this.replayRound || this.sending || this.winPrompt ||
        this.data.pendingDiscard || this.data.motionStage || this.data.sheet || this.handSwipe) return
    if (this.inspectedIndex>=0) return this.inspectTile(-1)
    if (this.highlight>=0 && this.g.phase==='turn' && this.g.actor===0) {
      this.highlight=-1
      this.setData(this.selectionState('','',this.data.sevenPairsMode,true))
    }
  },
  clearTileHint() {
    if (!this.data.tileHint) return
    clearTimeout(this.tileHintTimer)
    this.setData({tileHint:''})
  },
  explainDim() {
    const p=this.g.players[0]
    const tileHint=this.choosingRiichi ? '选亮着的牌立直' :
      p.riichi ? '已立直，只能打刚摸的牌' : '请先打完'+suitName[p.missing]+'牌'
    this.setData({tileHint})
    clearTimeout(this.tileHintTimer)
    this.tileHintTimer=setTimeout(()=>this.clearTileHint(),1600)
  },
  selectDiscard(index) {
    this.clearTileHint()
    this.highlight=index
    // The accepted turn already has per-tile waits and risks. A selection does
    // not change the hand, the four rivers or the wall.
    if (this.waitBoard!==this.g || this.waitRiichi!==this.choosingRiichi) return this.render()
    const card=this.data.hand[index]
    this.setData(this.selectionState(card.tile,card.risk,this.data.sevenPairsMode,true))
  },
  render(perspectiveOnly=false,step) {
    const detail=this.data.seatDetail
    if (detail && (this.replayRound || detail.version!==(this.version || 0) ||
        this.data.phase!==this.g.phase || detail.round!==this.g.round)) this.closeSeatDetail()
    const beat=this.exchangeFrame
    const stage=beat ? beat.motionStage : this.data.motionStage
    this.exchangeFrame=null
    const g = this.g,
      p = g.players[0],
      actor = g.actor,
      phase = g.phase
    const blood=g.variant==='sichuan'
    const rules=blood?require('../../sichuan').get():game
    const awaitingResponse = phase === 'response' || phase === 'rob'
    const publicSeat = awaitingResponse ? g.turn : actor
    const isExchange = phase === 'exchange',
      own = actor === 0
    const options = g.options
    const selectedIndex = own && phase === 'turn' ? this.highlight : this.inspectedIndex
    const selectedRiverTile = (phase === 'turn' || awaitingResponse) && !this.replayRound && !stage
      ? p.hand[selectedIndex] || '' : ''
    const folding = this.isFolding()
    const choices = folding ? options.filter(o=>o.kind==='win' || o.kind==='pass') : options.filter(o=>o.kind!=='riichi').flatMap(o =>
      o.kind === 'win' && g.meldsAfterWin ? [o, ...g.meldsAfterWin.map(kind => ({kind}))] : [o])
    if (!folding && options.some((o) => o.kind === 'riichi')) {
      choices.push({ kind: 'riichi' })
      if (!this.choosingRiichi && !blood) choices.push({kind:'openRiichi'})
    }
    const target=own && awaitingResponse ? g.pending?.tile : own && phase==='turn' && choices.some(o=>o.kind==='win') ? g.drawn : null
    const claim=target && !this.replayRound && !this.watchMode && choices.length
      ? {tile:target,label:tileLabel(target),seat:awaitingResponse?g.pending.source:0,
        source:awaitingResponse?seatPositions[g.pending.source]+(phase==='rob'?'杠牌':'打出'):'自摸'}
      : null
    const wins = new Map(g.results.map((win) => [win.seat, win]))
    const publicDora = doraByTile(g.indicators)
    const seatDora = g.players.map((_, seat) => {
      const extra = wins.get(seat)?.extra
      return extra?.length ? doraByTile(g.indicators.concat(extra)) : publicDora
    })
    const firstWin = g.results[0]
    const billSelf = ownsView(this)
    const position = seat => resultPosition(g,seat,billSelf)
    const summary = winSummary(g,false)
    const conflict = summary && (wins.size!==g.results.length || g.results.some(w=>
      !Number.isInteger(w.seat) || !g.players[w.seat] || w.seat===w.source ||
      w.source!==firstWin.source || w.tile!==firstWin.tile || (w.source===null?wins.size>1:!Number.isInteger(w.source) || !g.players[w.source]) ||
      !validLiability(w)))
    // Sichuan keeps the robbed tile in the river. One seat may pay for
    // several different wins, even under different rules in the same round.
    const bloodLosses = blood && g.players.map((_,seat) => {
      const river = new Map(), roles = new Set()
      for (const win of g.results) if (win.source === seat) {
        const action = winSourceAction(g,win)
        roles.add(action)
        river.set(win.riverIndex,action)
      }
      return {river,role:[...roles].join('·')}
    })
    const discarded = g.event.tile && g.event.voice === g.event.tile
    const discardSeat = discarded ? g.event.seat : -1
    const replayIndex=step?.replayIndex ?? this.data.replayIndex
    const allHands=visibleReplayHands(this,replayIndex)
    const zoom=this.data.replayRackSeat
    if (zoom && (phase==='ended' || !allHands?.[zoom]?.length)) this.closeReplayRack()
    const finalTiles = (player, seat) => {
      if (phase !== 'ended') {
        const visible=seat && (allHands?.[seat] || player.openHand)
        const rack=visible ? tiles(visible) : []
        if (rack.length && allHands && this.replayDraws?.[replayIndex]===seat)
          rack[rack.length-1].drawn=true
        return rack
      }
      const win = wins.get(seat)
      if (!win) return tiles(player.revealedHand || (seat === 0 && player.hand) || [])
      const rest = win.concealed.slice()
      const index = rest.lastIndexOf(win.tile)
      if (index < 0) return tiles(rest)
      rest.splice(index, 1)
      const cards = tiles(rest.concat(win.tile))
      cards[cards.length - 1].winning = true
      return cards
    }
    const reveals = g.players.map(finalTiles)
    const riverGroups = g.players.map(player => Math.max(3, Math.ceil(player.river.length / riverLineSize)))
    const wideRivers=riverGroups.some(groups=>groups>3)
    // Older frames carried provisional kong points before settlement.
    const scores = !blood && phase!=='ended' ? g.openingScores : g.players.map(p=>p.score)
    const deltas = g.players.map((_,i)=>roundDelta(scores?.[i],g.openingScores?.[i]))
    const photos=tablePhotos(this,g)
    const players = g.players.map((player, i) => ({
      photo:photos[i],
      stars:player.stars || 0,
      riverGroups: riverGroups[i],
      // Avoid adding a grid row or crossing the deep-river layout boundary.
      ...(phase==='turn' && actor===i && !this.replayRound && !this.watchMode &&
        player.river.length!==2*riverLineSize && player.river.length<riverGroups[i]*riverLineSize
        ? {landing:{...riverCell(i,player.river.length,riverGroups[i]),
          ...(followsDeclaration(player,player.river.length) ? {afterDeclaration:true} : {})}} : {}),
      seat: i,
      progress: blood && phase!=='ended' && player.missing ? (player.won?'已胡':'缺'+suitName[player.missing]) :
        !this.replayRound && progressLabels[player.progress] || '',
      progressKind: player.won && phase!=='ended'?'won':player.missing && phase!=='ended'?'lack-'+player.missing:player.progress || '',
      warning: blood?null:activeMeldWarning(g,i,billSelf ? '' : position(i)),
      honorPayer: conflict || wins.has(i) && !wins.get(i).result ? null : assignedHonorPayer(g, i),
      fourthPayer: conflict || wins.has(i) && !wins.get(i).result ? null : assignedFourthPayer(g, i),
      name: g.names[i], ...(player.botLabel ? {botLabel:player.botLabel} : {}),
      wind: winds[(i - g.dealer + 4) % 4],
      dealer: i === g.dealer,
      score: Number.isSafeInteger(scores?.[i]) ? signedScore(scores[i]) : '—',
      scoreTone: scoreTone(scores?.[i]),
      roundChange: deltas[i]===null ? '—' : signedScore(deltas[i]),
      active: publicSeat === i,
      riichi: player.riichi,
      ...(player.openHand ? {openRiichi:true} : {}),
      winner: wins.has(i),
      dora: seatDora[i],
      hasMelds: player.melds.length > 0,
      ...(player.melds.some(m=>m.kind==='openKan') ? {hasOpenKan:true} : {}),
      reveal: reveals[i],
      showReveal: reveals[i].length > 0,
      ...(i && phase!=='ended' && allHands?.[i]?.length ? {canZoomReplay:true} : {}),
      resultRole: conflict ? '' : wins.has(i) ? (wins.get(i).source === null ? '自摸' : '胡') :
        blood ? bloodLosses[i].role : firstWin && firstWin.source === i ? summary.sourceAction : '',
      roundTone: scoreTone(deltas[i]),
      backs: Array.from({ length: player.handCount }, (_, i) => i),
      river: tiles(player.river).map((card, index, river) => ({
        ...card,
        declaration: index === player.riichiRiverIndex,
        afterDeclaration: followsDeclaration(player,index),
        ...riverCell(i, index, riverGroups[i]),
        ...(blood && bloodLosses[i].river.get(index)==='被抢杠' ? {robbed:true} : {}),
        losing: blood ? bloodLosses[i].river.has(index) : !!firstWin && firstWin.source === i && g.event.fromDiscard === true &&
          index === river.length - 1 && card.tile === firstWin.tile,
        latest: i === discardSeat && index === river.length - 1,
      })),
      melds: player.melds.map((m, j) => ({
        key: j,
        label: labels[m.kind],
        ...(m.kind==='openKan' ? openKanSource(g,i,j) : {}),
        pon: m.kind === 'pon',
        pieces: m.kind === 'pon' ? [0, 1, 2] : [0, 1, 2, 3],
        tile: m.tile,
        concealed: m.kind === 'concealedKan',
      })),
    }))
    // Only the lower five rows of the right river cross the response lane.
    if (claim?.seat===1 && phase==='response') {
      const river=players[1].river, last=river[river.length-1]
      if (last?.row>2) claim.clearColumn=last.column
    } else if (phase==='response' && claim?.seat>1 && choices.length===3 &&
        players[1].river.length && players.every(player=>player.river.length<=3)) {
      // Once a fourth discard arrives, shifting inward could cover our own river.
      claim.earlyGap=true
    }
    const lookup=this.data.recordLookup
    const recordPatch=lookup ? {recordLookup:this.data.sheet==='record' ? recordMatches(players,lookup.tile) : null} : {}
    if (perspectiveOnly && this.replayRound) return this.setData({players,...recordPatch})
    let hint = own
      ? '点两次或上滑出牌，滑回可取消'
      : '等待' + (actor === null ? '' : g.names[actor]) + '行动'
    if (phase === 'ended')
      hint = g.matchFinished ? '本场已结束' : g.results.length ? '本局已结算' : drawLabel(g)+(this.data.weekend || this.data.peak?'':'，庄家连庄')
    else if (!billSelf) hint=position(0)+' '+g.names[0]+'的手牌'+(p.won?'，已胡牌':'')
    else if (p.won) hint='你已胡牌，等待其他牌友打完'
    else if (phase==='dingque') hint=p.missing?'已选缺'+suitName[p.missing]+'，等待其他牌友':'请选择定缺花色'
    else if (blood && own && phase==='turn' && p.hand.some(t=>t[1]===p.missing)) hint='请先打完'+suitName[p.missing]+'牌'
    else if (g.kokushiRoll) hint = g.names[g.kokushiRoll.seat] + '国士无双'
    else if (awaitingResponse && !own) hint = '等待响应'
    else if (own && awaitingResponse)
      hint =
        g.names[g.pending.source] +
        '的' +
        tileLabel(g.pending.tile) +
        '，请选择响应'
    else if (this.choosingRiichi==='open') hint = '选择要打出的牌，确认后公开手牌'
    else if (this.choosingRiichi) hint = '点选可立直的手牌，再次点击确认'
    else if (own && p.riichi) hint = choices.length ? '请选择操作，或打出新摸的牌' : '已立直，自动打出新摸的牌'
    const exitPanel = stage==='dice' && this.motion?.panel
    const oldHand = this.motion && (stage==='dice' || stage==='flight')
    const selectable = isExchange && !g.submitted && !this.replayRound && !this.watchMode ? exchangeChoices(p.hand,this.picks,rules) : null
    const shownHand = oldHand && this.motion.before.every(Boolean) ? this.motion.before : p.hand
    const received = g.received ? g.received.map(tileLabel).join('、') : ''
    // Seat zero receives from offset and gives to the opposite offset.
    // Both variants already provide seats relative to this camera.
    const offset = g.dice.length ? Math.ceil(g.dice[0]/2) : 0
    const direction = offset ? position(offset) : ''
    const showWaits = !this.watchMode && !this.replayRound && !stage
    if (showWaits && (this.waitBoard !== g || this.waitRiichi !== this.choosingRiichi)) {
      this.waitBoard = g
      this.waitRiichi = this.choosingRiichi
      this.discardWaits = discardHints(g, this.choosingRiichi)
      this.defaultWait = this.discardWaits.length ? this.discardWaits[p.hand.lastIndexOf(g.drawn)] : waitHint(g, -1, this.choosingRiichi)
    }
    const risks = showWaits && own && phase === 'turn' && !blood && !p.riichi
      ? honorDiscardRisks(g, players, seatPositions) : {}
    const waits = showWaits ? this.discardWaits : []
    const wallRows = visibleWall(g)
    const billNames = phase === 'ended' ? players.map(({wind,seat,name}) =>
      wind+'家'+(seat===0 && billSelf?'（我）':'')+' '+name) : g.names
    const bills = phase === 'ended' ? roundBills(g,billNames,conflict) : []
    const shares=summary && winBillSides(g,bills,conflict)
    const maCount = g.dealerMa?.cards.length || 0
    // Up to eight tiles fit one row. Split medium hands evenly across two.
    const maColumns = maCount <= 8 ? Math.max(1, maCount)
      : maCount <= 16 ? Math.ceil(maCount / 2) : Math.ceil(Math.sqrt(maCount * 3))
    const canToggleNoPon=this.canOfferNoPon(this.data.showNoPonButton)
    const noPon=canToggleNoPon && this.data.round===g.round && !!this.data.noPon
    const sevenPairsMode=noPon && this.data.sevenPairsMode
    const slots=sevenPairsMode ? sevenPairsOrder(p.hand) : null
    const output = {
      ...beat,
      ...(exitPanel || this.data.swapExit ? {swapExit:exitPanel || null} : {}),
      ...(this.data.restoringExchange && !this.resumePending ? {restoringExchange:false} : {}),
      blood,cap:g.cap||0,
      ...(blood?{bloodVersion:g.bloodVersion||1,guide:rules.guideFor(g.bloodVersion),missing:suitName[p.missing]||'',
        suitChoices:phase==='dingque'?Object.keys(suitName).map(s=>({s,name:suitName[s],count:p.hand.filter(t=>t[1]===s).length})):[],
      }:{}),
      wallSummary:wallSettlement(g,billNames),
      practice:!!this.practice,coachEnabled:!!this.practice && this.coachEnabled,
      hasMutedTips:!!this.mutedTips?.length,
      canToggleNoPon,
      noPon,
      sevenPairsMode,
      ...this.selectionState(selectedRiverTile,risks[selectedRiverTile],sevenPairsMode,showWaits),
      ...this.syncAutoDiscard(showWaits && this.defaultWait),
      fourthNotes:fourthSetNotes(g,tileLabel,billNames,shares?.exact), canReviewFourth:!this.watchMode && (!!this.replayRound || !!this.roundReplayAvailable),
      publicDora,
      handDora: seatDora[0],
      choosingRiichi:this.choosingRiichi || false,
      ...(this.data.sheet === 'meldRisk' && !players[this.data.riskSeat]?.warning && !players[this.data.riskSeat]?.honorPayer && !players[this.data.riskSeat]?.fourthPayer ? {sheet:''} : {}),
      round: g.round,
      roundLimit:g.roundLimit || 0,
      minDealerMa:g.minDealerMa ?? legacyMinDealerMa,
      matchFinished:!!g.matchFinished,
      dealerMaCount: g.dealerMaCount || g.dealerMa?.cards.length || 0,
      hasKongs: !!(g.kongPayments && g.kongPayments.length),
      kongBills: (g.kongPayments || []).filter(b=>players[b.to] && b.payers?.every(i=>players[i])).map(({kind,to,payers,amount},key) => ({
        key, label: labels[kind], who: billNames[to],
        paid: !payers.length ? '国士听牌免付，实收 0 分' : payers.map(seat => billNames[seat]).join('、') + (payers.length > 1 ? ' 各付 ' : ' 付 ') + amount + ' 分',
      })),
      dealerMa: phase === 'ended' && g.dealerMa?.delta ? {
        fresh: g.dealerMa.fresh,
        count: maCount,
        layout: `--ma-cols:${maColumns};--ma-rows:${Math.max(1,Math.ceil(maCount / maColumns))}`,
        dealerName: g.names[g.dealer],
        cards: g.dealerMa.cards.map(({tile,seat},key) => {
          const value = bills[seat].dealerNetPerMa
          const outcome = value > 0 ? '赢' : value < 0 ? '输' : '平'
          return {key,tile,label:tileLabel(tile),wind:winds[(seat-g.dealer+4)%4],
            scoreLabel:value===null?'待核实':outcome+' '+signedScore(value), tone:scoreTone(value)}
        }),
        groups: winds.map((wind, offset) => {
          const seat = (g.dealer + offset) % 4
          const cards = tiles(g.dealerMa.cards.filter(c => c.seat === seat).map(c => c.tile))
          return {
            seat, wind, name: g.names[seat],
            cards, count: cards.length,
            net: signedScore(g.dealerMa.delta[seat]),
            netTone: scoreTone(g.dealerMa.delta[seat]),
            kongTone: scoreTone(g.dealerMa.kongDelta?.[seat]),
            kongNet: signedScore(g.dealerMa.kongDelta ? g.dealerMa.kongDelta[seat] : 0),
          }
        }),
      } : null,
      phase,
      kokushiRoll:this.kokushiIntro ? null : kokushiRollView(g),
      ...(g.kokushiRoll ? {kokushiFlying:!this.kokushiIntro && kokushiStage.flying(this,g)} : {}),
      own,
      submitted:g.submitted,
      players,
      ...recordPatch,
      ...(this.data.riverPeek ? {riverPeek:riverPreview(players[this.data.riverPeek.seat])} : {}),
      activeSeat: publicSeat === null ? -1 : publicSeat,
      discardSeat,
      riverLineSize,
      wideRivers,
      wallCount: Number.isInteger(g.wallCount) ? g.wallCount : null,
      wallRows,
      fieldStyle: [0, 2].map(seat => {
        const edge = seat === 0 ? 'near' : 'far'
        const rows = Math.min(3, Math.ceil(g.players[seat].river.length / riverLineSize))
        const occupied = wallRows.find(row => row.seat === seat)?.stacks.some(stack => stack.layers)
        return '--' + edge + '-rows:' + rows + ';--' + edge + '-wall:' + Number(!!occupied) + ';'
      }).join(''),
      wind: winds[(4 - g.dealer) % 4],
      event: g.event,
      remainingByTile: this.remainingCounts(this.data.showUnseenCopies),
      hand: (phase === 'ended' ? players[0].reveal : tiles(shownHand)).map((t, i) =>
        Object.assign(t, {
          slot: slots ? slots[i] : i,
          risk:risks[t.tile],
          waitBadge: waits[i] ? (waits[i].total ? 'live' : 'empty') : '',
          received: g.marks.includes(i),
          picked: (isExchange && this.picks.includes(i)) || (stage==='dice' && this.motion && this.motion.indices.includes(i)) || (!(own && phase==='turn') && selectedIndex===i),
          ghost: !!this.motion && (oldHand ? stage==='flight' && this.motion.indices.includes(i) : g.marks.includes(i)),
          drawn:
            !isExchange && !oldHand &&
            g.turn === 0 &&
            g.drawn &&
            i === p.hand.length - 1 &&
            p.hand[i] === g.drawn,
          dim:
            (selectable && !selectable.has(i)) ||
            (blood && phase==='turn' && own && !oldHand && !rules.mustDiscard(p,t.tile)) ||
            (!isExchange && own && p.riichi && i !== p.hand.length-1) ||
            (this.choosingRiichi &&
              !options.some((o) => o.kind === 'riichi' && o.tile === t.tile)),
        }),
      ),
      ...(isExchange && !g.submitted ? exchangeState(p.hand,this.picks,rules,selectable) :
        {exchangeSlots:[],...(this.data.exchangeKey ? {exchangeKey:''} : {}),picked:this.picks.length,canExchange:false,
          ...(this.data.swapHint ? {swapHint:''} : {})}),
      winOffered: options.some(o=>o.kind==='win'),
      hasChoices: choices.length > 0,
      ...(claim || this.data.claim ? {claim} : {}),
      actions: choices.map((o) => ({
        key: moveKey(g,o,this.choosingRiichi),
        kind: o.kind,
        tile: o.tile || '',
        label:o.kind==='riichi' && this.choosingRiichi ? '取消立直' : labels[o.kind],
        tileName: o.tile ? tileLabel(o.tile) : '',
      })),
      extraIndicators: riichiIndicatorCards(g),
      awaitingIndicator: g.indicators.length === 0,
      bills, ...(phase === 'ended' ? {billSelf} : {}),
      drawReasonLabel: phase === 'ended' && !wins.size ? drawLabel(g) : '',
      drawnRound: phase === 'ended' && wins.size === 0,
      // Only a draw needs a missing-score notice. Clear it once when leaving that result.
      ...(phase==='ended' && !wins.size || this.data.drawScoresUnknown ?
        {drawScoresUnknown:phase==='ended' && !wins.size && deltas.includes(null)} : {}),
      indicators: tiles(g.indicators).map((t) =>
        Object.assign(t, { dora: tileLabel(nextDora(t.tile)) }),
      ),
      dice: g.dice.join(' · '),
      received, direction,
      ...(!billSelf ? {viewOrder:!offset ? '' : offset===2 ? position(0)+'⇄'+direction :
        direction+'→'+position(0)+'→'+position(4-offset)} : {}),
      burst: ['碰', '明杠', '加杠', '暗杠'].includes(
        g.event.text,
      )
        ? g.event.text
        : '',
      hint,
      multiWin: !blood && wins.size > 1,
      winReveal: summary && {...summary, ...shares, isDora: !conflict && !!(wins.size===1 ? seatDora[firstWin.seat] : publicDora)[firstWin.tile]},
      results: g.results.filter(r=>players[r.seat]).map((r) => {
        const {totalFan,rawFan,totalIncome}=r.result || {}
        const qualifications=Array.isArray(r.result?.qualifications) ? r.result.qualifications : []
        const bonuses=Array.isArray(r.result?.bonuses) ? r.result.bonuses : []
        return {
          seat: r.seat,
          dora: seatDora[r.seat],
          name: g.names[r.seat],
          position: position(r.seat),
          pattern: qualifications.map(q=>q.label).join(' · ') || '牌型未记录',
          bonusText: bonuses.map(b=>b.label).join(' · '),
          title: billNames[r.seat] + (r.source === null ? ' · 自摸' : ' · 胡牌'),
          tile: r.tile,
          fan: Number.isSafeInteger(totalFan) ? totalFan : '—',
          cappedFrom: blood && rawFan>totalFan ? rawFan : 0,
          kokushiDetail:r.kokushiDice ? '红骰 ' + r.kokushiDice[0] + ' 点、白骰 ' + r.kokushiDice[1] +
            ' 点，' + (r.kokushiDice[0]===r.kokushiDice[1] ? '同点取一次' : '取较大值') +
            '。13 + ' + Math.max(...r.kokushiDice) + ' = ' + (13 + Math.max(...r.kokushiDice)) + ' 番' : '',
          delta: Number.isSafeInteger(totalIncome) ? totalIncome : null,
          incomeTone: scoreTone(totalIncome),
          paymentLabel: shares?.exact===false?'请核对本局账单':winPaymentLabel(r,billNames,blood),
          tileName: tileLabel(r.tile),
          sourceLabel: conflict?'来源未核实':r.source === null ? '自己摸入' : billNames[r.source] + winSourceAction(g,r),
          groups: phase!=='ended'?[]:winningGroups(r).map((group, key) => ({ ...group, key })),
          qualifications: fanParts(qualifications),
          bonuses: fanParts(bonuses),
          hasBonuses: bonuses.length > 0,
          indicatorText: g.indicators
            .map((t) => tileLabel(t) + '→' + tileLabel(nextDora(t)))
            .join('、'),
          extra: r.extra
            .map((t) => tileLabel(t) + '→' + tileLabel(nextDora(t)))
            .join('、'),
        }
      }),
    }
    if (this.replayRound) {
      const previous = this.frames?.[replayIndex - 1]
      const flashTile = discarded && previous?.eventNumber !== g.eventNumber ? g.event.tile : null
      this.setData({...output, ...step, flashTile}, () => { if (flashTile) this.animateDiscard(g) })
      return
    }
    const hasWaitMarkers = output.hand.some(tile => tile.waitBadge && !tile.dim)
    if (hasWaitMarkers !== !!this.data.hasWaitMarkers) output.hasWaitMarkers = hasWaitMarkers
    if (g.eventNumber !== this.lastEvent) {
      clearTimeout(this.flashTimer)
      output.discardFlight = []
      output.flashTile = discarded ? g.event.tile : null
      if (output.flashTile) {
        this.flashTimer = setTimeout(() => this.setData({ flashTile: null, discardFlight:[] }), 420)
      }
    }
    const pending=this.data.pendingDiscard
    if (pending && !pending.confirmed && (g.eventNumber!==pending.number || g.round!==pending.round)) {
      if (g.round===pending.round && g.eventNumber===pending.number+1 && discarded &&
          g.event.seat===0 && g.event.tile===pending.tile) {
        this.confirmedDiscard=pending.key
        output.pendingDiscard={...pending,confirmed:true}
        output.flashTile=null
      } else output.pendingDiscard=null
    }
    if (output.winOffered && this.data.sheet==='emotes') {this.stopEmoteObserver();output.sheet=''}
    if (phase === 'ended' && this.lastPhase !== 'ended') output.sheet = blood?'result':firstWin ? 'winReveal' : this.data.peak?.summary ? 'result' : ''
    this.lastPhase = phase
    const newEvent = g.eventNumber !== this.lastEvent
    const ready=this.nextLanding
    if (newEvent) this.nextLanding=null
    if (newEvent && discarded && ready?.slot && ready.round===g.round &&
        ready.event+1===g.eventNumber && ready.seat===discardSeat &&
        ready.index+1===players[discardSeat].river.length && !players[discardSeat].river[ready.index].declaration &&
        ready.wide===wideRivers && phase!=='ended' &&
        (!wideRivers && ready.index<2*riverLineSize || ready.field===output.fieldStyle)) {
      if (output.pendingDiscard?.confirmed) {
        output.pendingDiscard.target=this.discardTarget(pending,ready.slot)
        this.pendingTimer=setTimeout(()=>this.clearPendingDiscard(),280)
      } else if (ready.rack) {
        output.discardFlight=this.discardPath(g,ready.rack,ready.slot)
      }
    }
    const perform = output.sheet==='winReveal' && !conflict && this.active && g.event.voice==='win'
    if (perform) output.winStage='claim'
    // The discard reply and the live wait can confirm the same tile. Keep
    // the first layout callback and any changed fields, even at one version.
    if (!newEvent && phase!=='ended' && pending?.confirmed && discardSeat===0 &&
        alreadyShown(this.data,output)) return
    if(output.sheet!==undefined && this.data.musicPanel)this.backMusic()
    this.setData(output, () => {
      if (this.g===g && (g.kokushiRoll || this.kokushiRun)) kokushiStage.sync(this)
      if (phase==='ended') rankCeremony.present(this)
      if (newEvent && !output.pendingDiscard?.target && !output.discardFlight?.length &&
          !this.confirmPendingDiscard(g)) this.animateDiscard(g)
      if (players[actor]?.landing && this.g?.round===g.round && this.g.eventNumber===g.eventNumber &&
          this.g.actor===actor && this.g.phase==='turn') this.prepareLanding(this.g)
      if (perform && this.active && this.data.sheet==='winReveal' && this.g.round===g.round) this.playWin(summary)
    })
    if (!perform && output.sheet==='winReveal') this.scheduleMaReveal()
    this.lastEvent = g.eventNumber
  },
  // Measure the empty grid cell during this turn. Only a matching server
  // event may use it. A late measurement must never change the current view.
  prepareLanding(g) {
    if (!this.active || typeof wx==='undefined' || typeof wx.createSelectorQuery!=='function') return
    const seat=g.actor, index=g.players[seat].river.length
    const previous=this.nextLanding
    if (previous?.round===g.round && previous.event===g.eventNumber && previous.seat===seat &&
        previous.index===index && previous.pairs===this.data.sevenPairsMode) return
    const landing={round:g.round,event:g.eventNumber,seat,index,pairs:this.data.sevenPairsMode,
      wide:this.data.wideRivers,field:this.data.fieldStyle}
    this.nextLanding=landing
    const query=wx.createSelectorQuery().in(this)
    query.select('.river-'+seat+' .river-landing').boundingClientRect()
    query.select(seat ? '.rack-'+seat : '.hand').boundingClientRect()
    if (!seat && query.selectAll) query.selectAll('.hand .stone').boundingClientRect()
    query.exec(([slot,rack,stones])=>{
      if (this.nextLanding!==landing || !slot?.width || !slot.height || !rack?.width || !rack.height) return
      Object.assign(landing,{slot,rack,stones})
    })
  },
  discardTarget(pending,slot) {
    const x=slot.left+slot.width/2,y=slot.top+slot.height/2
    return pending.origin+'left:'+x+'px;top:'+y+'px;width:'+slot.width+'px;height:'+slot.height+
      'px;--end-x:'+x+'px;--end-y:'+y+'px;'
  },
  clearPendingDiscard() {
    clearTimeout(this.pendingTimer)
    if (this.data.pendingDiscard) this.setData({pendingDiscard:null})
  },
  startPendingDiscard(index) {
    const g=this.g, tile=g.players[0].hand[index]
    if (!this.active || !tile || g.actor!==0 || g.phase!=='turn') return
    const touch=this.discardTouch
    const tapped=touch && touch.round===g.round && touch.number===g.eventNumber && touch.tile===tile
    const slot=this.data.sevenPairsMode ? this.data.hand[index].slot : index
    const stone=this.nextLanding?.pairs===this.data.sevenPairsMode && this.nextLanding?.stones?.[index]
    const origin=tapped ? '--from-x:'+touch.x+'px;--from-y:'+touch.y+'px;' :
      stone?.width ? '--from-x:'+(stone.left+stone.width/2)+'px;--from-y:'+(stone.top+stone.height/2-12)+'px;' :
      '--from-x:'+(6+88*(slot+.5)/g.players[0].hand.length)+'vw;--from-y:84vh;'
    const key=g.round+'-'+g.eventNumber
    clearTimeout(this.pendingTimer)
    this.setData({pendingDiscard:{key,index,tile,round:g.round,number:g.eventNumber,origin,confirmed:false},flashTile:null,discardFlight:[]})
    return key
  },
  confirmPendingDiscard(g) {
    const pending=this.data.pendingDiscard
    if (!pending?.confirmed) return false
    if (this.g?.round!==g.round || this.g.eventNumber!==g.eventNumber) return false
    if (pending.number+1!==g.eventNumber || pending.round!==g.round) {
      this.clearPendingDiscard()
      return false
    }
    // Only a confirmed snapshot contains the real river slot, including sideways riichi tiles.
    if (typeof wx.createSelectorQuery!=='function') {
      this.clearPendingDiscard()
      return true
    }
    this.pendingTimer=setTimeout(()=>this.clearPendingDiscard(),300)
    const query=wx.createSelectorQuery().in(this)
    query.select('.river-0 .last-discard').boundingClientRect()
    query.exec(([slot])=>{
      if (this.data.pendingDiscard?.key!==pending.key || this.data.pendingDiscard.target) return
      if (!slot || this.g?.round!==g.round || this.g.eventNumber!==g.eventNumber) return this.clearPendingDiscard()
      const target=this.discardTarget(pending,slot)
      clearTimeout(this.pendingTimer)
      this.setData({pendingDiscard:{...pending,target}})
      this.pendingTimer=setTimeout(()=>this.clearPendingDiscard(),280)
    })
    return true
  },
  animateDiscard(g) {
    if (!this.data.flashTile || !g.event.tile || g.event.voice !== g.event.tile ||
        typeof wx.createSelectorQuery !== 'function') return
    const seat = g.event.seat, query = wx.createSelectorQuery().in(this)
    query.select(seat ? '.rack-'+seat : '.hand').boundingClientRect()
    query.select('.river-'+seat+' .last-discard').boundingClientRect()
    query.exec(([rack,river])=>{
      if (!rack || !river || this.g?.round !== g.round || this.g.eventNumber !== g.eventNumber || !this.data.flashTile) return
      this.setData({discardFlight:this.discardPath(g,rack,river)})
    })
  },
  discardPath(g,rack,river) {
    const seat=g.event.seat
    const touch = seat === 0 && this.discardTouch
    const useTouch = touch && touch.round === g.round && touch.number+1 === g.eventNumber && touch.tile === g.event.tile
    const x = useTouch ? touch.x : rack.left + rack.width*(seat===0 ? .84 : .5)
    const y = useTouch ? touch.y : rack.top + rack.height/2
    const endX = river.left+river.width/2, endY = river.top+river.height/2
    const w = seat%2 ? river.height : river.width, h = seat%2 ? river.width : river.height
    const dx = Math.round(x-endX), dy = Math.round(y-endY)
    const style = 'left:'+endX+'px;top:'+endY+'px;width:'+w+'px;height:'+h+'px;'+
      '--dx:'+dx+'px;--dy:'+dy+'px;--angle:'+([0,-90,180,90][seat])+'deg;'
    return [{key:g.round+'-'+g.eventNumber, tile:g.event.tile,style}]
  },
  speakerAt(seat) {
    // Each viewer sees themselves at seat zero. Resolve the room seat before queueing a call.
    const viewer = this.g ? this.g.viewSeat || 0 : 0
    const roomSeat = (viewer + seat) % 4
    const speakers = this.replayRound ? this.g?.seatSpeakers : this.seatSpeakers
    return tableSpeaker(speakers?.[roomSeat], roomSeat)
  },
  playWin(summary) {
    if (this.g.results.some(w=>!Array.isArray(w.result?.qualifications))) {
      this.cancelWinShow()
      return this.scheduleMaReveal()
    }
    this.winShow?.stop()
    this.stopVoice()
    this.clearQuickPhrases()
    this.stopSocialAudio()
    clearTimeout(this.maRevealTimer)
    const show = new WinPresentation(this, wx)
    this.winShow = show
    this.setData({winStage:'claim',winFlights:[],winBursts:[],winPattern:null,winFallback:false},()=>{
      if (this.winShow===show) show.start(summary.callCue)
    })
  },
  winTileLanded(e) {
    if (e.target && e.target.dataset?.seat !== e.currentTarget.dataset.seat) return
    this.winShow?.landed(Number(e.currentTarget.dataset.seat))
  },
  cancelWinShow() {
    this.winShow?.stop()
    this.winShow=null
    if (this.data.winStage) this.setData({winStage:'',winFlights:[],winBursts:[],winPattern:null,winFallback:false})
  },
  async prepareTableAudio() {
    if (this.audioPackReady || this.audioPackLoading || typeof require.async !== 'function') return
    this.audioPackLoading=true
    try {
      await require.async('../../../table-audio/ready.js')
      this.audioPackReady=true
    } catch (_) {
      this.pendingTileVoice=null
      return
    } finally {
      this.audioPackLoading=false
    }
    const pending=this.pendingTileVoice
    this.pendingTileVoice=null
    if (pending && pending.round===this.g?.round && Date.now()-pending.at<4000 &&
        this.active && this.data.sound && this.data.effectsVolume) this.playClip(pending.clip,true)
  },
  play(voice, seat = 0) {
    const tileName=isTileId(voice)
    const win=voice==='win' || voice==='discard-win' || voice==='self-draw'
    let folder='/mahjong/assets/voice/'
    if (tileName) folder='/table-audio/tile-voice/'
    else if (win) folder='/table-audio/win-voice/'
    this.playClip(folder + this.speakerAt(seat) + '/' + voice + '.mp3', tileName)
  },
  playClip(clip, tileName = false) {
    this.pendingTileVoice=null
    if (this.audio) {
      const queue = this.voiceQueue || (this.voiceQueue = [])
      // A pending tile name is always last. Any newer cue supersedes it.
      if (queue[queue.length-1]?.tileName) queue.pop()
      queue.push({clip, tileName})
      return
    }
    if (tileName && !this.audioPackReady) {
      this.prepareTableAudio()
      if (this.audioPackLoading) {
        this.pendingTileVoice={clip,round:this.g?.round,at:Date.now()}
        return
      }
    }
    const audio = wx.createInnerAudioContext()
    audio.volume=this.data.effectsVolume/100
    this.audio = audio
    const finished = () => {
      if (this.audio !== audio) return
      const next = this.voiceQueue?.shift()
      this.audio = null
      audio.destroy()
      if (next && this.active && this.data.sound) this.playClip(next.clip, next.tileName)
    }
    audio.onEnded(finished)
    audio.onError(finished)
    audio.onStop(() => { if (this.audio === audio) this.stopVoice() })
    audio.src = clip
    if (tileName && this.quickBotTurns && !this.replayRound && !this.watchMode) {
      // Keep queued tile names in step with quicker discards. Older audio
      // backends may only support normal speed; never lose the call to that.
      try { audio.playbackRate=1.25 } catch (_) {}
    }
    audio.play()
  },
  stopVoice() {
    this.pendingTileVoice=null
    const audio = this.audio
    this.audio = null
    this.voiceQueue = []
    if (audio) audio.destroy()
  },
  ...require('../../../table-playlist'),
  adjustVolume(e) {
    const channel=e.currentTarget.dataset.channel
    const value=e.detail.value
    if (!['musicVolume','effectsVolume'].includes(channel) || !Number.isInteger(value) || value<0 || value>100) return
    this.setData({[channel]:value})
    if (channel==='musicVolume') this.syncMusic()
    else for (const audio of [this.audio,this.rankAudio,this.kokushiAudio,this.winShow?.audio,this.winShow?.impact,this.countAudio,this.diceAudio,...(this.socialAudio?.keys() || [])]) {
      if (audio) audio.volume=value/100
    }
    if (e.type==='change') {
      const key=channel==='musicVolume' ? 'practice-music-volume' : 'practice-effects-volume'
      try { wx.setStorageSync(key,value) } catch (_) {}
    }
  },
  toggleSound() {
    const sound = !this.data.sound
    this.setData({ sound })
    try {
      wx.setStorageSync('practice-sound', sound)
    } catch (_) {}
    this.syncMusic()
    if (sound) this.play('draw')
    else { kokushiStage.stopSound(this); rankCeremony.stopSound(this); this.winShow?.releaseImpact(); this.stopDice(); this.stopCountVoice(); this.stopVoice(); this.stopSocialAudio() }
  },
  sameWinOffer(g) {
    const prompt = this.winPrompt
    if (!prompt || g?.actor !== 0 || g.round !== prompt.round || g.phase !== prompt.phase) return false
    if (prompt.open) return this.choosingRiichi==='open' && this.version===prompt.version &&
      g.eventNumber===prompt.event && g.players[0].hand[prompt.index]===prompt.tile &&
      g.options.some(o=>o.kind==='riichi' && o.tile===prompt.tile)
    if (!g.options.some(option => option.kind === 'win')) return false
    return this.version === prompt.version ||
      (prompt.offer != null && prompt.offer === g.pending?.sinceVersion)
  },
  closePassWin() {
    if (!this.winPrompt) return
    this.winPrompt = null
    this.setData({passWinDialog:null})
  },
  submitPassWin(e) {
    const prompt = this.winPrompt
    if (!prompt || e.currentTarget.dataset.id !== prompt.id) return
    const valid = this.active && !this.leftRoom && this.sameWinOffer(this.g)
    this.closePassWin()
    if (valid) return prompt.submit()
  },
  confirmOpenRiichi(index,submit) {
    const g=this.g, tile=g.players[0].hand[index]
    const hint=this.discardWaits?.[index]
    if (!hint || !g.options.some(o=>o.kind==='riichi' && o.tile===tile)) return
    const id=this.passWinSequence=(this.passWinSequence || 0)+1
    this.winPrompt={id,submit,open:true,version:this.version,round:g.round,phase:g.phase,event:g.eventNumber,index,tile}
    this.setData({passWinDialog:{id,tile,title:'确认明牌立直？',confirmText:'确认明牌立直',
      context:'打出'+tileLabel(tile)+'，听'+hint.cards.map(c=>c.label).join('、'),
      disclosure:(g.options.some(o=>o.kind==='win')?'将放弃本次自摸。':'')+
        '确认后向全桌亮出手牌，本局不能撤回。明牌立直加 4 番，与普通立直不叠加。'}})
  },
  confirmPassWin(submit, confirmText = '确认过胡') {
    const g = this.g
    if (!g.options.some(option => option.kind === 'win')) return submit()
    const selfDraw = g.phase === 'turn'
    const tile = selfDraw ? g.drawn : g.pending?.tile
    const source = selfDraw ? '自己摸到' : (seatPositions[g.pending.source] + (g.phase === 'rob' ? '杠牌' : '打出'))
    this.passWinSequence = (this.passWinSequence || 0) + 1
    const id = this.passWinSequence
    this.winPrompt = {id, submit, version:this.version, round:g.round, phase:g.phase, offer:g.pending?.sinceVersion}
    this.setData({passWinDialog:{id, tile:tile || '', title:selfDraw ? '放弃这次自摸？' : '放弃这次胡牌？',
      context:tile ? source + ' · ' + tileLabel(tile) : '', confirmText}})
  },
  canPeekRiver(seat) {
    const d=this.data
    return this.active && this.g && !this.leftRoom && !this.exiting && !this.returning && !this.redirecting &&
      (!this.watchMode || d.watchVisible && !this.watchExiting) && (!d.replayMode || d.replayReady) &&
      !d.waiting && !d.nextSeatWait && !d.sheet && !d.drawConsent?.proposal && !d.dissolveConsent?.proposal &&
      !d.passWinDialog && !d.proofOpen && !d.replayChoices &&
      d.players[seat]?.seat===seat && d.players[seat].river.length>0
  },
  startRiverPeek(e) {
    this.closeSeatDetail()
    this.endRiverPeek()
    const touch=e.touches?.[0], seat=Number(e.currentTarget.dataset.seat)
    if (e.touches?.length!==1 || !this.canPeekRiver(seat)) return
    const hold=this.riverHold={finger:touch.identifier,x:touch.clientX,y:touch.clientY}
    hold.timer=setTimeout(()=>{
      if (this.riverHold!==hold) return
      if (!this.canPeekRiver(seat)) return this.endRiverPeek()
      this.setData({riverPeek:riverPreview(this.data.players[seat])})
    },320)
  },
  moveRiverPeek(e) {
    const hold=this.riverHold, touch=e.touches?.[0]
    if (!hold) return
    if (e.touches?.length!==1 || touch.identifier!==hold.finger ||
        Math.hypot(touch.clientX-hold.x,touch.clientY-hold.y)>12) this.endRiverPeek()
  },
  endRiverPeek() {
    if (!this.riverHold) return
    clearTimeout(this.riverHold.timer)
    this.riverHold=null
    if (this.data.riverPeek) this.setData({riverPeek:null})
  },
  clearSwipe() {
    this.handSwipe=null
    if (this.data.swipeArmed) this.setData({swipeArmed:false,swipeWait:null,...this.botPreview()})
  },
  startSwipe(e) {
    this.closeSeatDetail()
    this.endRiverPeek()
    if (e.touches?.length!==1) return this.cancelSwipe()
    this.clearSwipe()
    this.swipeTap=null
    this.resumeTouch=!!this.resumePending
    if (this.resumeTouch) return
    this.offTurnTouch=this.g?.phase!=='turn' || this.g.actor!==0
    const g=this.g, index=Number(e.currentTarget.dataset.index), touch=e.touches?.[0]
    if (touch && this.active && !this.sending && g?.phase==='exchange' && !g.submitted &&
        !this.watchMode && !this.replayRound && !this.data.medal && !this.data.sheet) {
      this.handSwipe={index,exchange:true,x:touch.clientX,y:touch.clientY,finger:touch.identifier,
        round:g.round,tile:g.players[0].hand[index],version:this.version}
      return
    }
    if (!touch || !this.active || this.sending || this.watchMode || this.replayRound ||
        this.winPrompt || this.data.autoWinning || this.data.sheet && this.data.sheet!=='waits' || this.data.motionStage || this.data.exchangeFaces ||
        g?.phase!=='turn' || g.actor!==0 || g.submitted || this.data.hand[index]?.dim) return
    this.manualDraw=g.eventNumber
    this.cancelAutoDiscard()
    this.handSwipe={index,x:touch.clientX,y:touch.clientY,finger:touch.identifier,round:g.round,
      event:g.eventNumber,tile:g.players[0].hand[index],version:this.version}
  },
  swipePosition(s,touch) {
    const dx=Math.abs(touch.clientX-s.x), up=s.y-touch.clientY
    s.drift=Math.max(s.drift || 0,dx,Math.abs(up))
    if (s.drift>10) s.moved=true
    return up>=36 && dx<=Math.min(45,up*.7)
  },
  moveSwipe(e) {
    const s=this.handSwipe, touch=e.touches?.[0]
    if (!s) return
    if (e.touches.length!==1 || touch.identifier!==s.finger) return this.cancelSwipe()
    const armed=this.swipePosition(s,touch)
    if (s.exchange) return
    if (!!this.data.swipeArmed!==armed) {
      const hand=this.g.players[0].hand
      this.setData({swipeArmed:armed,swipeIndex:s.index,
        ...this.botPreview(armed ? s.index : this.highlight),
        swipeWait:armed ? this.discardWaits?.[s.index] || null : null,
        swipePairHint:armed && this.data.sevenPairsMode ? sevenPairsDiscardHint(hand,hand[s.index]) : null})
    }
  },
  cancelSwipe() {
    if (this.handSwipe) this.swipeTap={index:this.handSwipe.index,until:Date.now()+400}
    this.clearSwipe()
  },
  endSwipe(e) {
    const s=this.handSwipe, touch=e.changedTouches?.[0]
    if (!s) return
    if (this.resumePending) return this.cancelSwipe()
    if (!touch || touch.identifier!==s.finger || e.touches?.length) return this.cancelSwipe()
    const armed=this.swipePosition(s,touch)
    this.clearSwipe()
    if (s.exchange) {
      this.swipeTap={index:s.index,until:Date.now()+400}
      const width=this.tableSize?.windowWidth || 844
      if (this.active && !this.leftRoom && this.g?.phase==='exchange' && this.g.round===s.round &&
          Number(e.currentTarget.dataset.index)===s.index && this.g.players[0].hand[s.index]===s.tile && this.version===s.version && s.drift<=Math.min(16,width*.023))
        return this.pick(e,true)
      return
    }
    if (!this.active || this.leftRoom || this.data.syncError || this.version!==s.version ||
        Number(e.currentTarget.dataset.index)!==s.index ||
        this.g?.phase!=='turn' || this.g.actor!==0 || this.g.round!==s.round || this.g.eventNumber!==s.event ||
        this.g.players[0].hand[s.index]!==s.tile || this.sending || this.winPrompt || this.data.medal ||
        this.data.autoWinning || this.data.motionStage || this.data.exchangeFaces || this.data.hand[s.index]?.dim ||
        (this.data.sheet && this.data.sheet!=='waits')) {
      this.swipeTap={index:s.index,until:Date.now()+400}
      return
    }
    // A small thumb roll may cancel the platform tap. Recover selection only,
    // never a discard. A fresh touchstart clears the duplicate-tap guard.
    if (!armed && !s.moved && this.highlight===s.index) return
    this.swipeTap={index:s.index,until:Date.now()+400}
    if (!armed) {
      const width=this.nextLanding?.stones?.[s.index]?.width || 40
      if (this.highlight!==s.index && s.drift<=Math.min(16,width*.4)) return this.selectDiscard(s.index)
      return
    }
    return this.pick({currentTarget:e.currentTarget,detail:{x:touch.clientX,y:touch.clientY}},true)
  },
  toggleUnseenCopies() {
    if (this.handSwipe?.moved) return
    this.cancelSwipe()
    if (!this.g || this.watchMode || this.replayRound || this.g.phase === 'ended' ||
        this.data.motionStage || this.data.exchangeFaces || (this.data.sheet && this.data.sheet !== 'waits')) return
    this.toggleRemainingSetting()
  },
  remainingCounts(show) {
    if (!show || !this.g || this.watchMode || this.replayRound || this.g.phase==='ended') return null
    return unseenCopies(this.g)
  },
  toggleExchangeOrder() {
    const showExchangeOrder=!this.data.showExchangeOrder
    this.setData({showExchangeOrder})
    try { wx.setStorageSync('mahjong-show-exchange-order',showExchangeOrder) } catch (_) {}
  },
  toggleRemainingSetting() {
    const showUnseenCopies=!this.data.showUnseenCopies
    this.setData({showUnseenCopies,remainingByTile:this.remainingCounts(showUnseenCopies)})
    try { wx.setStorageSync('mahjong-show-unseen-copies',showUnseenCopies) } catch (_) {}
  },
  pick(e,swiped=false) {
    this.closeSeatDetail()
    if (this.resumeTouch) { this.resumeTouch=false; return }
    if (this.resumePending || !this.g || this.data.medal) return
    if (!swiped && this.swipeTap?.index===Number(e.currentTarget.dataset.index) && Date.now()<this.swipeTap.until) return
    const i = Number(e.currentTarget.dataset.index),
      g = this.g,
      t = g.players[0].hand[i]
    // A tap started while inspecting another turn cannot confirm a freshly drawn hand.
    const offTurnTouch=this.offTurnTouch
    this.offTurnTouch=false
    if (offTurnTouch && g.phase==='turn' && g.actor===0) return
    const previewOpen = this.data.sheet === 'waits' && g.phase === 'turn' && g.actor === 0
    if (this.watchMode || this.replayRound || this.winPrompt || this.data.autoWinning || !t || (this.data.sheet && !previewOpen) || this.sending || g.submitted || this.data.motionStage || this.data.exchangeFaces) return
    if (g.phase === 'exchange') {
      if (this.picks.includes(i)) this.picks = this.picks.filter((n) => n !== i)
      else if (this.picks.length===3 || this.data.hand[i].dim) {
        const swapHint=this.picks.length===3?'已选满，点选中的牌撤回':this.picks.length?'选带金线的牌，或点重选':'这张凑不齐三张，换一张试试'
        return this.setData({swapHint})
      } else this.picks.push(i)
      return this.updateExchange()
    } else if (g.phase === 'turn' && g.actor === 0) {
      if (this.data.hand[i].dim) return this.explainDim()
      this.clearTileHint()
      this.manualDraw = g.eventNumber
      this.cancelAutoDiscard()
      if (!swiped && this.highlight !== i) return this.selectDiscard(i)
      const open=this.choosingRiichi==='open'
      const submit=() => {
        this.discardTouch = e.detail && Number.isFinite(e.detail.x) ? {x:e.detail.x,y:e.detail.y,round:g.round,number:g.eventNumber,tile:t} : null
        return this.send('mjturn',{kind:open?'openRiichi':this.choosingRiichi?'riichi':'discard',
          index:i,discardSource:'manual',...(open ? {confirmOpenRiichi:true} : {})})
      }
      if (open) return this.confirmOpenRiichi(i,submit)
      return this.confirmPassWin(submit, (this.choosingRiichi ? '立直打' : '打出') + tileLabel(t))
    } else if (g.phase === 'turn' || g.phase === 'response' || g.phase === 'rob') {
      return this.inspectTile(i)
    }
  },
  rollKokushi() {
    if (this.g?.kokushiRoll && this.g.actor === 0 && !this.g.kokushiRoll.dice) return this.send('mjkokushiroll',{})
  },
  chooseSuit(e) {
    const suit=e.currentTarget.dataset.suit
    if (this.g?.phase==='dingque' && !this.g.players[0].missing && !this.data.motionStage &&
        !this.sending && !this.watchMode && !this.replayRound && ['m','s','p'].includes(suit))
      return this.send('mjdingque',{suit})
  },
  showBloodWin(g,wins) {
    clearTimeout(this.bloodTimer)
    const self=ownsView(this)
    this.setData({bloodWin:wins.map(w=>resultPosition(g,w.seat,self)+(w.source===null?'自摸':'胡')+
      (Number.isSafeInteger(w.result?.totalIncome)?' · +'+w.result.totalIncome:' · 胡分未核实')).join('　')})
    this.bloodTimer=setTimeout(()=>this.setData({bloodWin:''}),1600)
  },
  removeExchangeTile(e) {
    const index=e.currentTarget.dataset.index
    if (this.g?.phase!=='exchange' || this.g.submitted || this.sending || this.replayRound || this.watchMode || !this.picks.includes(index)) return
    const slot=e.currentTarget.dataset.slot
    if (slot!=null && this.picks[slot]!==index) return
    this.picks=this.picks.filter(i=>i!==index)
    this.updateExchange()
  },
  confirmExchange(e) {
    if (this.data.medal || this.replayRound || this.watchMode || this.data.sheet) return
    const choice=e?.currentTarget?.dataset?.choice
    if (choice!=null && choice!==this.g.round+'/'+this.picks.join('/')) return
    if (this.sending || !this.data.canExchange || this.g.submitted || this.g.phase !== 'exchange') return
    this.measureTable()
    return this.send('mjexchange',{indices:this.picks.slice(),quickExchange:true,quickBotTurns:true})
  },
  actionStart(e) {
    this.endRiverPeek()
    this.pressedMove=e.currentTarget.dataset.command
  },
  cancelAction() { this.pressedMove=null },
  action(e) {
    const {command}=e.currentTarget.dataset, pressed=this.pressedMove
    this.pressedMove=null
    if (this.data.medal || this.data.autoPassing || this.data.autoWinning || this.data.sheet || this.data.proofOpen || this.data.choiceCard) return
    if (this.watchMode || this.replayRound || this.winPrompt || this.sending || this.data.motionStage || this.data.exchangeFaces || this.g.actor!==0) return
    const option = this.data.actions[Number(e.currentTarget.dataset.index)]
    if (!option || command && (command!==option.key || pressed && pressed!==command ||
        command!==moveKey(this.g,option,this.choosingRiichi))) return
    this.clearTileHint()
    if (this.g.meldsAfterWin?.length && (option.kind === 'pass' || this.g.meldsAfterWin.includes(option.kind))) {
      const meld = option.kind === 'pass' ? null : option.kind
      return this.confirmPassWin(() => this.send('mjrespond',{kind:option.kind,passWin:true}), meld ? '过胡并'+(meld==='pon'?'碰':'杠') : undefined)
    }
    if (option.kind==='pass') return this.confirmPassWin(() => this.send('mjrespond',{kind:'pass'}))
    this.highlight=-1
    if (option.kind==='riichi' || option.kind==='openRiichi') {
      this.cancelSwipe()
      this.manualDraw = this.g.eventNumber
      this.choosingRiichi=option.kind==='openRiichi' ? 'open' : !this.choosingRiichi
      return this.render()
    }
    const submit = () => this.send(this.g.phase==='turn' ? 'mjturn' : 'mjrespond',
      {kind:option.kind,...(option.kind==='win' ? {manualKokushiRoll:true} : {}),...(option.tile ? {tile:option.tile} : {})})
    if (option.kind==='concealedKan' || option.kind==='addedKan') return this.confirmPassWin(submit, '过胡并'+labels[option.kind])
    return submit()
  },
  openReplay() {
    if (this.replayRound || !this.data.canReplayRound || this.sending || this.returning || this.openingReplay) return
    this.openingReplay=true
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+this.id+'&replay='+this.g.round,
      fail:()=>{ if (this.active) wx.showToast({title:'回放未打开，请重试',icon:'none'}) },
      complete:()=>{this.openingReplay=false}})
  },
  fourthFrame(seat) {
    return this.frames.findIndex((frame,i)=>i>0 && this.frames[i-1].players[seat]?.melds.length===3 &&
      frame.players[seat]?.melds.length===4 && ['pon','openKan'].includes(frame.players[seat].melds[3].kind))
  },
  replayFourth(e) {
    const seat=Number(e.currentTarget.dataset.seat)
    if (this.watchMode || !this.g || this.g.phase!=='ended') return
    if (this.replayRound) {
      const i=this.fourthFrame(seat)
      if (i>=0) { this.pauseReplay(); this.showReplayFrame(i) }
      else wx.showToast({title:'这份牌谱缺少成副画面',icon:'none'})
    } else if (this.roundReplayAvailable) {
      wx.navigateTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(this.id)+'&replay='+this.g.round+'&fourth='+seat})
    }
  },
  showWallProof() {
    usage.feature('proof')
    if (this.watchMode) return
    let record=this.wallReceipt
    if (this.replayRound) {
      const last=this.frames?.[this.frames.length-1]
      if (!last) return
      try {
        record=receipts.lookup(this.id,this.replayRound,last.viewSeat)
        if (record?.opened && last.wallProof) {
          const count=require('../../fair/verify').verify(record,last)
          record={...record,status:'verified',count}
        }
      } catch(e) {
        record={...record,status:record?'failed':'incomplete',message:e.message}
      }
    }
    const proofItem=proofDetail(record,{number:this.data.number,round:this.replayRound || this.g?.round})
    this.setData({proofOpen:true,proofItem,proofGuide:false})
  },
  closeProof(){this.setData({proofOpen:false,proofItem:null})},
  toggleProofGuide(){this.setData({proofGuide:!this.data.proofGuide})},
  copyProof(){copyReceipt(this.data.proofItem)},
  async loadReplay() {
    if (this.reading) return
    this.closeReplayRack()
    this.reading = true
    this.setData({syncError:''})
    try {
      const {frames} = this.cupReplay ? await api.call(this.cupAction,this.cupReplay) : await api.call('mjreplay',this.replayCode ? {code:this.replayCode} : {id:this.id,round:this.replayRound})
      if (!Array.isArray(frames) || !frames.length) throw Error('暂时没有可回放的记录')
      if (!this.replayCode && !this.cupReplay && frames.some(f=>f?.round!==this.replayRound))
        throw Error('回放局号不符，请重试')
      this.replayRound=this.cupReplay?.round || frames[0].round
      this.frames = frames
      // Only vacant seats auto-exchange. A nickname alone cannot identify a bot.
      this.viewerBots=!this.replayCode && frames[0].phase==='exchange'
        ? frames[0].players.map(p=>p.progress==='auto') : null
      this.replayHands = null
      this.landmarks = replayLandmarks(frames,ownsView(this))
      const ticks=[], tags=[], replayLast=frames.length-1
      let at=-Infinity
      for (const {index,label:l} of this.landmarks) {
        if ((index-at)*100<6*replayLast) tags[tags.length-1]=''
        else {
          at=index
          ticks.push(Math.round(1000*index/replayLast)/10)
          tags.push(frames[index+1].phase==='ended'?'结':l==='换三张'?'换':l==='定缺完成'?'缺':
            l.endsWith('立直')?'立':l.endsWith('杠')?'杠':l.endsWith('碰')?'碰':'胡')
        }
      }
      this.setData({replayReady:true, replayNumber:this.replayRound, godMode:false, replayLast,replayTicks:ticks,replayTags:tags,replayHint:''})
      const frame=Number.isInteger(this.reviewSeat) ? this.fourthFrame(this.reviewSeat) : 0
      this.showReplayFrame(Math.max(0,frame))
      if (this.cupReplay && this.active) {
        // The private cup replay is viewed from the entrant's seat. Only report a finished hand.
        const last=frames[frames.length-1]
        const score=last?.players?.[0]?.score, start=last?.openingScores?.[0]
        if (last?.phase==='ended' && Number.isFinite(score) && Number.isFinite(start)) {
          try { this.getOpenerEventChannel?.()?.emit?.('cupRoundScore',{delta:score-start}) }
          catch { /* A closed list must not interrupt playback. */ }
        }
      }
      if (frame<0) wx.showToast({title:'这份牌谱缺少成副画面',icon:'none'})
    } catch (error) {
      const expired=error.status===404 && /回放码无效或已过期|回放不存在/.test(error.message)
      if (this.active) this.setData({syncError:error.message,replayExpired:expired})
    } finally { this.reading=false }
  },
  pickCupRound() {
    if (!this.cupReplay || !this.data.replayReady || this.returning) return
    this.pauseReplay()
    this.returning=true
    const fail=()=>{
      this.returning=false
      if (this.active) wx.showToast({title:'未能打开选局列表，请重试',icon:'none'})
    }
    // Keep the opener's event, last round and scores. A restored table may have no opener.
    const pages=getCurrentPages(), previous=pages[pages.length-2]
    if (previous?.route==='pages/cup/cup') return wx.navigateBack({fail})
    const {event,slot,round}=this.cupReplay
    const mode=this.cupAction==='mjkingreplay'?'king':'weekend'
    wx.redirectTo({url:'/pages/cup/cup?mode='+mode+'&event='+event+'&round='+round+(slot?'&slot='+slot:''),fail})
  },
  async pickReplayRound() {
    if (!this.replayRound || this.replayCode || this.cupReplay || this.reading) return
    this.pauseReplay()
    this.closeReplayRack()
    if (this.data.replayChoices) return this.closeReplayPicker()
    this.reading=true
    try {
      const {items}=await api.call('mjmatchrounds',{id:this.id})
      usage.feature('rounds')
      this.setData({replayChoices:items.map(r=>r.round)})
    } catch (e) {wx.showToast({title:e.message,icon:'none'})}
    finally {this.reading=false}
  },
  closeReplayPicker() {this.setData({replayChoices:null})},
  changeReplayRound(e) {
    const n=Number(e.currentTarget.dataset.round)
    if (this.replayCode || this.cupReplay || !this.data.replayChoices?.includes(n)) return
    this.closeReplayRack()
    this.closeReplayPicker()
    if (n!==this.replayRound) wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(this.id)+'&replay='+n})
  },
  toggleReplayHands() {
    if (!personalReplay(this) || !this.frames?.length) return
    if (!this.replayHands) {
      const final=this.frames[this.frames.length-1]
      if (final.phase!=='ended' || !final.wallProof?.moves)
        return wx.showToast({title:'这局缺少完整记录，无法还原手牌',icon:'none'})
      try {
        const draws=[]
        this.replayHands=require('../../fair/verify').replayHands(this.frames,this.id,this.replayRound,draws)
        this.replayDraws=draws
      } catch (_) {
        return wx.showToast({title:'牌谱校验未通过，保留本人视角',icon:'none'})
      }
    }
    if(!this.data.godMode)usage.feature('overview')
    this.endRiverPeek()
    this.setData({godMode:!this.data.godMode,replayRackSeat:0})
    // Keep the current step, timers and sound untouched when changing views.
    this.render(true)
  },
  showReplayFrame(index, upcoming) {
    if (!this.frames?.length) return
    this.endRiverPeek()
    clearTimeout(this.maRevealTimer)
    const i = Math.max(0,Math.min(this.frames.length-1,index))
    const g = this.frames[i], previous = this.frames[i-1], e = g.event
    this.cancelWinShow()
    if (this.g?.phase==='ended' && i!==this.data.replayIndex) this.stopVoice()
    const exchanged = previous && previous.phase==='exchange' && ['turn','dingque'].includes(g.phase)
    const declaration = e.text==='立直' || e.text==='明牌立直'
    let caption = g.names[e.seat] + e.text
    if (g.phase==='exchange') caption = g.submitted ? '已确认换牌' : '开局换三张'
    else if (g.phase==='dingque' && !exchanged) caption=g.players[0].missing?'定缺 · 缺'+suitName[g.players[0].missing]:'等待定缺'
    else if (exchanged) caption = '换入 ' + g.received.map(tileLabel).join('、')
    else if (g.phase==='ended') caption = g.variant==='sichuan'?'血战结算':winSummary(g,ownsView(this))?.headline || drawLabel(g)
    else if (previous && previous.wallCount>g.wallCount && previous.eventNumber===g.eventNumber) caption = g.names[g.turn]+'摸牌'
    else if (previous && previous.eventNumber===g.eventNumber && (g.phase==='response' || g.phase==='rob')) caption = '等待响应'
    else if (e.tile && e.voice===e.tile) caption = g.names[e.seat]+(declaration?e.text+'，':'')+'打出'+tileLabel(e.tile)
    // The last discard can share a frame with an exhausted wall.
    const own=g.ownDiscard && ownsView(this) && ownDiscardCaption(g)
    if (own) caption=own+(g.phase==='ended' ? ' · '+caption : '')
    const marks = this.landmarks || []
    this.g = g
    if (!this.data.playing || !i) this.kokushiCalls=null
    if (g.kokushiRoll || this.kokushiIntro) kokushiStage.announce(this)
    const step={canJumpBack: marks.some(mark => mark.index < i),
      canJumpForward: marks.some(mark => mark.index > i),
      discardFlight:[],sheet:g.phase==='ended' && g.variant==='sichuan'?'result':g.phase==='ended' && g.results.length ? 'winReveal' : '', replayIndex:i, replayCaption:upcoming ? '下一步 · '+upcoming : caption,exchangeFaces:exchanged ? tiles(g.received) : null}
    // Send the new step and its visible hands across the bridge together.
    if (this.data.godMode) this.render(false,step)
    else { this.setData(step); this.render() }
    if (this.data.playing && this.data.sound && previous && previous.eventNumber!==g.eventNumber && e.voice && e.voice!=='win') {
      if (declaration) this.play(riichiVoice(g, e.seat), e.seat)
      this.play(e.voice,e.seat)
    }
    if (this.data.playing && g.variant==='sichuan' && previous && g.results.length>previous.results.length)
      this.showBloodWin(g,g.results.slice(previous.results.length))
    if (this.data.playing && this.data.winReveal && previous?.phase!=='ended') {
      this.playWin(this.data.winReveal, g.results[0].seat)
    }
    this.scheduleMaReveal()
  },
  pauseReplay() {
    this.endRiverPeek()
    clearTimeout(this.playbackTimer)
    if (this.data.playing || this.data.replayHint) this.setData({playing:false,replayHint:''})
    if (this.kokushiIntro) kokushiStage.stopSound(this)
  },
  stepReplay(e) {
    this.pauseReplay()
    this.showReplayFrame(this.data.replayIndex + Number(e.currentTarget.dataset.delta))
  },
  jumpReplay(e) {
    const forward = Number(e.currentTarget.dataset.delta) > 0
    const index = this.data.replayIndex
    const marks = this.landmarks || []
    const target = forward ? marks.find(mark => mark.index > index)
      : marks.slice().reverse().find(mark => mark.index < index)
    if (!target) return
    this.pauseReplay()
    this.showReplayFrame(target.index,target.label)
  },
  previewReplay(e) {
    if (!this.data.replayMode || !this.landmarks || this.active===false) return
    if (this.data.playing) this.pauseReplay()
    let near=Math.max(1,this.data.replayLast*.03), hint=''
    for (const {index,label} of this.landmarks) {
      const d=Math.abs(index-e.detail.value)
      if (d<=near) {
        near=d
        hint='第'+(index+2)+'步 · '+label
      }
    }
    if (hint!==this.data.replayHint) this.setData({replayHint:hint})
  },
  seekReplay(e) {
    this.pauseReplay()
    const i=Number(e.detail.value)
    if (Number.isInteger(i)) this.showReplayFrame(i,this.landmarks?.find(m=>m.index===i)?.label)
  },
  togglePlayback() {
    if (this.data.playing) return this.pauseReplay()
    this.endRiverPeek()
    if (this.data.replayIndex === this.data.replayLast) this.showReplayFrame(0)
    this.setData({ playing: true, replayRackSeat:0 })
    const advance = () => {
      this.showReplayFrame(this.data.replayIndex + 1)
      if (this.data.replayIndex === this.data.replayLast) this.pauseReplay()
      else if (this.kokushiIntro) this.kokushiIntro.resumeReplay=()=>{this.playbackTimer=setTimeout(advance,1600)}
      else this.playbackTimer = setTimeout(advance, this.g.kokushiRoll?.dice ? 2800 : 1100)
    }
    this.playbackTimer = setTimeout(advance, 1100)
  },
  toggleWaits() {
    if (this.data.sheet === 'waits') return this.closeSheet()
    if (!this.data.readyHint || this.data.sheet || this.data.pendingDiscard) return
    if (this.data.selectedWait) return this.setData({waitCollapsed:!this.data.waitCollapsed})
    this.setData({sheet:'waits'})
  },
  toggleMenu() {
    this.closeSeatDetail()
    if (this.data.sheet) return this.closeSheet()
    this.endRiverPeek()
    if (this.replayRound) this.pauseReplay()
    usage.feature('menu')
    this.setData({sheet:'menu'})
  },
  openSettings() {
    usage.feature('settings')
    this.setData({sheet:'settings',settingsSending:!!this.sending,musicAnchor:'',musicPanel:'',weatherPreview:null})
  },
  tryWeather() {
    const weatherCount=weather.scenes(this.data.weatherMode).length
    this.setData({weatherCount,weatherFailedPhoto:'',weatherPreview:this.data.weatherPreview ? null : weather.samples[0]})
  },
  weatherPhotoError(e) {
    this.setData({weatherFailedPhoto:e.currentTarget.dataset.photo})
  },
  stepWeather(e) {
    const scenes=weather.scenes(this.data.weatherMode), current=this.data.weatherPreview
    if(!current)return
    this.setData({weatherPreview:scenes[(current.id+Number(e.currentTarget.dataset.step)+scenes.length)%scenes.length]})
  },
  setWeather(e) {
    const mode=Number(e.currentTarget.dataset.mode)
    if(!weather.modes[mode] || mode===this.data.weatherMode)return
    try {wx.setStorageSync(weather.setting,mode)}
    catch(_){wx.showToast({title:'氛围设置未保存，请重试',icon:'none'});return}
    this.setData({weatherMode:mode,weatherPreview:null})
    weather.display(this)
  },
  openHandGuide() {
    if (this.data.sheet!=='rules') return
    const variant=this.data.blood?'&variant=sichuan&cap='+this.data.cap+'&bloodVersion='+(this.data.bloodVersion||2):''
    wx.navigateTo({
      url:'/mahjong/pages/hands/hands?tab=1&from=table'+variant,
      success:()=>{ if (this.data.sheet==='rules') this.setData({sheet:''}) },
      fail:()=>wx.showToast({title:'图鉴未打开，请重试',icon:'none'}),
    })
  },
  openMeldRisk(e) {
    const seat = Number(e.currentTarget.dataset.seat)
    const player = this.data.players[seat]
    if (!player?.warning && !player?.honorPayer && !player?.fourthPayer) return
    if (this.replayRound) this.pauseReplay()
    this.setData({sheet:'meldRisk', riskSeat:seat})
  },
  showKongSource(e) {
    const seat=Number(e.currentTarget.dataset.source)
    const player=this.data.players[seat]
    if (player) wx.showToast({title:player.name+'（'+player.wind+'）放杠',icon:'none'})
  },
  closeReplayRack() {
    if (this.data.replayRackSeat) this.setData({replayRackSeat:0})
  },
  openWinBill(e) {
    const {sheet,winStage,watchMode,replayMode,sharedReplay,winReveal,bills}=this.data
    const seat=e?.currentTarget?.dataset?.seat
    if (!Number.isInteger(seat) || sheet!=='winReveal' || winStage || this.g?.phase!=='ended' || this.watchMode || this.replayRound ||
      watchMode || replayMode || sharedReplay || !bills?.[seat] ||
      !winReveal?.sides?.some(side=>side.some(card=>card.seat===seat))) return
    this.inspectWinner(e)
    this.showSheet(e)
  },
  showRevealedHand(e) {
    const seat=Number(e.currentTarget.dataset.seat), d=this.data, player=d.players[seat]
    if (!this.g || !player?.showReveal) return
    if (this.g.phase!=='ended') {
      if (!seat || this.active===false || this.reading || d.syncError || d.playing || d.sheet || d.replayChoices || d.kokushiRoll) return
      const hand=visibleReplayHands(this)?.[seat]
      if (!hand?.length || hand.length!==player.reveal.length || !player.reveal.every((c,i)=>c.tile===hand[i])) return
      this.endRiverPeek()
      return this.setData({seatDetail:null,replayRackSeat:d.replayRackSeat===seat?0:seat})
    }
    this.showSheet(e)
    this.inspectWinner(e)
  },
  showSheet(e) {
    this.closeSeatDetail()
    this.endRiverPeek()
    this.cancelWinShow()
    if (this.replayRound) this.pauseReplay()
    const sheet=e.currentTarget.dataset.sheet
    const recordLookup=sheet==='record' ? recordMatches(this.data.players,this.data.selectedRiverTile) : null
    this.setData({sheet,recordLookup},()=>rankCeremony.present(this))
  },
  lookupRecordTile(e) {
    const {players,sheet,recordLookup}=this.data
    if (sheet!=='record' || this.watchMode && !this.data.watchVisible) return
    const {tile,seat,key}=e.currentTarget.dataset
    if (key!=null && players?.[seat]?.river?.[key]?.tile!==tile) return
    const hit=recordMatches(players,tile)
    if (hit) this.setData({recordLookup:recordLookup?.tile===tile?null:hit})
  },
  scheduleMaReveal() {
    clearTimeout(this.maRevealTimer)
    if (!this.active || this.winShow || this.data.winStage) return
    if (this.data.sheet === 'maReveal') {
      this.maRevealTimer = setTimeout(() => this.openMaResult(), 1800)
    } else if (this.data.sheet === 'winReveal') {
      this.maRevealTimer = setTimeout(() => {
        if (this.data.sheet !== 'winReveal') return
        this.advanceIndicatorReveal(0)
      }, this.data.multiWin ? 4000 : 3500)
    } else if (this.data.sheet === 'indicatorReveal') {
      this.maRevealTimer = setTimeout(() => {
        if (this.data.sheet === 'indicatorReveal') this.advanceIndicatorReveal(this.data.indicatorStep + 1)
      }, this.data.indicatorStep+1 < this.data.indicatorTotal ? 420 : 2000)
    }
  },
  advanceIndicatorReveal(index) {
    const cards = this.data.extraIndicators
    if (index < cards.length) {
      // Stable keys keep previous faces visible as the next indicator flips.
      this.setData({sheet:'indicatorReveal', indicatorStep:index, indicatorTotal:cards.length,
        revealingIndicator:cards.slice(0,index+1)})
      this.scheduleMaReveal()
    } else if (this.data.dealerMa?.count) {
      this.viewWinResult()
    } else {
      this.setData({sheet:this.data.peak?.summary ? 'result' : ''},()=>rankCeremony.present(this))
    }
  },
  viewWinResult() {
    if (this.g?.phase !== 'ended' || !this.g.dealerMa?.cards.length) return
    this.setData({sheet:'maReveal'})
    this.scheduleMaReveal()
  },
  openMaResult() {
    clearTimeout(this.maRevealTimer)
    if (this.data.sheet === 'maReveal') this.setData({sheet:this.data.peak?.summary ? 'result' : ''},()=>rankCeremony.present(this))
  },
  inspectWinner(e) {
    const seat = Number(e.currentTarget.dataset.seat)
    if (!this.data.bills?.[seat]) return
    const player=this.data.players[seat]
    this.setData({billSeat:seat,winnerAnchor:player.winner?'winner-'+seat:seat && player.showReveal?'hand-'+seat:''})
  },
  cancelFinalShare() {
    if (!this.finalShare) return
    this.finalShare=null
    this.setData({sharingFinal:false})
  },
  async shareFinal() {
    const {sheet,phase,matchFinished,watchMode,replayMode,players}=this.data
    if (this.data.peak?.duel || this.finalShare || this.sending || this.returning || sheet!=='result' || phase!=='ended' || !matchFinished || watchMode || replayMode || players.length!==4) return
    const request={}
    const current=()=>this.finalShare===request && this.data.sheet==='result' && this.data.matchFinished && !this.leftRoom
    this.finalShare=request
    this.setData({sharingFinal:true})
    const finish=()=>{if (this.finalShare===request) this.cancelFinalShare()}
    try {
      let bots=this.scoreBots
      if (!bots) {
        const {items}=await api.call('mjmatches',{})
        const match=items.find(m=>m.id===this.id && m.round===this.data.round)
        if (match?.participants?.every((p,i)=>p.score===Number(players[i]?.score) && p.name===players[i]?.name))
          bots=settlement.roles(match.participants)
      }
      if (!current()) return finish()
      if (!bots) throw Error()
      const seats=players.map(({name,score},i)=>({name,score:Number(score),bot:bots[i]}))
      settlement.open(wx,settlement.tableDetail(this.data),seats,finish)
    } catch (_) {
      if (current()) wx.showToast({title:'未能核对座位，请重试',icon:'none'})
      finish()
    }
  },
  closeSheet() {
    if(this.data.musicPanel)this.backMusic()
    this.stopEmoteObserver()
    this.cancelFinalShare()
    this.cancelWinShow()
    this.setData({ sheet: '', winnerAnchor: '', recordLookup:null },()=>rankCeremony.present(this))
    if (this.data.autoDiscardOn || this.data.foldDiscardOn) this.render()
    this.schedule()
  },

  dismissRankCeremony() { rankCeremony.dismiss(this) },
  async enterPeakTable() {
    const id=this.peakDestination
    this.peakDestination=null
    try { await wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(id)}) }
    catch (_) {
      if (this.data.peak?.rulesVersion===3) {
        if (this.active) wx.showToast({title:'新桌已开，请从榜单续打',icon:'none'})
        return this.completeExit()
      }
      if (this.active) wx.showToast({title:'新桌已开，请重试进入',icon:'none'})
    }
  },
  async nextPeak() {
    const peak=this.data.peak
    const v3=peak?.rulesVersion===3
    if (!this.active || !peak?.result || peak.duel || peak.today>=(v3?peak.limit:64) || !this.g?.matchFinished || this.data.openingPeak) return
    if (v3 && (this.leftRoom || this.returning)) return
    // Starting the next hand retires the old room, including outstanding state polls.
    this.stopReading()
    this.setData({openingPeak:true})
    try {
      const {room}=await api.call('mjpeakstart',{season:peak.season,day:peak.day,played:peak.number,roundLimit:4,...(v3?{rulesVersion:3}:{})})
      if (v3 && !room?.id) throw Error('未确认开局')
      this.leftRoom=true
      this.peakDestination=room.id
      if (this.active) await this.enterPeakTable()
    } catch (error) {
      if (v3 && (uncertain(error) || !error.status)) {
        // The old room may already be retired. Check the player's current
        // regular match without sending another start or touching a duel.
        const board=await api.call('mjpeak',{rulesVersion:3}).catch(()=>null)
        let title='未确认开局，请在榜单核对'
        if (board?.season===peak.season && board.day===peak.day) {
          if (board.active===true) title='常规赛已开，请从榜单续打'
          if (board.active===false) title='未查到进行中的常规赛，请看榜单'
        }
        if (this.active) wx.showToast({title,icon:'none'})
        return this.completeExit()
      }
      if (!this.active) return
      if (error.status===409 && /刷新榜单/.test(error.message)) {
        wx.showToast({title:'赛季或进度有变化，已返回榜单',icon:'none'})
        return this.completeExit()
      }
      wx.showToast({title:error.message || '未能进入下一局，请重试',icon:'none'})
    } finally {
      this.setData({openingPeak:false})
      if (!this.leftRoom) this.schedule()
    }
  },
  finishMatch() {
    if (this.data.openingPeak) return
    if (this.checkingExit && !this.leftRoom) return this.retryTable()
    if (this.leftRoom || this.data.weekend || this.data.peak) return this.returnToScore()
    if (this.g?.matchFinished) return this.send('mjleave',{})
  },
  next() {
    if (!this.replayRound && !this.data.selfNextReady && this.g?.phase==='ended' && !this.g.matchFinished) return this.send('mjnext',{})
  },
})
