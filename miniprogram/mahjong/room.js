function call(action, data) {
  const home = getCurrentPages().find(page => page.route === 'pages/table/table')
  if (home) return home.call(action, data)
  wx.reLaunch({url:'/pages/table/table'})
  return Promise.reject(new Error('请从首页打开985麻将'))
}
module.exports = {call}
