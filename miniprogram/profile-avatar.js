const {api} = require('./config')
function avatarUrl(key,seat) {
  if (typeof key==='string' && /^[a-f0-9]{64}$/.test(key)) return api+'avatar/'+key
  const preset = typeof key==='string' && /^p[0-3]$/.test(key) ? key.slice(1) : seat
  return '/assets/portraits/'+(preset ?? 'sparrow')+'.jpg'
}
module.exports={avatarUrl}
