const {api} = require('./config')
const portrait = file => '/assets/portraits/'+file+'.jpg'

// These are the existing photo API's file IDs, checked against the packaged JPEGs.
const sparrows=[
  {key:'6ddb12115c9441099e41454b80750dba80d07286b24eb282b0d1bc909771166e',url:portrait('sparrow'),label:'绿领巾'},
  {key:'f1e8507f18eecf9ba3b0c22f7c00bcc4f9f395f331e54a5ebb3030db1fa5dbf7',url:portrait('sparro1'),label:'红发带'},
  {key:'f069a86ba163ee3352a0dd727d169cf15afa2be23cf333f00226173cd27f8835',url:portrait('sparro2'),label:'小草帽'},
  {key:'ec0d60834344f0c188b92c2f27764b9109ff903c398cc80e076c1351272f5856',url:portrait('sparro3'),label:'蓝耳机'},
  {key:'09e7ebcbecfe0471db4e372f6891581fe8d188af1009bf57e9c545a181a25a5c',url:portrait('sparro4'),label:'蝴蝶结'},
  {key:'d293969ed5ff841776d6be002ad65f85f0f1940ca85de96dda7988bed509c0b8',url:portrait('sparro5'),label:'青色帽'},
  {key:'53bd8470020b2ea25b92bad7f656212f6a553775337c556d5434b9b18a8ce36d',url:portrait('sparro6'),label:'桃花'},
  {key:'87ca1bce808cc68284cabb18b464f85d0a7d8093ea448206aef9bee28a716ee6',url:portrait('sparro7'),label:'圆眼镜'}
]
const birds=sparrows.map(item=>item.url)
const fixed=new Map(sparrows.map(item=>[item.key,item.url]))

// Only the visible name is common to the lobby, live games and past games.
function preferred(name) {
  let value = 0
  for (const ch of name) value = (Math.imul(value,31) + ch.codePointAt(0)) >>> 0
  return ((value ^ (value >>> 8) ^ (value >>> 16)) >>> 0) % birds.length
}
function chosen(key,botSeat) {
  if (typeof key==='string' && /^[a-f0-9]{64}$/.test(key)) return fixed.get(key) || api+'avatar/'+key
  if (typeof key==='string' && /^p[0-3]$/.test(key)) return portrait(key[1])
  return botSeat==null ? null : portrait(botSeat)
}
function avatarUrl(key,botSeat,name='') {
  return chosen(key,botSeat) || birds[preferred(name || '')]
}

function avatarList(rows) {
  const players = []
  const photos = rows.map(({name,avatar,botSeat,tie},index)=>{
    const photo = chosen(avatar,botSeat)
    if (!photo) players.push({index,name:name || '',tie:String(tie ?? '')})
    return photo
  })
  // Keep unique choices first. Break ties without using the viewer's position,
  // the current ranking or any additional information from the server.
  players.sort((a,b)=>a.name!==b.name ? (a.name<b.name ? -1 : 1)
    : a.tie===b.tie ? 0 : a.tie<b.tie ? -1 : 1)
  const taken = new Set(), collisions = []
  for (const photo of photos) {
    const slot=birds.indexOf(photo)
    if (slot>=0) taken.add(slot)
  }
  if (taken.size===birds.length) taken.clear()
  function assign(player,slot) {
    photos[player.index] = birds[slot]
    taken.add(slot)
    if (taken.size===birds.length) taken.clear()
  }
  for (const player of players) {
    const slot = preferred(player.name)
    if (taken.has(slot)) collisions.push(player)
    else assign(player,slot)
  }
  for (const player of collisions) {
    let slot = preferred(player.name)
    while (taken.has(slot)) slot = (slot+1) % birds.length
    assign(player,slot)
  }
  return photos
}
module.exports={avatarUrl,avatarList,sparrows}
