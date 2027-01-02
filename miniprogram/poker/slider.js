// A full-height thumb target. The native slider also stays operable before
// layout, on platforms without measurements, and through accessibility input.
function touch(list,id) {
  for(const p of list||[])if(p.identifier===id)return p
}
function update(page,x) {
  const {left,width}=page.rail
  const {lo,hi,railMax,step}=page.data.menu
  const {offset,anchor}=page.drag
  if(!Number.isFinite(x))return
  if(x===anchor) {
    if(page.data.amount!==page.drag.amount)page.changeSize(page.drag.amount)
    return
  }
  const progress=x<=left?0:x>=left+width?1:Math.min(1,Math.max(0,(x-left-offset)/width))
  const amount=Math.min(hi,lo+Math.round(progress*(railMax-lo)/step)*step)
  if(page.data.invalid||amount!==page.data.amount)page.changeSize(amount)
}
function current(page,e) {
  const d=page.data
  return page.active&&!d.loading&&!d.uncertain&&!d.busy&&page.rail&&
    page.rail.sheet===d.sheet&&page.rail.id===Number(e.currentTarget.dataset.slide)
}

function sliderActions(wx) {
  return {
    clearSlider() {
      this.rail=null
      this.drag=null
    },
    measureSlider() {
      this.clearSlider()
      const {sheet,menu,slideId}=this.data
      if(!this.active||!['raise','topup'].includes(sheet)||!menu.railMax||menu.hi<=menu.lo)return
      if(slideId)this.setData({slideId:0})
      const query=this.createSelectorQuery?.()||wx.createSelectorQuery?.()
      if(!query)return
      const id=this.railSerial=(this.railSerial||0)+1
      const ticket=this.rail={id,sheet}
      query.select(sheet==='raise'?'.wager-slider':'.topup-slider').boundingClientRect(rect=>{
        if(ticket!==this.rail||sheet!==this.data.sheet||!this.active||
          !Number.isFinite(rect?.left)||!Number.isFinite(rect.width)||rect.width<=0)return
        Object.assign(ticket,{left:rect.left,width:rect.width})
        this.setData({slideId:id})
      }).exec()
    },
    beginSlide(e) {
      if(!current(this,e)||this.drag||e.touches?.length!==1)return
      const {identifier,clientX:x}=e.touches[0]
      if(!Number.isFinite(x))return
      const {amount,edit,invalid,menu:{lo,hi,railMax}}=this.data
      const {left,width}=this.rail
      const thumb=invalid?lo:amount===hi?railMax:amount
      const dx=x-(left+width*(thumb-lo)/(railMax-lo))
      // Grab anywhere on the thumb without changing a precise typed value.
      const grab=!invalid&&Math.abs(dx)<=12
      this.drag={identifier,amount,edit,invalid,offset:grab?dx:0,anchor:grab?x:null}
      update(this,x)
    },
    moveSlide(e) {
      if(!current(this,e)||!this.drag)return
      const point=touch(e.changedTouches?.length?e.changedTouches:e.touches,this.drag.identifier)
      if(point)update(this,point.clientX)
    },
    endSlide(e) {
      if(!current(this,e)||!this.drag)return
      const point=touch(e.changedTouches,this.drag.identifier)
      if(!point&&(e.changedTouches?.length||touch(e.touches,this.drag.identifier)))return
      if(point)update(this,point.clientX)
      this.drag=null
    },
    cancelSlide(e) {
      if(!this.drag||e&&!current(this,e))return
      if(e?.changedTouches?.length&&!touch(e.changedTouches,this.drag.identifier))return
      const {amount,edit,invalid}=this.drag
      this.drag=null
      this.changeSize(invalid?edit:amount,invalid)
    }
  }
}
module.exports={sliderActions}
