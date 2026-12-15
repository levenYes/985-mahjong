const wallReceipts=require('./wall-receipt-storage')
App({
  account:require('./account'),
  onLaunch() {
    wx.onNetworkStatusChange?.(()=>this.account.resetRoute())
  },
  onShow() {
    try { wallReceipts.prune() } catch (_) { /* Retry on the next storage access. */ }
  },
})
