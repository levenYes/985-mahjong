// One in-memory route per app instance. No session, player, coordinates or URL
// from a response are ever passed to a probe.
const {reason}=require('./network-diagnostic')
const interval=30000
const transient=new Set(['timeout','reset','refused','dns','proxy'])
const reads=new Set(['login','mjcurrent','mjstate'])
function probe(wx,base,accelerated){
  return new Promise(resolve=>{
    const fail=e=>resolve(!accelerated && transient.has(reason(e))?null:false)
    try {
      wx.request({url:base+'health',method:'POST',data:{},timeout:2200,
        header:{'Content-Type':'application/json'},
        success(res){
          const headers=res.header||{}
          const marked=Object.keys(headers).some(k=>k.toLowerCase()==='x-985-path' && headers[k]==='sg')
          resolve(res.statusCode===200 && res.data?.ok===true && (!accelerated || marked))
        },fail})
    } catch {fail()}
  })
}
module.exports=function routes({api,accelerated,cloudEnv},getWx,now){
  let visible=false,lobbyMisses=0,initialized=false,help='',attempts=0
  function ask(cloud){
    return new Promise(resolve=>{
      const timer=setTimeout(()=>done('unknown'),4500)
      function done(state){clearTimeout(timer);resolve(state)}
      try {
        if(!initialized){cloud.init({env:cloudEnv,traceUser:false});initialized=true}
        const action=help==='opening'?'status':'help'
        if(action==='help')attempts++
        cloud.callFunction({name:'sgAssist',data:{action},
          success:r=>done(r.result?.state || 'unknown'),fail:()=>done('unknown')})
      } catch {done('unknown')}
    })
  }
  function clearHelp(){
    lobbyMisses=attempts=0
    help=''
  }
  let backup=false,epoch=0,misses=0,recovered=0,nextCheck=0,checking=false,lastGood=0
  function select(useBackup){
    epoch++
    clearHelp()
    backup=useBackup
    misses=recovered=0
    checking=false
    lastGood=now()
    nextCheck=lastGood+interval
  }
  async function check(){
    if(checking || now()<nextCheck)return
    const round=epoch
    nextCheck=now()+interval
    checking=true
    const wx=getWx()
    let direct,available
    if(!backup && visible && lobbyMisses>=2 && cloudEnv && wx.cloud?.callFunction){
      // Resolving the standby host while GA is starting can cache the wrong IP.
      direct=await probe(wx,api,false)
      if(round!==epoch)return
      if(direct===null && (help==='opening' || (!help && attempts<2))){
        const state=await ask(wx.cloud)
        if(round!==epoch)return
        if(state!=='unknown')help=state
        if(state==='opening'){checking=false;return}
      }
      if(!direct)available=await probe(wx,accelerated,true)
    } else {
      [direct,available]=await Promise.all([probe(wx,api,false),backup?false:probe(wx,accelerated,true)])
    }
    if(round!==epoch)return
    checking=false
    if(backup){
      recovered=direct?recovered+1:0
      if(recovered>=2)select(false)
    } else if(!direct && available && misses>=2)select(true)
  }
  function begin(action){
    // Control operations, scoring and non-game features always use the original host.
    const game=action==='login' || action.startsWith('mj')
    if(backup && now()-lastGood>90000)select(false)
    const round=epoch,via=backup && game
    const lobbyRead=visible && (action==='login' || action==='mjcurrent')
    return {base:via?accelerated:api,finish(status,kind){
      if(!game || round!==epoch || !accelerated)return
      if(via){
        if((!status && kind!=='cancel') || status>=500 || status===408 ||
          (status===200 && ['mjleave','mjdissolve'].includes(action)))return select(false)
        if(status===200){
          lastGood=now()
          check()
        }
        return
      }
      if(status || !transient.has(kind)){
        // A successful direct request also invalidates a slower in-flight test.
        misses=0
        clearHelp()
        if(checking){epoch++;checking=false}
      } else if(reads.has(action)){
        lobbyMisses=lobbyRead && visible?lobbyMisses+1:0
        if(++misses>=2)check()
      }
    }}
  }
  function lobby(show){
    visible=show
    if(!show && !backup){
      epoch++;checking=false;misses=0;clearHelp()
    }
  }
  return {begin,lobby,helpHint:()=>help==='opening'?'海外加速正在准备，稍后自动重连。':'',name:()=>backup?'新加坡加速':'直连',reset:()=>{select(false);nextCheck=0}}
}
