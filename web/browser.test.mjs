import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright-core'
import { localTable,idle } from '../test/local-room.mjs'

async function setup(t){
  const api=await localTable(t)
  const dist=await mkdtemp(join(tmpdir(),'score985-browser-'))
  t.after(()=>rm(dist,{recursive:true,force:true}))
  execFileSync(process.execPath,[fileURLToPath(new URL('./build.mjs',import.meta.url)),dist])
  const http=createServer(async(req,res)=>{
    try{
      const path=new URL(req.url,'http://localhost').pathname.replace(/^\/985-score\//,'')
      if(path.startsWith('api/')){
        let body='';for await(const part of req)body+=part
        const r=await fetch(api.api()+path.slice(4),{method:'POST',body,headers:{'content-type':'application/json','x-demo-session':req.headers['x-demo-session']||''}})
        res.writeHead(r.status,{'content-type':'application/json'});res.end(await r.text());return
      }
      if(!/^[\w.-]*$/.test(path)) throw Error()
      const file=path || 'index.html',ext=file.split('.').pop()
      const data=await readFile(join(dist,file))
      res.writeHead(200,{'content-type':{js:'text/javascript',css:'text/css',html:'text/html',png:'image/png'}[ext]});res.end(data)
    }catch{res.writeHead(404);res.end()}
  })
  http.listen(0,'127.0.0.1');await once(http,'listening')
  t.after(()=>new Promise(ok=>{http.close(ok);http.closeAllConnections()}))
  const safari=process.env.WEB_ENGINE==='webkit'
  const browser=await (safari?webkit:chromium).launch(safari?{}:{executablePath:process.env.CHROME_EXECUTABLE || undefined})
  t.after(()=>browser.close())
  const url='http://127.0.0.1:'+http.address().port+'/985-score/'
  const errors=[]
  async function device(width=390){
    const ctx=await browser.newContext({viewport:{width,height:820},permissions:safari?[]:['clipboard-read','clipboard-write']})
    const p=await ctx.newPage();p.setDefaultTimeout(4500)
    p.on('pageerror',e=>{errors.push(e.message);t.diagnostic(e.message)})
    return p
  }
  return {api,device,url,errors}
}
const click=(p,text)=>p.getByRole('button',{name:text,exact:true}).click()
const sheet=(p)=>p.locator('.modal')
async function joinRoom(p,link){
  await p.goto(link);await click(p,'加入')
  await p.locator('.roomNo').waitFor()
}
async function pay(p,id,amount,action){
  await p.locator('button[data-id="'+id+'"]').first().click()
  const name=action ? '' : await p.locator('.seatMain[data-id="'+id+'"] .who > span').first().textContent()
  await sheet(p).locator('input').fill(amount)
  await click(p,action || '给'+name+' '+amount+' 分');await sheet(p).waitFor({state:'hidden'})
}

test('三个独立网页与小程序四人同桌：邀请、双向记分、分把、筛选、结算、刷新、结场与历史',async t=>{
  const {api,device,url,errors}=await setup(t),host=api.device()
  await host.boot();await host.page.create()
  const link=url+host.page.inviteQuery()
  const [a,b,c]=await Promise.all([device(320),device(390),device(1100)])
  await Promise.all([a,b,c].map(p=>joinRoom(p,link)))
  await host.page.refresh();assert.equal(host.page.data.room.seats.length,4)
  // Both side actions fill the resized row across phone and desktop widths.
  for(const player of [a,b,c]){
    const target=player.locator('.seatMain[data-id="'+host.page.profile.id+'"]')
    const plus=player.locator('.giveScore[data-id="'+host.page.profile.id+'"]')
    const edit=player.locator('.edit')
    assert.equal(await player.locator('header').isVisible(),false)
    assert.equal(await player.locator('.room > :first-child').getAttribute('class'),'roomTop')
    const teaHeight=await player.locator('.tableTools').evaluate(el=>el.getBoundingClientRect().height)
    const rpx=await player.locator('.tea').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)/32)
    assert.ok(Math.abs(teaHeight-117.76*rpx)<2, '茶水整栏含边框高 117.76rpx')
    const opponentLabel=await player.locator('.tableTools .filterControl').boundingBox()
    const switchLabel=await player.locator('.settlementControl').boundingBox()
    const teaButton=await player.locator('.tea').boundingBox()
    const roomLabel=player.locator('.roomLabel')
    assert.equal(await roomLabel.innerText(),'房号')
    assert.equal(await player.locator('.roomTop button').count(),0)
    const teaLabel=await player.locator('.tea > span').first().boundingBox()
    assert.ok(Math.abs((await roomLabel.boundingBox()).x-teaLabel.x)<=1)
    assert.ok(Math.abs(opponentLabel.x-switchLabel.x)<1 && switchLabel.y+switchLabel.height<=opponentLabel.y+1)
    assert.ok(teaButton.x+teaButton.width<=switchLabel.x+1 && switchLabel.x+switchLabel.width<=player.viewportSize().width)
    assert.ok(Math.abs(opponentLabel.height+switchLabel.height-teaHeight)<=2,'两个开关平分原茶水栏的高度')
    for(const button of [target,plus,edit]){
      const box=await button.boundingBox()
      assert.ok(Math.abs(box.height-56.1)<0.2,'成员行和右侧按钮高度应为 56.1px，实测 '+box.height)
      await button.click({position:{x:Math.floor(box.width/2),y:box.height-4}})
      await sheet(player).locator('input').waitFor()
      assert.equal(await sheet(player).locator('input').getAttribute('data-field'),button===edit?'nameInput':'amount')
      await click(player,'取消')
    }
  }
  const guestId=await a.locator('.playerRow:has(.edit) .seatMain').getAttribute('data-id')
  await a.locator('.edit').click()
  await sheet(a).locator('input').fill('南风')
  await click(a,'确认');await a.locator('.who').filter({hasText:'南风'}).waitFor()
  await pay(a,host.page.profile.id,'6.5')
  await host.page.refresh()
  assert.equal(host.page.data.room.seats.find(s=>s.id===guestId).points,-650)
  const opponentsSwitch=a.getByRole('switch',{name:'隐藏我自己'})
  await opponentsSwitch.check()
  assert.equal(await a.locator('.playerRow').count(),3)
  assert.equal(await a.locator('.edit').count(),0)
  await a.locator('.tableTools .ownScores').getByText('-6.5',{exact:true}).first().waitFor()
  const box=async selector=>a.locator(selector).boundingBox()
  const [tea,own,switches]=await Promise.all(['.tea','.ownScores','.toolSwitches'].map(box))
  assert.ok(own.x>=tea.x+tea.width-1 && switches.x>=own.x+own.width-1 && own.y>=tea.y && own.y+own.height<=tea.y+tea.height+1)
  assert.equal(await b.locator('.playerRow').count(),4)
  await a.reload()
  await opponentsSwitch.waitFor()
  assert.equal(await opponentsSwitch.isChecked(),true)
  assert.equal(await a.locator('.playerRow').count(),3)
  await opponentsSwitch.uncheck()
  assert.equal(await a.locator('.playerRow').count(),4)
  api.advance(140_001);await host.pay(guestId,'2')
  await pay(b,'tea','3','付')
  await pay(b,'tea','1','退')
  await a.getByText('第 2 把',{exact:true}).waitFor()
  await a.getByRole('switch',{name:'显示结算分'}).check()
  await a.locator('.settledScore').first().waitFor()
  assert.equal(await a.locator('.flow').count(),2)
  if(process.env.SCORE985_ROOM_SCREENSHOT) await a.screenshot({path:process.env.SCORE985_ROOM_SCREENSHOT})
  await a.locator('.flow').filter({hasText:'第 1 把'}).locator('.teaStatus').getByText('免交茶水',{exact:true}).waitFor()
  await a.getByRole('switch',{name:'只看异常茶水'}).check()
  await a.locator('.flow').filter({hasText:'第 2 把'}).waitFor({state:'hidden'})
  await a.getByText('没有异常茶水',{exact:true}).waitFor()
  assert.equal(await a.locator('.flow').count(),0)
  await a.reload();await a.locator('.roomNo').waitFor()
  assert.equal(await a.getByRole('switch',{name:'显示结算分'}).isChecked(),true)
  assert.equal((await a.locator('.playerRow:has(.edit) .who').innerText()).trim(),'南风')
  for(const p of [a,b,c])assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await click(c,'邀请好友')
  if(process.env.WEB_ENGINE==='webkit'){
    await c.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
  }
  await click(c,'复制邀请链接')
  if(process.env.WEB_ENGINE==='webkit'){
    await c.locator('.webShare').waitFor();assert.equal(await c.locator('.webShare').inputValue(),link)
  }else{
    await c.getByText('邀请链接已复制，可以发给牌友。').waitFor()
    assert.equal(await c.evaluate(()=>navigator.clipboard.readText()),link)
  }
  await click(c,'关闭')
  for(const amount of ['4','5','6']) await host.pay(guestId,amount)
  await click(c,'展开其余 1 笔')
  const group=c.locator('.receiptGroup').filter({has:c.getByRole('button',{name:'收起'})})
  assert.deepEqual(await group.locator('.sourceLine > :last-child').allTextContents(),['2 分','4 分','5 分','6 分'])
  await click(c,'收起')
  assert.equal(await c.locator('.bar .primary,.bar .endRoom').count(),0)
  await click(c,'邀请好友');await click(c,'房间设置')
  c.once('dialog',d=>d.accept());await click(c,'结束本场')
  await click(c,'回首页');await c.locator('.summary').click()
  await c.locator('.past').click();await c.getByText('房间已结束',{exact:true}).waitFor()
  await click(c,'展开其余 1 笔')
  assert.equal(await group.locator('.sourceLine').count(),4)
  await host.page.refresh();assert.equal(host.page.data.room.closed,true)
  assert.deepEqual(errors,[])
})

