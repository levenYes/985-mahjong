import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {deal,paired,play,summarize} from './experiment.mjs'

// Both v4 overrides differ from classic. If v4 never departs from classic,
// v3 follows the same path. Restart both revisions for every other seat to
// catch differences that occur after an earlier shared departure.
export function fourthDeal(index) {
  const baseline=paired(index,'fourth','terminator-v4')
  const initial=deal(index,'fourth')
  const seats=baseline.map(({classic,selected,change},seat)=>{
    if(!change) return {classic,v3:classic,v4:classic}
    const third=play(initial,'terminator-v3',seat)
    const fourth=play(initial,'terminator-v4',seat)
    const v3=third.outcomes[seat],v4=fourth.outcomes[seat],revision=fourth.revision
    assert.deepEqual(v4,selected)
    assert.deepEqual(fourth.change,change)
    if(!revision) assert.deepEqual(v4,v3)
    return {classic,v3,v4,first:change.step,revision}
  })
  return {index,dealer:initial.dealer,seats}
}

export function fourthReport(deals) {
  const seen=new Set(),changes=[],previous=[],classic=[]
  for(const {index,dealer,seats} of deals){
    assert.ok(Number.isSafeInteger(index) && index>=0 && !seen.has(index))
    seen.add(index)
    assert.equal(seats.length,4)
    assert.equal(seats.reduce((s,r)=>s+r.classic.net,0),0)
    const against3=[],against0=[]
    seats.forEach(({classic:base,v3,v4,first,revision},seat)=>{
      if(!first) assert.deepEqual(v4,base)
      if(!revision) assert.deepEqual(v4,v3)
      else {
        assert.ok(revision.step>=first && ['limit-push','avoid-rob'].includes(revision.reason))
        assert.notDeepEqual(revision.previous,revision.selected)
        changes.push({index,seat,dealer,...revision,classic:base.net,v3:v3.net,v4:v4.net,
          delta:v4.net-v3.net,withoutMa:v4.withoutMa-v3.withoutMa,
          wins:v4.win-v3.win,dealIns:v4.dealIn-v3.dealIn})
      }
      against3.push({classic:v3,selected:v4,change:revision})
      against0.push({classic:base,selected:v4,change:first})
    })
    previous.push(against3)
    classic.push(against0)
  }
  return {split:'fourth',vsThird:{reference:'terminator-v3',...summarize(previous)},
    vsClassic:{reference:'classic',...summarize(classic)},changes}
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [first='0',size='64',...extra]=process.argv.slice(2)
  assert.ok(!extra.length && /^\d+$/.test(first) && /^[1-9]\d*$/.test(size) &&
    Number.isSafeInteger(Number(first)+Number(size)) && Number(size)<=100000,'需要起始编号和牌副数')
  console.log(JSON.stringify(fourthReport(Array.from({length:Number(size)},(_,i)=>fourthDeal(Number(first)+i))),null,2))
}
