import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {deal,paired,play,summarize} from './experiment.mjs'

// v3 can only reject a proposed v2 departure from classic. Until v2
// diverges, all three paths coincide. For every seat that ever diverges,
// restart v3 from the initial deal so later vetoes also count.
export function trialDeal(index,split='trial') {
  const original=paired(index,split,'terminator-v2')
  const initial=deal(index,split)
  const seats=original.map(({classic,selected:v2,change},seat)=>{
    if(!change) return {classic,v2,v3:v2}
    const {outcomes,protection,change:third}=play(initial,'terminator-v3',seat)
    const v3=outcomes[seat]
    if(!protection) assert.deepEqual(v3,v2)
    return {classic,v2,v3,second:change.step,third:third?.step,
      ...(protection?{guard:{step:protection.step,kept:protection.selected.tile,
        rejected:protection.review.rejected,draws:protection.review.draws[0]}}:{})}
  })
  return {index,split,dealer:initial.dealer,seats}
}

function score(o) { return {...o,ma:o.net-o.withoutMa} }

export function trialReport(deals) {
  assert.ok(deals.length>0)
  const changes=[],ids=new Set()
  const second=[],classic=[]
  for(const {index,split,dealer,seats} of deals) {
    assert.ok(Number.isSafeInteger(index) && index>=0 && !ids.has(index) && split===deals[0].split)
    ids.add(index)
    assert.equal(seats.length,4)
    assert.equal(seats.reduce((s,r)=>s+r.classic.net,0),0)
    const vs2=[],vs0=[]
    seats.forEach(({classic:base,v2,v3,guard,second:step,third},seat)=>{
      if(!guard) assert.deepEqual(v2,v3)
      if(!step) assert.deepEqual(base,v2)
      if(!third) assert.deepEqual(base,v3)
      if(guard) {
        assert.ok(guard.step>=step && guard.draws>0 && guard.kept!==guard.rejected)
        changes.push({index,seat,dealer,...guard,classic:base.net,v2:v2.net,v3:v3.net,
          delta:v3.net-v2.net,withoutMa:v3.withoutMa-v2.withoutMa,
          wins:v3.win-v2.win,dealIns:v3.dealIn-v2.dealIn})
      }
      vs2.push({classic:score(v2),selected:score(v3),change:guard})
      vs0.push({classic:score(base),selected:score(v3),change:third})
    })
    second.push(vs2)
    classic.push(vs0)
  }
  return {split:deals[0].split,vsSecond:{reference:'terminator-v2',...summarize(second)},
    vsClassic:{reference:'classic',...summarize(classic)},changes}
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [first='0',size='64',...extra]=process.argv.slice(2)
  assert.ok(!extra.length && /^\d+$/.test(first) && /^[1-9]\d*$/.test(size) &&
    Number.isSafeInteger(Number(first)+Number(size)) && Number(size)<=100000,'需要起始编号和牌副数')
  const rows=Array.from({length:Number(size)},(_,i)=>trialDeal(Number(first)+i))
  console.log(JSON.stringify(trialReport(rows),null,2))
}
