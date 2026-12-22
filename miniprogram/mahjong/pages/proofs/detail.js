// Only the display fields are passed to the renderer. Observed hand digests stay in storage.
const outcomes={
  sealed:{title:'同牌赛封存',short:'已封存',symbol:'◇'},
  verified:{title:'本机验牌通过',short:'已通过',symbol:'✓'},
  pending:{title:'等待终局公开',short:'待结算',symbol:'◷'},
  incomplete:{title:'未完成验证',short:'未完成',symbol:'—'},
  failed:{title:'验牌异常',short:'异常',symbol:'!'},
}
function detail(record,context={}) {
  const status=Object.prototype.hasOwnProperty.call(outcomes,record?.status)?record.status:'incomplete'
  const number=record?.number || context.number, round=record?.round || context.round
  let message
  if (status==='verified') {
    message='手机按开局锁定的顺序重算了整局，与你实际收到的'+
      (Number.isInteger(record.count)?' '+record.count+' 次牌面记录':'牌面记录')+'一致。'
  } else if (status==='sealed' || (status==='pending' && record.daily)) {
    message='巅峰赛共用同一批牌。为避免泄露牌序，只核对收到的牌，不公开整副牌墙，无法在本机重算整局。'
  } else if (status==='pending') {
    message=record.opened?'手机已保存开局凭证。结算后会自动核对，你可以继续打牌。':'这台手机中途接入，缺少开局凭证，结算后也无法完整核对。'
  } else if (status==='failed') {
    message='本机核对时发现记录不一致。请保留这条记录，反馈时附上房号、局数和校验码。'
  } else {
    message=record?.message || '这台手机没有保存这局的开局凭证，无法确认发牌顺序。'
  }
  let time=''
  if (Number.isFinite(record?.savedAt)) {
    const date=new Date(record.savedAt),pad=n=>String(n).padStart(2,'0')
    time=(date.getMonth()+1)+'月'+date.getDate()+'日 '+pad(date.getHours())+':'+pad(date.getMinutes())
  }
  return {...outcomes[status],status,message,time,
    label:[number && number+'号房',round && '第 '+round+' 局'].filter(Boolean).join(' · ') || '本局',
    reason:status==='failed'?record?.message || '':'',
    code:record?.lock?.slice(0,20) || '',lock:record?.lock || '',key:record?.key || ''}
}
function copyReceipt(item) {
  if (item?.lock) wx.setClipboardData({data:JSON.stringify({game:item.key,commitment:item.lock})})
}
module.exports={detail,copyReceipt}
