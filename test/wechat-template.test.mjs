import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localTable, idle } from './local-room.mjs'

const tools = process.env.WECHAT_COMPILERS || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec'
const template = 'pages/table/table.wxml'
const options = {cwd:fileURLToPath(new URL('../miniprogram/',import.meta.url)),encoding:'utf8'}

function flatten(node) {
  if (!node || typeof node !== 'object') return []
  return [node,...(node.children || []).flatMap(flatten)]
}
function screen(render, device) {
  const page=device.page
  function all() {return flatten(render(page.data))}
  return {
    all,
    async use(binding,handler,match={},value) {
      const control=all().find(({attr})=>attr && attr[binding]===handler && Object.entries(match).every(([key,v])=>attr[key]===v))
      assert.ok(control,'rendered control: '+handler+' '+JSON.stringify(match))
      assert.ok(!control.attr.disabled,'control enabled: '+handler)
      const dataset=Object.fromEntries(Object.entries(control.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
      await page[handler]({currentTarget:{dataset},detail:{value}})
      await idle(page)
    }
  }
}
test('微信官方编译器：四个已渲染页面经真实控件绑定建房、加入、记分、交茶水、查看结算、筛选、结束和查战绩', {
  skip:existsSync(join(tools,'wcc')) && existsSync(join(tools,'wcsc')) ? false : '未安装微信开发者工具编译器'
}, async t=>{
  const js=execFileSync(join(tools,'wcc'),[template],options)
  assert.ok(execFileSync(join(tools,'wcsc'),['pages/table/table.wxss'],options).trim())
  const context={window:{},console:{...console,log(e){throw e}}}
  vm.runInNewContext(js,context)
  const render=context.$gwx(template)
  const help=flatten(render({screen:'home',sheet:'help',history:[]})).flatMap(n=>n.children||[]).filter(c=>typeof c==='string').join('')
  assert.match(help,/多给了分，由收分人/)
  assert.doesNotMatch(help,/申请撤销|直接撤销/)
  const table=await localTable(t)
  const devices=Array.from({length:4},()=>table.device())
  await Promise.all(devices.map(d=>d.boot()))
  const [host,...guests]=devices.map(d=>screen(render,d))
  for(const resume of ['', '28']){
    const home=flatten(render({...devices[0].page.data,resume}))
    const buttons=home.filter(n=>n.attr?.['data-sheet']==='join' || ['resume','create'].includes(n.attr?.bindtap))
    const labels=buttons.map(n=>flatten(n).flatMap(el=>el.children||[]).filter(c=>typeof c==='string').join(''))
    assert.deepEqual(labels,resume ? ['回到房间 28','加入记分房','开记分房'] : ['加入记分房','开记分房'])
    assert.deepEqual(buttons.map(n=>/\bprimary\b/.test(n.attr.class)),resume ? [true,false,false] : [true,false])
  }
  await host.use('bindtap','create')
  const noSettings=()=>assert.ok(!host.all().some(n=>n.attr?.['data-sheet']==='settings' || n.children?.includes('房间设置')))
  noSettings()
  assert.ok(!host.all().some(n=>n.attr?.class==='qr' || n.attr?.src?.startsWith('data:image/png;')))
  assert.ok(host.all().some(n=>n.attr?.class==='roomNumberValue' && n.children.join('').includes(devices[0].page.data.room.number)))
  assert.ok(!host.all().some(n=>n.attr?.openType==='share' || n.children?.includes('分享给微信好友')))
  await host.use('bindtap','closeSheet')
  const room=devices[0].page.data.room
  assert.equal(devices[0].navigationTitle,'房号 '+room.number)
  assert.ok(!host.all().some(n=>n.attr?.class==='roomTop' || n.attr?.bindtap==='backToHall'))
  assert.ok(host.all().some(n=>n.attr?.class==='tableTools'))
  const watching=flatten(render({...devices[0].page.data,room:{...room,spectator:true}}))
  assert.ok(watching.some(n=>n.children?.includes('观战中 · 只读')))
  assert.ok(!watching.some(n=>n.attr?.bindtap==='backToHall'))
  const code=room.code
  for(const guest of guests){
    await guest.use('bindtap','openSheet',{'data-sheet':'join'})
    assert.ok(!guest.all().some(n=>n.attr?.bindtap==='scan'))
    await guest.use('bindinput','input',{'data-field':'codeInput'},guest===guests[0] ? room.number : code)
    await guest.use('bindtap','join')
  }
  await devices[0].page.refresh()
  const recipient=devices[1].page.profile.id
  assert.ok(!host.all().some(n=>n.attr?.['data-id']==='tea' || n.attr?.['data-mode']==='refund'))
  {
    const to=recipient,amount='3'
    await host.use('bindtap','score',{'data-id':to})
    assert.ok(!host.all().some(n=>n.attr?.bindtap==='chooseScore'),'记分弹窗只保留手动输入')
    const submitLabel=()=>host.all().find(n=>n.attr?.['data-mode']==='give').children.join('')
    const expected='确认'
    assert.equal(submitLabel(),expected)
    await host.use('bindinput','input',{'data-field':'amount'},amount)
    assert.equal(submitLabel(),expected)
    await host.use('bindtap','send',{'data-mode':'give'})
  }
  assert.ok(!host.all().some(n=>n.children?.includes('最近一把')))
  assert.ok(host.all().some(n=>n.children?.includes('每把流水')))
  const subtotals=host.all().filter(n=>n.attr?.class==='subtotal')
  assert.equal(subtotals.length,1,'只给净赢玩家显示汇总')
  for(const subtotal of subtotals) assert.equal(subtotal.children.length,2,'未交水的其他玩家显示姓名和本把净赢')
  const cells=host.all().filter(n=>n.attr?.class?.startsWith('settledScore '))
  assert.deepEqual(Array.from(cells,n=>[n.attr.class,n.children.join('')]),[
    ['settledScore scoreNegative','-3'],['settledScore scorePositive','+3'],
    ['settledScore scoreZero','0'],['settledScore scoreZero','0']])
  await host.use('bindchange','filterTea',{},true)
  assert.ok(host.all().some(n=>n.attr?.class==='emptyHands'))
  await host.use('bindchange','filterTea',{},false)
  for (const amount of ['4','5','6']) await devices[0].pay(recipient,amount)
  assert.ok(!host.all().some(n=>n.attr?.class==='undoBar'))
  const second=host.all().filter(n=>n.attr?.class?.split(' ').includes('sourceLine'))[1]
  await host.use('catchlongpress','editLine',{'data-id':second.attr['data-id']})
  assert.ok(!host.all().some(n=>n.attr?.bindtap==='splitHand'))
  assert.ok(host.all().some(n=>n.attr?.class==='addScore'))
  assert.ok(!host.all().some(n=>n.attr?.class==='undoLine' || n.attr?.['data-action']==='undoscore'))
  await host.use('bindtap','closeSheet')
  const sourceScores=()=>host.all().filter(n=>n.attr?.class?.split(' ').includes('sourceLine')).map(n=>n.children[1].children.join(''))
  assert.deepEqual(sourceScores(),['3 分','4 分','5 分','6 分'],'刚记的第四笔也应可见')
  await host.use('bindtap','toggleSources')
  assert.deepEqual(sourceScores(),['3 分','4 分','5 分'])
  await host.use('bindtap','toggleSources')
  assert.deepEqual(sourceScores(),['3 分','4 分','5 分','6 分'])
  await devices[0].page.refresh()
  assert.equal(sourceScores().length,4)
  await host.use('bindtap','toggleSources')
  assert.equal(sourceScores().length,3)
  await devices[1].page.refresh()
  const checkTea=(ui,fee,actual)=>{
    const detail=ui.all().filter(n=>['feeDetail','actualScore'].includes(n.attr?.class))
    assert.deepEqual(detail.map(n=>n.children.join('')),fee==null?[]:['已交 '+fee+' 分','实得 '+actual+' 分'])
  }
  checkTea(host)
  await guests[0].use('bindtap','quickTea')
  await devices[0].page.refresh()
  checkTea(guests[0],1,17)
  checkTea(host,1,17)
  assert.equal(devices[0].page.data.room.tea,100)
  await host.use('bindtap','openSheet',{'data-sheet':'bill'})
  assert.ok(!host.all().some(n=>n.attr?.class==='billRule'))
  assert.ok(!flatten(render({...devices[0].page.data,room:{...devices[0].page.data.room,joint:true}}))
    .some(n=>n.attr?.class==='jointRule'))
  await host.use('bindtap','closeSheet')
  await host.use('bindlongpress','handMenu')
  await host.use('bindtap','openAddition')
  await host.use('bindtap','score',{class:'pickPlayer','data-id':recipient})
  await host.use('bindinput','input',{'data-field':'amount'},'2')
  await host.use('bindtap','send',{'data-mode':'give'})
  assert.equal(devices[0].page.data.room.tea,200)
  assert.equal(devices[0].page.data.room.handCount,1)
  assert.equal(devices[0].page.lastSnapshot.entries[0].late,true)
  checkTea(host,2,18)
  const editText=cls=>host.all().filter(n=>n.attr?.class===cls).map(n=>n.children.join(''))
  assert.deepEqual(editText('editHand'),['第 1 把'])
  assert.deepEqual(editText('editKind'),['补记分数'])
  assert.match(editText('editSource')[0],/→.*2 分/)
  assert.match(editText('editDelta')[0],/自动补扣茶水 1 分/)
  assert.match(editText('editMath')[0],/18 → 20.*1 → 2/)
  assert.ok(!host.all().some(n=>n.attr?.['data-sheet']==='invite' || n.children?.includes('邀请好友')))
  noSettings()
  assert.equal(host.all().filter(n=>n.attr?.bindtap==='end').length,1)
  assert.ok(!watching.some(n=>n.attr?.bindtap==='end'))
  devices[0].confirm=false
  await host.use('bindtap','end')
  assert.equal(devices[0].page.data.room.closed,false)
  devices[0].confirm=true
  await host.use('bindtap','end')
  assert.equal(devices[0].page.data.room.closed,true)
  assert.ok(!host.all().some(n=>n.attr?.bindtap==='end'))
  await host.use('bindtap','home')
  await host.use('bindtap','openSheet',{'data-sheet':'history'})
  await host.use('bindtap','past',{'data-code':code})
  assert.equal(devices[0].page.data.room.closed,true)
  await host.use('bindtap','toggleSources')
  checkTea(host,2,18)
  assert.deepEqual(sourceScores(),['3 分','4 分','5 分','6 分','2 分','2 分'])
  const tagged=host.all().filter(n=>n.attr?.class?.split(' ').includes('sourceLine') && flatten(n).some(x=>x.attr?.class==='lateMark'))
  assert.equal(tagged.length,1)
  assert.equal(tagged[0].children[1].attr.class,'flowAmount')
  assert.equal(tagged[0].children[1].children.join(''),'2 分')
  assert.equal(host.all().filter(n=>n.attr?.class==='playerRow').length,4)
  await host.use('bindtap','home')
  await host.use('bindtap','openSheet',{'data-sheet':'history'})
  await host.use('bindtap','toggleHistoryManagement')
  devices[0].confirm=false
  await host.use('bindtap','removeHistory',{'data-code':code})
  assert.equal(devices[0].page.data.history.length,1)
  devices[0].confirm=true
  await host.use('bindtap','removeHistory',{'data-code':code})
  assert.equal(devices[0].page.data.history.length,0)
  assert.equal(devices[0].page.data.total,'0')
  await devices[1].page.refresh()
  await guests[0].use('bindtap','home')
  await guests[0].use('bindtap','openSheet',{'data-sheet':'history'})
  assert.equal(devices[1].page.data.wins,1)
  await guests[0].use('bindtap','toggleHistoryManagement')
  await guests[0].use('bindtap','removeHistory',{class:'clearHistory'})
  assert.equal(devices[1].page.data.wins,0)
})

test('结算分常显，解封提示仅在本人分数旁显示，正 920 和已结束场次不提示',{
  skip:existsSync(join(tools,'wcc')) ? false : '未安装微信开发者工具编译器'
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b]=await table.four()
  const ui=screen(context.$gwx(template),a)
  const hints=()=>ui.all().filter(n=>n.attr?.class==='capHint')
  await a.pay(b.page.profile.id,'1200')
  await table.legacyTea(b,'80')
  await a.page.refresh()
  assert.equal(hints().length,1)
  const inArea=cls=>flatten(ui.all().find(n=>n.attr?.class===cls)).find(n=>n.attr?.class==='capHint')
  const label=n=>typeof n==='string' ? n : (n.children || []).map(label).join('')
  assert.equal(label(inArea('seatScores')),'再净赢 201 分可解除封顶')
  const toolbar=flatten(ui.all().find(n=>n.attr?.class==='tableTools'))
  assert.ok(!toolbar.some(n=>n.attr?.bindchange))
  assert.ok(toolbar.some(n=>n.attr?.class==='tea'))
  assert.ok(toolbar.some(n=>n.attr?.class==='addExpense'))
  assert.ok(!toolbar.some(n=>n.attr?.['data-sheet']==='bill'))
  const seats=ui.all().filter(n=>n.attr?.class==='seat')
  const has=(seat,cls)=>flatten(seat).some(n=>n.attr?.class===cls)
  assert.ok(has(seats[0],'billLink'))
  assert.ok(flatten(seats[0]).some(n=>n.attr?.['data-sheet']==='profile'))
  assert.ok(!has(seats[0],'giveScore'))
  assert.ok(seats.slice(1).every(s=>has(s,'giveScore') && !has(s,'billLink')))
  await ui.use('bindtap','openSheet',{'data-sheet':'bill'})
  assert.equal(a.page.data.sheet,'bill')
  await ui.use('bindtap','closeSheet')
  assert.equal(ui.all().filter(n=>n.attr?.class==='addExpense').length,1)
  const countSettled=()=>ui.all().filter(n=>n.attr?.class?.startsWith('settledScore ')).length
  assert.equal(countSettled(),4)
  assert.equal(inArea('tableTools'),undefined)
  assert.equal(ui.all().filter(n=>n.attr?.class==='playerRow').length,4)
  await a.page.end()
  await idle(a.page)
  assert.equal(a.page.data.room.closed,true)
  assert.equal(hints().length,0)
  assert.equal(countSettled(),4)
  assert.ok(ui.all().some(n=>n.attr?.class==='billLink'))
  assert.ok(!ui.all().some(n=>n.attr?.class==='addExpense'))
})

test('得分曲线从零逐把累加，原分和结算分独立，筛选和结场不截断历史',{
  skip:existsSync(join(tools,'wcc')) ? false : '未安装微信开发者工具编译器'
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const ui=screen(context.$gwx(template),a)
  const tap=(name,match)=>ui.use('bindtap',name,match)
  const scores=()=>Array.from(a.page.data.trend.players,p=>p.score)
  const column=key=>ui.all().filter(n=>n.attr?.class===key).map(n=>n.children.join(''))
  const code=a.page.data.room.code
  assert.ok(!ui.all().some(n=>n.attr?.bindtap==='openTrend'))
  await a.pay(b.page.profile.id,'1200')
  await table.legacyTea(b,'50')
  await table.legacyTea(b,'30')
  await a.page.refresh()
  await ui.use('bindchange','filterTea',{},true)
  await tap('openTrend')
  assert.deepEqual(column('trendWins'),['0','1','0','0'])
  assert.deepEqual(column('trendSelfDraws'),['0','0','0','0'])
  assert.deepEqual(column('trendDiscardWins'),['0','1','0','0'])
  assert.deepEqual(column('trendUnknown'),[])
  assert.deepEqual(column('trendDealIns'),['1','0','0','0'])
  assert.deepEqual(scores(),['-920','+920','0','0'])
  await tap('trendMode',{'data-mode':'raw'})
  assert.deepEqual(scores(),['-1200','+1120','0','0'])
  assert.equal(a.page.data.trend.index,1)
  await tap('trendMode',{'data-mode':'settled'})
  assert.deepEqual(scores(),['-920','+920','0','0'])
  assert.equal(a.page.data.trend.mode,'settled')
  table.advance(140001)
  await b.pay(a.page.profile.id,'300.25')
  await a.page.refresh()
  assert.equal(a.page.data.trend.index,2)
  assert.deepEqual(scores(),['-819.75','+819.75','0','0'])
  await tap('trendStep',{'data-step':'-1'})
  assert.deepEqual(scores(),['-920','+920','0','0'])
  await tap('trendFocus',{'data-id':a.page.profile.id})
  assert.equal(a.page.data.trend.focus,a.page.profile.id)
  const detail='我被'+a.page.data.trend.players[1].name+'吃胡 1 次'
  assert.deepEqual(column('trendDealDetail'),[detail])
  await tap('trendMode',{'data-mode':'raw'})
  assert.deepEqual(scores(),['-1200','+1120','0','0'])
  assert.deepEqual(column('trendDealDetail'),[detail])
  await tap('trendStep',{'data-step':'-1'})
  assert.deepEqual(column('trendDealDetail'),[])
  assert.deepEqual(scores(),['0','0','0','0'])
  for(const col of ['trendWins','trendSelfDraws','trendDiscardWins','trendDealIns'])assert.deepEqual(column(col),Array(4).fill('0'))
  await tap('closeTrend')
  assert.equal(a.page.data.sheet,'')
  assert.equal(a.page.data.room.seats.length,4)
  assert.equal(a.page.data.abnormalTeaOnly,true)
  await a.page.end();await idle(a.page)
  await a.page.home()
  await a.page.past({currentTarget:{dataset:{code}}})
  await tap('openTrend')
  assert.deepEqual(column('trendWins'),['0','1','0','0'])
  assert.deepEqual(column('trendSelfDraws'),['0','0','0','0'])
  assert.deepEqual(column('trendDiscardWins'),['0','1','0','0'])
  assert.deepEqual(column('trendUnknown'),[])
  assert.deepEqual(column('trendDealIns'),['1','0','0','0'])
  assert.deepEqual(scores(),['-819.75','+819.75','0','0'])
  assert.equal(a.page.data.trend.focus,'')
  assert.deepEqual(column('trendDealDetail'),[])
  await tap('trendFocus',{'data-id':a.page.profile.id})
  assert.deepEqual(column('trendDealDetail'),[detail])
  await tap('trendFocus',{'data-id':a.page.profile.id})
  assert.deepEqual(column('trendDealDetail'),[])
  assert.ok(ui.all().some(n=>n.attr?.id==='scoreTrend'))
})

test('线下战绩按天列出同桌、把数和结算，筛选后从详情回原位，管理始终针对本人全部战绩',{
  skip:existsSync(join(tools,'wcc')) ? false : '未安装微信开发者工具编译器'
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const ui=screen(context.$gwx(template),a)
  const tap=(name,match)=>ui.use('bindtap',name,match)
  const count=cls=>ui.all().filter(n=>n.attr?.class===cls).length
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'1200')
  table.advance(140001)
  await table.legacyTea(b,'80')
  await a.page.call('end',{code})
  for(const [i,value] of ['30.25','0'].entries()){
    table.advance(i===0?86400000:180000)
    const room=await a.page.call('create',{key:'history-preview-case-'+i})
    await b.join(room.code)
    if(i===0)await b.pay(a.page.profile.id,value)
    else await table.legacyTea(b,'1')
    await b.page.call('end',{code:room.code})
  }
  await a.page.refresh()
  await tap('home')
  const states=a.requests.filter(r=>r==='state').length
  await tap('openSheet',{'data-sheet':'history'})
  await a.page.historyLoading
  assert.equal(count('historyDay'),2)
  assert.equal(count('past'),3)
  assert.equal(a.page.data.total,'-889.75')
  assert.deepEqual(Array.from(a.page.data.historyTabs,r=>r.count),[3,1,1,1])
  assert.equal(a.requests.filter(r=>r==='state').length-states,3)
  const oldest=a.page.data.historyRows.at(-1)
  assert.equal(oldest.score,'-920')
  assert.equal(oldest.handCount,2)
  for(const other of [b,c,d])assert.ok(oldest.peers.includes(other.page.profile.name))
  await tap('filterHistory',{'data-filter':'loss'})
  assert.equal(count('past'),1)
  a.page.historyScroll({detail:{scrollTop:128}})
  await tap('past',{'data-code':code})
  await tap('openTrend')
  assert.equal(a.page.data.trend.last,2)
  await tap('closeTrend')
  await tap('backToHistory')
  assert.equal(a.page.data.historyFilter,'loss')
  assert.equal(a.page.data.historyTop,128)
  assert.equal(count('past'),1)
  await tap('toggleHistoryManagement')
  assert.equal(count('deleteRecord'),3)
  assert.equal(count('past'),0)
  await tap('removeHistory',{'data-code':code})
  assert.equal(a.page.data.total,'+30.25')
  assert.equal(count('deleteRecord'),2)
  await tap('removeHistory',{class:'clearHistory'})
  assert.equal(count('historyEmpty'),1)
  assert.equal(count('clearHistory'),0)
  assert.equal((await b.page.call('history')).list.length,3)
})

