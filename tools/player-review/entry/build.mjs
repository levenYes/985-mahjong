// Independent design demo. No imported replay files or network endpoints.
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import review from '../analyze.cjs'
import {tileImage} from '../../tile-art.mjs'
import tiles from '../../../miniprogram/mahjong/engine/tiles.js'

const {parseCompactTiles,tileIndex,tileLabel,TILE_IDS}=tiles
const read=(file,encoding='utf8')=>readFileSync(new URL(file,import.meta.url),encoding)
const asset=path=>'data:image/'+(path.endsWith('.jpg')?'jpeg':'png')+';base64,'+
  read('../../../miniprogram/'+path,'base64')
const seats=['我','下家','对家','上家']

// Three synthetic, no-call 985 excerpts. Only relative seat 0 has a hand.
function excerpt(round,initial,cycles){
  const players=seats.map(()=>({river:[],melds:[],riichi:false,progress:'choosing'}))
  const hand=players[0].hand=parseCompactTiles(initial)
  const frames=[]
  function record(actor,event,drawn=null,phase='turn'){
    frames.push(structuredClone({players,round,phase,actor,drawn,viewSeat:2,dealer:1,
      event,eventNumber:frames.length,indicators:phase==='exchange'?[]:['white'],
      wallCount:83-Math.min(frames.length,14),options:[]}))
  }
  record(null,{seat:1,text:'开局'},null,'exchange')
  players.forEach(p=>delete p.progress)
  record(1,{seat:1,text:'换牌完成'})
  for(const [right,far,left,draw,discard] of cycles){
    for(const [seat,tile] of [[1,right],[2,far],[3,left],[0,discard]]){
      if(seat===3) hand.push(draw)
      if(seat===0){
        if(!hand.includes(tile)) throw Error('演示弃牌不在手中')
        hand.splice(hand.indexOf(tile),1)
        hand.sort((a,b)=>tileIndex(a)-tileIndex(b))
      }
      players[seat].river.push(tile)
      record((seat+1)%4,{seat,tile,voice:tile,text:tileLabel(tile)},seat===3?draw:null)
    }
  }
  record(null,{seat:1,text:'流局',drawReason:'consent'},null,'ended')
  return {frames}
}

// This is a projection of the demonstration's restricted frame set only.
// Do not serialize original frame objects, arbitrary event text or identities.
export function project(replay){
  const {round,checked,points,approaches}=review.analyze(replay)
  const comparisons=[
    ...points.map(p=>({...p,type:'听口'})),
    ...approaches.map(p=>({...review.progression(p),frame:p.frame,type:'进张'}))
  ].sort((a,b)=>a.frame-b.frame)
  const frames=replay.frames.map(f=>{
    const {actor,dealer,viewSeat,wallCount,drawn,phase,indicators,event}=f
    const caption=phase==='exchange'?'开局换三张':phase==='ended'?'协商流局':
      event.tile?seats[event.seat]+'打出'+tileLabel(event.tile):'换牌完成'
    return {actor,dealer,viewSeat,wallCount,drawn,indicators,caption,
      hand:f.players[0].hand,rivers:f.players.map(p=>p.river)}
  })
  const marks=replay.frames.flatMap((f,i)=>i && (f.phase==='ended'||replay.frames[i-1].phase==='exchange')?
    [{index:i-1,label:f.phase==='ended'?'协商流局':'换三张'}]:[])
  return {round,checked,points:comparisons,frames,marks}
}

export function rounds(){
  const opening=['red','white','green','south','south']
  const middle=['9p','1p','3s','west','west']
  const last=['8m','7p','9s','2s','2s']
  return [
    excerpt(1,'1144m 2255p 88s E W N',[
      ['east','east','east','south','south'],
      ['9p','1p','3s','west','north'],
      ['8m','7p','9s','south','east']
    ]),
    excerpt(2,'123678m 123p 23s E N',[opening,middle,last]),
    excerpt(3,'147m 258p 369s E W N C',[opening,middle,last])
  ].map(project)
}

export function build(){
  const images={cloth:asset('mahjong/assets/table/mahjong-table-straight.jpg'),dial:asset('mahjong/assets/table/dial-base.png')}
  for(const id of ['opposite','side-hand','stack-1','stack-2','side-1','side-2','dial-0','dial-1','dial-2','dial-3'])
    images[id]=asset('mahjong/assets/table/'+id+'.png')
  for(let seat=0;seat<4;seat++) images['portrait'+seat]=asset('assets/portraits/'+seat+'.jpg')
  for(const id of TILE_IDS) images[id]=tileImage(id)
  for(const id of ['blank',...TILE_IDS.filter(t=>t.endsWith('m')||['9s','9p','white'].includes(t))])
    images['face'+id]=asset((id==='9m'||id==='blank'?'assets':'mahjong/assets')+'/hand/'+id+'.png')
  const labels=Object.fromEntries(TILE_IDS.map(id=>[id,tileLabel(id)]))
  const data=JSON.stringify({rounds:rounds(),images,labels,seats}).replaceAll('<','\\u003c')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>985 麻将 · 本人回放演示</title><style>${read('entry.css')}</style></head>
<body><main id="app"></main><script>(()=>{const {rounds,images,labels,seats}=${data}
${read('entry.js')}
})()</script></body></html>`
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const file=resolve(process.argv[2]||join(mkdtempSync(join(tmpdir(),'985-entry-')),'index.html'))
  writeFileSync(file,build(),{mode:0o600,flag:'wx'})
  console.log(file)
}
