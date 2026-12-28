import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const model=()=>require('../miniprogram/settlement/score')
const players=(points=[180,-60,-30,-90],humans=3)=>points.map((score,i)=>({
  name:i<humans?['阿乐','小乔','老陈','小白'][i]:'机器人'+(i+1),score,bot:i>=humans
}))
const scores=card=>Object.fromEntries(card.rows.map(r=>[r.name,r.final]))
test('机器人按所有真人平分，真人按分配后的净分占股，正负同算，互相持股不递归',()=>{
  const {settle}=model(), seats=players(), original=structuredClone(seats)
  assert.deepEqual(scores(settle(seats)),{阿乐:'+150',小乔:'-90',老陈:'-60'})
  const card=settle(seats,{0:{1:2500}})
  assert.deepEqual(scores(card),{阿乐:'+112.5',小乔:'-52.5',老陈:'-60'})
  assert.deepEqual(card.rows.map(r=>[r.raw,r.robot,r.change]),[['+180','-30','-37.5'],['-60','-30','+37.5'],['-30','-30','0']])
  assert.deepEqual(scores(settle(seats,{0:{1:2500},1:{0:5000}})),{阿乐:'+67.5',小乔:'-7.5',老陈:'-60'})
  assert.deepEqual(scores(settle(seats,{0:{1:2000,2:3000,4:5000}},['老周'])),{阿乐:'0',小乔:'-60',老陈:'-15',老周:'+75'})
  assert.deepEqual(seats,original)
})
test('两人各占亏损者 40%，先分机器人，再分净亏损，尾差与座次无关',()=>{
  const {settle}=model()
  const seats=players([-244,-187,225,206]).map((p,i)=>({...p,name:['甲','乙','丙','机器人4'][i]}))
  const card=settle(seats,{0:{1:4000,2:4000}})
  assert.deepEqual(scores(card),{甲:'-35.07',乙:'-188.46',丙:'+223.53'})
  assert.deepEqual(scores(settle([seats[3],...seats.slice(0,3)],{1:{2:4000,3:4000}})),scores(card))
  assert.equal(card.sources[0].base,'-175.34')
  assert.deepEqual(card.notes.map(n=>n.base),['+206','-175.34'])
  assert.deepEqual(card.sources[0].detail.map(d=>d.amount),['-70.13','-70.14'])
  assert.deepEqual(card.rawRows,settle(seats).rawRows)
})
test('指定机器人分配后，真人只转让净分，净分为零不产生占股输赢',()=>{
  const {settle}=model()
  const seats=players([50,0,-10,-40],2)
  assert.deepEqual(scores(settle(seats,{3:{0:10000},0:{1:5000}})),{阿乐:'+2.5',小乔:'-2.5'})
  assert.deepEqual(scores(settle(seats,{3:{0:10000},2:{0:10000},0:{1:5000}})),{阿乐:'0',小乔:'0'})
})
test('一到三台机器人、无人占股、同分、同名、真人叫机器人也按座区分',()=>{
  const {settle}=model()
  assert.deepEqual(scores(settle(players([50,0,-10,-40],2))),{阿乐:'+25',小乔:'-25'})
  assert.deepEqual(scores(settle(players([50,0,-10,-40],2),{3:{0:10000}})),{阿乐:'+5',小乔:'-5'})
  assert.deepEqual(scores(settle(players([50,0,-10,-40],1))),{阿乐:'0'})
  const four=players([15,15,-15,-15],4)
  four[1].name='机器人4';four[2].name='阿乐'
  const card=settle(four)
  assert.deepEqual(card.rows.map(p=>p.rank),[1,1,3,3])
  assert.equal(new Set(card.rows.map(p=>p.name)).size,4)
  assert.equal(card.rows[1].name,'机器人4')
  assert.equal(card.notes.length,0)
})
test('分不尽时按余数补到 0.01，同桌不同视角、正负反向不改变分摊归属',()=>{
  const {settle}=model()
  const seats=players([1,2,-4,1])
  const result=settle(seats)
  assert.deepEqual(result.rows.map(r=>r.robot).sort(),['+0.33','+0.33','+0.34'])
  assert.deepEqual(scores(settle([...seats.slice(1),seats[0]])),scores(result))
  for(const n of [-12347,-3,-1,0,1,3,12347]){
    for(let bp=0;bp<=10000;bp+=37){
      const plan={0:{1:bp,2:10000-bp},1:{2:2333},3:{0:bp}}
      const card=settle(players([n,15,-4,-11-n]),plan)
      const opposite=scores(settle(players([-n,-15,4,11+n]),plan))
      let sum=0
      for(const row of card.rows){
        const cents=x=>Math.round(Number(x)*100)
        assert.equal(cents(row.raw)+cents(row.robot)+cents(row.change),cents(row.final))
        assert.equal(cents(row.final)+cents(opposite[row.name]),0)
        sum+=cents(row.final)
      }
      assert.equal(sum,0)
    }
  }
})
test('不完整、超额、负数、非法持有人与机器人未分完都不能导出',()=>{
  const {settle,parsePercent}=model()
  for(const bad of ['-1','1e1','12.345','101','..','3%','100.01'])assert.throws(()=>parsePercent(bad))
  assert.equal(parsePercent('33.33'),3333)
  assert.equal(parsePercent('100'),10000)
  for(const plan of [{0:{1:10001}},{1:{0:7000,2:3001}},{0:{1:-1}},{0:{1:1.5}},{0:{0:100}},{0:{3:5000}},{3:{0:9000,1:0,2:0}},{4:{1:100}}]){
    assert.throws(()=>settle(players(),plan))
  }
  for(const seats of [players([0,1,2,3]),players([0,1,-1]),players([0,0,0,0],0),players([0,0,0,null]),players().map(p=>({...p,bot:null}))])assert.throws(()=>settle(seats))
})
const options={skip:!existsSync(compiler)}
test('整场详情识别机器人、过滤身份字段，不提供战绩复制，不完整的旧局不猜座位',options,async()=>{
  const historyNow=Date.now()
  const participants=players().map((p,i)=>({...p,key:p.bot?'bot:'+p.name:'secret-'+i}))
  const hand={round:1,id:'abc',names:participants.map(p=>p.name),total:180,delta:180,finished:historyNow,participants,points:[180,-60,-30,-90]}
  let data
  const ui=mounted('history',{call:async()=>({historyNow,items:[hand]})},{navigateTo:o=>o.success({eventChannel:{emit:(k,p)=>{data=p}}})})
  await ui.page.onLoad({id:'abc'})
  await ui.use('openSettlement')
  assert.deepEqual(JSON.parse(JSON.stringify(data.seats)),players())
  assert.doesNotMatch(JSON.stringify(data),/secret-|abc/)
  assert.ok(!ui.find(ui.draw(),'bindtap','copyScores'))
  assert.ok(ui.find(ui.draw(),'bindtap','shareRound'))
  participants[2].key='seat:abc:2'
  await ui.page.load()
  assert.ok(!ui.find(ui.draw(),'bindtap','openSettlement'))
})

