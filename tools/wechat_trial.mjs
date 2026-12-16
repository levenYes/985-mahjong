// Local release helper. Does not push Git refs or sign off on screenshots.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve,dirname,relative,isAbsolute,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {backgroundRequest,idePort,localPort,readReceipt} from './wechat_background.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const args=process.argv.slice(2)
if(!args.length || args[0]==='local'){
  execFileSync(process.execPath,['--test','test/mahjong-practice.test.mjs','test/mahjong-exchange.test.mjs',
    'test/mahjong-open-riichi.test.mjs','test/table-perf-discard-flow.test.mjs','test/mahjong-stars-ui.test.mjs'],{cwd:root,stdio:'inherit'})
  console.log('后台本地检查完成。未启动微信，未生成预览或实机验收回执。')
  process.exit(0)
}
// A one-time opt-in, never inherited through the environment.
const allowWindow=args[0]==='--allow-window'
const [stage,folder,version,extra]=allowWindow?args.slice(1):args
if(!['preview','exercise','upload'].includes(stage) || !folder || !version) {
  throw Error('用法：node tools/wechat_trial.mjs [--allow-window] preview|exercise|upload <独立目录> <版本> [专项脚本路径或上传说明]')
}
const directory=resolve(folder), project=join(directory,'project')
const check=join(root,'tools/check_wechat_preview.mjs')
const cli=process.env.WECHAT_CLI || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
const port=String(localPort(process.env.WECHAT_AUTO_PORT || '18985'))
const run=(exe,...args)=>execFileSync(exe,args,{cwd:root,encoding:'utf8'}).trim()
const git=(...args)=>run('git',...args)
const wechat=async(action,...options)=>{
  if(!allowWindow){
    const receipt=await backgroundRequest({action,port:idePort(),directory,version,desc:extra})
    console.log('微信后台'+(action==='preview'?'预览':'上传')+'成功',version,receipt.size.total,'bytes')
    return
  }
  console.log('本次显式允许微信 CLI 打开窗口',action)
  const info=join(directory,action+'.json')
  if(action!=='auto')assert.ok(!existsSync(info),'已存在同名回执，请先核实上次结果')
  execFileSync(cli,[action,'--project',project,...options,'--lang','en'],{stdio:'inherit'})
  if(action!=='auto')readReceipt(info,action==='preview'?join(directory,'qr.png'):null)
}
const verify=()=>JSON.parse(run(process.execPath,check,'preview',project))
const template=join(directory,'template.json')
const output=(file,obj)=>writeFileSync(file,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
const rev=git('rev-parse','HEAD')
assert.equal(git('status','--porcelain'),'','验收时源码目录应干净')
const rel=relative(realpathSync(root),realpathSync(stage==='preview'?dirname(directory):directory))
assert.ok(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel),'请将验收目录放到仓库外')
if(stage==='preview') {
  assert.ok(!existsSync(directory),'使用新目录，保留已有回执')
  mkdirSync(directory)
  mkdirSync(project)
  const source=execFileSync('git',['archive',rev,'project.config.json','miniprogram'],{cwd:root,maxBuffer:128*1024*1024})
  execFileSync('tar',['-xf','-','-C',project],{input:source})
  assert.equal(verify().revision,rev)
  await wechat('preview','--qr-format','image','--qr-output',join(directory,'qr.png'),'--info-output',join(directory,'preview.json'))
  const receipt=verify()
  assert.equal(receipt.revision,rev)
  output(template,{...receipt,version})
  console.log('预览回执模板',template)
} else {
  const expected=JSON.parse(readFileSync(template,'utf8'))
  const validate=()=>assert.deepEqual({...verify(),version},expected,'版本、源码或打包设置已变，请重新预览')
  validate()
  if(stage==='exercise'){
    const {exercise}=await import('./wechat_smoke.mjs')
    const test=extra ? (await import(pathToFileURL(resolve(extra)))).default : null
    if(extra) assert.equal(typeof test,'function','专项脚本应默认导出验收函数')
    const automator=createRequire(import.meta.url)('miniprogram-automator')
    if(allowWindow)await wechat('auto','--auto-port',port)
    const {appid}=JSON.parse(readFileSync(join(project,'project.config.json'),'utf8'))
    const shots=join(directory,'run-'+Date.now())
    mkdirSync(shots)
    console.log('本次截图',shots)
    await exercise({automator,port,shots,test,appid})
    validate()
    console.log('操作完成，请检查本次截图和专项结果，按 AGENTS.md 单独填写 accepted.json')
  } else {
    assert.ok(extra?.trim(),'需提供上传说明')
    const receipt=join(directory,'accepted.json')
    const checkUpload=()=>run(process.execPath,check,'upload',project,version,receipt)
    console.log(checkUpload())
    assert.equal(git('branch','--show-current'),'main')
    assert.equal(git('ls-remote','origin','refs/heads/main').split(/\s/)[0],rev,'请先同步并核对 GitHub main')
    assert.equal(git('rev-parse','HEAD'),rev)
    validate()
    await wechat('upload','--version',version,'--desc',extra,'--info-output',join(directory,'upload.json'))
    console.log(checkUpload())
  }
}
