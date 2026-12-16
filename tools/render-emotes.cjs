// Offline artwork for the table. Run with Node 24, @resvg/resvg-js 2.6.2 and gifenc 1.0.3.
// Each pose is painted on a 100-unit stage. No fonts, web assets or runtime dependencies.
const {Resvg}=require('@resvg/resvg-js')
const {GIFEncoder,quantize,applyPalette}=require('gifenc')
const {writeFileSync}=require('node:fs')
const {join}=require('node:path')

const ink='#492016', skin='url(#gold)', glove='url(#glove)', gloss='#fff8c8', white='#fffdf2'
const defs=`<defs>
  <radialGradient id="gold" cx="43%" cy="32%" r="69%">
    <stop stop-color="#fffa94"/><stop offset=".55" stop-color="#ffda38"/>
    <stop offset=".84" stop-color="#ffac13"/><stop offset="1" stop-color="#f27b0c"/>
  </radialGradient>
  <linearGradient id="glove" x2="0" y2="1">
    <stop stop-color="#fff291"/><stop offset=".56" stop-color="#ffcd36"/><stop offset="1" stop-color="#ff951a"/>
  </linearGradient>
  <linearGradient id="rage" x2="0" y2="1">
    <stop stop-color="#f53a28"/><stop offset=".45" stop-color="#ff782b"/><stop offset="1" stop-color="#ffcc24"/>
  </linearGradient>
  <linearGradient id="blue" x2="0" y2="1">
    <stop stop-color="#5380b4"/><stop offset=".3" stop-color="#7adcea"/>
    <stop offset=".6" stop-color="#ffe571"/><stop offset="1" stop-color="#fda534"/>
  </linearGradient>
  <linearGradient id="glass" x2=".4" y2="1">
    <stop stop-color="#586697"/><stop offset=".5" stop-color="#232340"/><stop offset="1" stop-color="#081026"/>
  </linearGradient>
</defs>`
const ellipse=(x,y,rx,ry,fill=ink,stroke='none',width=2)=>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
const dot=(x,y,r,fill,stroke,width)=>ellipse(x,y,r,r,fill,stroke,width)
const shape=(d,fill,stroke=ink,w=2.3)=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`
const line=(d,w=3,c=ink)=>shape(d,'none',c,w)
const place=(x,y,content,angle=0,sx=1,sy=sx)=>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${sx} ${sy})">${content}</g>`
const pair=draw=>[-1,1].map(draw).join('')
const star=(x,y,r,angle=0)=>place(x,y,shape('M0 -10 Q1 -2 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -2 0 -10',gloss,'#ae510f',1.6),angle,r/10)
const pulse=(t,n=1)=>.5-.5*Math.cos(t*n*2*Math.PI)
const ramp=(t,a,b)=>Math.max(0,Math.min(1,(t-a)/(b-a)))
const ease=(t,a,b)=>{const u=ramp(t,a,b);return u*u*(3-2*u)}
const beat=(t,a,b,c)=>ease(t,a,b)-ease(t,b,c)

function face(features,{x=50,y=48,turn=0,sx=1,sy=1,color=skin}={}) {
  return place(x,y,
    ellipse(0,0,35,34,color,white,6)+ellipse(0,0,35,34,'none',ink,2.6)+
    line('M-28 -13 Q-24 -23 -13 -27',3.5,gloss)+dot(-7,-29,1.6,gloss)+
    pair(d=>ellipse(d*23,8,7.6,4.5,'#ff8945')+ellipse(d*24,7,3.2,1,'#ffc56c'))+
    features,turn,sx,sy)
}
function eye(x,y,r,dx=0,dy=0) {
  return ellipse(x,y,r,r*1.08,white,ink,2.4)+dot(x+dx,y+dy,r*.59)+dot(x+dx-r*.16,y+dy-r*.22,r*.2,white)
}
const smile=line('M-15 6 Q0 19 15 6',3.2)
const laugh=shape('M-17 4 Q0 9 17 4 C14 30 -14 30 -17 4','#6d1f20')+
  shape('M-10 17 Q0 10 10 17 Q0 26 -10 17','#ff7279','none')+
  shape('M-14 6 Q0 10 14 6 L12 10 Q0 13 -12 10',white,'none')
const happyEyes=pair(d=>place(14*d,-6,line('M-8 2 Q0 -11 8 2',4.3)))
const palm=shape('M-12 8 Q-19 -5 -15 -7 Q-12 -10 -8 -4 L-9 -16 Q-9 -22 -4 -20 Q-2 -20 -2 -16 L-2 -21 Q0 -26 4 -23 Q6 -22 6 -16 Q7 -21 11 -19 Q14 -18 13 -10 Q18 -15 19 -7 L18 4 C17 23 -5 24 -12 8',glove)+
  line('M-2 -16 L-2 -8 M6 -16 L6 -8 M13 -10 L13 -5 M-8 -4 Q1 -2 2 6',1.5,'#b76316')+
  line('M-6 -16 L-6 -10 M2 -20 L2 -15',2,gloss)
