// Usage: node tools/sparrow/verify.mjs <new directory> [workers] [split] [deals]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, openSync, closeSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compare } from './report.mjs'

const [dir, jobs = '4', split = 'final', count = '10000'] = process.argv.slice(2)
const n = Number(count),
  workers = Number(jobs)
assert.ok(dir && split && Number.isSafeInteger(n) && n > 1)
assert.ok(Number.isInteger(workers) && workers > 0 && workers <= Math.min(n, 16))
mkdirSync(dir)
for (const mode of ['classic', 'new']) {
  const output = join(dir, mode)
  mkdirSync(output)
  await Promise.all(
    Array.from({ length: workers }, async (_, i) => {
      const start = Math.floor((n * i) / workers),
        end = Math.floor((n * (i + 1)) / workers)
      const fd = openSync(join(output, i + '.jsonl'), 'wx')
      const job = spawn(
        process.execPath,
        [
          fileURLToPath(new URL('./match.mjs', import.meta.url)),
          mode,
          split,
          String(start),
          String(end - start),
        ],
        { stdio: ['ignore', fd, 'inherit'] },
      )
      closeSync(fd)
      const [code] = await once(job, 'exit')
      assert.equal(code, 0, mode + ' ' + start)
    }),
  )
}
const result = compare(join(dir, 'classic'), join(dir, 'new'), n)
const json = JSON.stringify({ split, ...result }, null, 2) + '\n'
writeFileSync(join(dir, 'report.json'), json)
process.stdout.write(json)
if (!result.pass) process.exitCode = 1
