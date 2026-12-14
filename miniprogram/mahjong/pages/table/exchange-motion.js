// All seat numbers are relative to the viewer: bottom, right, top, left.
const racks = [[50,80],[87,41],[50,4],[13,41]]
const angles = [0,-90,180,90]

// Match .felt --standing-height and .stone in table.wxss.
function standingHeight({windowWidth,windowHeight}) {
  return Math.min(windowWidth*.096,119,Math.max(46,windowHeight*.191))
}

function handLayout(count, drawn, screen) {
  const {windowWidth:w,windowHeight:h} = screen
  const safe = screen.safeArea || {left:0,right:w,bottom:h}
  const left = Math.max(w*.06,safe.left)
  const right = Math.max(w*.06,w-safe.right)
  const gap = drawn ? .01*w : 0
  const width = Math.min(w*.0585,h*.141,88,(w-left-right-w*.01)/14)
  const height = standingHeight(screen)
  const bottom = h-safe.bottom
  const start = (w+left-right-count*width-gap)/2
  return Array.from({length:count},(_,i)=>[
    100*(start+(i+.52)*width+(drawn && i===count-1 ? gap : 0))/w,
    100*(1-(bottom+height/2)/h),
  ])
}

function spread(point,seat,slot,screen) {
  const shift=(slot-1)*5.6
  return seat%2 ? [point[0],point[1]+shift] :
    [point[0]+shift*screen.windowHeight/screen.windowWidth,point[1]]
}

function pointStyle(name,point) {
  return '--'+name+'x:'+point[0].toFixed(3)+'%;--'+name+'y:'+point[1].toFixed(3)+'%;'
}

const mix=(a,b,t)=>a+(b-a)*t
const ease=t=>t*t*(3-2*t)
function curve(a,b,c,d,t) {
  const u=1-t
  return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d
}

// Bake a continuous, tangent-matched path into compositor transforms. No frame callbacks
// cross the mini-program's logic/render boundary while four packets are moving.
function packetPath(from,to,slot,source,screen,handScale) {
  const start=racks[from],end=to===0?[50,60]:racks[to]
  const opposite=(from+2)%4===to
  const direction=(from+3)%4===to ? 1 : -1
  const w=screen.windowWidth,h=screen.windowHeight
  const a=start.slice(),b=end.slice()
  const vertical=from%2===0
  if(opposite) {
    // Parallel tracks keep the opposing packets visible as they pass one another.
    const side=from<2?1:-1, cross=vertical?0:1, forward=1-cross
    a[cross]+=side*(vertical?5:9); b[cross]+=side*(vertical?5:9)
    a[forward]=mix(start[forward],end[forward],.28)
    b[forward]=mix(start[forward],end[forward],.76)
  } else {
    const cross=vertical?0:1,forward=1-cross
    a[cross]=mix(start[cross],end[cross],.62)
    b[forward]=mix(end[forward],start[forward],.62)
    a[forward]=mix(start[forward],end[forward],.12)
    b[cross]=mix(end[cross],start[cross],.12)
  }
  const turn=opposite?180:direction*90
  const spacing=h*.055
  let style=''
  for(let i=0;i<=16;i++) {
    const time=i/16
    const t=ease(Math.min(1,Math.max(0,(time-.016*slot)/(1-.016*slot))))
    const angle=angles[from]+turn*ease(t)
    const rad=angle*Math.PI/180
    const gather=ease(Math.min(1,t/.31))
    const delta=(slot-1)*spacing
    const originalX=start[0]*w/100+Math.cos(angles[from]*Math.PI/180)*delta
    const originalY=start[1]*h/100+Math.sin(angles[from]*Math.PI/180)*delta
    const x=curve(start[0],a[0],b[0],end[0],t)*w/100+Math.cos(rad)*delta+(source[0]*w/100-originalX)*(1-gather)
    const y=curve(start[1],a[1],b[1],end[1],t)*h/100+Math.sin(rad)*delta+(source[1]*h/100-originalY)*(1-gather)
    const scale=mix(from===0?handScale:1,1,gather)
    const tilt=Math.sin(Math.PI*t)*direction*3
    style+='--f'+i+':translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0) translate(-50%,-50%) rotate('+(angle+tilt).toFixed(2)+'deg) scale('+scale.toFixed(3)+');'
  }
  return style
}

function buildMotion(g, previousHand, picks, screen) {
  const hand=g.players[0].hand, received=g.received
  const selected=g.exchangeSelection
  const indices=selected ? selected.indices : picks
  const outgoing=selected ? selected.tiles : indices.map(i=>previousHand[i])
  const targets=g.marks.slice().sort((a,b)=>a-b)
  const landing=received.map(tile=>{
    const pos=targets.findIndex(i=>hand[i]===tile)
    return pos<0 ? -1 : targets.splice(pos,1)[0]
  })
  // Restore the old hand for a player returning during the roll or flight.
  const kept=hand.filter((_,i)=>!landing.includes(i))
  const before=previousHand.length ? previousHand : hand.map((_,i)=>{
    const slot=indices.indexOf(i)
    return slot<0 ? kept.shift() : outgoing[slot]
  })
  const oldPositions=handLayout(hand.length,false,screen)
  const newPositions=handLayout(hand.length,g.turn===0 && !!g.drawn,screen)
  const offset=Math.ceil(g.dice[0]/2)
  const handScale = standingHeight(screen)/(screen.windowHeight*.075)
  const packets=[], arrivals=[]
  for(let from=0;from<4;from++) {
    const to=(from+4-offset)%4
    for(let slot=0;slot<3;slot++) {
      const start=from===0 && oldPositions[indices[slot]] ? oldPositions[indices[slot]].slice() : spread(racks[from],from,slot,screen)
      if(from===0) start[1]-=800/screen.windowHeight
      const end=spread(to===0?[50,60]:racks[to],to,slot,screen)
      const style=packetPath(from,to,slot,start,screen,handScale)
      packets.push({key:from*3+slot,from,to,face:from===0 ? outgoing[slot] : '',style})
      if(to===0) {
        const center=[50+(slot-1)*12.8*screen.windowHeight/screen.windowWidth,47]
        const target=newPositions[landing[slot]] || newPositions[Math.floor(hand.length/2)]
        arrivals.push({key:slot,tile:received[slot],style:pointStyle('e',end)+pointStyle('c',center)+pointStyle('h',target)+'--hand-scale:'+handScale.toFixed(3)+';--slot:'+slot+';'})
      }
    }
  }
  return {before,indices,packets,arrivals}
}
module.exports = {buildMotion}
