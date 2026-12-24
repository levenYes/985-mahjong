module.exports = {
  startRoom() {
    if (this.data.waiting && this.data.host && this.data.allReady) return this.confirmBots('mjstart',this.data.emptySeats)
  },
  confirmBots(action,count) {
    if (!count) return this.send(action,{})
    const mixed=count<=2 && !this.data.blood && !this.data.practiceRoom
    this.openChoice({rematch:action==='mjrematch',title:mixed?'选择补位机器人':'由 '+count+' 位机器人补齐？',
      content:(action==='mjrematch'?'全员确认后立即开新桌。\n':'')+(4-count)+' 位真人和 '+count+' 位机器人'+(mixed?'\n本场统一使用所选档位，开局后固定。':'一起打牌。'),
      ...(mixed?{botLevel:'easy',botLevels:[
        {value:'easy',label:'降级'},{value:'classic',label:'初代'},
        {value:'terminator',label:'终结者'},{value:'tianjiang',label:'天降'}
      ]}:{}),
      cancelText:'再等等',confirmText:action==='mjstart'?'确认开局':'确认续桌'},botLevel=>{
      if (!this.active || !this.data.host) return
      if (action==='mjstart' && (!this.data.waiting || !this.data.allReady)) return
      if (action==='mjrematch' && !this.canRematch()) return
      const current=action==='mjstart' ? this.data.emptySeats : 4-this.data.rematch.total
      if (current!==count) return this.confirmBots(action,current)
      return this.send(action,{confirmedBots:count,...(mixed?{botLevel}:{})})
    })
  },

  canRematch() {
    return this.active && !this.checkingExit && !this.sending && !this.leftRoom && !this.redirecting && !this.returning &&
      this.g?.matchFinished && this.data.rematch && !this.data.rematch.mine
  },
  rematch() {
    if (!this.canRematch()) return
    const {host,practiceRoom,rematch}=this.data
    if (practiceRoom) return this.send('mjrematch',{})
    if (host && rematch.total<4) return this.confirmBots('mjrematch',4-rematch.total)
    const id=this.id
    this.openChoice({rematch:true,title:'和原班牌友再来一场？',
      content:'全员确认后立即开新桌，开局后不能中途离桌。',
      cancelText:'取消',confirmText:'确认续桌'},()=>{
      if (this.id===id && this.canRematch()) return this.send('mjrematch',{})
    })
  },
}
