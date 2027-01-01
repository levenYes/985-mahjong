// Only the visible layers wait for a card or a chip. Do not delay a request,
// a clock sync, or the server ledger. One render owns all its callbacks.
function clearStage() {
  return {motion:null,controlsPending:false,banking:false,previousMade:''}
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
      Object.assign(patch,{motion,controlsPending:!!motion?.controlsAt,banking:!!motion?.poolAt,
        previousMade:motion?.faceAt&&this.data.room?.number===room?.number?this.data.v.made||'':''})
      this.setData(patch,()=>{
        if(!current())return
        if(!urgent)start()
        if(!motion)return
        if(motion.botAfter && this.data.v.botTurn) {
          this.botUntil=Math.max(this.botUntil,Date.now()+motion.botAfter+600)
          this.schedule()
        }
        if(motion.controlsAt)later(motion.controlsAt,()=>{
          this.setData({controlsPending:false})
          if(this.data.v.done)this.armNext()
        })
        if(motion.poolAt)later(motion.poolAt,()=>this.setData({banking:false}))
        if(motion.faceAt && patch.previousMade)later(motion.faceAt,()=>this.setData({previousMade:''}))
        later(motion.until,()=>{
          this.stopMotion()
          this.setData(clearStage())
        })
      })
    }
  }
}

module.exports={stageActions,clearStage}
