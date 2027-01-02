// A place belongs to the player from the moment of reservation. The engine
// uses a compact, clockwise array instead, rebuilt only between hands.
const placeOrder = [0,4,2,6,1,3,5,7]

export function vacantPlace(room) {
  const unavailable = [...room.players,...room.queue]
  // Leave the previous ledger visible if there is any other place to reserve.
  const free = places => placeOrder.find(place => !places.some(p => p.place === place))
  return free(unavailable) ?? free(unavailable.filter(p => !p.departed))
}

export function participated(room, seat) {
  const p = room.players[seat]
  return !!(p && !p.departed && !p.awayUntil && room.hand?.holes[seat]?.length === 2)
}

function canStepOut(room, seat) {
  return room.edition === 3 && room.mode === 'friends' && !!room.hand &&
    (room.phase !== 'playing' || room.hand.folded[seat])
}

export function canPause(room, seat) {
  const p = room.players[seat]
  return canStepOut(room,seat) && !p.awayUntil && !p.pending && p.pauseHand !== room.number
}

export function canPauseNext(room, seat) {
  const p = room.players[seat]
  return room.edition === 3 && room.mode === 'friends' && room.phase === 'playing' &&
    participated(room,seat) && !p.pending && (!room.hand.folded[seat] || p.pauseHand === room.number)
}

export function canWatch(room, seat) {
  return canStepOut(room,seat) && (room.queue.length > 0 ||
    room.players.some((p,i) => i !== seat && !p.departed && !p.bot))
}

export function waitingForCards(room, seat) {
  const p = room.players[seat]
  return !!(room.hand && p && !p.departed && !p.awayUntil && p.balance != null)
}

export function chips(room, seat) {
  return room.players[seat].balance ?? room.hand.stacks[seat]
}

// Read every old stack and both blind anchors BEFORE sorting or replacing a
// player. A reserved or paused seat owns its balance independently of that
// hand's zero stack. A reset needs explicit votes from two seated players.
export function arrangeSeats(room, reset) {
  const host = room.players[room.host]
  const previousBig = room.hand ? room.players[room.hand.bb].place : -1
  const previousButton = room.hand ? room.players[room.hand.button].place : room.cash ? 3 : room.mode === 'solo' ? 4 : -1
  if (room.hand) {
    room.players.forEach((p,i) => {
      if (p.departed) return
      if (!reset || p.awayUntil) p.balance = chips(room,i)
      else delete p.balance
    })
  }
  room.players = [...room.players.filter(p => !p.departed), ...room.queue].sort((a,b) => a.place-b.place)
  room.host = room.players.indexOf(host)
  const posts = []
  room.players.forEach((p,i) => {
    if (p.post) posts.push(i)
    delete p.post
  })
  return {previousBig, previousButton, posts}
}
