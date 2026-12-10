const base='https://www.liwenye.cn/985-score/api/seat-invite/'
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
function invitationId(text) {
  const link=String(text || '').trim()
  const id=link.startsWith(base) ? link.slice(base.length).split(/[?#]/,1)[0] : ''
  return idPattern.test(id) ? id : null
}
module.exports={base,invitationId}
