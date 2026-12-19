Component({
  data:{visible:false,tiles:['9m','8s','5p'],news:require('./content')},
  lifetimes:{
    attached(){ this.syncVisibility() }
  },
  pageLifetimes:{
    show(){ this.syncVisibility() }
  },
  methods:{
    syncVisibility(){
      const visible=!!getApp().updatesPending
      if(visible!==this.data.visible)this.setData({visible})
    },
    dismiss(){
      getApp().updatesPending=false
      this.setData({visible:false})
    },
    noop(){}
  }
})
