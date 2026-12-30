// Optional isolated deployment. Do not start the integrated poker handler on the same database.
import {pokerServer} from './http.mjs'
import {resolve} from 'node:path'

const {POKER_PORT='18464',POKER_DB,POKER_IDENTITY_DB,POKER_MODELS}=process.env
if(!POKER_DB || !POKER_IDENTITY_DB || resolve(POKER_DB)===resolve(POKER_IDENTITY_DB))
  throw Error('请分别指定扑克牌桌数据库与只读的微信登录库')
const server=pokerServer({identity:POKER_IDENTITY_DB,filename:POKER_DB,directory:POKER_MODELS})
server.listen(Number(POKER_PORT),'127.0.0.1',()=>console.log('985Poker 服务已就绪'))
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close())