test('线下记分房通过报销控件代记、查看实结和撤销', {
  skip:!existsSync(join(tools,'wcc'))
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const ui=screen(context.$gwx(template),a)
  await ui.use('bindtap','openSheet',{'data-sheet':'expense'})
  await ui.use('bindtap','chooseCategory',{'data-category':'外卖'})
  await ui.use('bindinput','input',{'data-field':'amount'},'200')
  await ui.use('bindchange','choosePayer',{},3)
  await ui.use('bindtap','send',{'data-mode':'expense'})
  assert.equal(a.page.data.sheet,'bill')
  const [entry]=a.page.data.room.bill.entries
  assert.equal(entry.payer,d.page.profile.id)
  assert.equal(entry.category,'外卖')
  const settlements=()=>ui.all().filter(n=>n.attr?.class?.startsWith('settledScore ')).map(n=>n.children.join(''))
  assert.deepEqual(settlements(),['-50','-50','-50','+150'])
  assert.deepEqual(settlements(),Array.from(a.page.data.room.bill.rows,r=>r.final))
  await ui.use('bindtap','toggleBillRow',{'data-id':entry.payer})
  const steps=()=>ui.all().filter(n=>n.attr?.class?.startsWith('billStep')).map(n=>Array.from(n.children,c=>c.children.join('')))
  assert.deepEqual(steps(),[['牌局输赢','0'],['战绩','0'],['差额分摊','-50'],['垫付返还','+200'],['实结','+150']])
  await ui.use('bindtap','toggleBillRow',{'data-id':entry.payer})
  assert.deepEqual(steps(),[])
  await ui.use('bindtap','cancelExpense',{'data-id':entry.id})
  assert.ok(ui.all().some(n=>n.children?.includes('已撤销')))
  assert.equal(a.page.data.room.bill.total,'0')
  assert.deepEqual(settlements(),['0','0','0','0'])
})

