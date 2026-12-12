// The two counterfactual paths use the same hypothetical draw. Only the
// fixed public projection built in defense.mjs can enter this renderer.
function mountDefense(){
  const detail=$('detail')
  const originalClick=detail.onclick
  let active=true,caseIndex=0,focus=0,trial
  const seats=['本人','下家','对家','上家']
  const lossName={unqualified:'无资格',exhausted:'听口耗尽','no-draw':'没有进张'}
  const amount=n=>n.toFixed(3)
  function summary(p){
    const [v2,classic]=p.choices
    const text=v2.loss==='unqualified'
      ?`打${name(v2.discard)}后还留两张索子，再打一张也做不成清一色。能让牌形进听的 ${v2.structural} 张都没有合法听口。`
      :`打${name(v2.discard)}后，${v2.qualified} 张进张都只能听6筒。三张3索提供三宝牌资格，但6筒已见全。经典保留了听9筒的机会。`
    return `<div class="trade"><strong>第二版的模型风险值更低，少了 ${classic.effective-v2.effective} 张有效进张</strong>
      <div>${text}</div></div>`
  }
  function metric(o,i){
    return `<button class="pick" data-stage="${i+1}" aria-pressed="${focus===i+1}">
      ${tile(o.discard)}<span><b>${i?'经典':'第二版'}打${name(o.discard)}</b>
      <small>含码风险值 ${amount(o.risk.weighted)}</small></span>
      <span class="result"><b>有效 ${o.effective} 张</b>
      <small>形听 ${o.structural} → 合法 ${o.qualified}</small></span></button>`
  }
  function evidence(choice){
    const draw=choice.draws.find(d=>d.tile===trial)
    if(!draw) return '<div class="blocked">不能进听。摸入这张后，再打任意一张都不能达到形听。</div>'
    if(draw.rejected){
      const {discard,wait}=draw.rejected
      return `<b class="lost">无资格</b><div class="follow">例如再打${name(discard)}，补${name(wait)}能成形，但自摸、点胡均没有资格。门清不能单独胡牌。</div>`
    }
    return `<b class="${draw.status==='effective'?'':'lost'}">${lossName[draw.status]||'能进听'}</b>`+
      draw.routes.map(r=>`<div class="follow"><b>再打${name(r.discard)}</b>
        <span>${[...new Set(r.cards.flatMap(c=>c.qualifications))].join('、')}</span>
        <div>${r.cards.map(c=>`<span class="${c.remaining?'':'lost'}">听${name(c.tile)} · ${c.remaining} 张未见</span>`).join('')}</div>
      </div>`).join('')
  }
  function show(){
    const p=defense[caseIndex]
    const {tileIndex}=require('tiles')
    const [v2,classic]=p.choices
    const all=new Map()
    for(const choice of p.choices) for(const d of choice.draws) all.set(d.tile,d.remaining)
    trial??=v2.draws.find(d=>classic.draws.some(c=>c.tile===d.tile && c.status==='effective'))?.tile??all.keys().next().value
    const hand=focus?p.choices[focus-1].hand:p.hand
    const spent=p.spent.filter(s=>v2.draws.some(d=>d.routes.some(r=>r.cards.some(c=>c.tile===s.tile))))
    detail.innerHTML=`<div class="felt">
      <div class="row"><span>模拟 ${p.seed} · 座 0 · 第 ${p.step} 步</span>
        <div class="step"><button id="prev" aria-label="上一处" ${caseIndex===0?'disabled':''}>‹</button>
        ${caseIndex+1} / ${defense.length}
        <button id="next" aria-label="下一处" ${caseIndex===defense.length-1?'disabled':''}>›</button></div>
      </div>
      <h1>${p.declared.map(i=>seats[i]).join('、')}立直，${focus?'打'+name(p.choices[focus-1].discard)+'后':'你会打哪张？'}</h1>
      <div class="hand">${hand.map((t,i)=>`<span class="${!focus && i===hand.lastIndexOf(p.drawn)?'drawn':''}">${tile(t)}</span>`).join('')}</div>
      <div class="caption"><button data-stage="0" aria-pressed="${!focus}">出牌前</button>
      <span>指示牌 ${name(p.indicators[0])} · ${seats[p.dealer]}坐庄 · 剩 ${p.remaining} 张</span></div>
    </div>
    <div class="pair">${p.choices.map(metric).join('')}</div>
    ${summary(p)}
    ${spent.map(s=>`<div class="river">${name(s.tile)}已见 4 张 · 牌河 ${s.bySeat.flatMap((n,i)=>n?[seats[i]+' '+n]:[]).join('、')}</div>`).join('')}
    <div class="try"><strong>假设摸${name(trial)}</strong><span>两边同步试摸 · 数字为未见张数</span></div>
    <div class="choices">${[...all].sort(([a],[b])=>tileIndex(a)-tileIndex(b)).map(([t,n])=>`<button data-try="${t}" aria-pressed="${trial===t}">${name(t)} × ${n}</button>`).join('')}</div>
    <div class="pair">${p.choices.map((o,i)=>`<article class="analysis"><div>${i?'经典':'第二版'}打${name(o.discard)}后</div>${evidence(o)}</article>`).join('')}</div>
    <details><summary>二版为什么改打 · 核对模型依据</summary>
      <p>两种弃牌都保留一向听。${p.declared.map(i=>seats[i]).join('、')}已立直，二版从经典的${name(classic.discard)}换成${name(v2.discard)}。普通放铳风险估值之和从 ${amount(classic.risk.raw)} 降至 ${amount(v2.risk.raw)}，按庄家 ${p.ma} 码估算的风险值从 ${amount(classic.risk.weighted)} 降至 ${amount(v2.risk.weighted)}。这些模型值用于比较出牌，不能当成实际放铳概率或输分。</p>
      <p>只假设再摸、再打各一次。形听指牌形可以进听，合法指能获得 985 胡牌资格，有效还要求至少一个合法听口有未见牌。未见牌可能在别人手中。试摸列表合并了两边能形成形听的未见牌，同一种牌只计一次。</p>
      <p>两手是事后选取的模拟反例，仅展示座 0 当时可见的信息，不推断胜负或策略整体强弱。</p>
    </details>`
  }
  detail.onclick=e=>{
    if(!active) return originalClick(e)
    const button=e.target.closest('button')
    if(!button || button.disabled) return
    if(button.dataset.try) trial=button.dataset.try
    else if(button.dataset.stage!=null) focus=Number(button.dataset.stage)
    else {
      caseIndex+=button.id==='next'?1:-1
      focus=0
      trial=null
    }
    show()
  }
  const toggle=$('switchView')
  toggle.hidden=false
  toggle.onclick=()=>{
    active=!active
    document.body?.classList.toggle('defense',active)
    toggle.textContent=active?'本人回放':'防守牌例'
    $('heading').textContent=active?'防守复盘':'听口复盘'
    if(active) show()
    else if(rows) render()
    else install(demoRows(),true)
  }
  show()
}
