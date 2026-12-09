// Milliseconds since all four selections were accepted.
const diceEnd = 1400
const flightEnd = diceEnd + 1400
const flipEnd = flightEnd + 480
const revealEnd = flipEnd + 1000
const landed = revealEnd + 620
module.exports = {diceEnd, flightEnd, flipEnd, revealEnd, landed, glowEnd:landed + 3000}
