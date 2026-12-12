// Compare both revisions on the same seed. Each revision independently runs
// the classic prefix, so a changed seed or reference policy cannot pass silently.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {deal,paired,summarize} from './experiment.mjs'

export function compareRevisions(index,split) {
  const v2=paired(index,split,'terminator-v2')
  const v1=paired(index,split,'terminator')
  return {index,split,dealer:deal(index,split).dealer,v1,v2}
}

function withMa(outcome) {
  return {...outcome,ma:outcome.net-outcome.withoutMa}
}

function breakdown(rows) {
  const diff=rows.map(r=>r.selected.net-r.classic.net)
  const sum=diff.reduce((s,n)=>s+n,0)
  return {pairs:diff.length,better:diff.filter(n=>n>0).length,worse:diff.filter(n=>n<0).length,
    equal:diff.filter(n=>n===0).length,sum,mean:diff.length?sum/diff.length:null}
}

export function report(deals) {
  assert.ok(deals.length>0,'需要完整的对照组')
  const keys=new Set()
  const vsClassic=[],vsFirst=[],byRole={dealer:[],other:[]},byReason={initiative:[],defend:[]}
  for(const {index,split,dealer,v1,v2} of deals) {
    assert.ok(split===deals[0].split && Number.isSafeInteger(index) && index>=0 && !keys.has(index))
    keys.add(index)
    assert.ok(v1.length===4 && v2.length===4 && [0,1,2,3].includes(dealer))
    const base=[],first=[]
    for(let seat=0;seat<4;seat++) {
      const a=v1[seat],b=v2[seat]
      assert.deepEqual(a.classic,b.classic)
      for(const r of [a,b]) {
        if(r.change) assert.equal(r.change.seat,seat)
        else assert.deepEqual(r.selected,r.classic)
      }
      const row={classic:withMa(b.classic),selected:withMa(b.selected),change:b.change}
      byRole[seat===dealer?'dealer':'other'].push(row)
      if(b.change) byReason[b.change.review.reason].push(row)
      base.push(row)
      // The first revision can only declare riichi. If both made the same
      // first change, this seat is now locked and neither can override again.
      const same=a.change?.step===b.change?.step &&
        a.change?.selected.kind===b.change?.selected.kind && a.change?.selected.tile===b.change?.selected.tile
      if(same) assert.deepEqual(a.selected,b.selected)
      first.push({classic:withMa(a.selected),selected:row.selected,change:!same})
    }
    vsClassic.push(base)
    vsFirst.push(first)
  }
  const groups=d=>Object.fromEntries(Object.entries(d).map(([k,rs])=>[k,breakdown(rs)]))
  return {split:deals[0].split,selected:'terminator-v2',
    vsClassic:{reference:'classic',...summarize(vsClassic)},
    vsFirst:{reference:'terminator',...summarize(vsFirst)},
    byRole:groups(byRole),byReason:groups(byReason)}
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [split='dev',count='64',...extra]=process.argv.slice(2)
  assert.ok(!extra.length && /^[1-9]\d*$/.test(count) && Number(count)<=100000,'需要 1 到 100000 的整数牌副数')
  const deals=Array.from({length:Number(count)},(_,i)=>compareRevisions(i,split))
  console.log(JSON.stringify(report(deals),null,2))
}
