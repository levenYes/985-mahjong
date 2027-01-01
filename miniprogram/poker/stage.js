const {madeHand}=require('./view')

// The final snapshot also contains the cards still to be dealt. During
// an all-in, expose only the hand value for the current public street.
function streetAt(room,count) {
  const {board,holes}=room.hand
  const pocket=holes[room.me]||[]
  const runout={count,street:count===0?'翻牌前':count===3?'翻牌':count===4?'转牌':'河牌'}
  return {runout,previousMade:count<5 && pocket.length?madeHand([...pocket,...board.slice(0,count)]):''}
}

// Only the visible layers wait for a card or a chip. Do not delay a request,
// a clock sync, or the server ledger. One render owns all its callbacks.
function clearStage() {
  return {motion:null,runout:null,controlsPending:false,banking:false,previousMade:''}
}

function stageActions() {
  return {
    stopMotion() {
      for(const timer of this.stageTimers||[])clearTimeout(timer)
      this.stageTimers=[]
      this.latestMotion=null
    },
    paint(patch,motion,start) {
      if(motion===undefined) {
        if(Object.keys(patch).some(k=>this.data[k]!==patch[k]))this.setData(patch)
        return
      }
      this.stopMotion()
      const room=patch.room||this.data.room
      // A late response must never hide a live decision in its last seconds.
      const urgent=room?.options && this.turnUntil && this.turnUntil-Date.now()<(motion?.controlsAt||0)+3000
      if(urgent)motion=null
      const current=()=>this.active && this.latestMotion===motion
      const later=(at,fn)=>this.stageTimers.push(setTimeout(()=>{if(current())fn()},at))
      this.latestMotion=motion
      Object.assign(patch,{motion,runout:null,controlsPending:!!motion?.controlsAt,banking:!!motion?.poolAt,
        previousMade:motion?.faceAt&&this.data.room?.number===room?.number?this.data.v.made||'':''})
      if(motion?.runout)Object.assign(patch,streetAt(room,motion.board.findIndex(Boolean)))
      this.setData(patch,()=>{
        if(!current())return
        if(!urgent)start()
        if(!motion)return
        if(motion.botAfter && this.data.v.botTurn) {
          this.botUntil=Math.max(this.botUntil,Date.now()+motion.botAfter+600)
          this.schedule()
        }
        if(motion.controlsAt)later(motion.controlsAt,()=>{
          this.setData({controlsPending:false,runout:null})
          if(this.data.v.done)this.armNext()
        })
        if(motion.poolAt)later(motion.poolAt,()=>this.setData({banking:false}))
        if(motion.runout) {
          for(const last of [2,3,4]) {
            const card=motion.board[last]
            if(!card)continue
            const at=card.faceUp?motion.faceAt:card.flip+101
            later(at,()=>this.setData(streetAt(room,last+1)))
          }
        } else if(motion.faceAt && patch.previousMade)later(motion.faceAt,()=>this.setData({previousMade:''}))
        later(motion.until,()=>{
          this.stopMotion()
          this.setData(clearStage())
        })
      })
    }
  }
}

module.exports={stageActions,clearStage}
