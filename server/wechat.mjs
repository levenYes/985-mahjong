export const appid = 'wx642e0337ec4f643a'

function loginError(message, status) {
  return Object.assign(new Error(message), {status})
}

export async function exchangeLoginCode(code) {
  const secret = process.env.WECHAT_APP_SECRET
  if (!secret) throw loginError('微信登录尚未配置，请稍后再试',503)
  const url = new URL('https://api.weixin.qq.com/sns/jscode2session')
  url.search = new URLSearchParams({appid, secret, js_code:code, grant_type:'authorization_code'})
  let data
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(4500),redirect:'error'})
    if (!response.ok) throw new Error()
    data = await response.json()
  } catch { throw loginError('暂时无法连接微信登录服务，请重试',503) }
  if (data?.errcode === 40029 || data?.errcode === 40163) throw loginError('微信登录凭证已失效，请重试',400)
  if (data?.errcode || typeof data?.openid !== 'string' || !data.openid) throw loginError('微信登录暂不可用，请检查服务配置或稍后重试',503)
  return data.openid
}