function editor(wx={},seats=players()){
  const ui=mounted('settlement',{},wx)
  ui.page.getOpenerEventChannel=()=>({on:(name,fn)=>fn({detail:'房号 8 · 共 4 局',seats})})
  ui.page.onLoad()
  return ui
}
test('编辑只影响当前图，快捷比例、自填、超额拦截、未上桌牌友、取消和恢复默认',options,async()=>{
  const ui=editor(), p=ui.page
  const check=expected=>assert.deepEqual(scores(p.data.card),expected)
  const initial={阿乐:'+150',小乔:'-90',老陈:'-60'}
  check(initial)
  await ui.use('editSeat',{match:{'data-id':0}})
  await ui.use('quick',{match:{'data-value':25}})
  check({阿乐:'+112.5',小乔:'-52.5',老陈:'-60'})
  await ui.use('choose',{match:{'data-id':2}})
  await ui.use('inputPercent',{event:'bindinput',value:'76'})
  assert.match(p.data.problem,/100/)
  p.apply()
  assert.ok(p.data.edit)
  await ui.use('inputPercent',{event:'bindinput',value:'12.5'})
  check({阿乐:'+93.75',小乔:'-52.5',老陈:'-41.25'})
  await ui.use('apply')
  await ui.use('editSeat',{match:{'data-id':1}})
  await ui.use('addGuest')
  await ui.use('nameGuest',{event:'bindinput',value:'晓琳'})
  await ui.use('confirmGuest')
  await ui.use('quick',{match:{'data-value':50}})
  check({阿乐:'+93.75',小乔:'-7.5',老陈:'-41.25',晓琳:'-45'})
  await ui.use('cancel')
  check({阿乐:'+93.75',小乔:'-52.5',老陈:'-41.25'})
  await ui.use('reset')
  check(initial)
  await ui.use('editSeat',{match:{'data-id':3}})
  await ui.use('quick',{match:{'data-value':100}})
  check({阿乐:'+90',小乔:'-60',老陈:'-30'})
  await ui.use('auto')
  check(initial)
})
test('结算图可重试、连点只导出一张，取消静默，旧微信回落预览，离开时不弹旧图',options,async()=>{
  const log=[]
  const ui=editor({showToast:o=>log.push('error'),previewImage:o=>{log.push(o.current);o.success()},
    showShareImageMenu:o=>{log.push(o.path);o.fail({errMsg:'fail cancel'})}})
  const p=ui.page
  p.makeImage=async()=>{throw Error('canvas')}
  await ui.use('generate')
  let renders=0
  p.makeImage=async raw=>{renders++;return raw?'/raw.png':'/score.png'}
  await Promise.all([ui.use('generate'),ui.use('generate')])
  assert.equal(renders,1)
  await ui.use('send')
  assert.deepEqual(log,['error','/score.png'])
  await ui.use('revise')
  const pending=ui.use('generate')
  p.onHide()
  await pending
  assert.ok(!p.data.image)
  const second=editor({previewImage:o=>{log.push(o.current);o.success()}})
  second.page.makeImage=p.makeImage
  await second.use('original')
  await second.use('send')
  assert.deepEqual(log,['error','/score.png','/raw.png'])
})

