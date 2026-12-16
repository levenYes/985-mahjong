// Only the server decides the outcome. Display its remaining time locally,
// without issuing a vote on timeout or resetting the deadline on a late poll.
module.exports=notify=>({
  updateDissolve(vote) {
    if (this.watchMode || this.replayRound || vote===undefined) return
    const old=this.data.dissolveConsent
    if (!vote && !old || old && vote && old.revision>vote.revision) return
    if (vote?.proposal) {
      const deadline=Date.now()+vote.remainingMs
      this.dissolveEnd=vote.proposal===old?.proposal ? Math.min(this.dissolveEnd,deadline) : deadline
      this.tickDissolve()
    } else {
      clearTimeout(this.dissolveTimer)
      if (old?.proposal && vote?.rejected)
        notify(old.owner && this.data.roomAction==='mjdissolvevote'?'已撤回解散申请':'有牌友拒绝，房间保留')
      if (old?.proposal && vote?.rosterChanged)
        notify('座位有变化，申请已取消')
    }
    if (!vote || vote.revision!==old?.revision) this.setData({dissolveConsent:vote})
  },
  tickDissolve() {
    clearTimeout(this.dissolveTimer)
    const ms=Math.max(0,this.dissolveEnd-Date.now()), seconds=Math.ceil(ms/1000)
    const dissolveClock=seconds ? Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0') : ''
    if (dissolveClock!==this.data.dissolveClock) this.setData({dissolveClock})
    if (seconds && this.active && !this.leftRoom)
      this.dissolveTimer=setTimeout(()=>this.tickDissolve(),ms-(seconds-1)*1000)
  },
  requestDissolve() {
    const vote=this.data.dissolveConsent
    if (!vote || vote.proposal || this.sending || this.watchMode || this.replayRound) return
    const fill=this.data.waiting ? this.data.emptySeats : this.socialSeats?.some(id=>!id)
    const detail=(fill?'空位和机器人默认同意。':'')+(this.data.drawConsent?.proposal?'将取消当前流局申请。':'')
    this.openChoice({title:'申请解散房间？',content:'全桌同意立即解散，一人拒绝就继续。3 分钟未响应视为同意。'+detail+'保留已结算战绩，未结算的一局不计分。',
      confirmText:'发起申请',danger:true},()=>{
      if (!this.active || this.data.dissolveConsent?.revision!==vote.revision) return
      this.setData({sheet:''})
      return this.send('mjdissolverequest',{revision:vote.revision})
    })
  },
  voteDissolve(e) {
    const {proposal,decision}=e.currentTarget.dataset
    const vote=this.data.dissolveConsent
    if (!this.active || this.watchMode || this.replayRound || this.sending || !proposal ||
        proposal!==vote?.proposal || !['agree','reject'].includes(decision) ||
        (vote.mine && decision==='agree')) return
    if (Date.now()>=this.dissolveEnd || this.data.syncError) return this.resync()
    return this.send('mjdissolvevote',{proposal,agree:decision==='agree'})
  },
})
