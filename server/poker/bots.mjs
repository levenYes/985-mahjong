import {spawn} from 'node:child_process'
import {randomInt} from 'node:crypto'
import {accessSync, constants, statSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {honest} from './honest.mjs'

const labels = {evo: 'Evo V4', zero: 'Zero Z3', honest: 'Honest'}
const lineup = ['evo', 'zero', 'evo', 'zero', 'evo', 'zero', 'honest']
const actions = ['fold', 'check', 'call', 'raise']
const seatIndex = n => Number.isInteger(n) && n >= 0 && n < 8
const amount = n => Number.isSafeInteger(n) && n >= 0

function requireValid(ok) {
  if (!ok) throw new Error('无效的单人练习牌面')
}

function list(values, length, valid) {
  requireValid(Array.isArray(values) && values.length === length)
  const copy = [...values]
  requireValid(copy.every(valid))
  return copy
}

// 重新构造单席输入。真人固定 0 号，不给推理进程传房间、玩家、牌堆或洗牌凭证。
function singleSeat(model, view, options) {
  const {actor: seat, street, button, pot} = view
  requireValid(seatIndex(seat) && seat > 0 && seatIndex(button) && view.result === null)
  requireValid(Number.isInteger(street) && street >= 0 && street <= 3 && amount(pot))
  const card = c => typeof c === 'string' && /^[2-9TJQKA][cdhs]$/.test(c)
  const hole = list(view.holes[seat], 2, card)
  const board = list(view.board, [0, 3, 4, 5][street], card)
  requireValid(new Set([...hole, ...board]).size === hole.length + board.length)
  const stacks = list(view.stacks, 8, amount)
  const streetBets = list(view.streetBets, 8, amount)
  const folded = list(view.folded, 8, v => typeof v === 'boolean')
  requireValid(!folded[seat] && stacks[seat] > 0)
  const active = folded.flatMap((out, i) => out ? [] : [i])
  const live = (model === 'zero' || model === 'z4t') ? active.reduce((mask, i) => mask | (1 << i), 0) : active
  const {toCall, minRaiseTo, maxRaiseTo} = options
  requireValid(amount(toCall) && Array.isArray(options.legal))
  // A person may deliberately fold for free. The sealed policies always check
  // rather than surrendering a free card, and use the original action space.
  const legal = options.legal.filter(a => toCall || a !== 'fold')
  const expected = toCall ? ['fold', 'call'] : ['check']
  if (legal.includes('raise')) expected.push('raise')
  requireValid(legal.length === expected.length && expected.every(a => legal.includes(a)))
  requireValid(legal.includes('raise')
    ? amount(minRaiseTo) && amount(maxRaiseTo) && minRaiseTo <= maxRaiseTo
    : minRaiseTo === null && maxRaiseTo === null)
  const history = []
  for (const item of view.history) {
    const {action, to, allIn, paid, potBefore} = item
    // Forced chips are already reflected in pot, stacks and streetBets.
    // Both policies accept only voluntary actions in history.
    if (['ante','sb','bb','straddle','post'].includes(action)) continue
    requireValid(seatIndex(item.seat) && Number.isInteger(item.street) && item.street >= 0 && item.street <= street)
    requireValid(actions.includes(action) && amount(to) && typeof allIn === 'boolean')
    const row = {seat: item.seat, street: item.street, action, to, allIn}
    if (action === 'raise') row.raiseTo = to
    if (model === 'evo') {
      requireValid(amount(paid) && amount(potBefore))
      Object.assign(row, {paid, potBefore})
    }
    history.push(row)
  }
  const forced = model === 'z4t' ? {
    committed:list(view.committed,8,amount),
    straddle:view.history.some(h=>h.action==='straddle'),
    ante:view.history.some(h=>h.action==='ante')
  } : {}
  return {seat, street, button, hole, board, stacks, streetBets, pot, live, history, ...forced,
    legal, toCall, minRaiseTo, maxRaiseTo, seed: randomInt(2 ** 47)}
}

// 每个常驻进程一次只收一行。等待队列和执行共享截止时间，异常时丢弃整条流，
// 旧进程的迟到输出和退出事件不能结束另一桌的请求。
function jsonLines(directory, executable, args) {
  const file = join(directory, executable)
  let child, pending, closed = false, queued = 0, tail = Promise.resolve()

  function discard(process) {
    if (!process || child !== process) return
    child = undefined
    process.kill('SIGKILL')
    pending?.finish(null)
  }

  function start() {
    const process = spawn(file, args, {
      cwd: directory, env: {LANG: 'C'}, stdio: ['pipe', 'pipe', 'ignore']
    })
    child = process
    const failed = () => discard(process)
    process.on('error', failed).on('exit', failed)
    process.stdin.on('error', failed)
    process.stdout.on('error', failed).on('end', failed).on('data', chunk => {
      if (child !== process) return
      if (!pending || pending.bytes.length + chunk.length > 16384) return failed()
      const bytes = pending.bytes = Buffer.concat([pending.bytes, chunk])
      const newline = bytes.indexOf(10)
      if (newline < 0) return
      if (newline !== bytes.length - 1) return failed()
      try {
        pending.finish(JSON.parse(bytes.toString('utf8')))
      } catch {
        failed()
      }
    })
    return process
  }

  function run(line, deadline) {
    const remaining = deadline - performance.now()
    if (closed || remaining <= 0) return null
    return new Promise(resolve => {
      try {
        const process = child || start()
        const timeout = setTimeout(() => discard(process), remaining)
        pending = {bytes: Buffer.alloc(0), finish(value) {
          clearTimeout(timeout)
          pending = undefined
          resolve(performance.now() <= deadline ? value : null)
        }}
        process.stdin.write(line)
      } catch {
        discard(child)
        resolve(null)
      }
    })
  }

  return {
    ask(input) {
      if (closed || queued >= 16) return null
      queued++
      const deadline = performance.now() + (!child && executable === 'z4t' ? 4000 : 1500)
      const line = JSON.stringify(input) + '\n'
      tail = tail.then(() => run(line, deadline)).finally(() => { queued-- })
      return tail
    },
    close() {
      closed = true
      discard(child)
    }
  }
}

function available(directory, name, permission) {
  try {
    const file = join(directory, name)
    accessSync(file, permission)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

export function createBots({directory} = {}) {
  const clients = new Map()
  if (directory) {
    const root = resolve(directory)
    if (available(root,'z4t',constants.X_OK) && available(root,'base.z',constants.R_OK) &&
        available(root,'z4t.z',constants.R_OK)) clients.set('z4t',jsonLines(root,'z4t',[]))
    for (const [model, program, data, args] of [
      ['evo', 'evo4', 'evo-v4.json', ['decide', 'evo-v4.json']],
      ['zero', 'zero3', 'final.z', ['decide', '--in', 'final.z', '--policy', 'pooled']]
    ]) {
      if (available(root, program, constants.X_OK) && available(root, data, constants.R_OK)) {
        clients.set(model, jsonLines(root, program, args))
      }
    }
  }

  function roster(cash = false) {
    if (cash) return clients.has('z4t') ?
      Array.from({length:7},(_,i)=>({model:'z4t',name:'Z4-T·'+(i+1)})) : []
    return lineup.map((preferred, index) => {
      const model = clients.has(preferred) ? preferred : 'honest'
      return {model, name: labels[model] + '·' + (index + 1)}
    })
  }

  async function decide(model, view, options) {
    const input = singleSeat(model, view, options)
    const response = await clients.get(model)?.ask(input)
    if (response && !Object.hasOwn(response, 'error') && input.legal.includes(response.action)) {
      const {action, raiseTo} = response
      if (action !== 'raise') return {model, action}
      if (amount(raiseTo) && raiseTo >= input.minRaiseTo && raiseTo <= input.maxRaiseTo) {
        return {model, action, raiseTo}
      }
    }
    if (model === 'z4t') throw new Error('Z4-T 陪练暂时不可用')
    return honest(input)
  }

  function close() {
    for (const client of clients.values()) client.close()
    clients.clear()
  }
  return {roster, decide, close, cashOnly:clients.has('z4t')}
}
