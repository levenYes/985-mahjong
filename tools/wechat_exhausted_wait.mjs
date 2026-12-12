// Replay a synthetic visible state after the real first discard. No live room writes.
export default async function exhaustedWait({m,table,shot,wait,until}){
  await m.evaluate(()=>{
    const p=getCurrentPages().slice(-1)[0]
    p.onHide()
    p.active=true
    p.setData({showAutoDiscardButton:true,sheet:'',motionStage:'',exchangeFaces:null})
    p.highlight=-1
    p.choosingRiichi=false
    const hand=['1m','1m','2m','2m','3p','3p','4p','4p','5s','5s','6s','6s','east']
    p.g={...p.g,phase:'turn',actor:1,turn:1,drawn:null,options:[],results:[],event:{},indicators:[],
      eventNumber:62,players:p.g.players.map((player,i)=>({
        ...player,riichi:false,melds:[],river:i===1||i===2?['east']:[],hand:i?player.hand:hand
      }))}
    p.render()
  })
  await (await until(()=>table.$('.auto-discard'),'自动摸打按钮')).tap()
  await until(async()=> (await table.data()).autoDiscardOn,'自动摸打已开启')
  await shot('one-left')
  await m.evaluate(()=>{
    const p=getCurrentPages().slice(-1)[0]
    p.g={...p.g,actor:0,turn:0,drawn:'south',eventNumber:64}
    p.g.players[3].river=['east']
    p.g.players[0].hand.push('south')
    p.render()
  })
  await shot('exhausted')
  await wait(1700)
  await until(async()=>{
    const s=await table.data()
    return !s.autoDiscardOn && !s.autoDiscardAvailable && s.hand.length===14 &&
      s.hand[13].tile==='south' && s.readyHint?.total===0
  },'停止自动摸打并保留南风',3000)
  await (await table.$$('.stone'))[12].tap()
  await until(async()=>{
    const s=await table.data()
    return s.readyHint?.total===3 && s.readyHint.cards[0].tile==='south'
  },'手动选东风后改听南风')
  await shot('new-wait')
  console.log('听口耗尽已关闭自动摸打，南风未打出，选东风后南风未见 3 张')
}
