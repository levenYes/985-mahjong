import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {defenseCases} from './defense.mjs'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'

const read=(name,encoding='utf8')=>readFileSync(new URL(name,import.meta.url),encoding)
const engine='../../miniprogram/mahjong/engine/'

// Fixed, trusted CommonJS dependencies only. No filesystem, eval or module
// resolution in the page. Replay content is read after opening, never inlined.
export function build({defense=false}={}){
  const modules=['tiles','types','decompose','scoring','shanten','wait-hint'].map(name=>engine+name+'.js')
  modules.push('examples.cjs','draws.cjs','analyze.cjs')
  const definitions=modules.map(path=>{
    const name=path.split('/').pop().split('.')[0]
    return JSON.stringify(name)+':function(module,exports,require){\n'+read(path)+'\n}'
  })
  const images=Object.fromEntries(tiles.TILE_IDS.map(id=>[
    id,'data:image/png;base64,'+read('../../miniprogram/mahjong/assets/tiles/'+id+'.png','base64')
  ]))
  const script=`(()=>{
    const sources={${definitions.join(',\n')}}
    const cache=new Map()
    function require(path){
      const key=path.split('/').pop().replace(/\\.c?js$/,'')
      if(!cache.has(key)){
        const mod={exports:{}}
        sources[key](mod,mod.exports,require)
        cache.set(key,mod.exports)
      }
      return cache.get(key)
    }
    const defense=${defense?JSON.stringify(defenseCases()).replaceAll('<','\\u003c'):'null'}
    const images=${JSON.stringify(images)}
    ${defense?read('defense-page.js'):''}
    ${read('page.js')}
  })()`
  let layout=read('layout.html')
  if(defense) layout=layout.replace('<body>','<body class="defense">').replaceAll('听口复盘','防守复盘')
  return layout.replace('/* style */',()=>read('style.css')+(defense?read('defense.css'):''))
    .replace('/* code */',()=>script.replaceAll('</script','<\\/script'))
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const defense=process.argv[2]==='--defense'
  const output=resolve(process.argv[defense?3:2]||join(mkdtempSync(join(tmpdir(),'985-review-')),'index.html'))
  writeFileSync(output,build({defense}),{flag:'wx',mode:0o600})
  console.log(output)
}
