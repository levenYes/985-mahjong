// Only the server's advertised set can add choices. Icons and labels are
// local so neither a new event nor an unknown server can supply display text.
const basics = [
  {kind:'like',icon:'👍',title:'点赞',label:'点赞'},
  {kind:'heart',icon:'♥',title:'比心',label:'♥'},
  {kind:'clap',icon:'👏',title:'鼓掌',label:'👏'},
  {kind:'nice',icon:'🃏',title:'好牌',label:'好牌'},
  {kind:'gg',icon:'🏆',title:'漂亮',label:'打得漂亮'},
  {kind:'again',icon:'🔄',title:'再来',label:'再来一手'}
]
const props = [
  ['fox','🦊','老狐狸'], ['actor','🎬','影帝'], ['oracle','🔮','神预判'],
  ['magnet','🧲','吸牌'], ['ice','🧊','真冷静'], ['pepper','🌶️','够辣'],
  ['popcorn','🍿','看戏'], ['turtle','🐢','稳住'], ['tea','🍵','喝茶'],
  ['clover','🍀','欧气'], ['rocket','🚀','起飞'], ['rose','🌹','献花']
].map(([kind,icon,title])=>({kind,icon,title,label:icon+' '+title}))
const all = basics.concat(props)

function reactionPicks(social) {
  return social.reactionSet===2 ? all : basics
}
function reactionLabel(event) {
  const prop=event.prop && props.find(p=>p.kind===event.prop)
  return prop?.label || basics.find(p=>p.kind===event.kind)?.label
}
module.exports={reactionPicks,reactionLabel}
