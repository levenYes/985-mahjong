const {clearStage}=require('./stage')
const setSize=8, totalHands=200

const score=n=>(n>0?'+':'')+n/100
function share(value) {
  if(!value)return '—'
  const {n,d}=value
  // Keep a repeating share exact, e.g. three joint winners each get 1/3.
  return n*10000%d===0 ? (n*100/d)+'%' : n+'/'+d
}

// A transport success alone cannot prove a decision was applied. Keep
// the pending reference until a consistent save or receipt is available.
function verifyYear(status,request) {
  const fail=()=>{throw new Error('赛程信息不完整，请重新核对')}
  const oldResult=status?.hands===64&&['complete','revealed'].includes(status.phase)
  if(status?.event!=='ny2027'||status.setSize!==setSize||(!oldResult&&status.hands!==totalHands)||
     !(status.setScore===null||Number.isSafeInteger(status.setScore))||!Number.isSafeInteger(status.score)||
     !Number.isSafeInteger(status.serverTime)||
     !Number.isSafeInteger(status.version)||status.version<0||!Number.isInteger(status.completed)||
     status.completed<0||status.completed>status.hands)fail()
  const {phase,completed,id,room,standings,hands}=status
  if(request.key && status.version<=request.version)fail()
  if(request.step==='poll' && status.version<request.version)fail()
  if(request.resolve && typeof status.accepted!=='boolean')fail()
  if(request.id && request.id!==id)fail()
  if(phase==='ready') {
    if(room!==null||completed||standings!==null||request.step!=='state'||status.accepted)fail()
    return
  }
  if(typeof id!=='string'||!id||status.version===0)fail()
  if(phase==='revealed') {
    if(completed!==hands||room!==null||!Array.isArray(standings)||standings.length!==20||
      !standings.every(p=>Number.isSafeInteger(p?.score)&&Number.isInteger(p.rank)&&p.rank>=1&&p.rank<=20&&
        typeof p.name==='string'&&p.name&&typeof p.me==='boolean'&&(p.prize===null||
          Number.isInteger(p.prize?.n)&&Number.isInteger(p.prize?.d)&&p.prize.n>0&&p.prize.d>=p.prize.n))||
      new Set(standings.map(p=>p.name)).size!==20||standings.filter(p=>p.me).length!==1||
      standings.find(p=>p.me).score!==status.score)fail()
    return
  }
  const live=phase==='playing'
  if(request.step==='reveal'||standings!==null||!['playing','settled','complete'].includes(phase)||
     (completed===hands)!==(phase==='complete')||(!live&&!completed)||room?.id!==id||room.version!==status.version||
     room.number!==(live?completed+1:completed)||!room.hand||!Array.isArray(room.players)||
     room.players.length!==8||room.phase!==(live?'playing':'settled')||!!room.hand.result===live||
     room.turnSeconds!==12 || room.me!==0)fail()
  if(live && (typeof status.paused!=='boolean'||!Number.isInteger(room.hand.actor)||
     room.hand.actor<0||room.hand.actor>=room.players.length))fail()
  const mine=live&&!status.paused&&room.hand.actor===room.me
  if(mine) {
    if(!Array.isArray(room.options?.legal)||!room.options.legal.length||
       !Number.isSafeInteger(room.deadline)||room.deadline<=0)fail()
  } else if(room.options!==null||room.deadline!==null)fail()
}

function yearView(status) {
  const {phase,id,version,completed,hands,standings}=status
  const rows=(standings||[]).map(p=>({
    rank:p.rank,me:p.me,name:p.name,net:score(p.score),share:share(p.prize),
    tied:standings.some(other=>other!==p && other.rank===p.rank)
  }))
  const mine=rows.find(row=>row.me)||null
  const number=status.room?.number||completed||1
  const set=Math.ceil(number/setSize), index=(number-1)%setSize+1
  const setEnd=(phase==='settled'||phase==='complete')&&index===setSize
  const next=completed+1
  const action=phase==='ready'?'开始第 1 场':completed===hands?'揭晓排名':
    setEnd?'开始第 '+(set+1)+' 场':'继续第 '+set+' 场 · 第 '+((next-1)%setSize+1)+' 手'
  return {id,version,phase,paused:!!status.paused,hands,completed,progress:completed*100/hands,net:score(status.score),action,mine,rows,
    set,index,setSize,setEnd,sets:hands/setSize,legacy:hands===64,totalHands,
    setNet:Number.isSafeInteger(status.setScore)?score(status.setScore):''}
}

const event={op:'newYear',protocol:3}

function yearRead(pending,atTable) {
  if(pending)return {...event,step:'state',resolve:true,key:pending.key,version:pending.version}
  if(atTable?.phase==='playing'&&!atTable.paused) {
    return {...event,step:'poll',id:atTable.id,version:atTable.version}
  }
  return {...event,step:'state'}
}

