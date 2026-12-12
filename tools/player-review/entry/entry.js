const app=document.getElementById('app')
const positions=[4,0,0]
let page='replay',roundIndex=0,timer=null,point=0,alt=0,trial,caption=''
const current=()=>rounds[roundIndex]
const position=()=>positions[roundIndex]
const label=t=>labels[t]+(['east','south','west','north'].includes(t)?'风':'')
const image=(id,alt='')=>`<img alt="${alt}" src="${images[id]}">`
const button=(action,text,n='',attrs='')=>`<button data-action="${action}" data-n="${n}" ${attrs}>${text}</button>`
const disabled=value=>value?'disabled':''
const pressed=value=>'aria-pressed="'+value+'"'
function tile(id,cls=''){
  const face='face'+id
  const art=images[face]?image(face,label(id)):image('faceblank')+image(id,label(id))
  return `<i class="tile ${cls}">${art}</i>`
}
function handLine(hand,drawn,mark=''){
  // The replay proves a tile value, not which copy of a pair was discarded.
  if(hand.indexOf(mark)!==hand.lastIndexOf(mark)) mark=''
  return hand.map((t,i)=>tile(t,(i===hand.lastIndexOf(drawn)?'drawn ':'')+(t===mark?'marked':''))).join('')
}
function history(){
  return `<div class="archive">
    <aside>战绩与回放<h1>本场牌局</h1>
      <div class="cover">${tile('9m')}${tile('8s')}${tile('5p')}</div>
      <p>985 麻将 · 合成演示</p></aside>
    <section class="ledger"><header>逐局回放<small>${rounds.length} 局可回看</small></header>
    ${rounds.map((r,i)=>button('round',`<b>${r.round} 局</b><span>协商流局<small>${r.points.length?'可对比 '+r.points.length+' 处':'暂无可对比出牌'}</small></span>
      <small>${positions[i]?'继续 · 第 '+(positions[i]+1)+' 步':'从头播放'}</small> ▶`,i)).join('')}
    </section></div>`
}
// Same stack ordering as visibleWall, restricted to the no-kong demo.
function wall(f){
  const end=136-f.indicators.length,start=end-f.wallCount
  return [1,0,3,2].map((absolute,j)=>{
    const seat=(absolute+4-f.viewSeat)%4
    return `<div class="wall side${seat}">${Array.from({length:17},(_,k)=>{
      const first=34*j+2*([0,3].includes(seat)?16-k:k)
      const layers=Math.min(end,first+2)-Math.max(first,start)
      return '<i>'+(layers>0?image((seat%2?'side-':'stack-')+layers):'')+'</i>'
    }).join('')}</div>`
  }).join('')
}
function board(f){
  const turn=f.actor??f.dealer
  const winds=['东','南','西','北']
  return `<div class="plane" style="--cloth:url('${images.cloth}')">
    ${wall(f)}
    <div class="dial">${image('dial')}${f.actor!=null?image('dial-'+f.actor):''}
      ${seats.map((_,i)=>`<b class="side${i}">${winds[(i-f.dealer+4)%4]}</b>`).join('')}</div>
    ${seats.map((s,i)=>`<div class="river side${i}">${f.rivers[i].map(t=>tile(t)).join('')}</div>
      ${i?`<div class="backs side${i}">${('<i>'+image(i===2?'opposite':'side-hand')+'</i>').repeat(13+Number(i===turn))}</div>`:''}`).join('')}
    </div>
    ${seats.map((s,i)=>`<div class="seat side${i} ${f.actor===i?'active':''}">${image('portrait'+i)}<span>${s}${i===f.dealer?' · 庄':''}</span></div>`).join('')}
    <div class="rack">${handLine(f.hand,f.drawn)}</div>`
}
function replay(){
  const r=current(),i=position(),f=r.frames[i],last=r.frames.length-1
  return `<div class="table">
    ${board(f)}
    <div class="hud">${button('history','‹ 逐局回放')}<b aria-label="剩余 ${f.wallCount} 张">${f.wallCount}</b>${f.indicators.map(t=>tile(t)).join('')}</div>
    <div class="round">第 ${r.round} 局</div><small class="sample">合成演示</small>
    <footer><div class="progress"><span>${caption||f.caption}</span>
      <label><input type="range" aria-label="回放进度" value="${i}" min="0" max="${last}" step="1">${i+1} / ${last+1}</label></div>
      ${button('key','‹ 关键',-1,disabled(!r.marks.some(m=>m.index<i)))}
      ${button('step','上一步',-1,disabled(!i))}
      ${button('play',timer?'暂停':i===last?'重播':'播放')}
      ${button('step','下一步',1,disabled(i===last))}
      ${button('key','关键 ›',1,disabled(!r.marks.some(m=>m.index>i)))}
      ${button('review','我的复盘'+(r.points.length?' · '+r.points.length:''))}
    </footer></div>`
}
function panel(o,type,actual){
  const draw=o.draws?.find(d=>d.tile===trial)
  const metric=type==='听口'?`听口未见 <b>${o.total}</b> 张`:`有效进张 <b>${o.effective}</b> 张`
  let body
  if(type==='听口'){
    body=o.cards.map(c=>{
      const s=c.seen
      const river=s.rivers.reduce((a,b)=>a+b,0)
      return `<div>听${label(c.tile)} · ${c.sevenPairs?'七对 · ':''}${c.fan}</div>
        <small>4 − 手牌 ${s.hand} − 牌河 ${river} − 指示牌 ${s.indicators} = ${c.remaining} 张</small>`
    }).join('')
  }else{
    const routes=draw?.routes.filter(r=>r.total>0)
    body=`<small>有效牌 · ${o.draws.filter(d=>d.status==='effective').map(d=>label(d.tile)+'×'+d.remaining).join('、')||'无'}</small>`
    if(!draw) body+='假设摸'+label(trial)+'后不能进听'
    else if(!routes.length) body+=draw.status==='exhausted'?'有资格，听口已全部见完':'能成形，但没有 985 胡牌资格'
    else{
      const best=routes[0]
      body+=`<div>再打${label(best.discard)}，听${best.cards.filter(c=>c.remaining).map(c=>label(c.tile)+'×'+c.remaining).join('、')}</div>
      <small>${[...new Set(best.cards.filter(c=>c.remaining).flatMap(c=>c.qualifications))].join('、')} · 听口未见 ${best.total} 张</small>`
    }
  }
  return `<article><header>${tile(o.discard)}<strong>${actual?'实打':'改打'}${label(o.discard)}</strong><span>${metric}</span></header>
    <div class="evidence">${body}</div></article>`
}
function comparison(){
  const r=current(),p=r.points[point]
  const back=button('return','‹ 返回回放 · 第 '+(position()+1)+' 步')
  if(!p) return `<div class="empty"><div><small>第 ${r.round} 局 · 我的复盘</small><h2>本局没有可对比的出牌</h2>
    <p>已核对 ${r.checked} 次普通出牌，未找到可比较的换听或一向听选择。</p>${back}</div></div>`
  const a=p.actual,b=p.alternatives[alt],draws=p.type==='进张'
  const choices=[...new Set([...(a.draws||[]),...(b.draws||[])].map(d=>d.tile))].sort((x,y)=>Object.keys(labels).indexOf(x)-Object.keys(labels).indexOf(y))
  if(!choices.includes(trial)) trial=a.draws?.find(d=>d.status==='effective' && b.draws.some(c=>c.tile===d.tile && c.status==='effective'))?.tile??choices[0]
  const trials=draws?'假设摸 '+choices.map(t=>button('trial',label(t),t,pressed(trial===t))).join(''):''
  const other=p.alternatives.length>1?'改打 '+p.alternatives.map((o,i)=>button('alt',label(o.discard),i,pressed(i===alt))).join(''):''
  return `<div class="comparison">
    <div class="top">${back}<b>第 ${r.round} 局 · 我的复盘</b>${button('locate','定位到第 '+p.frame+' 步 ›')}</div>
    <div class="selector">${button('point','‹ 上一处',-1,disabled(!point))}
      <strong>第 ${p.frame} 步 · ${draws?'一向听进张':'换听对比'} <small>${point+1} / ${r.points.length}</small></strong>
      ${button('point','下一处 ›',1,disabled(point===r.points.length-1))}</div>
    <div class="mini">${handLine(p.hand,p.drawn,a.discard)}</div>
    <div class="panels">${panel(a,p.type,true)}${panel(b,p.type,false)}</div>
    <div class="variants"><div>${trials}</div><div>${other}</div></div>
    <small class="note">${draws?'试摸只展示一种后续打法。':''}未见牌可能在他人手中。仅比较本人当时可见的信息。</small>
  </div>`
}
function render(){
  app.innerHTML=page==='history'?history():page==='review'?comparison():replay()
}
function pause(){
  clearTimeout(timer)
  timer=null
}
function seek(n){
  positions[roundIndex]=Math.min(current().frames.length-1,Math.max(n,0))
  caption=''
}
function advance(){
  if(!timer || page!=='replay') return
  seek(position()+1)
  timer=position()<current().frames.length-1?setTimeout(advance,1100):null
  render()
}
// Do not replace the slider while a finger is dragging its thumb.
app.onpointerdown=e=>{
  if(page==='replay' && e.target.type==='range' && timer){
    pause()
    app.querySelector('[data-action="play"]').textContent='播放'
  }
}
app.onchange=e=>{
  if(page!=='replay') return
  pause()
  seek(Number(e.target.value))
  render()
}
app.onclick=e=>{
  const control=e.target.closest('button')
  if(!control || control.disabled) return
  const {action,n}=control.dataset
  const delta=Number(n),r=current(),i=position(),wasPlaying=!!timer
  pause()
  switch(action){
    case 'history':page='history';break
    case 'round':roundIndex=delta;caption='';page='replay';break
    case 'step':seek(i+delta);break
    case 'key':{
      const mark=delta>0?r.marks.find(m=>m.index>i):r.marks.findLast(m=>m.index<i)
      if(mark){seek(mark.index);caption='下一步 · '+mark.label}
      break
    }
    case 'play':
      if(!wasPlaying){
        if(i===r.frames.length-1) seek(0)
        timer=setTimeout(advance,1100)
      }
      break
    case 'review':
      page='review'
      point=0
      r.points.forEach((p,j)=>{
        if(Math.abs(p.frame-1-i)<Math.abs(r.points[point].frame-1-i)) point=j
      })
      alt=0;trial=null
      break
    case 'point':point+=delta;alt=0;trial=null;break
    case 'trial':trial=n;break
    case 'alt':alt=delta;break
    case 'locate':seek(r.points[point].frame-1);page='replay';break
    case 'return':page='replay';break
  }
  render()
}
document.onvisibilitychange=()=>{
  if(document.hidden && timer){pause();render()}
}
render()
