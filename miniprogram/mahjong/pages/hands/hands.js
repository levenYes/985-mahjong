const {usage}=require('../../../usage')
const {groups,bonuses,compare,drills,evaluate}=require('./examples')
const verdicts=['牌形没齐','缺胡牌资格','可以胡']
function breakdown(score,unit='') {
  return score.qualifications.concat(score.bonuses).map(e=>e.label+' '+e.fan+unit).join(' ＋ ')
}
function example(item) {
  const {groups,score,input}=evaluate(item)
  const main=score.qualifications.find(q=>q.code===item.code)
  return {code:item.code,label:main.label,short:item.short || main.label,
    fan:item.fan || main.fan+' 番',rule:item.rule,groups,wide:input.melds.length===4,
    summary:(item.note?item.note+' · ':'')+breakdown(score)+' ＝ '+score.totalFan+' 番'}
}
function demo(index) {
  const item=compare[index]
  const {groups,verdict,score}=evaluate(item)
  const rule=score.legal?'能，三门都有一二三，'+breakdown(score,' 番')+' ＝ '+score.totalFan+' 番'
    :verdict===1?'不能，牌形齐了，门清只加 '+score.totalFan+' 番，仍缺胡牌资格'
    :'不能，还差一组，牌形没齐'
  return {index,groups,verdict,rule,target:item.win,sequence:item.sequence}
}
function question(i) {
  const item=drills[i]
  const {groups}=evaluate(item)
  return {question:i,note:item.note,hand:groups,feedback:null,choice:-1}
}
Page({
  data:{tab:0,group:0,selected:0,groupTitles:groups.map(g=>g.title),bonuses,verdicts,
    tiles:['五索','四索','一索'],total:drills.length,
    tabs:['怎么胡','全部资格 '+groups.reduce((n,g)=>n+g.items.length,0),'只加番 '+bonuses.length,'练判胡']},
  onLoad(query) {
    usage.feature('hands')
    if(query.variant==='sichuan') return this.loadBlood(query)
    const tab=Number(query.tab)
    this.setData({fromTable:query.from==='table',tab:this.data.tabs[tab]?tab:0,demo:demo(2),...question(0)})
    const group=Number(query.group)
    this.showGroup(groups[group]?group:0)
  },
  async loadBlood(query) {
    const {bloodCaps,legacyBloodCaps}=require('../../match')
    const limit=Number(query.cap)
    const cap=legacyBloodCaps.includes(limit) || bloodCaps.includes(limit)?limit:bloodCaps[0]
    this.setData({blood:true,fromTable:query.from==='table',cap,tab:1,tabs:['怎么胡','牌型图鉴','加番与封顶'],
      groupTitles:[],tiles:['定缺万','定缺筒','定缺索']})
    this.atlas=require('./blood-examples').forVersion(Number(query.bloodVersion))
    try {
      this.engine=await require('../../sichuan').load()
    } catch {
      this.setData({loadError:true})
      return
    }
    this.setData({groupTitles:this.atlas.groups.map(g=>g.title),bonuses:this.atlas.bonuses,
      demo:this.atlas.demo(2,this.engine,cap),maxPoints:2**cap})
    this.showGroup(0)
  },
  switchTab(e) {
    this.setData({tab:Number(e.currentTarget.dataset.index)})
  },
  compareTile(e) {
    const index=Number(e.currentTarget.dataset.index)
    this.setData({demo:this.atlas?this.atlas.demo(index,this.engine,this.data.cap):demo(index)})
  },
  showGroup(group) {
    this.items=this.atlas
      ? this.atlas.groups[group].items.map(item=>this.atlas.example(item,this.engine,this.data.cap))
      : groups[group].items.map(example)
    this.setData({group,selected:0,items:this.items.map(i=>i.short || i.label),example:this.items[0]})
  },
  selectGroup(e) { this.showGroup(Number(e.currentTarget.dataset.index)) },
  selectItem(e) {
    const selected=Number(e.currentTarget.dataset.index)
    this.setData({selected,example:this.items[selected]})
  },
  judge(e) {
    if (this.data.feedback?.correct) return
    const choice=Number(e.currentTarget.dataset.index)
    const item=drills[this.data.question]
    const {verdict}=evaluate(item)
    this.setData({choice,feedback:{correct:choice===verdict,label:verdicts[verdict],text:item.rule}})
  },
  nextDrill() {
    if (!this.data.feedback?.correct) return
    this.setData(question((this.data.question+1)%drills.length))
  }
})