const fist=shape('M-12 8 C-20 0 -15 -13 -10 -12 Q-6 -17 -1 -13 Q6 -17 9 -10 Q17 -10 14 -1 C19 12 0 20 -12 8',glove)+
  line('M-10 -12 L-9 -6 M-1 -13 L-1 -7 M9 -10 L8 -5 M14 -1 Q-2 -6 1 2 Q3 5 8 5',1.8,'#944716')
const tile=(x,y,angle=0,s=1,pip=false)=>place(x,y,
  shape('M-10 -10 Q-10 -14 -6 -14 H6 Q10 -14 10 -10 V12 Q10 16 6 16 H-6 Q-10 16 -10 12Z','#28ac75')+
  shape('M-10 -10 Q-10 -14 -6 -14 H6 Q10 -14 10 -10 V7 Q10 11 6 11 H-6 Q-10 11 -10 7Z',white)+
  (pip?dot(0,-1,6,'#1c7e68')+dot(0,-1,4,white)+dot(0,-1,2.5,'#eb372f'):
    line('M-6 -6 H6 V3 H-6 Z M0 -10 V7',2.8,'#df332c')),angle,s)

const stickers={
  // The magnifying glass follows the tile. Its lens enlarges one eye.
  ponder(t) {
    const p=pulse(t),x=-12+18*ease(p,.1,.9),y=-4+3*p
    const brow=line('M-23 -14 Q-12 -22 -6 -14 M7 -9 L22 -16',3.8)
    const lens=dot(0,0,18,'#93e6ff',ink,3)+dot(0,0,15,'#e9faff',ink,1.6)+
      eye(0,1,10,2-5*p,3)+line('M-12 -4 Q-10 -10 -4 -12',3,white)+
      shape('M-13 12 L-18 8 L-33 26 Q-33 31 -25 32 L-10 15Z','#ad6232')
    return face(brow+eye(-13,-3,7,0,2)+eye(14,-2,7,-1,2)+line('M-5 14 Q1 11 8 14',3.4),{turn:-8+12*p})+
      place(50+x,48+y,lens)+place(26+x,69+y,fist,35,.69)+
      tile(75-7*p,74,-18+24*p,1.14)+place(85-7*p,81,fist,-12,-.68,.68)+
      place(83,14,line('M-6 -3 C-8 -14 10 -14 6 -4 Q5 -1 0 1 V4',4)+dot(0,10,2.4),12,.78+.24*p)
  },
  // Anticipation, double take, hold, settle.
  startled(t) {
    const a=beat(t,0,.11,.2), pop=beat(t,.1,.24,.37), hold=ease(t,.13,.22)-ease(t,.76,.98)
    const r=6+5*hold+2*pop
    const eyes=pair(d=>eye(d*14,-6,r,-2*d,hold*1.6)+
      place(d*14,-13-hold*11,line('M-6 0 Q0 -5 6 0',3.6),d*18))
    const y=49+5*a-8*pop
    return face(eyes+ellipse(0,13,6+3*hold,4+8*hold,'#6f2020',ink,2.6)+ellipse(0,14+6*hold,5,2.5,'#ff858b'),
      {y,sx:1+.06*a-.06*pop,sy:1-.14*a+.1*pop})+
      pair(d=>place(50+d*(25+4*pop),y+28-10*hold-3*a,palm,20*d,d*.75,.75))+
      (hold>0?pair(d=>place(50+d*35,17,line('M0 -9 L0 1',5,'#b23620')+dot(0,8,2.7,'#b23620'),d*33,hold)): '')
  },
  angry(t) {
    // Wind up, lift the front of the felt, then let the loose tiles tumble.
    const bend=beat(t,0,.22,.32), toss=ease(t,.22,.39)-ease(t,.68,.92)
    const shake=Math.sin(10*t*Math.PI)*2*toss, height=60+6*bend-20*toss
    const mouth=shape('M-15 18 Q0 -10 15 18 Q0 25 -15 18','#7a1920')+
      shape('M-9 18 Q0 11 9 18 Q0 22 -9 18','#ff8984','none')
    const scowl=pair(d=>place(0,0,
      shape('M5 -5 L25 -14 C30 8 8 8 5 -5',white)+dot(12,-3,3.5)+
      line('M3 -4 L26 -16',4.3),0,d,1))
    const table=shape('M-30 2 L-27 15 H-22 L-20 2 M20 2 L21 15 H26 L30 2','#905427')+
      shape('M-39 -4 L39 -4 V5 H-39 Z','#c88037')+
      shape('M-39 -4 L-30 -14 H30 L39 -4Z','#108467')
    const u=ramp(t,.24,.84)
    return face(scowl+mouth,{x:50+shake,y:height,sy:1-.16*bend,color:'url(#rage)'})+
      place(50+shake,78+3*bend-8*toss,table,-14*toss)+
      pair(d=>place(50+d*(26+10*toss),76+5*bend-35*toss-d*6*toss,fist,-d*18,d*.73,.73))+
      (t<.8?pair(d=>tile(50+d*(17+19*u),67+5*bend-230*u*(1-u)+24*u*u,d*(6+270*u),.72,d<0)):'')+
      (toss>.2?place(69+shake,height-26,line('M-8 -1 Q-2 -1 -2 -8 M2 -8 Q2 -1 8 -1 M2 7 Q2 2 8 2 M-8 2 Q-2 2 -2 7',3,white),15,toss):'')
  },
  clap(t) {
    const clap=Math.pow(pulse(t,3),.68), y=47+5*clap
    return face(happyEyes+laugh,{y,sy:1-.05*clap})+
      pair(d=>place(50+d*(28-21*clap),y+29,palm,(-24-9*clap)*d,d*.82,.82))+
      pair(d=>star(50+d*36,32-12*clap,5+6*clap,10*d))+
      (clap>.7?line('M46 61 L43 54 M54 61 L57 54',3,white):'')
  },
  giggle(t) {
    const p=pulse(t,4), turn=Math.sin(2*t*Math.PI)*7
    const y=47+4*p, eyes=pair(d=>place(14*d,-5,
      line('M-8 -6 L6 0 L-7 4',3.9),0,d,1))
    const tear=shape('M0 -7 C-4 1 -6 4 -2 7 Q5 9 4 3Z','#5adcf9','#075074',1.8)+dot(-1,3,1.5,white)
    return face(eyes+laugh,{y,turn,sy:1-.04*p})+
      place(57+turn*.35,y+16+p*3,palm,-47,.95,.8)+
      pair(d=>place(50+d*(30+8*p),y-1+p*5,tear,-d*50,.9))+
      pair(d=>place(50+37*d,30,line('M0 0 L4 -6 M3 4 L9 2',3,'#fba812'),0,d*(1-p*.5),1-p*.5))
  },
  peek(t) {
    const open=beat(t,.18,.35,.57)+beat(t,.53,.68,.89)
    const y=53-open*6
    const eyes=eye(-13,-5,9,1,2)+eye(13,-5,9,-1,2)
    return face(eyes+ellipse(0,13,4,5),{y,turn:-8*open})+
      place(31,y-1,palm,12,-1.12,1.15)+place(69+open*4,y-1+open*17,palm,-12+25*open,1.12,1.15)+
      [-2,-1,0,1,2].map(i=>tile(50+i*15,83+Math.abs(i),i*3,.72,i%2)).join('')+
      (open>.4?star(82,17,8*open):'')
  },
  wish(t) {
    const p=pulse(t,2), reach=beat(t,.1,.23,.52)+beat(t,.56,.7,.9)
    const pupils=pair(d=>place(d*14,-8,ellipse(0,0,10.8,12,ink)+
      dot(0,3,7,'#98432a')+dot(-3,-4,4.6,white)+dot(5,2,2.3,white)+dot(-1,7,1,gloss)))
    const mouth=line('M-9 9 Q-6 14 0 9 Q6 14 9 9',3)
    return face(pupils+mouth,{y:49+4*p,turn:3-6*p})+
      tile(50,79-11*reach,6-12*p,1.05)+
      pair(d=>place(50+d*(19-5*reach),79-9*reach,fist,d*24,-d*.78,.78))+
      pair(d=>star(50+d*36,28-13*reach,7+4*reach,d*12))
  },
  sweat(t) {
    const p=beat(t,.08,.28,.7), y=44+9*p
    const eyes=pair(d=>place(d*14,-5,line('M-7 1 Q0 -6 7 1',3.6)+line('M-5 -7 L6 -12',2.3),0,-d,1))
    const grin=shape('M-14 8 Q0 12 14 8 C9 23 -9 23 -14 8',white)
    const drop=shape('M0 -13 C-2 -7 -16 8 -3 13 C6 16 12 7 6 -2Z','#48d4ff','#135677')+
      line('M-3 2 Q-6 6 -3 8',2.6,white)
    const slide=ramp(t,.06,.7)
    return face(eyes+grin,{y,turn:8*p})+
      place(78+6*p,y-20+26*slide,drop,-15,1.12-.93*ease(t,.68,.87))+
      place(30+21*p,76-10*p,fist,-20,1.03)+
      (t>.5?place(12,58-11*slide,line('M-5 9 Q5 1 -1 -8 M3 12 Q13 4 8 -5',3,white),-30,beat(t,.5,.72,.98)):'')
  },
  speechless(t) {
    const flop=ease(t,.13,.35)-ease(t,.85,1),y=46+22*flop
    const stare=pair(d=>place(14*d,-5,ellipse(0,0,8,6,white)+dot(0,-1,3)+line('M-10 -3 H10',3.8)))
    const faceMarks=stare+line('M-8 11 H8',3.3)+line('M-20 -20 V-13 M-14 -24 V-14 M-8 -23 V-16',2.4,'#36466d')
    const u=ramp(t,.27,.86)
    const soul=shape('M-5 6 C-20 -6 -3 -19 6 -9 Q13 -4 8 4 Q1 10 11 16 Q-6 15 -5 6',white,'#376079')+
      ellipse(-4,-2,1.2,2.5)+ellipse(3,-2,1.2,2.5)+line('M-3 3 H3',1.7)
    return face(faceMarks,{y,turn:7*flop,sx:1+.14*flop,sy:1-.39*flop,color:'url(#blue)'})+
      pair(d=>place(50+31*d,82,fist,d*10,d*.65,.6))+
      (u>0&&u<1?place(70+9*Math.sin(u*5),56-44*u,soul,-u*25,Math.sin(u*Math.PI)*1.3):'')
  },
  confident(t) {
    const shade=ease(t,.1,.3)-ease(t,.84,1), y=47+4*beat(t,.19,.31,.45)
    const glasses=line('M-34 -7 Q-20 -12 0 -5 Q20 -12 34 -7',4)+
      pair(d=>place(0,0,shape('M3 -6 Q18 -10 30 -7 L27 3 Q24 12 11 9 Q6 8 3 -6','url(#glass)','#191321',3)+
        line('M10 3 L15 -4 M16 4 L22 -4',2,'#8ccaf0'),0,d,1))
    return face(happyEyes+smile+place(0,-23*(1-shade),glasses),{y,turn:-7*shade})+
      place(75,32+18*shade,fist,19,.77)+
      star(25,44,11*beat(t,.28,.45,.71),12)+tile(25,77,-18+9*shade,1.12)+place(14,84,fist,-16,.69)
  },
}
const previews={ponder:.22,startled:.42,angry:.51,clap:.28,giggle:.13,peek:.36,wish:.3,sweat:.4,speechless:.54,confident:.59}
const pixels=96
function paint(pose,t,size=pixels) {
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" stroke-linejoin="round" stroke-linecap="round">${defs}${pose(t)}</svg>`
  return new Resvg(svg,{font:{loadSystemFonts:false}}).render()
}