test('本人头像和昵称共用独立的资料按钮，不能被整行记分拦截，其他牌友仍能记分', {
  skip:!existsSync(join(tools,'wcc'))
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b]=await table.four()
  const ui=screen(context.$gwx(template),b)
  const calls=[]
  b.navigateTo=opts=>calls.push(opts)
  for(const avatar of ['','p1']){
    await b.page.call('saveprofile',{name:'本人',gender:'private',avatar})
    await b.page.refresh()
    const seat=ui.all().filter(n=>n.attr?.class==='seat')[1]
    assert.ok(!flatten(seat).some(n=>n.attr?.bindtap==='score'))
    const button=flatten(seat).find(n=>n.tag==='wx-button' && n.attr?.['data-sheet']==='profile')
    assert.ok(button)
    assert.ok(flatten(button).some(n=>n.attr?.class?.startsWith('avatar')))
    assert.ok(flatten(button).some(n=>n.children?.includes('本人')))
    await ui.use('bindtap','openSheet',{'data-sheet':'profile'})
    assert.equal(calls.at(-1).url,'/pages/profile/profile')
    assert.equal(b.page.data.sheet,'')
  }
  assert.equal(calls.length,2)
  calls[1].fail()
  assert.match(b.page.data.error,/个人资料/)
  await ui.use('bindtap','score',{'data-id':a.page.profile.id})
  assert.equal(b.page.data.sheet,'score')
  b.page.closeSheet()
  await a.page.end()
  await idle(a.page)
  await b.page.refresh()
  assert.ok(b.page.data.room.closed)
  await ui.use('bindtap','openSheet',{'data-sheet':'profile'})
  assert.equal(calls.length,3)
  assert.equal(calls[2].url,'/pages/profile/profile')
  assert.ok(!ui.all().some(n=>n.attr?.class==='giveScore'))
})

