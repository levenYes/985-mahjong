const {settlement}=require('../../peak-display')
const {names,borders}=require('../../peak-rank')

// The room decides the tier, including placement and demotion protection.
// Use the unrounded rating for the bar, never to assign a different tier.
module.exports=function peakCard(raw,game){
  const peak=settlement(raw)
  if(!peak?.summary || !peak.result || (game && (!game.matchFinished || game.round!==4))) return peak
  const {result:r,summary:s,display:d}=peak
  const i=names.indexOf(r.tier), floor=borders[i], next=borders[i+1]
  const card=peak.card={top:i===names.length-1}
  if(i>=0) card.badge=Math.min(i,5)
  if(i>=0 && next && Number.isInteger(r.stars) && r.stars>0 && r.stars<=4) card.stars=r.stars
  if(!Number.isFinite(r.rating)) d.rating='—'
  else if(i>=0 && next && r.nextTier===names[i+1] && Number.isFinite(raw.result.remaining) && raw.result.remaining>=0){
    // As in the award, both sides of the tier threshold share one scale.
    card.guard=i>0 && Number.isFinite(r.demotion) && r.demotion<floor
    card.floor=card.guard?r.demotion:floor
    card.base=floor
    card.next=next
    if(card.guard) card.mark=(floor-card.floor)*100/(next-card.floor)
    card.percent=Math.max(0,Math.min(100,(r.rating-card.floor)*100/(next-card.floor)))
  }
  if(!Number.isFinite(s.previous)) d.previous=null
  if(!Number.isFinite(s.delta)) d.label='—'
  if(!Number.isFinite(r.delta)) d.handLabel='—'
  return peak
}
