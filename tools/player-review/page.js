const {analyze,group,tables,progression}=require('analyze')
const examples=require('examples')
const {tileLabel}=require('tiles')
const $=id=>document.getElementById(id)
const name=t=>['east','south','west','north'].includes(t)?tileLabel(t)+'风':tileLabel(t)
const tile=t=>`<img alt="${name(t)}" title="${name(t)}" src="${images[t]}">`
let rows,table,index,alternative,points,stage,mode,selected
const demoRows=()=>[...examples(),...examples.approaches()].map(analyze)

// All markup uses internal labels, validated tile IDs and numeric counters.
// Do not interpolate filenames, errors, event text or other replay strings.
function install(input,demo,failed=0){
  rows=input
  $('source').textContent=demo?'合成示例 · '+rows.length+' 段 · 真实样本 0 局':'本地回放 · 已读取 '+rows.length+' 份'
  $('reset').hidden=demo
  $('notice').textContent=failed?'有 '+failed+' 份未读入，仅支持本人单局 985 回放，每次最多 50 份，每份上限 8 MiB、1000 帧。':''
  const groups=group(rows)
  $('tables').innerHTML=groups.map(g=>`<button data-table="${g.table}">
    <strong>${g.label}</strong><small>${g.samples} 份 · 听口 ${g.points} · 进张 ${g.approaches}</small></button>`).join('')
  $('coverage').innerHTML=`<table><thead><tr><th>桌型</th><th>份数</th><th>片段</th><th>核实</th><th>跳过</th><th>听口</th><th>进张</th></tr></thead>
    <tbody>${groups.map(g=>`<tr><th>${g.label}</th><td>${g.samples}</td><td>${g.partial}</td>
    <td>${g.checked}</td><td>${g.skipped}</td><td>${g.points}</td><td>${g.approaches}</td></tr>`).join('')}</tbody></table>
    ${rows.map((r,i)=>r.skipped||r.gaps?`<p>第 ${r.file??i+1} 份 · ${tables[r.table]} · 事件断点 ${r.gaps} 处 · 跳过 ${r.skipped} 次
    ${Object.entries(r.reasons).map(([reason,n])=>reason+' × '+n).join('，')}</p>`:'').join('')}`
  mode=rows.some(r=>r.points.length) || !rows.some(r=>r.approaches.length)?'points':'approaches'
  selectTable((rows.find(r=>r[mode].length)||rows[0])?.table||'solo')
}
function selectTable(key){
  table=key
  const counts=group(rows).find(g=>g.table===key)
  $('modes').innerHTML=['points','approaches'].map(k=>
    `<button data-mode="${k}" aria-pressed="${k===mode}">${k==='points'?'已听 · 换听口':'一向听 · 看进张'} (${counts[k]})</button>`).join('')
  points=rows.flatMap((row,i)=>row.table===key?row[mode].map(p=>({...p,file:row.file??i+1,round:row.round})):[])
  for(const button of $('tables').children) button.setAttribute('aria-pressed',button.dataset.table===key)
  index=0
  selected=[0,0]
  stage=0
  alternative=0
  render()
}
function evidence(c){
  const s=c.seen
  const sources=['手牌', '自己牌河','下家牌河','对家牌河','上家牌河','副露','指示牌']
  const counts=[s.hand,...s.rivers,s.melds,s.indicators]
  const deductions=counts.map((n,i)=>n?' − '+sources[i]+' '+n:'').join('')
  return `<div class="evidence"><b>${name(c.tile)}</b> · ${c.sevenPairs?'七对可成 · ':''}理论 ${c.fan}
    <div>4${deductions} = <strong>${c.remaining} 张未见</strong></div></div>`
}
function panel(o,actual){
  return `<article class="${actual?'played':'other'}">
    <div class="row"><span>${actual?'回放出牌':'同帧改打'}</span><strong>${o.total} 张未见</strong></div>
    <div class="route">${tile(o.discard)}<div><b>打${name(o.discard)}</b>
      <div>听${o.cards.map(c=>name(c.tile)).join('、')}</div></div></div>
    ${o.cards.map(evidence).join('')}</article>`
}
function spentTiles(spent){
  if(!spent.length) return ''
  const entries=spent.map(s=>{
    const counts=[['手牌',s.hand],['牌河',s.rivers],['副露',s.melds],['指示牌',s.indicators]]
    return name(s.tile)+'已见 4 张（'+counts.filter(([,n])=>n).map(([label,n])=>label+' '+n).join('，')+'）'
  })
  return '<div class="warning">'+entries.join(' · ')+'</div>'
}
function drawPanel(o,side){
  const chosen=o.draws[selected[side]]
  const formatWait=c=>{
    const method=c.methods.length===2?'':c.methods.includes('ron')?' · 仅点胡':' · 仅自摸'
    return `<div>听${name(c.tile)} · ${c.remaining} 张未见<br><span>${c.qualifications.join('、')}${method}</span></div>`
  }
  const routes=chosen?.routes.map(r=>`<div class="follow">
    <b>再打${name(r.discard)}</b>${r.cards.map(formatWait).join('')}</div>`).join('')
  return `<article class="analysis">
    <div class="row"><span>${defense?(side?'经典打':'第二版打'):(side?'改打':'实打')}${name(o.discard)}</span><strong>有效 ${o.effective} 张</strong></div>
    <div class="filter"><span>形听 ${o.structural} 张</span> → <span>合法 ${o.qualified} 张</span></div>
    <div class="choices">${o.draws.map((d,i)=>`<button data-side="${side}" data-draw="${i}"
      aria-pressed="${i===selected[side]}">${name(d.tile)} × ${d.remaining}${d.status==='effective'?'':d.status==='unqualified'?' · 无资格':' · 听口耗尽'}</button>`).join('')}</div>
    ${chosen?`<div class="hypothesis">假设摸${name(chosen.tile)} <span>未见 ${chosen.remaining} 张</span></div>
      ${routes||'<div class="blocked">无合法听口。牌形进听，仍未取得 985 胡牌资格。</div>'}`
      :'<div class="blocked">没有未见牌能让这手牌进听。</div>'}
  </article>`
}
function render(){
  const p=points[index]
  const studying=mode==='approaches'
  if(!p){
    const present=rows.some(r=>r.table===table)
    $('detail').innerHTML='<div class="empty">'+(present?'这组没有满足条件的'+(studying?'一向听':'听口')+'对照。可展开查看样本范围与缺失。':'当前没有这类样本。')+'</div>'
    return
  }
  if(studying && !p.actual) Object.assign(p,progression(p))
  const a=p.actual,b=p.alternatives[alternative]
  const delta=studying?b.effective-a.effective:b.total-a.total
  const difference=delta===0?'相同':(delta>0?'多 ':'少 ')+Math.abs(delta)+' 张'
  const drawn=p.opening?null:p.drawn
  const title=studying?'一向听':(a.cards.length===1 && b.cards.length===1 && a.cards[0].sevenPairs && b.cards[0].sevenPairs?'七对单听':'听口对照')
  const hand=[p.hand,a.hand,b.hand][stage]
  const drawIndex=drawn && !stage?hand.lastIndexOf(drawn):-1
  const locationText=defense?'确认集 '+p.seed+' · 第 '+p.step+' 步':
    '第 '+p.file+' 份 · 第 '+p.round+' 局 · 帧 '+p.frame+' → '+(p.frame+1)+' · 事件 '+p.event
  const stages=['出牌前','打'+name(a.discard)+'后','改打'+name(b.discard)+'后']
  $('detail').innerHTML=`<div class="felt">
    <div class="row"><span>${locationText}</span>
    <div class="step"><button id="prev" aria-label="上一处" ${index===0?'disabled':''}>‹</button>
      ${index+1} / ${points.length}
      <button id="next" aria-label="下一处" ${index+1===points.length?'disabled':''}>›</button></div></div>
    <h1>${title} · ${drawn?'摸到'+name(drawn):'出牌前'}</h1>
    <div class="hand">${hand.map((t,i)=>`<span class="${i===drawIndex?'drawn':''}">${tile(t)}</span>`).join('')}</div>
    <div class="caption">
      ${stages.map((label,i)=>`<button data-stage="${i}" aria-pressed="${i===stage}">${label}</button>`).join('')}
    </div>
    ${studying?spentTiles(p.spent):''}
    ${p.hiddenKans?'<div class="warning">对手暗杠牌值未计入已见</div>':''}
    </div>
    ${studying?'<div class="rule">点选假设摸牌，看再打哪张能听。只有合法听口仍有未见牌，才算有效进张。</div>':''}
    <div class="pair">${studying?drawPanel(a,0)+drawPanel(b,1):panel(a,true)+panel(b,false)}</div>
    <div class="conclusion"><strong>改打${name(b.discard)}，${studying?'有效进张':'未见数'}${difference}</strong>
      <span>按出牌前可见牌计算，未见牌可能在他人手中。</span></div>
    ${p.alternatives.length>1?`<div class="switch">其他打法 ${p.alternatives.map((o,i)=>
      `<button data-alt="${i}" aria-pressed="${alternative===i}">打${name(o.discard)}</button>`).join('')}</div>`:''}`
}
$('modes').onclick=e=>{
  const button=e.target.closest('button')
  if(button){mode=button.dataset.mode;selectTable(table)}
}
$('tables').onclick=e=>{
  const button=e.target.closest('button')
  if(button) selectTable(button.dataset.table)
}
$('detail').onclick=e=>{
  const button=e.target.closest('button')
  if(!button || button.disabled) return
  if(button.dataset.stage!=null){stage=Number(button.dataset.stage);render();return}
  if(button.dataset.draw!=null){
    selected[Number(button.dataset.side)]=Number(button.dataset.draw)
    render()
    return
  }
  stage=0
  if(button.dataset.alt!=null){alternative=Number(button.dataset.alt);selected[1]=0}
  else {index+=button.id==='prev'?-1:1;alternative=0;selected=[0,0]}
  render()
}
$('load').onclick=()=>$('files').click()
$('reset').onclick=()=>install(demoRows(),true)
$('files').onchange=async()=>{
  const files=Array.from($('files').files)
  $('files').value=''
  if(!files.length) return
  $('load').disabled=$('reset').disabled=true
  const input=[]
  for(const file of files.slice(0,50)){
    if(file.size>8*1024*1024) continue
    try {
      const replay=JSON.parse(await file.text())
      if(replay?.frames?.length<=1000) input.push({...analyze(replay),file:files.indexOf(file)+1})
    } catch { /* Never echo raw parse errors. */ }
  }
  $('load').disabled=$('reset').disabled=false
  install(input,false,files.length-input.length)
}
if(defense){
  points=defense
  mode='approaches'
  index=alternative=stage=0
  selected=[0,0]
  $('source').textContent='麻将终结者第二版与经典 · 模拟牌例'
  $('notice').textContent='两种打法都保住了一向听。第二版选择了估计放铳风险更低的牌，代价是下一摸的有效进张降到了零。'
  render()
}else install(demoRows(),true)