test('网页开房、锁房、错误房号、二维码、掉线重试和回包丢失后恢复，记分不重复',async t=>{
  const {api,device,url,errors}=await setup(t),p=await device(),b=await device()
  await p.goto(url);await click(p,'开房间');await p.locator('.qr').waitFor()
  const code=await p.locator('.roomNo').textContent()
  const qr=await p.locator('.qr').getAttribute('src')
  await click(p,'房间设置')
  await sheet(p).getByRole('switch').check();await click(p,'确认')
  await b.goto(url+'?room='+code);await click(b,'加入');await b.getByText('房间已锁定',{exact:true}).waitFor()
  await sheet(b).locator('input').fill('1');await click(b,'加入')
  await b.getByText('请输入两位房间号',{exact:true}).waitFor()
  await click(p,'邀请好友');await click(p,'已锁房 · 设置');await sheet(p).getByRole('switch').uncheck();await click(p,'确认')
  const chooser=b.waitForEvent('filechooser');await click(b,'识别房间二维码')
  await (await chooser).setFiles({name:'invite.png',mimeType:'image/png',buffer:Buffer.from(qr.split(',')[1],'base64')})
  await b.locator('.roomNo').waitFor()
  const id=await p.locator('.playerRow:has(.edit) .seatMain').getAttribute('data-id')
  await b.locator('button[data-id="'+id+'"]').first().click()
  const recipient=await b.locator('.seatMain[data-id="'+id+'"] .who > span').first().textContent()
  await sheet(b).getByText('给'+recipient+'记分',{exact:true}).first().waitFor()
  await sheet(b).locator('input').fill('0');await click(b,'给'+recipient+' 0 分');await b.getByText('请输入大于零的分数，最多两位小数').waitFor()
  await sheet(b).locator('input').fill('4')
  await b.route('**/api/transfer',r=>r.abort(),{times:1})
  await click(b,'给'+recipient+' 4 分');await b.getByRole('button',{name:'重试',exact:true}).waitFor()
  await b.reload();await b.getByRole('button',{name:'重试',exact:true}).waitFor()
  await b.route('**/api/transfer',async r=>{await r.fetch();await r.abort()},{times:1})
  await Promise.all([b.waitForEvent('requestfailed',r=>r.url().endsWith('/api/transfer')),click(b,'重试')]);await b.reload()
  await b.locator('.playerRow:has(.edit) .scoreNegative').getByText('-4',{exact:true}).waitFor()
  assert.equal(await b.locator('.receiptGroup').count(),1)
  assert.equal(await b.locator('.modal').count(),0)
  await click(b,'退出房间');await click(b,'回到房间 '+code);await b.locator('.roomNo').waitFor()
  assert.equal(await b.locator('.playerRow').count(),2)
  const native=api.device();await native.boot()
  native.scanResult='https://www.liwenye.cn/985-score/?room='+code
  native.page.scan();await idle(native.page)
  assert.equal(native.page.data.room.seats.length,3)
  assert.deepEqual(errors,[])
})

