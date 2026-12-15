// Never retain raw wx errors, URLs, headers, payloads or the full network profile.
const timeout=6500
const descriptions={
  domain:'微信域名校验失败',tls:'TLS 或证书错误',dns:'DNS 解析失败',offline:'网络未连接',
  timeout:'请求超时',proxy:'代理连接异常',reset:'连接中断',refused:'连接被拒绝',
  cancel:'请求取消',unknown:'未明确原因'
}
function reason(result) {
  const msg=String(result?.errMsg || '')
  if (/not in domain list|domain not configured|url not in|不在.*合法域名/i.test(msg)) return 'domain'
  if (/ssl|tls|certificate|err_cert|证书/i.test(msg)) return 'tls'
  if (/dns|resolve host|name_not_resolved|host not found|unknownhost|域名解析/i.test(msg)) return 'dns'
  if (/offline|internet_disconnected|not connected to the internet|断网/i.test(msg)) return 'offline'
  if (/timed?[_ ]?out|超时/i.test(msg)) return 'timeout'
  if (/proxy|tunnel/i.test(msg)) return 'proxy'
  if (/reset|connection closed|connection_closed/i.test(msg)) return 'reset'
  if (/refused/i.test(msg)) return 'refused'
  if (/abort|cancel/i.test(msg)) return 'cancel'
  return 'unknown'
}
function sample(action,start,result,label) {
  const end=Date.now()
  const kind=label?'http':reason(result)
  const parts=[label || descriptions[kind]]
  const code=String(result?.errMsg || '').match(/\bNSURLErrorDomain\s+(?:Code=)?(-?\d{1,6})\b/i)
  if (code) parts.push('NSURLError '+code[1])
  // Only recognized error names and numeric codes may be copied.
  const name=String(result?.errMsg || '').match(/\bERR_(?:NAME_NOT_RESOLVED|CONNECTION_(?:TIMED_OUT|REFUSED|RESET|CLOSED)|INTERNET_DISCONNECTED|TUNNEL_CONNECTION_FAILED|PROXY_CONNECTION_FAILED|TIMED_OUT|CERT_(?:DATE_INVALID|AUTHORITY_INVALID|COMMON_NAME_INVALID))\b/i)
  if (name) parts.push(name[0])
  for (const key of ['errno','errCode']) {
    const n=result?.[key]
    if (Number.isInteger(n) || (typeof n==='string' && /^-?\d{1,9}$/.test(n))) parts.push(key+' '+n)
  }
  const p=result?.profile
  const timings=[]
  if (p) for (const [key,from,to] of [['DNS','domainLookUpStart','domainLookUpEnd'],['建连','connectStart','connectEnd'],['TLS','SSLconnectionStart','SSLconnectionEnd'],['首字节','requestStart','responseStart']]) {
    if (Number.isFinite(p[from]) && p[from]>0 && Number.isFinite(p[to]) && p[to]>p[from])
      timings.push(key+' '+Math.round(p[to]-p[from])+' ms')
  }
  const endpoint=action==='wx.login' || /^[a-z]{1,32}$/.test(action) || ['GET','POST'].includes(action) ? action : '其他'
  return {action:endpoint,kind,time:new Date(end).toISOString(),ms:Math.max(0,end-start),detail:parts.join(' · '),timings:timings.join(' / ')}
}
module.exports={timeout,sample,reason}
