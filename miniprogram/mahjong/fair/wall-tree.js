// Complete binary tree: the first 108 or 136 leaves are physical wall positions.
// Each independent secret salt hides undisclosed low-entropy tile values.
const {hash,format,wall}=require('./protocol')
function build(key,digest=hash,variant) {
  const deck=wall(key,variant),salts=deck.map((_,i)=>digest([format,'salt',key,i])),nodes=new Array(512)
  for(let i=0;i<256;i++) nodes[256+i]=i<deck.length
    ? digest([format,'leaf',i,deck[i],salts[i]]) : digest([format,'pad',i])
  for(let i=255;i>0;i--) nodes[i]=digest([format,'node',nodes[i*2],nodes[i*2+1]])
  return {deck,salts,nodes}
}
function siblings(start,length,visit) {
  let left=start+256,right=left+length-1
  while(left>1){
    if(left%2) visit(left-1)
    if(right%2===0) visit(right+1)
    left=Math.floor(left/2);right=Math.floor(right/2)
  }
}
function open(tree,start,length) {
  const path=[]
  siblings(start,length,i=>path.push(tree.nodes[i]))
  return {start,tiles:tree.deck.slice(start,start+length),salts:tree.salts.slice(start,start+length),path}
}
function check(root,start,tiles,proof,unordered=false,size=136) {
  if (!proof || proof.start!==start || !Number.isInteger(start) || start<0 ||
      !tiles.length || start+tiles.length>size || proof.tiles?.length!==tiles.length ||
      proof.salts?.length!==tiles.length || !Array.isArray(proof.path) || proof.path.length>16) return false
  const observed=unordered?tiles.slice().sort():tiles
  const supplied=unordered?proof.tiles.slice().sort():proof.tiles
  if (observed.some((t,i)=>t!==supplied[i])) return false
  const nodes=[]
  proof.tiles.forEach((t,i)=>{nodes[256+start+i]=hash([format,'leaf',start+i,t,proof.salts[i]])})
  let used=0
  siblings(start,tiles.length,i=>{nodes[i]=proof.path[used++]})
  if(used!==proof.path.length) return false
  for(let i=255;i>0;i--) if(nodes[i*2] && nodes[i*2+1]) nodes[i]=hash([format,'node',nodes[i*2],nodes[i*2+1]])
  return nodes[1]===root
}
// A kong removes one indicator and one supplement from the tail.
// The dealer's fourteenth tile immediately after exchange is not a new draw.
function position(g) {
  if (g.phase==='exchange') return {start:13*g.viewSeat+(g.viewSeat>(g.dealer+g.viewSeat)%4?1:0),tiles:g.players[0].hand,deal:true}
  if(g.phase!=='turn' || g.actor!==0 || !g.drawn || g.event.text==='换牌完成') return null
  const blood=g.variant==='sichuan'
  const size=blood?108:136
  const tail=blood?g.kongPayments.length:2*g.indicators.length-1
  const supplement=g.event.seat===0 && g.event.voice==='kong'
  return {start:supplement?size-tail:size-1-tail-g.wallCount,tiles:[g.drawn],deal:false}
}
module.exports={build,open,check,position}
