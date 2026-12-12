// node tools/terminator/audit-confirm.mjs <directory containing confirm-paired-0..15.json>
// Deliberately independent of the experiment, policy, summary and game modules.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const digest = fields => createHash('sha256').update(JSON.stringify(fields)).digest()
export function expectedDealer(index) {
  const key = digest(['985-terminator-v2','confirm',index]).toString('hex')
  let block, pos = 32, counter = 0
  function die() {
    for (;;) {
      if (pos === 32) {
        block = digest(['985-wall-v1','dealer',key,counter++])
        pos = 0
      }
      const n = block.readUInt32BE(pos)
      pos += 4
      if (n < 4294967292) return n % 6 + 1
    }
  }
  let seats = [0,1,2,3]
  while (seats.length > 1) {
    const scores = seats.map(() => die() + die())
    seats = seats.filter((_,i) => scores[i] === Math.max(...scores))
  }
  return seats[0]
}

const recorded = ['net','withoutMa','win','dealIn','riichi']
const metrics = [...recorded,'ma']
const value = (r,k) => k==='ma' ? r.net-r.withoutMa : r[k]
function validateRow(row, seat, version) {
  for (const r of [row.classic, row.selected]) {
    for (const k of recorded) assert.ok(Number.isSafeInteger(r[k]))
    for (const k of ['win','dealIn','riichi']) assert.ok(r[k] === 0 || r[k] === 1)
  }
  if (!row.change) return assert.deepEqual(row.classic, row.selected)
  const {step, seat:s, classic:a, selected:b, hand, review} = row.change
  assert.equal(s,seat)
  assert.ok(Number.isInteger(step) && step > 0 && step <= 600)
  assert.equal(a.kind,'discard')
  assert.ok(hand.includes(a.tile) && hand.includes(b.tile))
  if (version === 2 && review.reason === 'defend') {
    assert.equal(b.kind,'discard')
    assert.notEqual(a.tile,b.tile)
    assert.ok(review.before.raw > review.after.raw && review.before.weighted > review.after.weighted)
    assert.ok(review.original.generic > 0 && review.next.generic <= review.original.generic)
    assert.ok(review.next.route <= review.original.route)
  } else {
    if (version === 2) assert.equal(review.reason,'initiative')
    assert.equal(b.kind,'riichi')
    assert.equal(a.tile,b.tile)
    assert.equal(row.selected.riichi,1)
  }
}

// Accumulate integer totals by deal before computing variance from two moments.
// Denominator is always the whole stratum, including unchanged seats.
function compare(deals, left, right, group = 'all') {
  const size = group === 'all' ? 4 : group === 'dealer' ? 1 : 3
  const n = deals.length
  const sums = metrics.map(() => ({sum:0, squares:0}))
  const out = {pairs:size*n, greater:0, lower:0, tied:0, changed:0, changedDeals:0}
  for (const d of deals) {
    const totals = metrics.map(() => 0)
    const previous = out.changed
    for (let i=0; i<4; i++) {
      if (group !== 'all' && (i === d.dealer) !== (group === 'dealer')) continue
      const x = left(d,i), y = right(d,i)
      const a = x.selected, b = y.selected
      const u = x.change, v = y.change
      if (u?.step !== v?.step || u?.selected.kind !== v?.selected.kind || u?.selected.tile !== v?.selected.tile) out.changed++
      out[a.net > b.net ? 'greater' : a.net < b.net ? 'lower' : 'tied']++
      for (const [j,k] of metrics.entries()) totals[j] += value(a,k)-value(b,k)
    }
    if (previous !== out.changed) out.changedDeals++
    totals.forEach((x,j) => {
      sums[j].sum += x
      sums[j].squares += x*x
    })
  }
  metrics.forEach((k,j) => {
    const {sum,squares} = sums[j]
    const mean = sum / out.pairs
    const half = 1.96 * Math.sqrt((n*squares - sum*sum)/(n-1)) / out.pairs
    out[k] = {sum,mean,ci95:[mean-half,mean+half]}
  })
  return out
}

export function audit(deals) {
  assert.ok(deals.length >= 2)
  const firstChanges = {defend:[], initiative:[]}
  for (const [index,d] of deals.entries()) {
    assert.equal(d.index,index)
    assert.equal(d.split,'confirm')
    assert.equal(d.dealer,expectedDealer(index))
    assert.equal(d.v1.length,4)
    assert.equal(d.v2.length,4)
    for (const k of ['net','withoutMa']) assert.equal(d.v1.reduce((s,r) => s+r.classic[k],0),0)
    d.v2.forEach((r,seat) => {
      const first = d.v1[seat]
      assert.deepEqual(first.classic,r.classic)
      validateRow(first,seat,1)
      validateRow(r,seat,2)
      if (r.change) firstChanges[r.change.review.reason].push({index,seat,step:r.change.step,
        net:r.selected.net-r.classic.net, raw:r.selected.withoutMa-r.classic.withoutMa,
        win:r.selected.win-r.classic.win, dealIn:r.selected.dealIn-r.classic.dealIn})
    })
  }
  const classic = (d,i) => ({selected:d.v1[i].classic})
  const v1 = (d,i) => d.v1[i]
  const v2 = (d,i) => d.v2[i]
  // Post-hoc contributions on the original denominator. Neither a causal
  // estimate of disabling a rule nor a conditional mean among changed seats.
  const defense = oneAway => (d,i) => {
    const r = v2(d,i), review = r.change?.review
    return review?.reason === 'defend' && (review.original.generic===1)===oneAway ? r : classic(d,i)
  }
  const report = {deals:deals.length, v2Classic:compare(deals,v2,classic), v2V1:compare(deals,v2,v1),
    v1Classic:compare(deals,v1,classic), dealer:compare(deals,v2,classic,'dealer'),
    nonDealer:compare(deals,v2,classic,'nonDealer'),
    oneAway:compare(deals,defense(true),classic), further:compare(deals,defense(false),classic)}
  for (const [reason,rows] of Object.entries(firstChanges)) {
    rows.sort((a,b) => a.net-b.net)
    const sum = k => rows.reduce((s,r) => s+r[k],0)
    report[reason] = {pairs:rows.length, net:sum('net'), withoutMa:sum('raw'),
      win:sum('win'), dealIn:sum('dealIn'), worst:rows.slice(0,3), best:rows.slice(-3)}
  }
  assert.equal(report.defend.net+report.initiative.net,report.v2Classic.net.sum)
  assert.equal(report.oneAway.net.sum + report.further.net.sum,report.defend.net)
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deals = []
  for (let i=0; i<16; i++) {
    const part = JSON.parse(readFileSync(join(process.argv[2], 'confirm-paired-'+i+'.json'),'utf8'))
    assert.ok(Array.isArray(part) && part.length === 1024)
    deals.push(...part)
  }
  console.log(JSON.stringify(audit(deals),null,2))
}
