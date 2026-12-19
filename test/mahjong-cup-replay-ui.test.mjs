import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'

for (const mode of ['weekend','king']) {
  test(mode+' 本人回放按期次选局，返回后保留选择，空列表不提供播放', {skip:!existsSync(compiler)}, async()=>{
    const recent=mode==='king'?2:Date.UTC(2026,11,25,10)
    const earlier=mode==='king'?1:Date.UTC(2026,11,18,10)
    let items=[],url
    const {page,use,draw,find}=mounted('cup',{async call(action,data){
      assert.equal(action,'mjcupreplays')
      assert.equal(data.mode,mode)
      return {items}
    }},{navigateTo:options=>{url=options.url}})
    page.onLoad({mode,event:String(earlier)})
    await page.onShow()
    assert.equal(page.data.selected,null)
    assert.ok(!find(draw(),'bindtap','play'))
    items=[{event:recent,slot:5,score:2,rounds:[1,64]},{event:earlier,slot:3,score:-5,rounds:[2]}]
    await use('load')
    assert.equal(page.data.selected.event,earlier)
    await use('select',{match:{'data-event':recent}})
    page.onHide()
    await page.onShow()
    assert.equal(page.data.selected.event,recent)
    await use('play',{match:{'data-round':64}})
    assert.equal(url,'/mahjong/pages/table/table?'+mode+'='+recent+(mode==='king'?'&slot=5':'')+'&replay=64')
  })
}
