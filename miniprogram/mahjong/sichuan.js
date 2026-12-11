// The optional rules package shares the table's tile vocabulary and shuffle protocol.
let engine, loading
function install(factory) {
  engine=factory(require('./engine/tiles'),require('./engine/decompose'),require('./fair/protocol'))
  return engine
}
function load() {
  if (engine) return Promise.resolve(engine)
  if (!loading) {
    const path='../sichuan/engine.js'
    const source=typeof require.async==='function' ? require.async('../sichuan/engine.js') : Promise.resolve(require(path))
    loading=source.then(install).catch(error=>{loading=null;throw error})
  }
  return loading
}
function get() {
  if (!engine) throw Error('川麻规则加载中，请重试')
  return engine
}
module.exports={install,load,get}
