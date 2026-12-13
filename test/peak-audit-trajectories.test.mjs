import assert from 'node:assert/strict'
import test from 'node:test'
import {catchUp,order,paired,season,trajectories} from '../tools/peak-audit/trajectories.mjs'

test('排序按真水平逐对核对，同分各得一半，第一名平分命中权重',()=>{
  assert.deepEqual(order([3,2,1],[1,2,3]),{pairs:0,first:0})
  assert.deepEqual(order([1,2,2],[1,2,3]),{pairs:2.5/3,first:.5})
  assert.deepEqual(order([3,3,3],[3,1,2]),{pairs:.5,first:1/3})
  assert.deepEqual(order([5,-2,1],[3,1,2]),{pairs:1,first:1})
})

test('追赶到连续三局独占第一才确认，并列中断，未达标单列',()=>{
  const win=[1,2,3], tie=[1,3,3], miss=[1,4,3]
  assert.equal(catchUp([win,win,tie,win,win,win],2),6)
  assert.equal(catchUp([win,win,miss,win,win],2),null)
  assert.equal(catchUp([win,win,win],2),3)
})

test('两算法共用定位十局，B 从第十一局生效，第 81 局只改变一人',()=>{
  const {current,slow}=season(0,0)
  assert.deepEqual(current.before.slice(0,10),slow.before.slice(0,10))
  assert.deepEqual(current.before[9],[915,954,1000,1046,1085])
  assert.deepEqual(current.before[10],[912,953,1000,1047,1089])
  assert.deepEqual(slow.before[10],[912,952,1000,1048,1088])
  for (const {before,fixed,jump} of [current,slow]) {
    assert.deepEqual([before.length,fixed.length,jump.length],[80,80,80])
    assert.ok(jump[0][1]>fixed[0][1])
    for (const [i,row] of fixed.entries())
      for (const j of [0,2,3,4]) assert.equal(jump[i][j],row[j])
  }
  const r=trajectories(0,1,0)
  assert.equal(r.stableLate.pairs.current,1)
  assert.equal(r.stableLate.withinPlayerSd.slow,0)
  assert.deepEqual(r.recovery.handsCapped81,{current:81,slow:51,slowMinusCurrent:-30,ci95:null})
})

test('80 局内没追上的赛季保留在分母并按 81 计入截断时间',()=>{
  const {recovery}=trajectories(0,1,20)
  assert.deepEqual([recovery.missed80.current,recovery.missed80.slow],[1,1])
  assert.deepEqual([recovery.handsCapped81.current,recovery.handsCapped81.slow],[81,81])
})

test('同种子可逐季复现，整批均值可由不重叠子批还原',()=>{
  const sample=season(123,10)
  assert.deepEqual(sample,season(123,10))
  assert.notDeepEqual(sample.current.before,season(124,10).current.before)
  for (const {fixed,jump} of Object.values(sample)) {
    for (const [i,row] of fixed.entries())
      for (const j of [0,2,3,4]) assert.equal(jump[i][j],row[j])
  }
  const all=trajectories(123,40,10), a=trajectories(123,20,10), b=trajectories(143,20,10)
  for (const key of ['stableLate','jumpFirst20','jumpLate','recovery']) {
    for (const [field,result] of Object.entries(all[key])) {
      for (const method of ['current','slow']) {
        const pooled=(a[key][field][method]+b[key][field][method])/2
        assert.ok(Math.abs(pooled-result[method])<.000011)
      }
      assert.equal(a[key][field].ci95,null)
      assert.ok(result.ci95[0]<=result.slowMinusCurrent && result.slowMinusCurrent<=result.ci95[1])
    }
  }
})

test('差异区间按赛季配对，固定差值不受共同噪声影响',()=>{
  const xs=Array.from({length:40},(_,i)=>[i,i+3])
  assert.deepEqual(paired(xs),{current:19.5,slow:22.5,slowMinusCurrent:3,ci95:[3,3]})
  assert.deepEqual(paired(xs.map(([x])=>[x,x+(x%2?1:-1)])).ci95,[-.31385,.31385])
})

test('拒绝无效的种子、赛季数与噪声范围',()=>{
  for (const args of [[-1,1,10],[0,0,10],[0,2.5,10],[Number.MAX_SAFE_INTEGER,1,10],
    [0,1,-1],[0,1,NaN],[0,1,Number.MAX_SAFE_INTEGER]]) assert.throws(()=>trajectories(...args))
})
