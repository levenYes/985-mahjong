// Synthetic excerpts in mjreplay's relative player order. No account or wall data.
const {parseCompactTiles,tileLabel}=require('../../miniprogram/mahjong/engine/tiles')

function excerpt(humans,discard,initial='1122m 3344p 5566s E',river){
  const players=Array.from({length:4},()=>({river:[],melds:[],riichi:false}))
  const self=players[0]
  self.hand=parseCompactTiles(initial)
  const frames=[]
  function record(actor,event,phase='turn'){
    const indicators=phase==='exchange'?[]:[humans===4?'south':'white']
    frames.push(structuredClone({
      round:1,viewSeat:2,dealer:1,actor,turn:actor??1,phase,players,indicators,
      event,eventNumber:frames.length,drawn:actor===0?'south':null,options:[],
    }))
  }
  players.forEach((p,i)=>p.progress=i<humans?'choosing':'auto')
  record(null,{seat:1,text:'开局'},'exchange')
  players.forEach(p=>delete p.progress)
  record(1,{seat:1,text:'换牌完成'})
  for(const seat of [1,2,3,0]){
    const tile=seat===0?discard:river?river[seat-1]:seat===3 && humans===4?'north':'east'
    if(seat===3) self.hand.push('south')
    if(seat===0) self.hand.splice(self.hand.indexOf(tile),1)
    players[seat].river.push(tile)
    record((seat+1)%4,{seat,tile,text:tileLabel(tile),voice:tile})
  }
  return {frames}
}
module.exports=()=>[excerpt(1,'south'),excerpt(3,'east'),excerpt(4,'south')]

module.exports.approaches=()=>[
  excerpt(1,'south','1144m 2255p 88s E W N'),
  excerpt(3,'south','123678m 123p 23s E N',['red','white','green']),
  excerpt(4,'south','123456m 123p 45s E N',['red','white','green']),
]
