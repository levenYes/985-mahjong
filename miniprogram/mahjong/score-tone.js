function scoreTone(value) {
  return value > 0 ? 'gain' : value < 0 ? 'loss' : 'even'
}

module.exports = {scoreTone}
