import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

test('战绩图片只取点击时可见的行，保留筛选、选中牌友及逐局口径',async()=>{
  const {buildCard}=await import('../miniprogram/mahjong/pages/history/share-image.js').then(m=>m.default)
  const data={range:'custom',start:'2026-12-06',startTime:'23:59',end:'2026-12-07',endTime:'00:08',
    variant:'sichuan',tableTypes:[{key:'mixed',label:'混合桌'}],tableType:'mixed',playerName:'阿兰',
    byRound:true,net:'+9 分',gained:'+11 分',lost:'-2 分',wins:1,losses:1,ties:0,rounds:2,
    standings:[{name:'不可见牌友',gainLabel:'+99 分',lossLabel:'0 分',netLabel:'+99 分'}],
    items:[{time:'2026/12/07 00:02',round:2,amount:'+9 分',others:'阿兰、小吴'}],
    expandedRounds:[{round:2,time:'2026/12/07 00:02',outcome:'流局',amount:'0 分'}]}
  const viewport={top:100,bottom:180}
  const visible=[{top:50,bottom:100,dataset:{kind:'player',index:0}},
    {top:99,bottom:143,dataset:{kind:'match',index:0}},
    {top:143,bottom:182,dataset:{kind:'round',index:0}}]
  const card=buildCard(data,viewport,visible)
  const s=JSON.stringify(card)
  for(const term of ['混合桌','血战','阿兰','23:59','00:08','+9 分','第 2 局','流局'])assert.ok(s.includes(term),term)
  assert.ok(!s.includes('不可见牌友'))
  const match=buildCard({...data,matchId:'one',time:'2026/12/07 00:02',total:'+20 分',partial:true,
    items:data.expandedRounds},viewport,[{top:101,bottom:144,dataset:{kind:'round',index:0}}])
  assert.match(JSON.stringify(match),/本场|场总/)
  assert.match(JSON.stringify(match),/\+20 分/)
  assert.match(JSON.stringify(match),/近30天/)
})

test('有战绩时显示分享，失败可重试，取消分享静默结束', {skip:!existsSync(compiler)},async()=>{
  const calls=[],errors=[]
  const wx={showToast:o=>errors.push(o.title),showShareImageMenu:o=>{calls.push(o);o.fail({errMsg:'showShareImageMenu:fail cancel'})}}
  const ui=mounted('history',{},wx)
  const p=ui.page
  p.setData({loading:false,error:'',items:[{}]})
  p.makeShareImage=async()=>'/tmp/stats.png'
  await ui.use('shareImage')
  assert.equal(calls[0].path,'/tmp/stats.png')
  assert.equal(calls[0].needShowEntrance,false)
  assert.deepEqual(errors,[])
  assert.equal(p.data.sharing,false)
  p.makeShareImage=async()=>{throw Error('export failed')}
  await ui.use('shareImage')
  assert.equal(errors.length,1)
  assert.equal(calls.length,1)
  assert.equal(p.data.sharing,false)
  p.setData({items:[]})
  assert.ok(!ui.find(ui.draw(),'bindtap','shareImage'))
})
