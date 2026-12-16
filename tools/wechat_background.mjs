// Only use the running IDE's HTTP service. The CLI may start the GUI on connection loss.
import {existsSync,readFileSync,readdirSync,mkdtempSync,renameSync,rmSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'

export function localPort(value){
  if(!/^[1-9]\d{0,4}$/.test(String(value)) || Number(value)>65535)throw Error('无效的本机端口')
  return Number(value)
}

export function idePort(){
  if(process.env.WECHAT_IDE_PORT)return localPort(process.env.WECHAT_IDE_PORT)
  const base=join(homedir(),'Library/Application Support/微信开发者工具')
  const ports=[]
  if(existsSync(base))for(const entry of readdirSync(base)){
    if(!/^[a-f0-9]{32}$/i.test(entry))continue
    const dir=join(base,entry,'Default')
    const read=name=>readFileSync(join(dir,name),'utf8').trim()
    if(existsSync(join(dir,'.ide-status')) && read('.ide-status')==='On' && existsSync(join(dir,'.ide')))
      ports.push(localPort(read('.ide')))
  }
  if(ports.length!==1)throw Error('无法确定已运行的微信后台服务，请指定 WECHAT_IDE_PORT。不会自动打开窗口。')
  return ports[0]
}

// The IDE can exit successfully after rejecting an oversized package.
export function readReceipt(info,qr){
  if(!existsSync(info))throw Error('缺少包大小回执')
  const receipt=JSON.parse(readFileSync(info,'utf8'))
  if(!(receipt?.size?.total>0))throw Error('缺少包大小回执')
  if(qr){
    const data=existsSync(qr) && readFileSync(qr)
    const png=data && data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    const jpeg=data && data.subarray(0,3).toString('hex')==='ffd8ff' && data.subarray(-2).toString('hex')==='ffd9'
    if(!png && !jpeg)throw Error('缺少预览二维码')
  }
  return receipt
}

export async function backgroundRequest({action,port,directory,version,desc}){
  if(!['preview','upload'].includes(action))throw Error('后台仅允许预览或上传')
  const url=new URL('http://127.0.0.1:'+localPort(port)+'/v2/'+action)
  const preview=action==='preview'
  // A previous run's artifacts must never count as this request's receipt.
  const temp=mkdtempSync(join(directory,'.wechat-'))
  try {
    const info=join(temp,action+'.json'),qr=join(temp,'qr.png')
    url.search=new URLSearchParams({
      project:join(directory,'project'),'info-output':info,
      ...(preview?{'qr-format':'image','qr-output':qr}:{version,desc})
    })
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30*60*1000)})
    await res.body?.cancel()
    if(res.status!==200)throw Error('HTTP '+res.status)
    const receipt=readReceipt(info,preview?qr:null)
    if(preview)renameSync(qr,join(directory,'qr.png'))
    renameSync(info,join(directory,action+'.json'))
    return receipt
  } catch(error){
    throw Error('微信后台'+action+'未确认成功，未启动窗口。'+(preview?'':'请核实是否已上传后再重试。'),{cause:error})
  } finally {rmSync(temp,{recursive:true,force:true})}
}
