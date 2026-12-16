const {usage}=require('../../../usage')
const receipts=require('../../fair/receipts')
const {days,maxRecords}=require('../../../wall-receipt-storage')
const {detail,copyReceipt}=require('./detail')
Page({
  data:{days,maxRecords,rows:[],selected:0,guide:false,error:''},
  onShow(){
    usage.feature('proofs')
    try {
      const records=receipts.recent()
      this.items=records.map(record=>detail(record))
      const rows=this.items.map(({label,time,short,status},i)=>({id:records[i].key+'/'+records[i].seat,label,time,short,status}))
      const previous=this.data.rows[this.data.selected]?.id
      const selected=Math.max(0,rows.findIndex(row=>row.id===previous))
      this.setData({rows,selected,item:this.items[selected] || null,error:''})
    } catch (_) {this.setData({rows:[],item:null,error:'暂时无法读取本机记录，请重试。'})}
  },
  select(e){
    const selected=Number(e.currentTarget.dataset.index)
    if (this.items?.[selected]) this.setData({selected,item:this.items[selected],guide:false})
  },
  toggleProofGuide(){this.setData({guide:!this.data.guide})},
  copyProof(){copyReceipt(this.data.item)},
})
