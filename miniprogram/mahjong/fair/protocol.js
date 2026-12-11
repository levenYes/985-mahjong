// Wire format v1 uses compact JSON arrays and UTF-8. Keep the order stable for old receipts.
const {sha256} = require('./sha256')
const {TILE_IDS} = require('../engine/tiles')
const format = '985-wall-v1'
function hash(fields) {
  const utf8 = unescape(encodeURIComponent(JSON.stringify(fields)))
  const bytes = new Uint8Array(utf8.length)
  for (let i=0;i<bytes.length;i++) bytes[i]=utf8.charCodeAt(i)
  return Array.from(sha256(bytes), b=>b.toString(16).padStart(2,'0')).join('')
}
const commitment = (ticket,secret)=>hash([format,'offer',ticket,secret])
const derive = (ticket,secret,shares)=>hash([format,'seed',ticket,secret,shares])
function integers(key,domain) {
  let counter=0, remaining=''
  return limit=>{
    const cutoff=0x100000000-0x100000000%limit
    while (true) {
      if (!remaining) remaining=hash([format,domain,key,counter++])
      const n=parseInt(remaining.slice(0,8),16)
      remaining=remaining.slice(8)
      if (n<cutoff) return n%limit
    }
  }
}
function wall(key,domain='wall') {
  const ids=domain==='sichuan'?TILE_IDS.slice(0,27):TILE_IDS
  const next=integers(key,domain), deck=ids.flatMap(tile=>[tile,tile,tile,tile])
  for (let i=deck.length-1;i>0;i--) {
    const j=next(i+1)
    ;[deck[i],deck[j]]=[deck[j],deck[i]]
  }
  return deck
}
function dice(key,domain) {
  const next=integers(key,domain)
  return [1+next(6),1+next(6)]
}
module.exports={format,hash,commitment,derive,integers,wall,dice}
