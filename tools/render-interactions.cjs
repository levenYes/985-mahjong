// Offline artwork for the 600 ms flight and its landing. See render-emotes.cjs for dependencies.
const {join}=require('node:path')
const {render,ink,white,gloss,skin,palm,star,shape,place,pair,dot,ellipse,line,pulse,ease,beat}=require('./render-emotes.cjs')
const jade='#139775', ruby='#eb3851'
const heart=shape('M0 11 C-27 -7 -7 -18 0 -7 C7 -18 27 -7 0 11',ruby,white,2)
const petals=Array.from({length:5},(_,i)=>place(0,0,shape('M0 3 C-13 -3 -12 -20 -2 -17 C9 -23 13 -4 0 3',ruby,'#941c3b',1.5),i*72)).join('')
const blossom=petals+dot(0,0,8,'#fb6572','#9c2132')+line('M-5 -2 Q2 -6 4 0 Q5 4 -1 3',2,'#a82742')
const drink=shape('M-11 -19 L-8 12 Q0 17 8 12 L11 -19Z','#fffcdd')+
  shape('M-17 -11 H-23 Q-31 0 -18 6 H-15Z','none',ink,4)+
  shape('M-17 -20 Q-20 11 -16 18 Q-3 24 10 18 L12 -20Z','#fff9d4')+
  shape('M-14 -13 L-13 14 Q-4 19 7 15 L9 -14Z','#ffa618','none')+
  line('M-9 -9 V10 M-3 -6 V13',2,gloss)+
  shape('M-18 -15 C-25 -22 -17 -28 -13 -27 Q-6 -37 0 -29 Q16 -32 13 -16 Q3 -19 3 -10 Q-1 -4 -6 -14Z',white)
