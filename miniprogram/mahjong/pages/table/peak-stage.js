// All coordinates use the 1600 × 800 design space. Animation time follows the soundtrack, not frame count.
const { points: rounded, distance, changeLabel } = require('../../peak-display')
const PI = Math.PI,
  TAU = PI * 2,
  { sin, cos, abs, exp } = Math,
  cl = (x) => Math.max(0, Math.min(1, x)),
  lin = (t, a, b) => cl((t - a) / (b - a)),
  S = (t, a, b) => {
    let x = lin(t, a, b)
    return x * x * (3 - 2 * x)
  },
  out = (t, a, b) => 1 - (1 - lin(t, a, b)) ** 3,
  lerp = (a, b, t) => a + (b - a) * t
let seed = 985
function rng() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const star = Array.from({ length: 158 }, () => Array.from({ length: 8 }, rng))
const gold = '#ffca6e',
  ice = '#96dcff',
  paper = '#fff2cd',
  white = '#f6fdff',
  song = '"Songti SC",serif',
  num = '"Baskerville",serif',
  sans = '"PingFang SC",sans-serif'
const xs = [425, 675, 925, 1175]
const { borders, names, protection } = require('../../peak-rank')
const colours = ['#ffa675', ice, gold, '#68ffca', '#b9afff', '#ffba42', '#ffdf83']
const signed = (n) => (n > 0 ? '+' + n : String(n))
function drawFrame(c, width, height, show, images, seconds) {
  const { kind, before, level, rating, previous } = show
  const down = kind === 'down',
    king = kind === 'king',
    place = kind === 'place'
  const normal = before === level
  const speed = { gain: 0.57, loss: 0.54, even: 0.54, down: 0.78, place: 0.85 }[kind] || 1
  const impact = down ? 3.36 : place ? 3.31 : normal ? speed * 2.6 : 4
  const age = seconds - impact
  const t =
    seconds <= speed * 2.6 ? seconds / speed : age < 0 ? lerp(2.6, 4, lin(seconds, speed * 2.6, impact)) : 4 + age
  const accent = colours[level] || ice
  const scale = Math.min(width / 1600, height / 800)
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = '#04131d'
  c.fillRect(0, 0, width, height)
  c.setTransform(scale, 0, 0, scale, (width - 1600 * scale) / 2, (height - 800 * scale) / 2)
  function layer(a, x, y, cb, mode) {
    if (a <= 0) return
    c.save()
    c.globalAlpha *= cl(a)
    c.translate(x, y)
    if (mode) c.globalCompositeOperation = mode
    cb()
    c.restore()
  }
  function line(x, y, X, Y, col, w = 1) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(X, Y)
    c.lineWidth = w
    c.strokeStyle = col
    c.stroke()
  }
  function circ(x, y, r, col, w = 1, a = 0, b = TAU) {
    c.beginPath()
    c.arc(x, y, r, a, b)
    c.strokeStyle = col
    c.lineWidth = w
    c.stroke()
  }
  function fill(x, y, r, col) {
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fillStyle = col
    c.fill()
  }
  function gem(x, y, r, col) {
    layer(1, x, y, () => {
      c.rotate(PI / 4)
      c.fillStyle = col
      c.fillRect(-r, -r, r * 2, r * 2)
    })
  }
  function light(x, y, w, h, col, a) {
    layer(
      a,
      x,
      y,
      () => {
        c.scale(1, h / w)
        let g = c.createRadialGradient(0, 0, 0, 0, 0, w)
        g.addColorStop(0, col)
        g.addColorStop(0.32, col + '77')
        g.addColorStop(1, col + '00')
        c.fillStyle = g
        c.fillRect(-w, -w, w * 2, w * 2)
      },
      'lighter',
    )
  }
  function text(str, x, y, size, col = paper, font = song, wt = 700, space = 0, align = 'center') {
    c.font = wt + ' ' + size + 'px ' + font
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = col
    c.fillText(str, x + (align == 'center' ? space / 2 : 0), y)
  }
  function glint(x, y, k, col) {
    light(x, y, 66, 55, col, 0.6 * k)
    light(x, y, 151, 3.6, col, k)
    light(x, y, 3.5, 60, col, k)
    light(x, y, 18, 15, '#ffffff', k)
  }
  function heading(str, y, w, col = paper) {
    text(str, 800, y, 33, col, song, 700, 9)
    for (let s of [-1, 1]) {
      let x = 800 + s * w
      gem(x, y, 3.5, col)
      let g = c.createLinearGradient(x, y, x + s * 144, y)
      g.addColorStop(0, col)
      g.addColorStop(1, '#ffda8000')
      line(x + 10 * s, y, x + s * 144, y, g, 1.3)
    }
  }
  function orbit(x, y, r, t, col, a) {
    layer(a, x, y, () => {
      c.rotate(t * 0.17)
      circ(0, 0, r, col + '88', 1)
      circ(0, 0, r - 7, col + '54')
      circ(0, 0, r + 24, col + '33')
      for (let i = 0; i < 60; i++) {
        c.rotate(TAU / 60)
        let big = i % 10 === 0
        line(0, r + 4, 0, r + (big ? 20 : i % 5 ? 8 : 13), col + (big ? 'ce' : '73'), big ? 2 : 1)
        if (big) gem(0, r + 24, 3, col)
      }
      c.rotate(-t * 0.46)
      for (let i = 0; i < 8; i++) {
        c.rotate(TAU / 8)
        circ(0, 0, r - 16, col + '99', 2, 0, 0.5)
        gem(r - 16, 0, 4, col)
        circ(0, 0, r + 37, col + '55', 1, 0.1, 0.69)
      }
    })
  }
  function rays(x, y, t, col, k) {
    layer(
      k,
      x,
      y,
      () => {
        for (let [a, b, d, e] of star.slice(0, 31)) {
          c.save()
          c.rotate(a * TAU + t * (b - 0.5) * 0.24)
          let len = 380 + 740 * d,
            w = 3 + e ** 4 * 115
          let g = c.createLinearGradient(0, 0, len, 0)
          g.addColorStop(0, col + 'ae')
          g.addColorStop(1, col + '00')
          c.fillStyle = g
          c.beginPath()
          c.moveTo(0, 0)
          c.lineTo(len, -w)
          c.lineTo(len, w)
          c.fill()
          c.restore()
        }
      },
      'lighter',
    )
  }
  function bg(t) {
    let t2 = t - 4,
      warm = cl(t2 * 9),
      energy = S(t, 2.62, 3.65) * (1 - S(t, 3.67, 3.97)),
      flash = normal || down || t2 < 0 ? 0 : exp(-t2 * 3.83)
    c.fillStyle = '#020e19'
    c.fillRect(-500, -500, 2600, 1800)
    light(800, 335, 935, 621, '#12606e', 0.66 * (1 - warm))
    light(800, 317, 620, 523, '#2067be', energy * 0.8)
    layer(warm, 0, 0, () => {
      c.fillStyle = '#120c11'
      c.fillRect(-500, -500, 2600, 1800)
    })
    light(
      800,
      300,
      1040,
      570,
      down || level === 1
        ? '#103555'
        : level === 3
          ? '#105042'
          : level === 4
            ? '#342675'
            : king
              ? '#97150a'
              : '#822809',
      warm * 0.9,
    )
    light(800, 310, 585, 395, accent, warm * (0.47 + flash))
    let v = c.createRadialGradient(800, 350, 217, 800, 360, 890)
    v.addColorStop(0, '#00000000')
    v.addColorStop(0.73, '#02081736')
    v.addColorStop(1, '#010614d1')
    c.fillStyle = v
    c.fillRect(-500, -500, 2600, 1800)
    if (t < 2.6) orbit(800, 390, 310, t, gold, 0.28 * S(t, 0.05, 0.55) * (1 - S(t, 1.85, 2.45)))
    if (t >= 2.47 && t < 4) {
      rays(800, 305, t, ice, 0.18 * energy)
      orbit(800, 304, 240 - 124 * S(t, 3.6, 3.98), t * t, ice, 0.76 * S(t, 2.47, 2.9))
    }
    if (t >= 4) {
      rays(800, 304, t, accent, (normal || down ? 0.055 : 0.16) + flash)
      orbit(800, 304, 226 + 70 * exp(-t2 * 4), t, accent, 0.62 * (1 - flash))
    }
    for (let [a, b, d, e, f, h] of star.slice(0, 62)) {
      let x = a * 1600 + 23 * sin(t * 0.42 + e * TAU),
        y = (b * 800 + 800 - t * (8 + 18 * d)) % 800
      layer((0.36 + 0.32 * sin(h * 22 + t * 2)) * S(t, 0, 0.66), x, y, () => {
        gem(0, 0, 0.35 + 1.85 * e ** 3, f > 0.5 || warm ? gold : ice)
        if (e > 0.93) light(0, 0, 14, 14, gold, 0.39)
      })
    }
  }
  function corners(t) {
    let col = t < 4 ? '#dbeddf' : paper
    layer(0.85 * S(t, 0, 0.4), 0, 0, () => {
      for (let x of [43, 1557])
        for (let y of [37, 763])
          layer(0.68, x, y, () => {
            c.scale(x < 800 ? 1 : -1, y < 400 ? 1 : -1)
            line(0, 0, 78, 0, gold)
            line(0, 0, 0, 53, gold)
            line(7, 7, 34, 7, gold)
            line(7, 7, 7, 29, gold)
            gem(0, 0, 3, gold)
          })
      text('985', 81, 75, 34, paper, num, 700, 1, 'left')
      line(152, 60, 152, 87, gold)
      text('巅峰单排', 173, 74, 23, col, sans, 500, 3, 'left')
      text('四局结算', 1460, 117, 22, col, sans, 500, 4, 'right')
      text('轻触继续', 1500, 719, 25, paper, sans, 500, 0, 'right')
    })
  }
  const net = rounded(rating) - rounded(previous)
  const small = net===0 && show.delta
  function total(t) {
    let q = out(t, 2.07, 2.35),
      a = S(t, 2.02, 2.16) * (1 - S(t, 2.44, 2.6))
    layer(a, 800, 388, () => {
      let scale = 1 + 0.68 * (1 - q)
      c.scale(scale, scale)
      light(0, 0, 463, 265, '#ec902a', 0.42)
      const reward = show.bonus ? ' · 含净赢奖励 +' + show.bonus : ''
      const cost = show.idlePenalty ? ' · 含活跃扣分 −' + show.idlePenalty : ''
      text('本场巅峰分' + reward + cost, 0, -112, 31, paper, song, 600, 8)
      text(changeLabel(net,show.delta), 0, 18, small?78:190, paper, small?sans:num, 700)
      glint(99, 70, 0.85, gold)
    })
  }
  function streams(t) {
    let impact = t >= 4,
      dt = t - 4
    if (t < 1.78) return
    if (t < 2.49) {
      for (let [i, x] of xs.entries())
        for (let [a, b, d, e] of star.slice(0, 17)) {
          let u = lin(t, 1.77 + i * 0.04 + 0.16 * a, 2.15 + 0.13 * b)
          if (u === 0 || u === 1) continue
          let y = 392 + (d - 0.5) * 240 * sin(u * PI),
            X = lerp(x, 800, u)
          line(X, y, X + (x - 800) * 0.055, y + 8 * (d - 0.5) * cos(u * PI), gold, 1.6 * e)
        }
    }
    if (!down && t > 2.64 && t < 4) {
      let k = S(t, 2.65, 3.55),
        shrink = 1 - S(t, 3.68, 4)
      for (let [a, b, d, e, f] of star.slice(0, 71)) {
        let u = (b + t * (0.41 + 0.28 * f) + k * 0.36) % 1,
          a0 = a * TAU + 0.56 * u,
          dist = (110 + u * u * 610) * shrink
        let x = cos(a0) * dist,
          y = sin(a0) * dist * 0.73
        layer(k * sin(PI * u) * (0.4 + f * 0.6), 800 + x, 306 + y, () => {
          line(0, 0, x * 0.18 - y * 0.09, y * 0.18 + x * 0.09, ice, 0.3 + e * 1.9)
          fill(0, 0, 2 * e, white)
        })
      }
    }
    if (impact && !normal && !down) {
      for (let [a, b, d, e, f, h, j, g] of star) {
        let u = dt - b * 0.225
        if (u < 0) continue
        let angle = a * TAU,
          dist = 73 + (1 - exp(-u * (1.07 + 1.73 * h))) * (182 + d * 1030)
        let x = dist * cos(angle),
          y = dist * sin(angle) * 0.68 + 140 * u * u - 128 * u
        let opacity = 1 - S(u, 0.17 + 0.51 * j, 0.59 + 1.37 * f)
        if (abs(x) > 825 || y > 530 || y < -330 || opacity <= 0) continue
        layer(opacity, 800 + x, 305 + y, () => {
          c.rotate(angle)
          if (b < 0.66) {
            line(0, 0, 2 + e * 84 * exp(-u * 4.4), 0, g > 0.37 ? accent : paper, 0.65 + 1.72 * f)
            if (g > 0.76) light(0, 0, 36, 5, gold, 0.84)
          } else {
            c.rotate(u * 8)
            c.scale(cos(u * 13 + b * 35), 1)
            let q = 2 + 9 * e * e
            c.beginPath()
            c.moveTo(-q, 0)
            c.lineTo(q * 1.9, -0.5 * q)
            c.lineTo(0, q * 0.7)
            c.fillStyle = g > 0.6 ? paper : g > 0.19 ? gold : '#d46b29'
            c.fill()
          }
        })
      }
    }
  }
  function plaque(w, h, r, col, stroke) {
    c.beginPath()
    c.moveTo(r - w / 2, -h / 2)
    for (const [x, y, X, Y] of [
      [w / 2, -h / 2, w / 2, h / 2],
      [w / 2, h / 2, -w / 2, h / 2],
      [-w / 2, h / 2, -w / 2, -h / 2],
      [-w / 2, -h / 2, w / 2, -h / 2],
    ])
      c.arcTo(x, y, X, Y, r)
    c.closePath()
    c.fillStyle = col
    c.fill()
    if (stroke) {
      c.lineWidth = 2
      c.strokeStyle = stroke
      c.stroke()
    }
  }
  function tiles() {
    layer(S(t, 0, 0.32) * (1 - S(t, 1.74, 2.05)), 0, 0, () => {
      heading('本场战绩', 162, 106)
      text(show.hands ? '巅峰分变化' : '四局完赛', 800, 607, 28, paper, sans, 500)
    })
    for (let i = 0; i < 4; i++) {
      const dt = t - (0.64 + 0.275 * i),
        flip = S(dt, -0.39, 0),
        pull = S(t, 1.78 + i * 0.04, 2.14)
      const x = lerp(xs[i], 800, pull),
        y = 382 - 58 * sin(PI * flip) + 142 * (1 - out(t, 0, 0.36))
      const face = cos(PI * flip),
        edge = sin(PI * flip)
      layer(1 - pull, x, y, () => {
        const size = 1 - 0.94 * pull
        c.scale(size, size)
        c.rotate(pull * 0.47 + (i - 1.5) * 0.035 * (1 - flip))
        c.shadowColor = '#010f1f'
        c.shadowBlur = 19
        c.shadowOffsetY = 14
        plaque(164 * abs(face) + 58 * edge, 232, 13, '#085f58', '#96aa88')
        c.shadowBlur = 0
        c.shadowOffsetY = 0
        c.translate(28 * edge * (face > 0 ? -1 : 1), -5)
        c.scale(Math.max(0.01, abs(face)), 1)
        const visible = face < 0
        plaque(164, 225, 12, visible ? '#fff7dd' : '#0b645e', '#fff8d3')
        plaque(145, 205, 8, visible ? '#fffaf1' : '#09504b', '#d7ad66')
        if (!visible) {
          circ(0, 0, 51, gold)
          circ(0, 0, 44, gold)
          text('雀', 0, 0, 51)
        } else {
          text('第' + '一二三四'[i] + '局', 0, -63, 24, '#453323')
          line(-48, -40, 48, -40, '#af8457')
          const n = show.hands?.[i]
          text(n == null ? '完' : signed(n), 0, 9, 62, n < 0 ? '#21567c' : '#ad251d', n == null ? song : num)
          text(n == null ? '赛' : '巅峰分', 0, 68, 19, '#7b5034', sans)
        }
      })
      if (dt >= 0 && dt < 0.32) glint(x + 68, y - 99, (1 - dt / 0.32) ** 2, gold)
      if (pull) light(x, 392, 136, 109, gold, sin(pull * PI))
    }
  }
  function badge(index, spread, fall) {
    const img = images[index]
    if (!img) {
      plaque(200, 267, 20, '#eee3c6', gold)
      text(index < 0 ? '？' : '雀', 0, 0, 125, '#162d45')
      return
    }
    const h = index === 6 ? 418 : index === 0 ? 309 : 366,
      w = (h * img.width) / img.height
    const paint = () => c.drawImage(img, -w / 2, -h / 2, w, h)
    if (fall > 0) {
      // Radial shards of the old emblem separate and accelerate downward.
      for (let i = 0; i < 12; i++) {
        let a = (i * TAU) / 12,
          b = ((i + 1) * TAU) / 12,
          k = star[i][0]
        layer(
          1 - S(fall, 0.45, 1),
          cos(a) * fall * 241,
          fall * (sin(a) * 150 - 90) + fall * fall * (480 + 210 * k),
          () => {
            c.rotate((k - 0.5) * 3 * fall)
            c.beginPath()
            c.moveTo(0, 0)
            c.lineTo(w * cos(a), w * sin(a))
            c.lineTo(w * cos(b), w * sin(b))
            c.closePath()
            c.clip()
            paint()
            line(0, 0, 0.36 * w * cos(a), 0.36 * w * sin(a), white, 3 * (1 - fall))
          },
        )
      }
    } else if (spread < 1 && index > 0) {
      const hinge = 0.21 * w
      for (const sign of [-1, 1]) {
        layer(1, sign * hinge, 0, () => {
          c.rotate(sign * (1 - spread) * 0.61)
          c.scale(cos(1.42 * (1 - spread)), 1)
          c.translate(-sign * hinge, 0)
          c.beginPath()
          c.rect(sign * hinge, -h / 2, sign * (w / 2 - hinge), h)
          c.clip()
          paint()
        })
        glint(sign * (hinge + spread * w * 0.29), -108, sin(PI * spread), paper)
      }
      layer(1, 0, 0, () => {
        c.beginPath()
        c.rect(-hinge - 1, -h / 2, 2 * hinge + 2, h)
        c.clip()
        paint()
      })
    } else paint()
  }
  function rankStar(x, y, pulse) {
    light(x, y, 44, 38, gold, 0.34 + pulse * 0.6)
    layer(1, x, y, () => {
      const size = 1 + pulse * 0.28
      c.scale(size, size)
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = (i * PI) / 5, r = i % 2 ? 13 : 26
        if (i) c.lineTo(sin(a) * r, -cos(a) * r)
        else c.moveTo(0, -r)
      }
      c.closePath()
      c.lineJoin = 'round'
      c.lineWidth = 4
      c.strokeStyle = '#fff3aa'
      const g = c.createLinearGradient(0, -25, 0, 23)
      g.addColorStop(0, '#fffbd0')
      g.addColorStop(0.48, '#ffda4f')
      g.addColorStop(1, '#ef870a')
      c.fillStyle = g
      c.fill()
      c.stroke()
    })
  }
  function result(final) {
    const threshold = down ? borders[before] - protection : borders[level]
    const from = normal || place ? previous : threshold
    const q = normal ? out(age, 0, 0.58) : down || place ? out(age, 0.11, 0.64) : S(age, 0.9, 1.53)
    const value = final ? lerp(from, rating, q) : lerp(previous, threshold, S(t, 2.87, 3.615))
    const points = Math.round(value * 4) / 4
    const index = final ? level : before,
      col = colours[index] || ice
    const reveal = final
      ? S(age, normal ? 0 : 0.23, normal ? 0.17 : 0.48)
      : S(t, 2.64, 2.93) * (1 - S(t, down ? 3 : 3.66, down ? 3.25 : 3.97))
    layer(reveal, 0, 15 * (1 - reveal), () => {
      heading(final ? show.title : '当前段位', 67, 120, col)
      text(final ? show.tier : show.from, 800, 556, 69, paper, song, 900)
      text('巅峰分', 598, 637, 26, paper, sans, 500)
      text(String(rounded(points)), 800, 636, 60, white, num)
      if (small && final) text(changeLabel(net,show.delta), 1015, 636, 27, show.delta<0 ? ice : gold, sans)
      else text(signed(rounded(points) - rounded(previous)), 1000, 636, 43, points < previous ? ice : gold, num)
      const lo = borders[index],
        hi = borders[index + 1]
      if (index >= 0 && hi) {
        // Keep the same scale on both sides of the tier floor. Stars still start at lo.
        const start = index > 0 ? lo - protection : lo
        const xAt = score => lerp(482, 1118, lin(score, start, hi))
        const xx = xAt(points)
        line(482, 696, 1118, 696, '#ffffff44', 6)
        if (start < lo) {
          const floor = xAt(lo)
          line(482, 696, floor, 696, '#ff92496b', 14)
          line(floor, 684, floor, 708, paper, 3)
          text(names[index] + ' ' + lo, floor, 667, 22, paper, sans, 500)
        }
        line(482, 696, xx, 696, col, 6)
        glint(xx, 696, 0.87, col)
        gem(482, 696, 6, col)
        gem(1118, 696, 6, points >= hi ? col : '#8d8179')
        for (let i = 1; i <= 4; i++) {
          const mark = lerp(lo, hi, i / 5)
          if (points < mark) break
          const changed = final && normal && previous < mark
          const pulse = changed ? sin(PI * lin(age, 0.18, 0.87)) : 0
          rankStar(xAt(mark), 696, pulse)
        }
        text(start < lo ? '保段线 ' + start : names[index] + ' ' + lo, 482, 740, 22, paper, sans, 500, 0, 'left')
        text(names[index + 1] + ' ' + hi, 1118, 740, 22, paper, sans, 500, 0, 'right')
      } else if (index < 0) text('定位进度  ' + show.number + ' / 10', 800, 691, 23, ice, sans)
      if (final && q > 0.95) {
        if (index >= 0 && hi) text('距' + names[index + 1] + '还差 ' + distance(hi - rating, rating) + ' 分', 800, 740, 28, gold, sans, 600)
        else text(rounded(previous) + '  →  ' + rounded(rating), 800, 740, 25, paper, num, 600)
      }
    })
  }
  bg(t)
  corners(t)
  streams(t)
  if (t < 2.14) tiles()
  if (t < 2.6) {
    total(t)
    let k = exp(-abs(t - 2.14) * 13)
    light(800, 394, 560, 7, gold, k)
    light(800, 391, 350, 237, gold, k)
  } else if (age < 0) {
    const enter = out(t, 2.6, 2.94),
      collapse = down ? 0 : S(t, 3.69, 4)
    layer(enter, 800 + 5 * sin(t * 116) * S(t, 3.35, 3.65), 305 + 83 * (1 - enter), () => {
      const size = (0.62 + 0.38 * enter) * (1 - 0.58 * collapse)
      c.scale(size, size)
      badge(before, 1, down ? lin(seconds, 2.55, 3.34) : 0)
    })
    if (!place) result(false)
    else heading('定位完成', 67, 110)
    light(800, 304, 690, 6, ice, collapse)
    light(800, 304, 350, 300, white, collapse)
    if (down) light(800, 304, 360, 328, ice, exp(-abs(seconds - 2.56) * 16))
  } else {
    const burst = !normal && !down
    const rise = out(age, 0, normal ? 0.19 : 0.36)
    const crown = king ? exp(-abs(age - 1.62) * 5) : 0
    if (king) {
      rays(800, 304, age * 4, gold, crown * 0.58)
      for (let i = 0; i < 36; i++) {
        const x = (i % 2 ? 1 : -1) * (335 + star[i][1] * 315)
        const u = (age * 0.66 + star[i][0]) % 1
        light(800 + x, 745 - u * 620, 10, 41, '#ff7415', sin(u * PI) * 0.7)
      }
    }
    if (burst)
      for (let i = 0; i < 2; i++) {
        const u = lin(age, i * 0.105, 0.7 + i * 0.105)
        layer(0.92 * (1 - u), 800, 304, () => {
          c.scale(1, 0.7)
          circ(0, 0, 38 + 965 * (1 - (1 - u) ** 2), accent, 10 * (1 - u) + 1)
        })
      }
    layer(rise, 800, 300 + (1 - rise) * (down ? -72 : 104) + 4 * sin(age * 3.7), () => {
      const size = 0.56 + 0.44 * rise + 0.06 * crown
      c.scale(size, size)
      badge(level, burst ? S(age, 0.045, 0.45) : 1, 0)
      glint(0, 111, 0.28 + 0.21 * sin(age * 6), accent)
      if (burst) glint(0, -149, exp(-(((age - 0.59) / 0.21) ** 2)) + crown, accent)
    })
    result(true)
    if (burst) {
      const flash = exp(-age * 10)
      light(800, 301, 1420, 820, accent, flash * 1.6)
      light(800, 301, 712, 620, '#ffffe6', flash * 2.5)
      light(800, 304, 1237, 23, paper, exp(-age * 4.6))
    }
  }
}
module.exports = { drawFrame, tiers: names }
