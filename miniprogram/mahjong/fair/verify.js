// Re-run the actual rules from the sealed wall. Positions for draws, kongs,
// indicators and ma are consumed by the engine, never chosen by the transcript.
const standard = require('../engine/table')
const {bloodCaps,legacyBloodCaps}=require('../match')
const {hash,format,commitment,derive} = require('./protocol')

function fingerprint(h) {
  return hash([format,h.id,h.round,h.ticket,h.commit,h.shares,h.dealer,h.minimum,h.ma,h.scores,h.wallHash,...(h.variant?[h.variant,h.cap]:[]),...(h.bloodVersion?[h.bloodVersion]:[])])
}
function face(p,ended,score) {
  return [p.handCount??p.hand.length,score,!!p.riichi,p.river,
    p.melds.map(m=>[m.kind,m.tile??null]),ended ? p.revealedHand||p.hand : null,
    ...(p.openHand ? [p.openHand] : [])]
}
function stateDigest(g,seat,fromEngine) {
  const scores=standard.legacyScores(g)
  const abs=i=>fromEngine || i==null ? i : (i+seat)%4
  const players=fromEngine ? [0,1,2,3].map(i=>g.players[(seat+i)%4]) : g.players
  const drawn=fromEngine ? (g.phase==='turn' && g.turn===seat ? g.drawn : null) : g.drawn
  const bills=rows=>rows.map(r=>[r.label||r.kind,abs(r.to),r.payers.map(abs),r.amount])
  const blood=g.variant==='sichuan' ? [g.variant,g.cap,
    players.map((p,i)=>[g.phase==='dingque' && i!==0?null:p.missing,p.won]),
    g.results.map(w=>[w.payers.map(abs),w.result.totalFan,w.result.pointsPerPayer,w.result.totalIncome]),
    bills(g.adjustments),bills(g.kongPayments)] : []
  return hash([format,'view',seat,g.round,g.phase,abs(g.turn),abs(g.dealer),
    fromEngine?g.wall.length:g.wallCount,players[0].hand,drawn,g.dice,g.indicators,
    fromEngine?g.receivedBySeat?.[seat]||[]:g.received||[],
    players.map((p,i)=>face(p,g.phase==='ended',scores[fromEngine?(seat+i)%4:i])),
    [abs(g.event.seat),g.event.text,g.event.tile??null],
    g.results.map(w=>[abs(w.seat),abs(w.source),w.tile,w.extra]),
    g.dealerMa?.cards.map(c=>[c.tile,abs(c.seat)])||[],...blood])
}
const hex=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
function replayMove(g,m,rules) {
  if (!Array.isArray(m)) throw Error('无效操作记录')
  switch(m[0]){
    case 'chooseSuit': return rules.chooseSuit(g,m[1],m[2])
    case 'exchangeAll': return rules.exchangeAll(g,m[1])
    case 'takeTurn': return rules.takeTurn(g,m[1])
    case 'respond': return rules.respond(g,m[1],m[2],m[3])
    case 'rollKokushi': return rules.rollKokushi(g)
    case 'advanceKokushi': return rules.advanceKokushi(g)
    case 'endDraw': return rules.endDraw(g,m[1])
    // A pending response with no remaining actor is settled by the engine.
    case 'autoStep':
      if (g.phase==='response' && rules.actor(g)===null || g.phase==='rob' && rules.actor(g)===null) return rules.autoStep(g,null)
  }
  throw Error('未知操作记录')
}
function verify(record,final) {
  if (!record || !record.opened || !record.observed[0]) throw Error('本机缺少开局凭证')
  const proof=final.wallProof,h=proof?.header
  if (record.conflict || !h || fingerprint(h)!==record.lock || h.format!==format) throw Error('开局凭证不一致')
  if (record.high>proof.index) throw Error('终局记录不完整')
  replayDeal(final,record.seat,(g,i)=>{
    const digest=record.observed[i]
    if (digest && digest!==stateDigest(g,record.seat,true)) throw Error('第 '+i+' 步与本机收到的牌面不符')
  })
  return Object.keys(record.observed).length
}

