const cloud=require('wx-server-sdk')
const https=require('https')
const crypto=require('crypto')
const {authorize}=require('./identity')
const binding=require('./binding.json')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})

function request(action){
  const ts=Math.floor(Date.now()/1000),nonce=crypto.randomBytes(16).toString('hex')
  const mac=crypto.createHmac('sha256',binding.key).update(['sg985-v1',action,ts,nonce].join('|')).digest('hex')
  const body=JSON.stringify({action,ts,nonce,mac})
  return new Promise(resolve=>{
    const req=https.request('https://www.liwenye.cn/985-score/api/gahelp',{
      method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}
    },res=>{
      let raw=''
      res.on('data',part=>{raw+=part;if(raw.length>256)req.destroy()})
      res.on('error',fail)
      res.on('end',()=>{
        try {
          const {state}=JSON.parse(raw)
          if(res.statusCode===200 && ['ok','opening','on'].includes(state))return finish(state)
        } catch {}
        fail()
      })
    })
    const timer=setTimeout(()=>{req.destroy();fail()},2000)
    function finish(state){clearTimeout(timer);resolve(state)}
    function fail(){finish('unavailable')}
    req.on('error',fail)
    req.end(body)
  })
}
exports.main=async(event={})=>{
  const action=authorize(event,cloud.getWXContext(),binding)
  return {state:action?await request(action):'unavailable'}
}