test('四个独立网页：人数上限、四方并发交分、退款上限和闲置关房',async t=>{
  const {device,url,api,errors}=await setup(t)
  const [a,b,c,d]=await Promise.all([device(360),device(),device(),device()])
  await a.goto(url);await click(a,'开房间');await a.locator('.qr').waitFor()
  const code=await a.locator('.roomNo').textContent(),link=url+'?room='+code
  await click(a,'房间设置');await sheet(a).locator('input[type=text]').fill('2');await click(a,'确认')
  await joinRoom(b,link);await c.goto(link);await click(c,'加入');await c.getByText('房间已满',{exact:true}).waitFor()
  await click(a,'邀请好友');await click(a,'房间设置');await sheet(a).locator('input[type=text]').fill('4');await click(a,'确认')
  await click(c,'加入');await c.locator('.roomNo').waitFor();await joinRoom(d,link)
  const pages=[a,b,c,d]
  const ids=await Promise.all(pages.map(p=>p.locator('.playerRow:has(.edit) .seatMain').getAttribute('data-id')))
  await Promise.all(pages.map((p,i)=>pay(p,ids[(i+1)%4],String(i+1))))
  await d.locator('.who').nth(3).waitFor()
  await pay(a,'tea','2','付')
  await b.locator('button[data-id=tea]').click();await sheet(b).locator('input').fill('3')
  await click(b,'退');await b.getByText('茶水余额不足',{exact:true}).waitFor();await click(b,'取消')
  const points=await a.locator('.score').allTextContents()
  assert.deepEqual(points,['1','-1','-1','-1'])
  assert.equal(await a.locator('.teaTotal').textContent(),'2')
  api.advance(60*60*1000+1)
  await a.getByText('房间已结束',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
})

test('网页管理个人战绩：取消、单删、清空、首页统计和跨端同桌隔离', async t=>{
  const {api,device,url,errors}=await setup(t)
  const host=api.device(),p=await device(320)
  await host.boot()
  const codes=[]
  for(const amount of ['3','5']){
    await host.page.create();host.page.closeSheet()
    codes.push(host.page.data.room.code)
    await joinRoom(p,url+host.page.inviteQuery())
    await host.page.refresh()
    const guest=host.page.data.room.seats.find(s=>!s.isMe)
    await host.pay(guest.id,amount)
    await api.post('end',{code:host.page.data.room.code},host.page.profile.token)
    await host.page.refresh();await host.page.home()
  }
  await click(p,'回首页')
  const summary=p.locator('.summary')
  await summary.getByText('近 2 场',{exact:true}).waitFor()
  assert.match(await summary.innerText(),/近 2 场[\s\S]*胜 2[\s\S]*\+8 分/)
  await summary.click();await click(p,'管理')
  async function confirmButton(button,accept){
    const message=p.waitForEvent('dialog').then(async d=>{
      const text=d.message();if(accept) await d.accept();else await d.dismiss()
      return text
    })
    await button.click()
    return message
  }
  const single=p.locator('.deleteRecord[data-code="'+codes[0]+'"]')
  assert.match(await confirmButton(single,false),/房间 .*\+3 分/)
  assert.equal(await p.locator('.historyRow').count(),2)
  await confirmButton(single,true);await single.waitFor({state:'detached'})
  assert.match(await summary.innerText(),/近 1 场[\s\S]*胜 1[\s\S]*\+5 分/)
  const clear=p.getByRole('button',{name:'清空我的战绩',exact:true})
  assert.match(await confirmButton(clear,false),/当前的 1 场/)
  assert.equal(await p.locator('.historyRow').count(),1)
  await confirmButton(clear,true);await clear.waitFor({state:'detached'})
  assert.equal(await p.locator('.historyRow').count(),0)
  await click(p,'关闭');await p.reload()
  await p.getByRole('button',{name:/战绩.*近 0 场.*胜 0.*0 分/}).waitFor()
  assert.equal((await host.page.call('history')).list.length,2)
  assert.deepEqual(errors,[])
})

test('四人同桌按920封顶：无茶水与有茶水的括号分、实时分和历史回看', async t=>{
  const {api,device,url,errors}=await setup(t)
  const [a,b,c]=Array.from({length:3},()=>api.device())
  await Promise.all([a,b,c].map(player=>player.boot()))
  await a.page.create();a.page.closeSheet()
  const code=a.page.data.room.code
  await b.join(code);await c.join(code)
  const d=await device()
  await joinRoom(d,url+a.page.inviteQuery())
  await d.getByRole('switch',{name:'显示结算分'}).check()
  async function checkScores(raw,settled){
    await d.locator('.settledScore').first().getByText('（'+settled[0]+'）',{exact:true}).waitFor()
    assert.deepEqual(await d.locator('.score').allTextContents(),raw)
    assert.deepEqual(await d.locator('.settledScore').allTextContents(),settled.map(s=>'（'+s+'）'))
    await a.page.refresh()
    assert.deepEqual(Array.from(a.page.data.room.seats,s=>s.settlementScore),settled)
  }
  await c.pay(a.page.profile.id,'1200')
  await pay(d,b.page.profile.id,'400')
  await checkScores(['1200','400','-1200','-400'],['+990','+330','-920','-400'])
  await a.pay(b.page.profile.id,'200')
  await a.pay(c.page.profile.id,'100')
  await pay(d,'tea','200','付')
  const raw=['900','600','-1100','-600'], settled=['+852','+568','-920','-500']
  await checkScores(raw,settled)
  await click(d,'邀请好友');await click(d,'房间设置')
  d.once('dialog',dialog=>dialog.accept());await click(d,'结束本场')
  await click(d,'回首页')
  await d.getByRole('button',{name:/战绩.*近 1 场.*胜 0.*-500 分/}).click()
  await d.locator('.past').filter({hasText:'-500 分'}).click()
  for(const [player,total,wins] of [[a,'+852',1],[b,'+568',1],[c,'-920',0]]){
    await player.page.loadHistory()
    assert.equal(player.page.data.history[0].score,total)
    assert.equal(player.page.data.total,total)
    assert.equal(player.page.data.wins,wins)
  }
  await checkScores(raw,settled)
  assert.deepEqual(errors,[])
})

test('网页长按旧流水补交茶水并同步到小程序，退款入口不出现在补交框',async t=>{
  const {api,device,url}=await setup(t), a=api.device()
  await a.boot(); await a.page.create();a.page.closeSheet()
  const p=await device()
  await joinRoom(p,url+a.page.inviteQuery())
  await a.page.refresh()
  const guest=a.page.data.room.seats.find(s=>!s.isMe)
  await a.pay(guest.id,'38')
  api.advance(140001)
  await a.pay(guest.id,'1')
  const row=p.locator('.flow').filter({hasText:'第 1 把'})
  await p.locator('.flow').filter({hasText:'第 2 把'}).waitFor()
  await row.locator('.flowTitle').hover()
  await p.mouse.down()
  try { await p.getByRole('button',{name:'补交茶水',exact:true}).waitFor() } finally {await p.mouse.up()}
  assert.equal(await p.getByRole('button',{name:'退',exact:true}).count(),0)
  await sheet(p).locator('input').fill('1.25')
  await click(p,'补交茶水')
  await sheet(p).waitFor({state:'hidden'})
  await row.getByText(/· 补交/).waitFor()
  await a.page.refresh()
  assert.equal(a.page.data.room.tea,125)
  assert.deepEqual(Array.from(a.page.data.room.hands,h=>[h.number,h.teaPaid]),[[2,false],[1,true]])
  await row.getByText('少交 1.75 分',{exact:true}).first().waitFor()
  await click(p,'补足 1.75 分')
  await row.locator('.teaStatus').getByText('已交茶水',{exact:true}).waitFor()
  assert.equal(await row.getByRole('button',{name:/补足/}).count(),0)
  assert.ok(await row.locator('.handTime').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=12))
  await a.page.refresh()
  assert.equal(a.page.data.room.tea,300)
})

