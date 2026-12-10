const wallReceipts=require('./wall-receipt-storage')
App({
  onShow() {
    try { wallReceipts.prune() } catch (_) { /* Retry on the next storage access. */ }
  },
})