test('结算页突出个人实际收付，保留头像、逐人展开和转账方向，观战无个人数字', {
  skip:!existsSync(join(tools,'wcc'))
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'100')
  await a.page.call('spectate',{code,target:d.page.profile.id})
  const check=(device)=>{
    const ui=screen(context.$gwx(template),device)
    const nodes=cls=>ui.all().filter(n=>n.attr?.class?.split(' ').includes(cls))
    const text=cls=>nodes(cls).map(n=>n.children.join(''))
    return {ui,nodes,text}
  }
  const {ui,nodes,text}=check(a)
  await ui.use('bindtap','openSheet',{'data-sheet':'bill'})
  assert.deepEqual(text('billDirection'),['预计应付'])
  assert.equal(nodes('billTile').length,0)
  assert.equal(nodes('billArt').length,0)
  assert.deepEqual(text('billAmount'),['100'])
  assert.equal(nodes('planRow').length,0)
  await a.page.call('end',{code})
  for(const user of [a,b,c,d]){
    await user.page.refresh()
    assert.equal(user.page.data.sheet,'bill')
  }
  assert.deepEqual(text('billDirection'),['我应付'])
  assert.deepEqual(check(b).text('billDirection'),['我应收'])
  assert.deepEqual(check(c).text('billDirection'),['无需收付'])
  assert.equal(check(d).nodes('billLead').length,0)
  assert.equal(nodes('billAvatar').length,3)
  assert.deepEqual(text('billFinal'),['-100','+100','0'])
  assert.equal(nodes('involved').length,1)
  assert.ok(ui.all().findIndex(n=>n.attr?.class==='planRow involved') < ui.all().findIndex(n=>n.attr?.class==='billOverview'))
  assert.equal(check(c).nodes('involved').length,0)
  assert.equal(check(c).nodes('planArrow').length,1)
  assert.equal(check(d).nodes('planArrow').length,1)
  assert.equal(nodes('planArrow').length,1)
  assert.ok(!ui.all().some(n=>n.children?.includes('点开可看计算过程') || n.children?.includes('正数收 · 负数付')))
  await ui.use('bindtap','toggleBillRow',{'data-id':b.page.profile.id})
  assert.equal(nodes('up').length,1)
  await ui.use('bindtap','closeSheet')
  assert.equal(a.page.data.sheet,'')
})