// Replay reconstruction is independent of this device's saved verification receipt.
function replayDeal(final,seat,visit) {
  const proof=final.wallProof,h=proof.header
  if (!hex(proof.secret) || commitment(h.ticket,proof.secret)!==h.commit) throw Error('洗牌随机数封条不一致')
  if (!Array.isArray(h.shares) || h.shares.length!==4 || !h.shares.every(s=>s===null || hex(s))) throw Error('随机数清单异常')
  // Earlier tables keep their sealed 3/4/5-fan limit across client updates.
  const validCap=legacyBloodCaps.includes(h.cap) || h.bloodVersion===2 && bloodCaps.includes(h.cap)
  if(h.variant!==final.variant || h.cap!==final.cap || h.variant && (h.variant!=='sichuan'||!validCap)) throw Error('玩法与开局凭证不符')
  if ((h.bloodVersion??1)!==(final.bloodVersion??1) || h.bloodVersion!==undefined && (h.variant!=='sichuan'||h.bloodVersion!==2))
    throw Error('计番版本与开局凭证不符')
  const rules=h.variant==='sichuan'?require('../sichuan').get():standard
  const key=derive(h.ticket,proof.secret,h.shares)
  if (require('./wall-tree').build(key,undefined,h.variant).nodes[1]!==h.wallHash) throw Error('牌墙与开局承诺不一致')
  if (final.phase!=='ended' || !Array.isArray(proof.moves) || proof.moves.length!==proof.index ||
      proof.index>1024) throw Error('终局记录不完整')
  const options=h.round===1?{key}:{key,dealer:h.dealer}
  if(h.variant==='sichuan')options.bloodVersion=h.bloodVersion||1
  const g=rules.newRound(null,h.cap??h.minimum,options)
  if (g.dealer!==h.dealer) throw Error('庄位与开局骰点不符')
  Object.assign(g,{round:h.round,dealerMaCount:h.ma,openingScores:h.scores.slice()})
  g.players.forEach((p,i)=>{p.score=h.scores[i]})
  for (let i=0;i<=proof.index;i++) {
    visit(g,i)
    if (i<proof.index) {
      if (g.phase==='ended') throw Error('结算后仍有操作')
      replayMove(g,proof.moves[i],rules)
    }
  }
  if (g.phase!=='ended' || stateDigest(g,seat,true)!==stateDigest(final,seat,false))
    throw Error('重算终局与牌面不符')
}

// A frame is not a move: multiple players can confirm the exchange at the
// same proof index. Keep a separate hand snapshot in the viewer's seat order.
function replayHands(frames,id,round,drawSeats) {
  const final=frames[frames.length-1],h=final?.wallProof?.header,seat=final?.viewSeat
  if (!h || h.format!==format || h.id!==id || h.round!==round || final.phase!=='ended' ||
      !Number.isInteger(seat) || seat<0 || seat>3 || frames[0].wallProof?.index!==0)
    throw Error('回放缺少完整牌局记录')
  const lock=fingerprint(h),hands=[]
  replayDeal(final,seat,(g,i)=>{
    let snapshot
    while (hands.length<frames.length && frames[hands.length].wallProof?.index===i) {
      const frame=frames[hands.length]
      if (frame.viewSeat!==seat || frame.round!==round || fingerprint(frame.wallProof.header)!==lock ||
          stateDigest(g,seat,true)!==stateDigest(frame,seat,false)) throw Error('回放牌面与操作记录不符')
      if (!snapshot) snapshot=[0,1,2,3].map(n=>g.players[(seat+n)%4].hand.slice())
      // Keep the real draw separate from calls that also leave 14 tiles.
      if (drawSeats) {
        const hand=g.players[g.turn]?.hand
        drawSeats.push(g.phase==='turn' && g.drawn && hand?.[hand.length-1]===g.drawn ? (g.turn-seat+4)%4 : -1)
      }
      hands.push(snapshot)
    }
  })
  if (hands.length!==frames.length) throw Error('回放与操作记录未对齐')
  return hands
}
module.exports={fingerprint,stateDigest,verify,replayHands,replayDeal}
