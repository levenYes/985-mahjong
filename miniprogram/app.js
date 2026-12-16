const wallReceipts=require('./wall-receipt-storage')
App({
  account:require('./account'),
  onShow() {
    try { wallReceipts.prune() } catch (_) { /* Retry on the next storage access. */ }
  },
})
