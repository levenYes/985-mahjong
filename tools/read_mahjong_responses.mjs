// Read-only operational lookup; room numbers can be reused, so every row includes its room UUID.
import {DatabaseSync} from 'node:sqlite'
const [file,room,roundArg,discardArg]=process.argv.slice(2)
const round=Number(roundArg), discard=Number(discardArg)
if (!file || !room || !Number.isSafeInteger(round) || round<1 ||
    (discardArg!==undefined && (!Number.isSafeInteger(discard) || discard<0))) {
  throw Error('Usage: node tools/read_mahjong_responses.mjs <sqlite> <room number or UUID> <round> [discard number]')
}
const db=new DatabaseSync(file,{readOnly:true})
try {
  const key=/^[0-9]{1,2}$/.test(room)?'number':'room'
  const sql='SELECT room,number,round,discard,version,offer_version,at,detail FROM mahjong_responses WHERE '+key+'=? AND round=?'+
    (discardArg===undefined?'':' AND discard=?')+' ORDER BY room,version'
  const rows=db.prepare(sql).iterate(room,round,...(discardArg===undefined?[]:[discard]))
  let count=0
  for(const {at,detail,...row} of rows) {
    console.log(JSON.stringify({...row,at:new Date(at).toISOString(),...JSON.parse(detail)}))
    count++
  }
  if(!count) console.error('没有匹配的响应记录。')
} finally {db.close()}