test('图上最终分与编辑页一致，明确区分平分与指定占股，原分图不携带占股人',()=>{
  const {draw}=require('../miniprogram/settlement/poster')
  const card=model().settle(players(),{0:{1:2500,4:5000}},['晓琳'])
  function printed(raw){
    const labels=[]
    const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),
      fillText:(value,x,y)=>labels.push({value,x,y})},{get:(obj,k)=>obj[k]||(()=>{})})
    const canvas={getContext:()=>ctx}
    draw(canvas,card,'好友桌',raw)
    assert.equal(canvas.width,1200)
    assert.ok(labels.every(p=>p.x>=0 && p.x<600 && p.y>=0 && p.y<canvas.height/2))
    return labels.map(p=>p.value)
  }
  const image=printed(false)
  for(const {name,final} of card.rows)assert.ok(image.includes(name) && image.includes(final))
  assert.ok(image.includes('小乔 占 25%') && image.includes('晓琳 占 50%') && image.includes('每人 -30'))
  assert.ok(image.includes('+150') && image.includes('先分机器人得分，再按净分占股'))
  const original=printed(true)
  assert.ok(!original.includes('晓琳') && !original.includes('分配明细'))
  for (const p of players())assert.ok(original.includes(p.name))
})

test('场外牌友跨座汇总，删除一人并重新编辑，后续的份额仍归正确的人',options,async()=>{
  const ui=editor()
  async function seat(id){await ui.use('editSeat',{match:{'data-id':id}})}
  async function guest(value){
    await ui.use('addGuest')
    await ui.use('nameGuest',{event:'bindinput',value})
    await ui.use('confirmGuest')
    await ui.use('quick',{match:{'data-value':50}})
  }
  await seat(0)
  await guest('大周')
  await guest('小周')
  await ui.use('apply')
  await seat(1)
  await ui.use('choose',{match:{'data-id':5}})
  await ui.use('quick',{match:{'data-value':50}})
  await ui.use('apply')
  await seat(0)
  await ui.use('auto')
  await ui.use('apply')
  assert.deepEqual(scores(ui.page.data.card),{阿乐:'+75',小乔:'-45',老陈:'-60',小周:'+30'})
  await ui.use('reset')
  await ui.use('reset')
  assert.deepEqual(scores(ui.page.data.card),{阿乐:'+75',小乔:'-45',老陈:'-60',小周:'+30'})
})

test('长昵称按实测字宽换行，分数与排名居中，分配比例完整，名字不横向缩放',()=>{
  const {draw}=require('../miniprogram/settlement/poster')
  const seats=players([402,-526,92,32],4)
  seats[0].name='一二三四五六七八九十甲'
  seats[1].name='春夏秋冬'.repeat(5)
  const card=model().settle(seats,{1:{0:4000,3:4000}})
  const labels=[]
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),
    measureText(t){return {width:Array.from(t).reduce((w,c)=>w+(c.charCodeAt(0)<128?0.5:1),0)*parseInt(this.font.match(/\d+/)[0])}},
    fillText(text,x,y,max){labels.push({text,x,y,max,font:this.font,width:this.measureText(text).width})}
  },{get:(obj,k)=>obj[k]||(()=>{})})
  draw({getContext:()=>ctx},card,'好友桌')
  const name=labels.filter(p=>p.x===76 && p.y<280)
  assert.equal(name.length,2)
  assert.equal(name.map(p=>p.text).join(''),seats[0].name)
  assert.equal(name[0].y+name[1].y,2*labels.find(p=>p.x===554).y)
  assert.ok(name.every(p=>p.font==='bold 24px sans-serif' && p.max===undefined && p.x+p.width<240))
  const source=labels.filter(p=>p.x===45 && /春|秋/.test(p.text))
  assert.equal(source.length,2)
  assert.ok(source[1].text.endsWith('…'))
  const share=labels.filter(p=>p.x===264 && /一|占 40%/.test(p.text))
  assert.ok(share.some(p=>p.text.endsWith('占 40%')))
  assert.ok([...source,...share].every(p=>p.max===undefined && p.width<=(p.x===45?121:175)))
})
