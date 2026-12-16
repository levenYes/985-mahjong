const {usage}=require('./usage')
const wallReceipts=require('./wall-receipt-storage')
App({
  account:require('./account'),
  usage,
  onHide() { usage.flush() },
  onShow() {
    try { wallReceipts.prune() } catch (_) { /* Retry on the next storage access. */ }
  },
})
