// Bind the WeChat simulator or physical-device result to the exact WeChat project they previewed.
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync, existsSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {execFileSync} from 'node:child_process'

const [stage, folder, version, receiptPath] = process.argv.slice(2)
const steps = ['handReadable', 'selectThree', 'exchangeConfirmed', 'receivedReadable', 'firstDiscardInRiver']

function filesUnder(root, dir) {
  return readdirSync(join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir + '/' + entry.name
    if (entry.isDirectory()) return filesUnder(root, name)
    if (!entry.isFile()) throw Error('发布包中出现非普通文件 ' + name)
    return [name]
  })
}

function check() {
  if (!folder || !['preview', 'upload'].includes(stage) || (stage === 'upload' && (!version || !receiptPath)))
    throw Error('用法: preview <上传目录> 或 upload <上传目录> <版本号> <验收回执路径>')
  const root = resolve(folder)
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim()
  const tracked = execFileSync('git', ['ls-tree','--full-tree','-r','-z',revision,'--','project.config.json','miniprogram'], {encoding:'utf8'})
  const expected = new Map(tracked.split('\0').filter(Boolean).map(record => {
    const [meta, name] = record.split('\t')
    return [name, meta.split(' ')[2]]
  }))
  const paths = ['project.config.json', ...filesUnder(root, 'miniprogram')].sort()
  if (expected.size !== paths.length) throw Error('上传目录的文件清单与提交不一致')
  const digest = createHash('sha256')
  for (const name of paths) {
    const data = readFileSync(join(root, name))
    const blob = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex')
    if (blob !== expected.get(name)) throw Error('上传目录与提交不一致 ' + name)
    digest.update(name + '\0' + blob + '\n')
  }
  // The IDE can override shared settings at import time. Only compilation settings
  // affect this check; opening a page or changing the editor layout does not.
  const privateFile = join(root, 'project.private.config.json')
  if (existsSync(privateFile)) {
    const config = JSON.parse(readFileSync(privateFile, 'utf8'))
    for (const key of ['setting', 'packOptions', 'libVersion', 'compileType', 'miniprogramRoot', 'appid']) {
      if (key in config) digest.update(key + '\0' + JSON.stringify(config[key]) + '\n')
    }
  }
  const packageHash = digest.digest('hex')
  if (stage === 'preview') {
    console.log(JSON.stringify({revision,packageHash,version:'',device:'',testedAt:'',steps:Object.fromEntries(steps.map(key=>[key,false]))},null,2))
    return
  }
  const r = JSON.parse(readFileSync(receiptPath, 'utf8'))
  if (r.revision !== revision || r.packageHash !== packageHash || r.version !== version)
    throw Error('预览包验收回执与待上传的提交、工程设置或版本不一致')
  if (typeof r.device !== 'string' || !r.device.trim() || !Number.isFinite(Date.parse(r.testedAt)) || Date.parse(r.testedAt)>Date.now())
    throw Error('缺少有效的实测环境或实测时间')
  for (const key of steps) if (r.steps?.[key] !== true) throw Error('预览包验收步骤尚未通过 ' + key)
  console.log('预览包验收通过 ' + version + ' ' + revision + ' ' + packageHash)
}
try { check() } catch (error) { console.error(error.message); process.exitCode = 1 }