test('报销快捷撤销按权限显示，多笔先选择，确认只撤选中一笔，散场只读',{
  skip:!existsSync(join(tools,'wcc'))
},async t=>{
  const context={window:{},console}
  vm.runInNewContext(execFileSync(join(tools,'wcc'),[template],options),context)
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const render=context.$gwx(template)
  const [host,author,payer,observer]=[a,b,c,d].map(device=>screen(render,device))
  const shortcuts=ui=>ui.all().filter(n=>n.attr?.bindtap==='undoExpense')
  const code=a.page.data.room.code
  assert.equal(shortcuts(host).length,0)
  await a.page.call('spectate',{code,target:d.page.profile.id})
  const add=async (who,amount)=>who.page.call('expense',{code,to:c.page.profile.id,amount,category:'外卖',key:'expense-number-'+amount})
  await add(b,'30')
  await add(a,'60')
  for(const device of [a,b,c,d])await device.page.refresh()
  assert.deepEqual([host,author,payer,observer].map(ui=>shortcuts(ui).length),[1,1,0,0])
  await host.use('bindtap','undoExpense')
  assert.equal(a.page.data.sheet,'undoExpense')
  assert.equal(host.all().filter(n=>n.attr?.bindtap==='cancelExpense').length,2)
  const choose=()=>host.use('bindtap','cancelExpense',{'data-id':'expense-number-30'})
  a.confirm=false
  await choose()
  assert.equal(a.page.data.room.bill.total,'90')
  assert.ok(!a.requests.includes('cancelexpense'))
  a.confirm=true
  await choose()
  assert.equal(a.page.data.sheet,'')
  assert.equal(a.toast,'已撤销报销')
  assert.equal(a.page.data.room.bill.total,'60')
  assert.deepEqual(a.page.data.room.bill.rows.map(r=>r.final),['-20','-20','+40'])
  await b.page.refresh()
  assert.equal(shortcuts(author).length,0)
  await host.use('bindtap','openSheet',{'data-sheet':'bill'})
  assert.ok(host.all().some(n=>n.children?.includes('已撤销')))
  await host.use('bindtap','undoExpense',{class:'undoExpense billUndo'})
  assert.equal(a.page.data.sheet,'bill')
  assert.equal(a.page.data.room.bill.total,'0')
  assert.equal(shortcuts(host).length,0)
  await add(b,'15')
  a.page.showRoom(await a.page.call('end',{code}))
  assert.equal(shortcuts(host).length,0)
  assert.ok(!host.all().some(n=>n.attr?.bindtap==='cancelExpense'))
})