test('网页版本人收到 38 分，点击「交茶水 3 分」直接记入本把',async t=>{
  const {api,device,url}=await setup(t), host=api.device()
  await host.boot();await host.page.create();host.page.closeSheet()
  const p=await device()
  await joinRoom(p,url+host.page.inviteQuery());await host.page.refresh()
  const guest=host.page.data.room.seats.find(s=>!s.isMe)
  await host.pay(guest.id,'38')
  await click(p,'交茶水 3 分')
  await p.locator('.handTitle').getByText(/已交茶水/).waitFor()
  assert.equal(await p.locator('.quickTea').count(),0)
  assert.equal(await sheet(p).count(),0)
  await host.page.refresh()
  assert.equal(host.page.data.room.tea,300)
  assert.equal(host.page.data.room.seats.find(s=>s.id===guest.id).points,3500)
})

test('房主长按成员可取消或确认转观战，观战端收起编辑框并可继续查看流水',async t=>{
  const {device,url,errors}=await setup(t),host=await device(),guest=await device()
  await host.goto(url);await click(host,'开房间')
  await host.locator('.qr').waitFor();await click(host,'关闭')
  const code=await host.locator('.roomNo').textContent()
  await joinRoom(guest,url+'?room='+code)
  const owner=await host.locator('.playerRow:has(.edit) .seatMain').getAttribute('data-id')
  const spectator=await guest.locator('.playerRow:has(.edit) .seatMain').getAttribute('data-id')
  await pay(guest,owner,'16')
  const row=host.locator('.seatMain[data-id="'+spectator+'"]')
  await row.click();await sheet(host).locator('input').waitFor();await click(host,'取消')
  await guest.locator('.seatMain[data-id="'+owner+'"]').click()
  async function hold(){
    await row.hover();await host.mouse.down()
    try{await host.getByRole('button',{name:'转为观战者',exact:true}).waitFor()}
    finally{await host.mouse.up()}
  }
  await hold();await click(host,'取消');await row.waitFor()
  await hold();await click(host,'转为观战者')
  await row.waitFor({state:'hidden'})
  await guest.getByText('观战中 · 只读',{exact:true}).waitFor()
  assert.equal(await sheet(guest).count(),0)
  assert.equal(await guest.locator('.giveScore,.edit,.endRoom,.quickTea').count(),0)
  await host.locator('.tea').click();await sheet(host).locator('input').fill('2');await click(host,'付')
  await guest.locator('.teaTotal').getByText('2',{exact:true}).waitFor()
  await guest.reload();await guest.getByText('观战中 · 只读',{exact:true}).waitFor()
  assert.equal(await guest.locator('.playerRow').count(),1)
  assert.ok((await guest.locator('.flow').allTextContents()).join('').includes('16'))
  assert.deepEqual(errors,[])
})

test('网页改名支持中英混排，超限不截断，按回车也不能提交',async t=>{
  const {device,url,errors}=await setup(t)
  const p=await device(320)
  const sent=[]
  p.on('request',req=>{if(req.url().endsWith('/api/rename')) sent.push(req.postDataJSON().name)})
  await p.goto(url)
  await p.locator('.identity').click()
  const input=sheet(p).getByRole('textbox',{name:'昵称'})
  const confirm=sheet(p).getByRole('button',{name:'确认'})
  const tooLong='一二三四五六ABCDEFGH123456'
  await input.fill(tooLong)
  await sheet(p).getByText(/名字过长.*7 个汉字.*14 个半角字符/).waitFor()
  assert.equal(await input.inputValue(),tooLong)
  assert.ok(await confirm.isDisabled())
  await input.press('Enter')
  assert.deepEqual(sent,[])
  const valid='一二三四五六AB'
  await input.fill(valid)
  await confirm.click()
  await sheet(p).waitFor({state:'hidden'})
  assert.deepEqual(sent,[valid])
  await p.reload()
  await p.locator('.nickname').getByText(valid,{exact:true}).waitFor()
  assert.deepEqual(errors,[])
})
