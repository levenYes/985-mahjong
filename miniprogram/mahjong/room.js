const receipts=require('./fair/receipts')
const prepares=['mjsolo','mjready','mjnext','mjrematch']
async function call(action,data={},prefetch) {
  const home=getCurrentPages().find(page=>page.route==='pages/table/table')
  if (!home) {
    wx.reLaunch({url:'/pages/table/table'})
    throw Error('请从首页打开985麻将')
  }
  const request=(a,b)=>home.call(a,b)
  let offer
  if (prepares.includes(action) && !(action==='mjnext' && prefetch?.weekend)) {
    offer=await receipts.contribution(request,action,data,prefetch)
    if (offer) data={...data,wallShare:{ticket:offer.ticket,share:offer.share}}
  }
  if (action==='mjjoin') data={...data,supportsSichuan:true,supportsHighCaps:true}
  if (action==='mjjoin' || data.variant==='sichuan') data={...data,bloodVersion:2}
  const result=await request(action,data)
  const first=result.room || result.frames?.[0]
  if (first?.variant==='sichuan' || first?.game?.variant==='sichuan') await require('./sichuan').load()
  if (action==='mjdissolve' || action==='mjleave') {
    try {receipts.abandon(data.id)} catch (_) {}
  }
  if (offer && result.room && (action==='mjsolo' || result.room.id!==data.id)) {
    receipts.associate(result.room,offer.ticket)
  }
  return result
}
module.exports={call}
