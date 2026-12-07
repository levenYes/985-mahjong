// Emit the transfers made by one horse for one winning hand or kong.
function forEachMaTransfer(hit, dealer, bill, transfer) {
  const {to, payers, amount, liability} = bill
  for (const from of payers) {
    if (liability) {
      const recipient = hit === to ? dealer : to
      const shares = hit === to || hit === from ? 3 : 1
      transfer(from, recipient, shares * amount)
    } else {
      if (hit === to) transfer(from, dealer, amount)
      if (hit === from) transfer(dealer, to, amount)
    }
  }
}

module.exports = {forEachMaTransfer}
