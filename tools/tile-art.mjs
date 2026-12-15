import {existsSync, readFileSync} from 'node:fs'

// Use the same 34 tile symbols as the mini program, including the lobby's three.
export function tileImage(id) {
  const main=new URL('../miniprogram/assets/tiles/'+id+'.png',import.meta.url)
  const file=existsSync(main)?main:new URL('../miniprogram/mahjong/assets/tiles/'+id+'.png',import.meta.url)
  return 'data:image/png;base64,'+readFileSync(file,'base64')
}
