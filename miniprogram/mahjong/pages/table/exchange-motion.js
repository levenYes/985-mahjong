// All seat numbers are relative to the viewer: bottom, right, top, left.
function slotWidth(screen) {
  const {windowWidth:w,windowHeight:h}=screen
  const safe=screen.safeArea || {left:0,right:w}
  return Math.min(w*.0585,h*.141,88,(w-Math.max(w*.06,safe.left)-Math.max(w*.06,w-safe.right)-w*.01)/14)
}
// Resolve the visible three backs on the projected table into viewport coordinates.
function projectedRacks(g,screen) {
  const {windowWidth:w,windowHeight:h}=screen
  function project(x,y) {
    const angle=26*Math.PI/180
    const gain=1/(1-y*.835*Math.sin(angle)/100/1.45)
    return [50+(x-50)*.94*gain,y*.835*Math.cos(angle)*gain]
  }
  const small=w/h<=1.5
  function side(seat) {
    const count=g.players[seat]?.handCount || 13
    const edge=small?1.8:2.75*h/w
    const x=seat===1?86.5-edge:14.5+edge
    return project(x,40.5+(small?2.35*w/h:3.52)*(6.8125-count/2))
  }
  const across=g.players[2]?.handCount || 13
  const topWidth=small ? .0265*w:Math.max(15,Math.min(.0265*w,35))
  const topHeight=small ? .044*w:Math.max(18,Math.min(.07*h,46))
  return [[50,80],side(1),project(50+(6.5-across/2)*100*topWidth/w,.6+50*topHeight/h),side(3)]
}
function keptSlides(before,after,indices,landing,oldPositions,newPositions,screen){
  const available=before.map((t,i)=>i).filter(i=>!indices.includes(i))
  return after.map((tile,i)=>{
    if(landing.includes(i))return ''
    const p=available.findIndex(j=>before[j]===tile)
    if(p<0)return ''
    const src=oldPositions[available.splice(p,1)[0]],dest=newPositions[i]
    if(!src||!dest)return ''
    const shift=(src[0]-dest[0])*screen.windowWidth/100
    return Math.abs(shift)<.1?'':shift.toFixed(3)+'px'
  })
}

// Project the same front edge as .tile-body (107%) and .ceramic-standing (94%).
const faceWidth=1.07*.94
const receivePoint=[50,42]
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
  const width = slotWidth(screen)
  const height = standingHeight(screen)
  const bottom = h-safe.bottom
  const start = (w+left-right-count*width-gap)/2
  return Array.from({length:count},(_,i)=>[
    100*(start+(i+faceWidth/2)*width+(drawn && i===count-1 ? gap : 0))/w,
    100*(1-(bottom+height/2)/h),
  ])
}

function spread(point,seat,slot,screen) {
  const shift=(slot-1)*5.5
  return seat%2 ? [point[0],point[1]+shift] :
    [point[0]+shift*screen.windowHeight/screen.windowWidth,point[1]]
}

