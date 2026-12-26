const {api} = require('./config')
function avatarUrl(key,seat,name) {
  if (typeof key==='string' && /^[a-f0-9]{64}$/.test(key)) return api+'avatar/'+key
  if (!key && name) {
    seat=0
    for (let i=0;i<name.length;i++) seat=(seat*31+name.charCodeAt(i))%4
  }
  const preset = typeof key==='string' && /^p[0-3]$/.test(key) ? key.slice(1) : seat
  return preset==null ? '' : '/assets/portraits/'+preset+'.jpg'
}
module.exports={avatarUrl}
