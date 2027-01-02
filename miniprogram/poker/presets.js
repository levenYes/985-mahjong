// One integral point is the smallest wager. Preserve the
// wire scale so a current client can still finish an older hand exactly.
const point=50
const buyInStep=1000*point, buyInCap=10*buyInStep
const floorPoints=n=>Math.floor(n/point)*point
const ceilPoints=n=>Math.ceil(n/point)*point
const minimum=({minRaiseTo,maxRaiseTo})=>Math.min(ceilPoints(minRaiseTo),maxRaiseTo)
function validRaise(room,n) {
  const opt=room.options
  return Number.isSafeInteger(n) && n>=opt.minRaiseTo && n<=opt.maxRaiseTo &&
    (n%point===0 || !room.wholePoints && n===opt.maxRaiseTo)
}

const ratios=[[1,3,'1/3'],[1,2,'1/2'],[2,3,'2/3'],[1,1,'1'],[6,5,'1.2']]

function roundedTotal(raw) {
  if(raw<10*point)return Math.max(point,floorPoints(raw))
  let step=point
  while(raw>=100*step)step*=10
  return Math.round(raw/step)*step
}

function quickSizes(input) {
  const {at,lo,hi,afterCall}=input||{}
  if(![at,lo,hi,afterCall].every(Number.isSafeInteger) ||
    at<0 || lo<=at || hi<lo || afterCall<=0 || afterCall<at ||
    !Number.isSafeInteger(5*at+6*afterCall))return []

  let capped=false,previous=null
  return ratios.map(([a,b,main])=>{
    const raw=(b*at+a*afterCall)/b
    const n=roundedTotal(raw)
    // Keep one explicit All-in at the first capped fraction. An earlier
    // fraction may independently round to the same total and must confirm.
    if(!capped && (lo===hi || raw>=hi || n>hi)) {
      capped=true
      return {n:hi,main:'All-in',all:true}
    }
    if(capped || raw<lo || n<lo || n===previous)return {n,main,disabled:true}
    previous=n
    return n===hi?{n,main,confirmAll:true}:{n,main}
  })
}

module.exports={buyInStep,buyInCap,quickSizes,point,floorPoints,ceilPoints,minimum,validRaise}
