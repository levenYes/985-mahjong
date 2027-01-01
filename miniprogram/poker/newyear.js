const {clearStage}=require('./stage')

const score=n=>(n>0?'+':'')+n/100
function share(value) {
  if(!value)return '—'
  const {n,d}=value
  // Keep a repeating share exact, e.g. three joint winners each get 1/3.
  return n*10000%d===0 ? (n*100/d)+'%' : n+'/'+d
}

function yearView(status) {
  const {phase,id,version,completed,hands,standings}=status
  const rows=(standings||[]).map(p=>({
    rank:p.rank,me:p.me,name:p.name,net:score(p.score),share:share(p.prize),
    tied:standings.some(other=>other!==p && other.rank===p.rank)
  }))
  const mine=rows.find(row=>row.me)||null
  const action=phase==='ready'?'开始挑战':phase==='complete'?'揭晓排名':'继续第 '+(completed+1)+' 手'
  return {id,version,phase,hands,completed,progress:completed*100/hands,net:score(status.score),action,mine,rows}
}

function yearRead(pending) {
  return {op:'newYear',step:'state',...(pending?{resolve:true,key:pending.key,version:pending.version}:{})}
}

function yearWrite(year,step,key,params) {
  return {op:'newYear',step,key,version:year.version,...(year.id?{id:year.id}:{}),...params}
}

function yearActions(wx) {
  return {
    openYear() {
      const {isYear,busy,loading,uncertain,room}=this.data
      if(isYear||busy||loading||uncertain)return
      const enter=()=>{
        if(!this.active)return
        this.setData({sheet:''})
        wx.navigateTo({url:'/poker/index?event=ny2027'})
      }
      if(!room)return enter()
      this.pauseNext()
      wx.showModal({title:'前往元旦挑战赛？',content:'原桌不会暂停。轮到你时仍按原桌规则计时，超时会自动过牌或弃牌。',
        confirmText:'前往挑战赛',cancelText:'留在原桌',success:r=>{if(r.confirm)enter()}})
    },
    yearPlay(e) {
      const {year,isYear,busy,loading,uncertain,room}=this.data
      if(!isYear||!year||room||busy||loading||uncertain||
         Number(e.currentTarget.dataset.version)!==year.version||year.phase==='revealed')return
      if(year.phase==='ready')return this.send('start')
      if(year.phase==='complete')return this.send('reveal')
      if(year.phase==='settled')return this.send('next')
      // Re-read before showing a decision. It may have changed on another phone.
      this.yearAtTable=true
      this.setData({loading:true})
      return this.refresh()
    },
    pauseYear() {
      if(!this.data.isYear||!this.data.room||this.data.busy||this.data.loading||this.data.uncertain)return
      this.yearAtTable=false
      this.cues?.pause()
      this.stopMotion()
      this.setData({...this.resetActions(),...clearStage(),room:null,v:{},sheet:''})
    }
  }
}

module.exports={yearView,yearRead,yearWrite,yearActions}
