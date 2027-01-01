import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'

// Only the throwaway database managed by localTable. Exercise the empty
// allowlist before binding a test user, without a special HTTP entry point.
export async function grantTrial(table,device) {
  const {id,token}=device.page.profile
  const denied=await table.post('poker',{op:'newYear',step:'state'},token)
  assert.equal(denied.status,403,'默认不开放个人试玩')
  setTrial(table,id)
}

export function setTrial(table,id) {
  const db=new DatabaseSync(table.file+'.poker')
  try {
    if(id)db.prepare('INSERT INTO poker_ny2027_access(slot,person) VALUES (1,?)').run(id)
    else db.exec('DELETE FROM poker_ny2027_access')
  } finally {db.close()}
}

export const hands=200, setSize=8
export const read={op:'newYear',protocol:3,step:'state'}
export const poll=({id,version})=>({...read,step:'poll',id,version})