const burst=(p)=>pair(d=>star(50+34*d,26-13*p,6+5*p,18*d))
const icons={
  flower(t){
    const p=ease(t,.26,.54), tilt=6*Math.sin(t*10)
    const wrap=shape('M21 49 L79 49 L57 83 L43 83Z','#9df1cd')+
      shape('M20 44 L62 75 L45 91Z','#fff1d0')+
      shape('M80 44 L35 78 L53 91Z','#ffe5a0')
    return (
      pair(d=>place(50+d*(10+15*p),41,blossom,d*30,.65+.27*p))+
      place(50,27,blossom,tilt,1.22)+wrap+place(50,73,heart,tilt,1.1))+
      pair(d=>place(50+d*32,16-6*p,heart,d*24,.4*p))
  },
  toast(t) {
    const p=beat(t,.17,.39,.72)+beat(t,.72,.85,1)
    return pair(d=>place(50+d*(22-4*p),56-5*p,drink,d*(-12+34*p),-d*.88,.88))+
      star(50,18,4+10*p,13)+pair(d=>dot(50+34*d,23-9*p,3,gloss,ink,1.5))
  },
  egg(t) {
    const p=ease(t,.32,.46)
    const shell=shape('M0 -37 C24 -37 45 18 21 30 Q1 44 -21 30 C-45 18 -24 -37 0 -37Z','#fff0cd')+
      ellipse(-11,-15,5,10,white)+pair(d=>ellipse(d*10,-1,3,5))+ellipse(0,10,4,5,'#ac5539',ink)
    return p<.6?place(50,50,shell,Math.sin(t*30)*12,1+p*.4,1-p*.55):
      place(50,51,shape('M-36 11 Q-52 -8 -27 -14 C-29 -37 -11 -43 1 -31 C14 -45 36 -37 31 -19 Q53 -13 37 6 Q47 29 21 27 Q8 47 -8 32 C-32 39 -41 26 -36 11',white)+
        dot(0,-1,22,skin,'#b96514',2)+ellipse(-9,-11,5,3,gloss)+
        pair(d=>line(`M${10*d} -8 l${-5*d} 8 M${5*d} -8 l${5*d} 8`,2.6))+
        line('M-8 9 Q-3 5 0 9 Q3 13 8 9',2.6),-8+12*pulse(t,3),.96)
  },
  bomb(t) {
    const p=pulse(t,3)
    const eyes=pair(d=>place(0,0,shape('M5 -3 L25 -12 Q23 12 5 -3','#ffec8f',ink,2)+dot(15,-3,3),0,d,1))
    return place(50,53,dot(0,0,34,'url(#glass)',white,5)+dot(0,0,34,'none',ink,2)+
      line('M-25 -14 Q-21 -25 -11 -26',4,'#a5b5fc')+eyes+
      shape('M-16 9 Q0 17 16 9 Q1 33 -16 9',white)+
      pair(d=>place(24*d,-20,shape('M-12 0 L-2 -16 L7 4Z','#df3f68'),d*25,d,1)),9-18*p)+star(50,15,7+5*p)
  },
  tea(t) {
    const p=pulse(t,2)
    return pair(d=>place(50+10*d,21,line('M0 13 Q-6 7 0 2 Q6 -2 0 -10',4,white),d*(6+6*p)))+
      ellipse(50,79,34,8,'#84dfba',ink,3)+
      shape('M76 45 Q98 35 91 57 Q87 65 73 65Z','#e0ffef')+
      shape('M12 41 Q50 52 82 41 Q81 81 47 81 Q13 81 12 41Z','#bfebcb',ink,3)+
      ellipse(47,41,35,11,white,ink,3)+ellipse(47,43,30,7,'#b36625')+
      line('M25 41 Q32 38 44 39',2,'#ffdc66')+
      place(47,63,heart,-10,.72+.1*p)
  },
  'high-five'(t) {
    const p=beat(t,.18,.38,.62)+beat(t,.64,.79,.99)
    return pair(d=>place(50+d*(25-11*p),58-6*p,palm,d*(-8+21*p),-d*1.24,1.48))+
      star(50,16,6+7*p)+pair(d=>star(50+35*d,25,6,12*d))
  },
  clover(t) {
    const clover=[0,90,180,270].map(angle=>place(0,0,
      shape('M0 0 C-34 -21 -12 -42 0 -27 C13 -42 34 -21 0 0Z','#62d857','#155934',2.5)+
      line('M0 -6 L0 -19',3,'#239148')+dot(-9,-24,3,'#c4ff7c'),angle)).join('')
    return line('M48 46 Q43 78 26 89',7,ink)+line('M48 46 Q43 78 26 89',4,jade)+
      place(50,44,clover+dot(0,0,6,skin,'#16633c'),37+90*ease(t,0,.47)+12*pulse(t,2))+burst(pulse(t,2))
  },
  trophy(t) {
    const p=pulse(t,2)
    return place(50,47-4*p,
      pair(d=>place(0,0,shape('M20 -24 H38 Q42 1 17 3 L15 -4 Q31 -5 30 -17 H18Z',skin),0,d,1))+
      shape('M-25 -29 H25 Q24 5 6 9 V19 L17 25 V30 H-17 V25 L-6 19 V9 Q-24 5 -25 -29',skin,ink,3)+
      line('M-18 -22 Q-18 -11 -13 -6',4,gloss)+
      shape('M-22 30 H22 V42 H-22Z','#bb5528')+line('M-12 36 H12',5,gloss)+
      shape('M0 -23 L4 -15 L14 -14 L7 -7 L9 2 L0 -3 L-9 2 L-7 -7 L-14 -14 L-4 -15Z','#f34836','#a54418'),-5+10*p)+burst(p)
  },
}
if(require.main===module) {
  const dir=process.argv[2] || join(__dirname,'../miniprogram/effects/emotes')
  for (const [kind,pose] of Object.entries(icons))
    render(kind,pose,dir,kind==='egg'?.16:kind==='toast'?.34:.6,16)
}
module.exports=icons
