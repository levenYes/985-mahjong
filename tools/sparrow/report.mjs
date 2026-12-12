import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

function load(dir, n) {
  const deals = new Map()
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
    for (const line of readFileSync(join(dir, file), 'utf8').trim().split('\n')) {
      const r = JSON.parse(line)
      assert.ok(Number.isInteger(r.i) && r.i >= 0 && r.i < n && !deals.has(r.i))
      assert.equal(r.seat, r.i % 4)
      assert.ok(Number.isSafeInteger(r.score) && Number.isSafeInteger(r.base))
      assert.match(r.fingerprint, /^[a-f0-9]{64}$/)
      deals.set(r.i, r)
    }
  }
  assert.equal(deals.size, n)
  return Array.from({ length: n }, (_, i) => deals.get(i))
}
export function gate(before, after) {
  // Integer comparison avoids 1.1 * 100 rounding up past 110.
  const minimum = Math.ceil((10 * before + Math.abs(before)) / 10)
  return {
    minimum,
    pass: before === 0 ? after > 0 : after >= minimum,
    changeRelativeToAbsoluteBaseline: before === 0 ? null : (after - before) / Math.abs(before),
  }
}
export function compare(oldDir, newDir, n) {
  const a = load(oldDir, n),
    b = load(newDir, n)
  assert.equal(new Set(a.map((r) => r.fingerprint)).size, n)
  for (const [i, r] of a.entries()) {
    assert.equal(r.fingerprint, b[i].fingerprint)
    assert.equal(r.dealer, b[i].dealer)
  }
  const sum = (rows, key) => rows.reduce((s, r) => s + Number(r[key]), 0)
  function totals(rows) {
    return Object.fromEntries(
      ['score', 'base', 'win', 'self', 'loss', 'draw', 'ready'].map((k) => [k, sum(rows, k)]),
    )
  }
  function difference(key) {
    const d = b.map((r, i) => r[key] - a[i][key])
    const sum = d.reduce((x, y) => x + y, 0),
      mean = sum / n
    const half = 1.96 * Math.sqrt(d.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) / n)
    return {
      sum,
      mean,
      ci95: [mean - half, mean + half],
      better: d.filter((x) => x > 0).length,
      tied: d.filter((x) => !x).length,
      worse: d.filter((x) => x < 0).length,
    }
  }
  const classic = totals(a),
    candidate = totals(b)
  const digest = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  return {
    n,
    classic,
    candidate,
    ...gate(classic.score, candidate.score),
    net: difference('score'),
    withoutMa: difference('base'),
    bySeat: [0, 1, 2, 3].map((seat) => {
      const rows = a.filter((r) => r.seat === seat)
      return {
        seat,
        n: rows.length,
        classic: sum(rows, 'score'),
        candidate: sum(
          b.filter((r) => r.seat === seat),
          'score',
        ),
      }
    }),
    deals: digest(a.map((r) => r.fingerprint)),
    classicHash: digest(a),
    candidateHash: digest(b),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b, n = '10000'] = process.argv.slice(2)
  console.log(JSON.stringify(compare(a, b, Number(n)), null, 2))
}
