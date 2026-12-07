import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('.',import.meta.url))
const mini = resolve(source,'../miniprogram')
const dest = resolve(process.argv[2] || join(source,'dist'))
await mkdir(dest,{recursive:true})
const compiler = process.env.WECHAT_WCC || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec/wcc'
const template = execFileSync(compiler,['pages/table/table.wxml'],{cwd:mini})
const stylesheet = await readFile(join(mini,'pages/table/table.wxss'),'utf8')
const css = stylesheet.replace(/^page /,'body ').replace(/([\d.]+)rpx/g,(_,n)=>'calc(var(--rpx) * '+n+')')
  .replaceAll(' switch',' input[type=checkbox]').replace('.giveScore text','.giveScore span')
const script = await build({entryPoints:[join(source,'app.js')],bundle:true,platform:'browser',format:'iife',target:['safari14','chrome85'],minify:true,write:false})
const assets = {'template.js':template,'table.css':css+'\n'+await readFile(join(source,'style.css'),'utf8'),'app.js':script.outputFiles[0].contents}
let index = await readFile(join(source,'index.html'),'utf8')
for (const [name,content] of Object.entries(assets)) {
  const suffix=createHash('sha256').update(content).digest('hex').slice(0,12)
  const file=name.replace('.', '-'+suffix+'.')
  await writeFile(join(dest,file),content)
  index=index.replace('./'+name,'./'+file)
}
await copyFile(resolve(source,'../brand/985记分头像-144.png'),join(dest,'icon.png'))
await writeFile(join(dest,'index.html'),index)