function render(kind,pose,folder,preview=previews[kind],count=24) {
  // A single palette keeps the gradients stable from frame to frame.
  const frames=Array.from({length:count},(_,n)=>{
    const pixels=paint(pose,n/count).pixels
    // resvg supplies premultiplied channels. Undo the matte before binary transparency.
    for(let i=0;i<pixels.length;i+=4) {
      const a=pixels[i+3]
      if(a===255)continue
      if(a<125)pixels.fill(0,i,i+4)
      else {
        for(let c=i;c<i+3;c++)pixels[c]=Math.min(255,Math.round(pixels[c]*255/a))
        pixels[i+3]=255
      }
    }
    return pixels
  })
  const palette=quantize(Buffer.concat(frames),124,{format:'rgba4444',oneBitAlpha:true})
  const transparentIndex=palette.findIndex(c=>!c[3])
  const gif=GIFEncoder()
  for (const frame of frames) {
    const indexed=applyPalette(frame,palette,'rgba4444')
    gif.writeFrame(indexed,pixels,pixels,{palette:frame===frames[0]?palette:undefined,
      transparent:true,transparentIndex,dispose:2,repeat:0,delay:100})
  }
  gif.finish()
  writeFileSync(join(folder,kind+'.gif'),gif.bytes())
  writeFileSync(join(folder,kind+'.png'),paint(pose,preview).asPng())
}

if(require.main===module) {
  const folder=process.argv[2] || join(__dirname,'../miniprogram/effects/emotes')
  for(const [kind,pose] of Object.entries(stickers)) render(kind,pose,folder)
}
module.exports={stickers,paint,previews,render,ink,white,gloss,skin,palm,star,shape,place,pair,dot,ellipse,line,pulse,ease,beat}
