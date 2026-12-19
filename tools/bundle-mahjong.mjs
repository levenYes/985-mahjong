// From the repository root, with esbuild 0.25.12 on PATH.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'

const bundle=execFileSync('esbuild',['server/mahjong.mjs','--bundle','--platform=node','--format=esm','--target=node22'],{encoding:'utf8'})
// The public snapshot preserves the exchange clock verbatim for comparison.
const clock='miniprogram/mahjong/exchange-clock.js'
const marker='"'+clock+'"(exports, module) {\n'
const start=bundle.indexOf(marker)+marker.length
const end=bundle.indexOf('\n  }\n});',start)
if(start<marker.length || end<start)throw Error('找不到换牌时钟模块')
const source=readFileSync(clock,'utf8').trim().split('\n').map(line=>'    '+line).join('\n')
writeFileSync('deployed/mahjong.mjs',bundle.slice(0,start)+source+bundle.slice(end))
