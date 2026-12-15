const defaultMinDealerMa = 20
const legacyMinDealerMa = 6
const maxInitialDealerMa = 136
const bloodCaps = [5, 6, 7]
const legacyBloodCaps = [3, 4, 5]

function validMinDealerMa(count) {
  return Number.isInteger(count) && count >= 0 && count <= maxInitialDealerMa
}

module.exports = {
  bloodCaps, legacyBloodCaps,
  practiceRoundLimits: [4, 8, 16, 32],
  roundLimits: [4, 8, 12, 16, 32], defaultRoundLimit: 8,
  defaultMinDealerMa, legacyMinDealerMa, maxInitialDealerMa, validMinDealerMa,
}
