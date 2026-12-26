// Each particle set is shared by all instances of the same emote.
const palettes = {
  tea: {symbols:['♨','·'], colors:['#d6f2dc','#fff2bd'], reach:30},
  'high-five': {symbols:['✦','!'], colors:['#fff391','#ffb066'], reach:49},
  clover: {symbols:['☘','✧'], colors:['#a4e991','#e3f9a9'], reach:45},
  trophy: {symbols:['★','✦'], colors:['#ffd65b','#fff1ae'], reach:48},
  flower: {symbols:['❀','♥','✦'], colors:['#ff668b','#ffa4b1','#ffe3a7'], reach:48},
  toast:  {symbols:['✧','●','✦'], colors:['#fff9bf','#ffc34d'], reach:46},
  egg:    {symbols:['●','◖','◗'], colors:['#ffbe33','#fff4cf'], reach:42},
  bomb:   {symbols:['✦','◆','✧'], colors:['#ffe36a','#ff785e','#76ecff','#fd95d3'], reach:66},
}
function makeParticles({symbols, colors, reach}, count) {
  return Array.from({length:count}, (_, i) => {
    const angle = (i/count*2-.52)*Math.PI
    const radius = i%2 ? reach*.72 : reach
    const x = Math.round(Math.cos(angle)*radius), y = Math.round(Math.sin(angle)*radius)
    return {key:i, symbol:symbols[i%symbols.length],
      style:'--px:'+x+'px;--py:'+y+'px;--spin:'+(i%2 ? -40 : 50)+'deg;--lag:'+(i%3)*45+'ms;color:'+colors[i%colors.length]}
  })
}
const particles = {}
for (const kind of Object.keys(palettes)) {
  particles[kind] = makeParticles(palettes[kind], kind==='bomb' ? 12 : 7)
}
function effectStyle(from, to, animated, seat, farSeat, kind) {
  const beside = ['tea','trophy','clover','flower','toast','high-five'].includes(kind)
  const x = beside ? (seat===0 || seat===3 ? to.left+to.width+27 : (farSeat?.left ?? to.left)-27) : to.left+to.width/2
  const y = Math.max(26,to.top+to.height/2)
  if (animated) {
    // Put the 68px sticker beside the avatar, clear of the notch and the name below.
    const left=seat===2 && farSeat ? farSeat.left : to.left
    const side=seat===0 || seat===3 ? to.left+to.width+37 : left-37
    const centerY=Math.max(34,to.top+to.height-36)
    return 'left:clamp(34px,'+side+'px,calc(100vw - 34px));top:'+centerY+'px'
  }
  const dx = from.left+from.width/2-x, dy = from.top+from.height/2-y
  // Keep the apex on screen, including throws to and from the top avatar.
  const lift = Math.min(86, 24+Math.hypot(dx,dy)*.14)
  const midY = Math.max(23-y, dy*.5-lift)
  return 'left:'+x+'px;top:'+y+'px;--emote-dx:'+dx+'px;--emote-dy:'+dy+
    'px;--mid-x:'+dx*.5+'px;--mid-y:'+midY+'px;--tilt:'+(dx>0 ? -32 : 32)+'deg'
}
module.exports = {particles, effectStyle, duration:1800, bombDuration:3000, animatedDuration:2600}
