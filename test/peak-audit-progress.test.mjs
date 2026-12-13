import assert from 'node:assert/strict'
import test from 'node:test'
import {peakBaseDelta} from '../server/mahjong-peak.mjs'
import {catchUp,season,trajectories} from '../tools/peak-audit/trajectories.mjs'
import {progress,progressSeason,recovery} from '../tools/peak-audit/progress.mjs'

test('新增场景不挪动第三轮随机数，两算法各自从同一积分分叉，其他人不受影响',()=>{
  const original=season(17,20), extended=progressSeason(17,20)
  for (const [method,{before,fixed,jump,luck,gradual,sustained}] of Object.entries(extended)) {
    assert.deepEqual({before,fixed,jump},original[method])
    assert.deepEqual(luck.slice(0,8),jump.slice(0,8))
    assert.deepEqual(gradual.slice(0,40),sustained.slice(0,40))
    for (const [i,row] of gradual.entries()) {
      for (const j of [0,2,3,4]) {
        assert.equal(row[j],sustained[i][j])
        if (i<80) assert.equal(row[j],luck[i][j])
      }
    }
  }
})

test('无噪声核对逐局分差，走运只持续 8 局，缓慢变强到第 40 局，持续进步再逐步增加',()=>{
  const p=progressSeason(0,0).current
  for (const [name,rows] of [['luck',80],['gradual',110],['sustained',110]]) {
    let rating=921
    assert.equal(p[name].length,rows)
    for (let t=1;t<=rows;t++) {
      let gap=Math.min(60,-20+t*2)
      if (name==='luck') gap=t<=8 ? 60 : -20
      if (name==='sustained' && t>40) gap+=Math.floor((t-40)/2)
      rating+=peakBaseDelta(gap,rating,80+t-1)
      assert.equal(p[name][t-1][1],rating)
    }
  }
  const r=progress(0,1,0)
  assert.equal(r.firstTrueLead,31)
  assert.deepEqual([r.jump,r.gradual,r.sustained].map(x=>[x.handsCapped81.current,x.handsCapped81.slow]),
    [[81,51],[81,41],[81,37]])
})

test('水平并列的第 30 局仍算提前误报，第 31 局开始重新累计连续领先',()=>{
  const {current}=progressSeason(2678,20)
  assert.equal(catchUp(current.gradual,1),30)
  const r=progress(2678,1,20)
  assert.equal(r.falseLead.rampBy30.current,1)
  assert.equal(r.gradual.handsCapped81.current,3)
  assert.deepEqual(recovery([[0,2],[0,2],[0,2],[0,2],...Array(78).fill([2,2])],2),
    {by20:0,missed80:1,handsCapped81:81})
})

test('好运结束仍可首次误报，同种子原来就领先的部分不算新增误报',()=>{
  const {current}=progressSeason(580,20)
  assert.equal(catchUp(current.luck,1),10)
  const late=progress(580,1,20).falseLead
  assert.deepEqual([late.fixedBy20.current,late.luckBy8.current,late.firstAfterBurstBy20.current,
    late.excessBy20.current],[0,0,1,1])
  const both=progress(168,1,20).falseLead
  assert.deepEqual([both.fixedBy20.current,both.luckBy20.current,both.excessBy20.current],[1,1,0])
})

test('第 20、80 局均含边界，超出观察期的样本按 81 局截断',()=>{
  const endingAt=n=>[...Array(n-3).fill([1,1]),...Array(3).fill([1,2]),...Array(80-n).fill([1,1])]
  assert.deepEqual(recovery(endingAt(20)),{by20:1,missed80:0,handsCapped81:20})
  assert.deepEqual(recovery(endingAt(80)),{by20:0,missed80:0,handsCapped81:80})
  const r=progress(0,1,20)
  assert.deepEqual([r.gradual.missed80.slow,r.gradual.handsCapped81.slow,r.sustained.handsCapped81.slow],[1,81,60])
})

test('逐季配对可重放，持续突变复现第三轮追赶时长和未变强对照',()=>{
  const a=progress(10,40,20), b=trajectories(10,40,20)
  assert.deepEqual(a,progress(10,40,20))
  assert.deepEqual(a.falseLead.fixedBy20,b.recovery.unchangedBy20)
  for (const key of ['by20','missed80','handsCapped81']) assert.deepEqual(a.jump[key],b.recovery[key])
  for (const args of [[-1,1,10],[0,0,10],[1,1,-1],[0,1,Number.MAX_SAFE_INTEGER]]) assert.throws(()=>progress(...args))
})
