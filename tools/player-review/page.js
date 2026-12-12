const {analyze,group,tables}=require('analyze')
const examples=require('examples')
const {tileLabel}=require('tiles')
const $=id=>document.getElementById(id)
const name=t=>['east','south','west','north'].includes(t)?tileLabel(t)+'风':tileLabel(t)
const tile=t=>`<img alt="${name(t)}" title="${name(t)}" src="${images[t]}">`
let rows,table,index,alternative,points,stage

// All markup uses internal labels, validated tile IDs and numeric counters.
// Do not interpolate filenames, errors, event text or other replay strings.
function install(input,demo,failed=0){
  rows=input
  $('source').textContent=demo?'合成示例 · 3 段 · 真实样本 0 局':'本地回放 · 已读取 '+rows.length+' 份'
  $('reset').hidden=demo
  $('notice').textContent=failed?'有 '+failed+' 份未读入，仅支持本人单局 985 回放，每次最多 50 份，每份上限 8 MiB、1000 帧。':''
  const groups=group(rows)
  $('tables').innerHTML=groups.map(g=>`<button data-table="${g.table}">
    <strong>${g.label}</strong><small>${g.samples} 份 · ${g.points} 处对照</small></button>`).join('')
  $('coverage').innerHTML=`<table><thead><tr><th>桌型</th><th>份数</th><th>片段</th><th>核实出牌</th><th>跳过</th><th>对照</th></tr></thead>
    <tbody>${groups.map(g=>`<tr><th>${g.label}</th><td>${g.samples}</td><td>${g.partial}</td>
    <td>${g.checked}</td><td>${g.skipped}</td><td>${g.points}</td></tr>`).join('')}</tbody></table>
    ${rows.map((r,i)=>r.skipped||r.gaps?`<p>第 ${r.file??i+1} 份 · ${tables[r.table]} · 事件断点 ${r.gaps} 处 · 跳过 ${r.skipped} 次
    ${Object.entries(r.reasons).map(([reason,n])=>reason+' × '+n).join('，')}</p>`:'').join('')}`
  selectTable((rows.find(r=>r.points.length)||rows[0])?.table||'solo')
}
function selectTable(key){
  table=key
  points=rows.flatMap((row,i)=>row.table===key?row.points.map(p=>({...p,file:row.file??i+1,round:row.round})):[])
  for(const button of $('tables').children) button.setAttribute('aria-pressed',button.dataset.table===key)
  index=0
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
function render(){
  const p=points[index]
  if(!p){
    const present=rows.some(r=>r.table===table)
    $('detail').innerHTML='<div class="empty">'+(present?'这组没有满足条件的听口对照。可展开查看样本范围与缺失。':'当前没有这类样本。')+'</div>'
    return
  }
  const a=p.actual,b=p.alternatives[alternative]
  const delta=b.total-a.total
  const drawn=p.opening?null:p.drawn
  const title=(a.cards.length===1 && b.cards.length===1 && a.cards[0].sevenPairs && b.cards[0].sevenPairs?'七对单听':'听口对照')
  const hand=[p.hand,a.hand,b.hand][stage]
  const drawIndex=drawn && !stage?hand.lastIndexOf(drawn):-1
  const stages=['出牌前','打'+name(a.discard)+'后','改打'+name(b.discard)+'后']
  $('detail').innerHTML=`<div class="felt">
    <div class="row"><span>第 ${p.file} 份 · 第 ${p.round} 局 · 帧 ${p.frame} → ${p.frame+1} · 事件 ${p.event}</span>
    <div class="step"><button id="prev" aria-label="上一处" ${index===0?'disabled':''}>‹</button>
      ${index+1} / ${points.length}
      <button id="next" aria-label="下一处" ${index+1===points.length?'disabled':''}>›</button></div></div>
    <h1>${title} · ${drawn?'摸到'+name(drawn):'出牌前'}</h1>
    <div class="hand">${hand.map((t,i)=>`<span class="${i===drawIndex?'drawn':''}">${tile(t)}</span>`).join('')}</div>
    <div class="caption">
      ${stages.map((label,i)=>`<button data-stage="${i}" aria-pressed="${i===stage}">${label}</button>`).join('')}
    </div>
    ${p.hiddenKans?'<div class="warning">对手暗杠牌值未计入已见</div>':''}
    </div>
    <div class="pair">${panel(a,true)}${panel(b,false)}</div>
    <div class="conclusion"><strong>改打${name(b.discard)}，未见数${delta>0?'多':'少'} ${Math.abs(delta)} 张</strong>
      <span>按出牌前可见牌计算，未见牌可能在他人手中。</span></div>
    ${p.alternatives.length>1?`<div class="switch">其他打法 ${p.alternatives.map((o,i)=>
      `<button data-alt="${i}" aria-pressed="${alternative===i}">打${name(o.discard)}</button>`).join('')}</div>`:''}`
}
$('tables').onclick=e=>{
  const button=e.target.closest('button')
  if(button) selectTable(button.dataset.table)
}
$('detail').onclick=e=>{
  const button=e.target.closest('button')
  if(!button || button.disabled) return
  if(button.dataset.stage!=null){stage=Number(button.dataset.stage);render();return}
  stage=0
  if(button.dataset.alt!=null) alternative=Number(button.dataset.alt)
  else {index+=button.id==='prev'?-1:1;alternative=0}
  render()
}
$('load').onclick=()=>$('files').click()
$('reset').onclick=()=>install(examples().map(analyze),true)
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
install(examples().map(analyze),true)