function deltaStyle(name,from,to,screen) {
  const dx=(to[0]-from[0])*screen.windowWidth/100
  const dy=(to[1]-from[1])*screen.windowHeight/100
  return '--'+name+'-x:'+dx.toFixed(2)+'px;--'+name+'-y:'+dy.toFixed(2)+'px;'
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
function packetPath(from,to,slot,source,screen,handScale,handX,racks) {
  const start=racks[from],end=to===0?receivePoint:racks[to]
  const opposite=(from+2)%4===to
  const direction=(from+3)%4===to ? 1 : -1
  const w=screen.windowWidth,h=screen.windowHeight
  const a=start.slice(),b=end.slice()
  const vertical=from%2===0
  if(opposite) {
    // Mirror the four arcs together to keep a hand at either edge on its own side.
    const cross=vertical?0:1,forward=1-cross
    const side=(from<2?1:-1)*(racks[0][0]<50?-1:1)
    const bend=side*9*(vertical?2*h/w:1)
    a[cross]=b[cross]=end[cross]+bend
    a[forward]=mix(start[forward],end[forward],.28)
    b[forward]=mix(start[forward],end[forward],.76)
  } else if (from===2 || to===2) {
    // Cut inside the upper nameplate on the way to or from the far rack.
    const far=racks[2], side=from===2 ? end : start
    const outer=from===2 ? a : b, inner=from===2 ? b : a
    outer[0]=mix(far[0],side[0],0.3)
    outer[1]=mix(far[1],side[1],0.8)
    inner[0]=mix(far[0],side[0],0.42)
    inner[1]=side[1]
  } else {
    const cross=vertical?0:1,forward=1-cross
    a[cross]=mix(start[cross],end[cross],.62)
    b[forward]=mix(end[forward],start[forward],.62)
    a[forward]=mix(start[forward],end[forward],.12)
    b[cross]=mix(end[cross],start[cross],.12)
  }
  const turn=opposite?180:direction*90
  // Let the long horizontal pass clear the short vertical pass. All three tiles
  // share one clock. The phase shift vanishes at both ends and stays monotone.
  const skew=opposite ? (vertical?-.5:.25) : from===2 ? -.5 : to===0 ? .5 : 0
  const spacing=h*.055
  let style=''
  for(let i=0;i<=16;i++) {
    const time=i/16
    const t=ease(time+skew*time*(1-time))
    const angle=angles[from]+turn*ease(t)
    const rad=angle*Math.PI/180
    const gather=ease(Math.min(1,t/.31))
    const lane=(slot-1)*spacing
    const delta=from===0?mix((source[0]-start[0])*w/100,lane,gather):lane
    const x=curve(start[0],a[0],b[0],end[0],t)*w/100+Math.cos(rad)*delta
    const y=curve(start[1],a[1],b[1],end[1],t)*h/100+Math.sin(rad)*delta
    const scale=mix(from===0?handScale:1,1,gather)
    const scaleX=mix(from===0?handX:1,1,gather)
    const tilt=Math.sin(Math.PI*t)*direction*3
    style+='--f'+i+':translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0) translate(-50%,-50%) rotate('+(angle+tilt).toFixed(2)+'deg) scale('+scaleX.toFixed(3)+','+scale.toFixed(3)+');'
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
  const handX=slotWidth(screen)*faceWidth/(screen.windowHeight*.053)
  const racks=projectedRacks(g,screen)
  // A packet keeps its game identity. Only its visual lane follows its position
  // in the rack, so arbitrary tap order and pairs never make the paths cross.
  const order=positions=>positions.slice().sort((a,b)=>a-b)
  const sent=order(indices), sorted=order(landing)
  // Start at the selected tiles' actual centroid so the packet never detours via the middle of the hand.
  if(sent.length===3 && sent.every(i=>oldPositions[i])) {
    racks[0]=[sent.reduce((sum,i)=>sum+oldPositions[i][0],0)/3,oldPositions[sent[0]][1]-800/screen.windowHeight]
  }
  const packets=[], arrivals=[]
  for(let from=0;from<4;from++) {
    const to=(from+4-offset)%4
    for(let slot=0;slot<3;slot++) {
      const lane=from===0 ? sent.indexOf(indices[slot]) :
        to===0 && landing[slot]>=0 ? sorted.indexOf(landing[slot]) : slot
      const start=from===0 && oldPositions[indices[slot]] ? oldPositions[indices[slot]].slice() : spread(racks[from],from,from===1||from===2?2-lane:lane,screen)
      if(from===0) start[1]-=800/screen.windowHeight
      const end=spread(to===0?receivePoint:racks[to],to,lane,screen)
      const style=packetPath(from,to,lane,start,screen,handScale,handX,racks)+(from===0?'--hand-scale:'+handScale.toFixed(3)+';':'')
      packets.push({key:from*3+slot,from,to,face:from===0 ? outgoing[slot] : '',style})
      if(to===0) {
        const center=[50+(lane-1)*12.8*screen.windowHeight/screen.windowWidth,47]
        const target=newPositions[landing[slot]] || newPositions[Math.floor(hand.length/2)]
        arrivals.push({key:slot,tile:received[slot],style:pointStyle('e',end)+pointStyle('c',center)+pointStyle('h',target)+
          deltaStyle('into',center,end,screen)+deltaStyle('land',center,target,screen)+
          '--hand-x:'+handX.toFixed(4)+';--hand-scale:'+handScale.toFixed(3)+';'})
      }
    }
  }
  return {before,indices,screen,packets,arrivals,slides:keptSlides(before,hand,indices,landing,oldPositions,newPositions,screen)}
}
module.exports = {buildMotion}
