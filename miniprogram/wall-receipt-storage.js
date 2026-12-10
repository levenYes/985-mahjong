// Kept in the main package so returning to the scorekeeper also expires local receipts.
const storage='985-wall-receipts-v1'
const pendingKey=storage+'-offers'
const maxRecords=48
const days=7
const lifetime=days*24*60*60*1000
function put(key,rows){wx.setStorageSync(key,rows.slice(0,maxRecords))}
function read(key,now=Date.now()){
  const stored=wx.getStorageSync(key)
  if (!stored) return []
  const retained=[]
  let changed=false
  for (const record of stored){
    if (!Number.isFinite(record.retainedAt)){
      // Older clients never recorded dates. Give these records one migration window.
      record.retainedAt=now
      changed=true
    }
    if (record.retainedAt+lifetime>now && retained.length<maxRecords) retained.push(record)
    else changed=true
  }
  if (changed) put(key,retained)
  return retained
}
function prune(){read(storage);read(pendingKey)}
module.exports={storage,pendingKey,days,maxRecords,put,read,prune}
