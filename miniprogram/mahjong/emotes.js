// Keep the room protocol's original kinds. Only the client chooses the artwork.
const expressions = [
  {kind:'ponder', label:'我查查', animated:true},
  {kind:'startled', label:'这也行？', animated:true},
  {kind:'giggle', label:'笑发财了', animated:true},
  {kind:'angry', label:'掀桌了', animated:true},
  {kind:'incense', label:'拜一拜', animated:true},
  {kind:'wish', label:'来张好的', animated:true},
  {kind:'peek', label:'不敢看', animated:true},
  {kind:'speechless', label:'我没了', animated:true},
  {kind:'sweat', label:'好险啊', animated:true},
  {kind:'clap', label:'打得好', animated:true},
  {kind:'confident', label:'拿捏了', animated:true},
  {kind:'rose', label:'承让了', animated:true},
]
const interactions = [
  {kind:'bomb', label:'扔炸弹', reply:'炸回去', pair:'有来有回'},
  {kind:'egg', label:'扔鸡蛋', reply:'还一蛋', pair:'加个蛋'},
  {kind:'toast', label:'碰个杯', reply:'碰回去', pair:'干杯！'},
  {kind:'high-five', label:'击个掌', reply:'击掌', pair:'默契！'},
  {kind:'flower', label:'送朵花', reply:'回朵花', pair:'花开两朵'},
  {kind:'tea', label:'敬杯茶', reply:'回敬茶', pair:'以茶会友'},
  {kind:'clover', label:'送好运', reply:'送好运', pair:'双倍好运'},
  {kind:'trophy', label:'封你雀神', reply:'回个奖', pair:'棋逢对手'},
]
const quickPhrases = [
  {kind:'inspect', label:'我要验牌', recording:'/table-audio/quick-voice/movie/inspect.mp3'},
  {kind:'all-clear', label:'牌没有问题', recording:'/table-audio/quick-voice/movie/all-clear.mp3'},
  {kind:'shine-shoes', label:'给我擦皮鞋', recording:'/table-audio/quick-voice/movie/shine-shoes.mp3'},
  {kind:'bad-swap', label:'换的啥牌啊，没换对过一次'},
  {kind:'bad-draw', label:'牌来的有问题，我打的没问题'},
  {kind:'godfather', label:'义父在上，受我一拜'},
  {kind:'regret', label:'后悔学会这个麻将了'},
  {kind:'heartburn', label:'快点儿呗，慢得我烧心'},
  {kind:'mystery-code', label:'这牌那么好？我写的代码都不知道'},
  {kind:'key-tile', label:'这张很关键，我得想一想'},
  {kind:'honor-warning', label:'别冲动，三元四喜要包的'},
  {kind:'going-home', label:'把钱还我，我要回家'},
  {kind:'chocolate', label:'是人你就做个人，是狗你就吃巧克力'},
  {kind:'reshuffle', label:'下一把，重洗吧，这怎么打'},
  {kind:'pass-hu', label:'我弃胡了，我弃胡了还不行吗'},
]
module.exports = {expressions, interactions, quickPhrases}
