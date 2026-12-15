const crypto=require('crypto')

// Trust only the WeChat invocation context, never event.userInfo or client storage.
exports.authorize=function(event,ctx,binding){
  if(!ctx.OPENID || ctx.APPID!==binding.appid || ctx.FROM_APPID)return null
  if(ctx.SOURCE==='wx_devtools' && event.action==='check')return 'check'
  if(ctx.SOURCE!=='wx_client' || !['help','status'].includes(event.action))return null
  const digest=crypto.createHash('sha256').update(ctx.OPENID).digest('hex')
  return digest===binding.allowed ? event.action : null
}
