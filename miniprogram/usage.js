// Aggregate locally. No per-tap requests, storage queue, new logins or retries.
const key='985-product-stats'
function createUsage(platform,session) {
  let on=false
  try {on=platform.getStorageSync(key)!==false} catch {}
  const pending=new Map()
  function enabled(next) {
    if(typeof next==='boolean'){
      try {platform.setStorageSync(key,next)} catch {return on}
      on=next
      if(!on)pending.clear()
    }
    return on
  }
  function count(cohort,action,item){
    if(!on)return
    const id=cohort+'/'+action+'/'+item
    const row=pending.get(id)
    if(row)row[3]=Math.min(100,row[3]+1)
    else if(pending.size<240)pending.set(id,[cohort,action,item,1])
  }
  function flush(){
    if(!on || !pending.size)return
    try {
      const token=session()
      if(!token)return
      const batch=Array.from(pending.values())
      pending.clear()
      for(let i=0;i<batch.length;i+=80){
        platform.request({url:require('./config').api+'usage',method:'POST',timeout:3000,
          header:{'Content-Type':'application/json','X-Demo-Session':token},
          data:{pack:1,rows:batch.slice(i,i+80)},fail(){}})
      }
    }catch{} // A failed report never changes account state, game state or the retry banner.
  }
  return {count,enabled,flush,feature:item=>count('app','open',item)}
}
const usage=createUsage(typeof wx==='undefined'?null:wx,()=>{
  // Simulator runs must never pollute player counts.
  if((wx.getDeviceInfo?.() || wx.getSystemInfoSync()).platform==='devtools')return ''
  return getApp().account.profile?.token
})
function tableGroup(seats,target){
  const humans=seats?.filter(Boolean).length || 1
  return humans===4?'full':humans===1?'solo':target && !seats[target]?'mixedBot':'mixed'
}

// Only count an option once per opening, when at least half of its button is visible.
// Measurement is optional on older clients. Never guess exposure from array length.
function observeMenu(page,stats,cohort){
  const observers=[], seen=new Set()
  let open=true
  function stop(){
    open=false
    for(const o of observers)try{o.disconnect()}catch{}
  }
  function watch(selector,container){
    const o=page.createIntersectionObserver({thresholds:[.5],observeAll:true})
    observers.push(o)
    if(container)o.relativeTo(container)
    else o.relativeToViewport()
    o.observe(selector,entry=>{
      const kind=entry?.dataset?.kind
      if(!open || !kind || seen.has(kind) || !(entry.intersectionRatio>=.5) ||
        page.data.sheet!=='emotes' || page.data.emoteCooldownSeconds)return
      seen.add(kind)
      stats.count(cohort,'seen',kind)
    })
  }
  try{
    if(stats.enabled() && page.createIntersectionObserver){
      watch('.sticker-option')
      if(page.data.emoteTarget===0)watch('.phrase-option','.phrase-scroll')
    }
  }catch{stop()}
  return stop
}
module.exports={createUsage,usage,tableGroup,observeMenu}
