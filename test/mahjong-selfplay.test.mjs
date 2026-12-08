import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

test('固定种子的四个机器人自对局可重跑，正常测试也检查逐步不变量',()=>{
  const tool=fileURLToPath(new URL('../tools/check_mahjong_selfplay.mjs',import.meta.url))
  const run=()=>JSON.parse(execFileSync(process.execPath,[tool,'98500','4'],{encoding:'utf8'}))
  const first=run()
  assert.deepEqual(run(),first)
  assert.ok(first.steps>0 && first.responses.pass>0)
})
