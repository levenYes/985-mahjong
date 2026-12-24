const { drawFrame, tiers } = require('./peak-stage')
const titles = {
  up: '段位晋升',
  king: '荣耀登顶',
  down: '段位下降',
  place: '首次定段',
  gain: '巅峰分提升',
  loss: '巅峰分回落',
  even: '本场持平',
}
const durations = { up: 6.8, king: 7.65, down: 4.7, place: 5.4, gain: 2.9, loss: 2.6, even: 2.6 }
const assets = '/assets/peak/'
const cacheKey = '985-peak-hands'
const seenKey = '985-peak-rank-seen'

function read(key) {
  try {
    return wx.getStorageSync(key)
  } catch (_) {}
}
function save(key, value) {
  try {
    wx.setStorageSync(key, value)
  } catch (_) {}
}

// One local scorecard for resuming a match. Never use it to decide rank or total.
function record(page, peak, round) {
  const id = peak.season + '/' + page.id + '/' + (peak.result.number - round)
  if (page.peakCard?.id !== id) {
    const stored = read(cacheKey)
    page.peakCard =
      stored?.id === id && Array.isArray(stored.hands) ? stored : { id, hands: [null, null, null, null] }
  }
  const card = page.peakCard
  if (card.hands[round - 1] !== peak.result.delta) {
    card.hands[round - 1] = peak.result.delta
    save(cacheKey, card)
  }
  return card
}
function outcome(before, after, delta) {
  if (before !== after) {
    if (before < 0) return 'place'
    if (after === tiers.length - 1) return 'king'
    return before < after ? 'up' : 'down'
  }
  return delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'even'
}

let art
function prepare() {
  if (require.async && !art) {
    art = require.async('../../../assets/peak/ready.js').catch(() => { art = null })
  }
  return art
}

function present(page) {
  const { peak, sheet, winStage } = page.data,
    g = page.g
  if (
    !page.active ||
    page.watchMode ||
    page.replayRound ||
    g?.phase !== 'ended' ||
    !peak?.result ||
    !(g.round >= 1 && g.round <= 4)
  )
    return
  const card = record(page, peak, g.round)
  if (g.round !== 4 || !g.matchFinished || !peak.summary || winStage || (sheet && sheet !== 'result')) return
  const key = peak.season + '/' + page.id + '/' + peak.result.number
  if (page.rankSeen === key || read(seenKey) === key) return
  page.rankSeen = key
  save(seenKey, key)
  const { previous, previousTier: from, delta, bonus = 0, idlePenalty = 0 } = peak.summary
  const { tier, rating, number } = peak.result
  const before = tiers.indexOf(from),
    level = tiers.indexOf(tier)
  const kind = outcome(before, level, delta)
  const hands =
    !peak.day && card.hands.length === 4 && card.hands.every(Number.isFinite) && card.hands.reduce((a, b) => a + b, 0) === delta + idlePenalty - bonus
      ? card.hands.slice()
      : null
  const show = {
    displayRating: Math.round(rating),
    title: titles[kind],
    kind,
    from,
    before,
    tier,
    level,
    previous,
    rating,
    delta,
    bonus,
    idlePenalty,
    hands,
    number,
    duration: durations[kind],
  }
  const run = (page.rankRun = { show })
  // A failed selector or image decode must not block the final score sheet.
  run.timeout = setTimeout(() => dismiss(page), 1800)
  page.setData({ rankCeremony: show }, () => {
    if (page.rankRun !== run) return
    if (!wx.createSelectorQuery) return dismiss(page)
    const q = wx.createSelectorQuery().in(page)
    q.select('#peak-stage').fields({ node: true, size: true })
    q.exec((items) =>
      start(page, run, items?.[0]).catch(() => {
        if (page.rankRun === run) dismiss(page)
      }),
    )
  })
}
function load(canvas, path) {
  return new Promise((resolve) => {
    const image = canvas.createImage()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = path
  })
}
function stopSound(page) {
  const audio = page.rankAudio
  page.rankAudio = null
  if (audio) audio.destroy()
}
function play(page, show) {
  if (!page.data.sound || !page.data.effectsVolume || !wx.createInnerAudioContext) return
  try {
    const audio = (page.rankAudio = wx.createInnerAudioContext({ useWebAudioImplement: true }))
    const finish = () => {
      if (page.rankAudio === audio) stopSound(page)
    }
    audio.onEnded(finish)
    audio.onError(finish)
    audio.volume = page.data.effectsVolume / 100
    audio.src = assets + show.kind + '.mp3'
    audio.play()
  } catch (_) {
    stopSound(page)
  }
}
async function start(page, run, view) {
  if (require.async) await prepare()
  if (page.rankRun !== run || !view?.node || !view.width || !view.height) return
  const canvas = (run.canvas = view.node),
    show = run.show
  const scale = Math.min(2, 1440 / view.width, 800 / view.height)
  canvas.width = Math.round(view.width * scale)
  canvas.height = Math.round(view.height * scale)
  const ctx = canvas.getContext('2d'),
    images = {}
  const levels = [...new Set([show.before, show.level])].filter((n) => n >= 0)
  await Promise.all(
    levels.map(async (n) => {
      images[n] = await load(canvas, assets + Math.min(n, 5) + '.png')
    }),
  )
  if (page.rankRun !== run) return
  clearTimeout(run.timeout)
  run.timeout = setTimeout(() => dismiss(page), show.duration * 1000 + 350)
  const startTime = Date.now()
  function frame() {
    if (page.rankRun !== run) return
    const t = (Date.now() - startTime) / 1000
    if (!page.active || t >= show.duration) return dismiss(page)
    try {
      drawFrame(ctx, canvas.width, canvas.height, show, images, t)
      run.frame = canvas.requestAnimationFrame(frame)
    } catch (_) {
      dismiss(page)
    }
  }
  frame()
  if (page.rankRun === run) play(page, show)
}
function dismiss(page) {
  const run = page.rankRun
  page.rankRun = null
  if (run) {
    clearTimeout(run.timeout)
    if (run.frame != null) run.canvas.cancelAnimationFrame(run.frame)
  }
  stopSound(page)
  if (page.data.rankCeremony) page.setData({ rankCeremony: null })
}
module.exports = { prepare, present, dismiss, stopSound }
