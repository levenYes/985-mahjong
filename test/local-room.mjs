import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { roomServer } from '../server/rooms.mjs'

const pageFile = new URL('../miniprogram/pages/table/table.js', import.meta.url)
const pageSource = await readFile(pageFile, 'utf8')
const accountFile = new URL('../miniprogram/account.js',import.meta.url)
const accountSource = await readFile(accountFile,'utf8')
export const event = dataset => ({currentTarget: {dataset}})
export async function idle(page) {
  for (let attempt = 0; attempt < 500 && (page.data.busy || page.reading); attempt++) await delay(5)
  assert.ok(!page.data.busy && !page.reading, 'page did not finish')
}
export async function localTable(t,seed) {
  const dir = await mkdtemp(join(tmpdir(), '985-test-'))
  let server, base, now = Date.UTC(2026, 0, 1, 10)
  const identities = new WeakMap()
  const codes = new Map()
  async function exchange(code) {
    const identity = codes.get(code)
    codes.delete(code)
    if (!identity) throw Object.assign(new Error('微信登录凭证已失效'),{status:400})
    return identity
  }
  async function start() {
    server = roomServer(join(dir, 'rooms.sqlite'), () => now, exchange)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    base = 'http://127.0.0.1:' + server.address().port + '/api/'
  }
  async function stop() {
    if (server?.listening) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  }
  t.after(async () => {
    await stop()
    // The worker may finish opening SQLite after the HTTP close event.
    // Retry transient ENOTEMPTY only during teardown of this test's own directory.
    await rm(dir, {recursive:true, force:true, maxRetries:4, retryDelay:50})
  })
  if(seed) await seed(join(dir,'rooms.sqlite'))
  await start()
  function device(storage = new Map(), identity = identities.get(storage) || randomUUID()) {
    identities.set(storage,identity)
    let page
    const driver = {storage, confirm:true, scanResult:'', faults:[], requests:[]}
    const wx = {
      setNavigationBarTitle({title}) {driver.navigationTitle=title},
      navigateTo(options) {driver.navigateTo(options)},
      login(options) {
        const code = randomUUID()
        codes.set(code,identity)
        options.success({code})
      },
      getStorageSync: k => structuredClone(storage.get(k)),
      setStorageSync: (k,v) => storage.set(k,structuredClone(v)),
      removeStorageSync: k => storage.delete(k),
      showModal: opts => opts.success({confirm:driver.confirm}),
      scanCode: opts => opts.success({result:driver.scanResult}),
      async request(opts) {
        // The network boundary is real. Faults drop only this device's selected request or reply.
        const action = new URL(opts.url).pathname.split('/').pop()
        const fault = driver.faults[0]?.action === action ? driver.faults.shift() : null
        driver.requests.push(action)
        if (fault?.phase === 'before') return opts.fail()
        try {
          const response = await fetch(base + action, {method:opts.method, headers:opts.header, body:JSON.stringify(opts.data)})
          const data = await response.json()
          if (fault?.hold) await fault.hold
          if (fault?.phase === 'after') return opts.fail()
          opts.success({statusCode:response.status, data})
        } catch { opts.fail() }
      }
    }
    const accountModule={exports:{}}
    vm.runInNewContext(accountSource,{wx,module:accountModule,require:path=>path==='./config'?{api:base}:createRequire(accountFile)(path)})
    const account=accountModule.exports
    vm.runInNewContext(pageSource, {wx, getApp:()=>({account}), Page: definition => { page=definition }, require: path => path==='../../account' ? account : path==='../../config' ? {api:base} : createRequire(pageFile)(path), setInterval, clearInterval}, {filename:pageFile.pathname})
    page.setData = patch => Object.assign(page.data, patch)
    driver.page = page
    driver.fail = (action,phase) => driver.faults.push({action,phase})
    driver.boot = async (query={}) => { page.onLoad(query); await idle(page) }
    driver.join = async code => { page.openSheet(event({sheet:'join'})); page.input({...event({field:'codeInput'}),detail:{value:code}}); await page.join() }
    driver.pay = async (to,amount,mode='give') => {
      page.score(event({id:to,name:page.data.room.seats.find(p=>p.id===to)?.name || '茶水'}))
      page.input({...event({field:'amount'}), detail:{value:amount}})
      await page.send(event({mode}))
    }
    return driver
  }
  async function four() {
    const devices = Array.from({length:4},()=>device())
    await Promise.all(devices.map(d=>d.boot()))
    await devices[0].page.create()
    const code=devices[0].page.data.room.code
    devices[0].page.closeSheet()
    for (const d of devices.slice(1)) await d.join(code)
    await Promise.all(devices.map(d=>d.page.refresh()))
    return devices
  }
  async function post(action,body={},token='') {
    const res=await fetch(base+action,{method:'POST',headers:{'content-type':'application/json','x-demo-session':token},body:JSON.stringify(body)})
    return {status:res.status,data:await res.json()}
  }
  // Pre-upgrade manual payments remain readable but cannot be created via HTTP.
  async function legacyTea(device,amount,mode='give',code=device.page.data.room.code){
    const db=new DatabaseSync(join(dir,'rooms.sqlite'))
    const id=device.page.profile.id
    try {
      const [sender,recipient]=mode==='refund'?['tea',id]:[id,'tea']
      db.prepare('INSERT INTO entries VALUES(?,?,?,?,?,?)').run(code,randomUUID(),sender,recipient,Math.round(Number(amount)*100),now)
      db.prepare('UPDATE rooms SET active_at=? WHERE code=?').run(now,code)
    } finally {db.close()}
    if(device.page.data.room?.code===code)await device.page.refresh()
  }
  return {device, four, post, legacyTea, file:join(dir,'rooms.sqlite'), api:()=>base, advance: ms=>{now+=ms}, restart: async()=>{await stop();await start()}}
}
