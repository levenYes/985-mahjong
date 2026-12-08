const defaultMinDealerMa = 20
const legacyMinDealerMa = 6
const maxInitialDealerMa = 136

function validMinDealerMa(count) {
  return Number.isInteger(count) && count >= 0 && count <= maxInitialDealerMa
}

module.exports = {
  roundLimits: [4, 8, 12, 16, 32], defaultRoundLimit: 8,
  defaultMinDealerMa, legacyMinDealerMa, maxInitialDealerMa, validMinDealerMa,
}
