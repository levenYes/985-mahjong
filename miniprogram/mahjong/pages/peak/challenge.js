// Only a server snapshot can change the season, registration phase or reply.
const signed=n=>(n>0?'+':'')+n
function day(stamp) {
  const date=new Date(stamp+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日'
}

function records({history=[],lastPenalty}={}){
  const results={
    forfeit:['我未完赛','对方未完赛'],timeout:['对方超时未答','我超时未答'],
    refused:['对方拒绝','我已拒绝'],unfinished:['对方接战未完','我接战未完'],
    won:['挑战成功','守擂失败'],lost:['挑战失败','守擂成功'],tie:['平局','平局']
  }
  const rows=history.map(d=>{
    const attack=d.role==='attack'
    return {title:day(d.issuedAt)+' · '+(attack?'挑战':'守擂对阵')+d.opponent,
      result:results[d.outcome][attack?0:1],delta:signed(d.delta),
      detail:'净分  我 '+(d.net==null?'—':signed(d.net))+'  /  对方 '+(d.otherNet==null?'—':signed(d.otherNet))}
  })
  if(lastPenalty)rows.unshift({title:day(lastPenalty.day)+' · 最近未完常规',
    result:lastPenalty.played+' / 4 把',delta:signed(lastPenalty.delta),detail:'已完成的把数保留，未计入完整场次'})
  return rows
}

function signup(reg,draft){
  if(!reg)return null
  const formal=reg.phase==='open'
  const saved=formal?reg.picks:reg.intentKey?[reg.intentKey]:[]
  const lookup=new Map([...(draft||[]),...(reg.targets||[]),...reg.candidates].map(p=>[p.key,p.name]))
  const names=keys=>keys.map(key=>lookup.get(key)||'原选牌友').join('、')
  const keys=draft?draft.map(p=>p.key):saved
  const dirty=keys.length!==saved.length||keys.some(key=>!saved.includes(key))
  const unavailable=keys.filter(key=>!reg.candidates.some(p=>p.key===key))
  const choices=reg.candidates.map(p=>({...p,selected:keys.includes(p.key)}))
  for(const key of unavailable)choices.unshift({key,name:lookup.get(key),selected:true,missing:true})
  const status=saved.length?(formal?'已报名 · ':'已登记意向 · ')+names(saved):formal?'未报名':'未登记意向'
  const label=saved.length&&!keys.length?(formal?'撤回报名':'撤回意向'):
    formal?saved.length?'修改报名':'正式报名':saved.length?'修改意向':'登记意向'
  return {formal,status,label,choices,dirty,keys,names:names(keys),intent:reg.intentKey?names([reg.intentKey]):'',
    canSubmit:dirty&&unavailable.length===0&&reg.phase!=='waiting'}
}

function challenge({v3,day:today}){
  const changes=v3.history.filter(d=>d.deadline===today).map(d=>d.delta)
  if(v3.lastPenalty?.day===today-86400000)changes.push(v3.lastPenalty.delta)
  const overnight=changes.length?signed(changes.reduce((sum,n)=>sum+n,0)):''
  const d=v3.duel,r=v3.registration,attack=d?.role==='attack'
  const pending=!!d&&!attack&&d.reply==='pending'
  const canPlay=!!d&&d.played<4&&(attack||d.reply==='accept')
  const link=pending?'战书待回应':canPlay?'挑战 · '+d.played+'/4 把':
    r?.phase==='open'?r.picks.length?'已报名':'挑战报名中':
    r?.phase==='intent'?'挑战意向':r?'挑战 · 23:45 报名':v3.dayNumber<8?'挑战 · 第 8 天起':'挑战结算'
  return {pending,canPlay,link,attack,overnight,cost:d?Math.ceil(d.stake/2):0,
    deadline:d?day(d.deadline-1)+' 24:00':'',reserved:v3.reserved.join('、'),
    king:v3.king?v3.king.names.join('、')+' · 净分 '+signed(v3.king.net):'等你打完首场',
    records:records(v3)}
}

// Recompute these details while a confirmation is visible. A new revision,
// phase or opponent must not be approved by a tap meant for the old one.
function confirmation(board,form,action){
  const {registration:r,duel:d}=board.v3
  if(action==='enter'){
    if(r?.phase!=='intent'||!form.dirty)return null
    return {action,title:'还有未提交的意向',detail:'常规开场后不能再改意向。未提交的选择不会生效，23:45 仍可正式报名。',label:'先开常规'}
  }
  if(action==='submit'){
    if(!form?.canSubmit)return null
    const withdraw=!form.keys.length
    const title=form.label+' · '+(withdraw?form.status:form.names)
    const detail=withdraw?(form.formal?'本轮不再主动报名，仍可能收到战书。24:00 前可重新报名。':'撤回后不再计入意向人数，23:45 仍可正式报名。'):
      form.formal?'24:00 按最新积分配对，未必配成。选两人表示都愿意打。配成后须额外打完 4 把，未完扣全部战书分（最多 20 分）。':
      '只公开意向人数，不公开你的选择。意向不自动报名，23:45 请回来正式选人。'
    return {action,title,detail,label:'确认'+form.label,revision:r.revision}
  }
  if(!d||d.role!=='defense'||d.reply!=='pending')return null
  const accept=action==='accept',verb=accept?'接受':'拒绝'
  const detail=accept?'须在'+day(d.deadline-1)+' 24:00 前打完 4 把。对方完赛后，你未完或落败扣 '+d.stake+' 分，守住不加分。':
    '若对方完赛，你扣 '+Math.ceil(d.stake/2)+' 分转给对方。对方未完赛，你不扣分。'
  return {action,title:verb+'来自'+d.opponent+'的战书？',detail:detail+'确认后不可改。',label:'确认'+verb,duelId:d.id}
}

function checked(board,{action,payload,when}){
  const {registration:r,duel:d}=board.v3
  if(when!==board.day)return '日期已变，请查看结算与今日进度。'
  if(action==='mjpeakregister'){
    if(!r)return '本轮报名已结束。'
    const intent=payload.kind==='intent',keys=payload.keys
    const saved=intent?(r.intentKey?[r.intentKey]:[]):r.picks
    const match=keys.length===saved.length&&keys.every(key=>saved.includes(key))
    const name=(keys.length?'':'撤回')+(intent?'意向':'报名')
    return name+(match?'已生效':'未生效，请核对当前登记')
  }
  if(action==='mjpeakstart'){
    if(board.active)return '常规已开局，可继续'
    return board.mine.played!==payload.played?'常规进度已更新':'常规未开局'
  }
  if(d?.id!==payload.duelId)return '原战书已结束，请查看结算。'
  if(action==='mjpeakreply')return d.reply==='pending'?'战书仍待回应':d.reply==='accept'?'已接受战书':'已拒绝战书'
  if(d.played===4)return '挑战已完赛'
  return d.active?'挑战已开局，可继续':'挑战未开局'
}

const topics=[
  {key:'score',title:'常规计分与今日牌王',lines:[
    '同一天同一场，大家打相同的牌。前两场对战初代，第三场终结者，第四场天降。每局独立定庄，庄买 20 码。',
    '基础分 =（我的 4 把净分 − 四档机器人同牌平均净分）÷ 20，四舍五入，最多加减 12 分。每日首场再加 6 分，保底 0 分，最高 18 分。',
    '当天可续打。零点仍未打完，首场记 0 分，其余场扣 12 分。已打的把数和净分保留，这场不算完整场次。',
    '今日牌王看每天首场 4 把净分，最高者获称号，平分并列，不加分。']},
  {key:'pair',title:'怎样报名、配对和守擂？',lines:[
    '第 8 至 13 天，常规开场前可登记一位意向，只公开人数。意向不自动报名。每天 23:45 至 24:00 正式选 0 至 2 人，不分先后。',
    '零点先结常规和上轮战书，再按最新积分配对。双方都须完成 5 场常规，只能挑战分数更高者。同一对牌友全季只能交手 1 次。',
    '先处理积分低的收信人，同分抽签。多人争同一人时，成功发起次数少的优先，再抽签。配成后双方退出本轮，每轮最多一场。',
    '每季最多发起 3 次。第 8 至 10 天和第 11 至 13 天各最多守 1 次，守后隔一轮才能再守。配成才计次数，拒绝也算守过。',
    '第 10 天结束时的前两名（含并列）名单固定。第 11、12 天免收新战书，仍可主动挑战，旧战书照常处理。第 13 天重新开放，不保证配成。']},
  {key:'result',title:'接战、拒绝和结算',lines:[
    '零点发信，双方共用 24 小时，各打额外 4 把同牌，无须同时在线。接战不延时。挑战不占常规额度、不计入 5 场，不叠加常规积分。',
    '分值按发信时的分差锁定，最高 20 分。拒绝代价为一半，向上取整。差 7 分，拒绝代价为 4 分。',
    '先看发起人。发起人未完赛一律扣全额，守方不加分。发起人完赛后，守方拒绝或未答转一半，接战未完转全额。',
    '双方完赛比 4 把净分。发起人赢，守方转全额。发起人输，自己扣全额，守方不加分。平局都不变。结算前不公开对方成绩。']},
  {key:'rank',title:'升降段和夺冠',lines:[
    '第 14 天 24:00 先结常规，再结最后一轮挑战并封榜。完整常规满 5 场的玩家中，积分最高者夺冠，同分并列。',
    '请独立参赛，禁止串通、故意送分或替他人占用挑战名额。']}
]
module.exports={day,records,signup,challenge,confirmation,checked,topics}
