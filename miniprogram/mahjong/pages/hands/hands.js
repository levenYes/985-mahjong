const {groups,bonuses,compare,drills,evaluate}=require('./examples')
const verdicts=['牌形没齐','缺胡牌资格','可以胡']
function breakdown(score) {
  return score.qualifications.concat(score.bonuses).map(e=>e.label+' '+e.fan).join(' ＋ ')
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
  const {groups,verdict}=evaluate(item)
  return {index,groups,verdict,label:verdicts[verdict],rule:item.rule}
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
    const tab=Number(query.tab)
    this.setData({fromTable:query.from==='table',tab:this.data.tabs[tab]?tab:0,demo:demo(2),...question(0)})
    const group=Number(query.group)
    this.showGroup(groups[group]?group:0)
  },
  switchTab(e) {
    this.setData({tab:Number(e.currentTarget.dataset.index)})
  },
  compareTile(e) {
    this.setData({demo:demo(Number(e.currentTarget.dataset.index))})
  },
  showGroup(group) {
    this.items=groups[group].items.map(example)
    this.setData({group,selected:0,items:this.items.map(i=>i.short),example:this.items[0]})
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
