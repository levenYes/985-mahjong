// One in-memory route per app instance. No session, player, coordinates or URL
// from a response are ever passed to a probe.
const interval=30000
const transient=new Set(['timeout','reset','refused','dns','proxy'])
const reads=new Set(['login','mjcurrent','mjstate'])
function probe(wx,base,accelerated){
  return new Promise(resolve=>{
    const fail=()=>resolve(false)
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
module.exports=function routes({api,accelerated},getWx,now){
  let backup=false,epoch=0,misses=0,recovered=0,nextCheck=0,checking=false,lastGood=0
  function select(useBackup){
    epoch++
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
    const [direct,available]=await Promise.all([probe(getWx(),api,false),backup?false:probe(getWx(),accelerated,true)])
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
        if(checking){epoch++;checking=false}
      } else if(reads.has(action) && ++misses>=2)check()
    }}
  }
  return {begin,name:()=>backup?'新加坡加速':'直连',reset:()=>{select(false);nextCheck=0}}
}
