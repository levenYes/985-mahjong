const news=require('./content')
const storageKey='985-confirmed-updates-v1'

// Keep the in-memory copy if storage is unavailable during this run.
function confirmedIds(){
  const app=getApp()
  if(!app.confirmedUpdates)app.confirmedUpdates=new Set()
  try{
    const saved=wx.getStorageSync(storageKey)
    if(Array.isArray(saved))for(const id of saved)if(typeof id==='string')app.confirmedUpdates.add(id)
  }catch(_){}
  return app.confirmedUpdates
}

Component({
  data:{visible:false,tiles:['9m','8s','5p','9m'],news:{date:news.date,items:[]}},
  lifetimes:{
    attached(){ this.syncVisibility() }
  },
  pageLifetimes:{
    show(){ this.syncVisibility() }
  },
  methods:{
    syncVisibility(){
      if(getApp().updatesDeferred){
        if(this.data.visible)this.setData({visible:false})
        return
      }
      const confirmed=confirmedIds()
      const items=news.items.filter(item=>!confirmed.has(item.id))
      this.setData({visible:items.length>0,news:{date:news.date,items}})
    },
    acknowledge(){
      if(!this.data.visible)return
      const confirmed=confirmedIds()
      for(const item of this.data.news.items)confirmed.add(item.id)
      try{wx.setStorageSync(storageKey,Array.from(confirmed))}catch(_){}
      this.setData({visible:false})
    },
    dismiss(){
      getApp().updatesDeferred=true
      this.setData({visible:false})
    },
    noop(){}
  }
})
