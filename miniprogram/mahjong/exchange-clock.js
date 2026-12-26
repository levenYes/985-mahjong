// Milliseconds since all four selections were accepted.
const diceEnd = 500
const flightEnd = diceEnd + 480
const flipEnd = flightEnd + 230
const revealEnd = flipEnd + 530
const landed = revealEnd + 260
module.exports = {diceEnd, flightEnd, flipEnd, revealEnd, landed, glowEnd:landed + 3000}
