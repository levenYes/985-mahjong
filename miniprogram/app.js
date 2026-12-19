const {usage}=require('./usage')
const wallReceipts=require('./wall-receipt-storage')
App({
  account:require('./account'),
  usage,
  onHide() { usage.flush() },
  onShow() {
    // One notice per foreground entry, shared by the lobby and invitation pages.
    this.updatesPending=true
    try { wallReceipts.prune() } catch (_) { /* Retry on the next storage access. */ }
  },
})