function yearWrite(year,step,key,params) {
  return {...event,step,key,version:year.version,...(year.id?{id:year.id}:{}),...params}
}

function yearReceipt(pending,status) {
  // A receipt proves an earlier write. It cannot guarantee that another
  // device has not already resumed this turn or paused it again.
  if(status.accepted) {
    if(pending.step==='pause'&&!status.paused) {
      if(status.phase!=='playing')return '本手已结束，请按当前赛程继续'
      return status.room.options?'已恢复，轮到你了，正在计时':'已恢复，陪练正在行动'
    }
    if(pending.step==='resume'&&status.paused)return '本手已再次暂停'
    return pending.title+'已生效'
  }
  return status.phase==='ready'?'开赛未生效，可重新点「开始第 1 场」':'这次'+pending.title+'未生效，请按当前进度继续'
}

function yearActions(wx,api) {
  return {
    dismissYearNotice() {
      if(this.yearNoticeUntil>Date.now())wx.hideToast?.({noConflict:true})
      this.yearNoticeUntil=0
    },
    openYear() {
      const {isYear,busy,loading,uncertain,room}=this.data
      if(isYear||!this.data.yearAllowed||busy||loading||uncertain)return
      const enter=()=>{
        if(!this.active||!this.data.yearAllowed||this.owner!==api().profile?.id)return
        this.setData({sheet:''})
        wx.navigateTo({url:'/poker/index?event=ny2027'})
      }
      if(!room)return enter()
      this.pauseNext()
      const content=room.mode==='solo'&&!room.turnSeconds?'本次练习没有行动时限。回到 985Poker 可以继续，原桌闲置 60 分钟后关闭。':
        room.watching?'你将离开围观画面，原桌继续游戏。':'原桌不会暂停。轮到你时仍按原桌规则计时，超时会自动过牌或弃牌。'
      wx.showModal({title:'前往元旦挑战赛？',content,
        confirmText:'前往挑战赛',cancelText:'留在原桌',success:r=>{if(r.confirm)enter()}})
    },
    yearPlay(e) {
      const {year,isYear,busy,loading,uncertain,room}=this.data
      if(!isYear||!year||room||busy||loading||uncertain||
         Number(e.currentTarget.dataset.version)!==year.version||year.phase==='revealed')return
      if(year.phase==='ready')return this.send('start')
      if(year.phase==='complete')return this.send('reveal')
      if(year.phase==='settled')return this.send(year.setEnd?'nextSet':'next')
      if(year.paused)return this.send('resume')
      // Re-read before showing a decision. It may have changed on another phone.
      this.yearAtTable=true
      this.setData({loading:true})
      return this.refresh()
    },
    extendYear(e) {
      const {isYear,year,busy,loading,uncertain}=this.data
      if(!isYear||!year?.legacy||!year.mine||busy||loading||uncertain||
          Number(e.currentTarget.dataset.version)!==year.version)return
      wx.showModal({title:'继续到 '+totalHands+' 手？',
        content:'保留前 64 手成绩，从第 9 场开始。续打后原榜单将关闭，完成 '+totalHands+' 手再揭榜。',
        confirmText:'继续比赛',cancelText:'保留原榜',
        success:r=>{
          if(r.confirm&&this.active&&year.id===this.data.year?.id&&year.version===this.data.year.version&&
             this.owner===api().profile?.id)this.send('nextSet')
        }})
    },
    exitYear(e) {
      const {isYear,year,sheet,busy,loading,uncertain,controlsPending}=this.data
      if(!isYear||!year?.setEnd||sheet||busy||loading||uncertain||controlsPending||!this.matches(e))return
      this.leavePokerPage()
    },
    pauseYear() {
      if(!this.data.isYear||!this.data.room||this.data.busy||this.data.loading||this.data.uncertain)return
      if(this.data.room.phase==='playing')return this.send('pause')
      this.dismissYearNotice()
      this.clearYearTable()
    },
    clearYearTable(extra={}) {
      this.yearAtTable=false
      this.backgroundTurn=null
      this.serial++
      clearTimeout(this.timer)
      this.cues?.pause()
      this.stopClock()
      this.stopMotion()
      this.setData({...this.resetActions(),...clearStage(),room:null,v:{},sheet:'',seconds:0,timeUp:false,...extra})
    },
    denyYear() {
      // A direct link, revoked access or a changed account must not leave
      // cards or results on screen. Keep unresolved keys with their owner.
      this.dismissYearNotice()
      this.clearYearTable({year:null,yearAllowed:false,yearDenied:true,loading:false,busy:false,uncertain:false,error:''})
    }
  }
}

module.exports={yearView,yearRead,yearWrite,verifyYear,yearActions,yearReceipt}
