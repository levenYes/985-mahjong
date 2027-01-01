import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import test from 'node:test'

function levels(name, samples) {
  const file=fileURLToPath(new URL('../miniprogram/poker/sfx/'+name+'.mp3',import.meta.url))
  const pcm=execFileSync('ffmpeg',['-nostdin','-v','error','-i',file,'-ac','1','-ar','44100','-f','f32le','-'])
  const data=new Float32Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/4)
  assert.equal(data.length,samples,name+' 应保持原有时长')
  const peak=data.reduce((max,x)=>Math.max(max,Math.abs(x)),0)
  assert.ok(peak<0.75,name+' 需要保留峰值余量')
  return 10*Math.log10(data.reduce((sum,x)=>sum+x*x,0)/data.length)
}

test('发牌、过牌和收筹保留整段录音的强弱关系',t=>{
  let deal
  try {deal=levels('deal',17067)} catch(error) {
    if(error.code==='ENOENT')return t.skip('需要 ffmpeg 检查 MP3 音量')
    throw error
  }
  const check=levels('check',14553)
  const sweep=levels('sweep',11201)
  // Compare full-clip RMS including the spaces between both taps.
  assert.ok(Math.abs(deal-sweep-16.82)<0.35,'发牌比收筹高 '+(deal-sweep).toFixed(2)+' dB，应约为 16.82 dB')
  assert.ok(Math.abs(deal-check-0.49)<0.35,'发牌比过牌高 '+(deal-check).toFixed(2)+' dB，应约为 0.49 dB')
})
