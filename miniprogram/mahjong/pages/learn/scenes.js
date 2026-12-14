const {parseCompactTiles, tileLabel, nextDora} = require('../../engine/tiles')
const {scoreWinningHand} = require('../../engine/scoring')
const {forEachMaTransfer} = require('../../engine/ma-payments')

const waits = '123m 123p 23s 567m 55p'
function compareWaits() {
  const hand = parseCompactTiles(waits)
  return ['1s','4s'].map(tile => scoreWinningHand({
    concealedTiles:hand.concat(tile), winTile:tile, doraIndicators:['8p']
  }))
}

function maExample() {
  // 东庄，南胡西，三万中西，四筒中北。
  const delta = [0,10,-10,0]
  for (const hit of [2,3]) {
    forEachMaTransfer(hit,0,{to:1,payers:[2],amount:10},(from,to,amount)=>{
      delta[from]-=amount
      delta[to]+=amount
    })
  }
  return delta
}

function rack(input) {
  return parseCompactTiles(input).map((tile,key)=>({tile,key,label:tileLabel(tile)}))
}

function chapters() {
  const [one,four] = compareWaits()
  const ma = maExample()
  const treasure = nextDora('3m')
  return [
    {title:'换三张',intro:'选牌与行牌',steps:[
      {swap:true, tiles:'246m 458p 247s 东南发白', caption:'你的起手牌',
        prompt:'点选三张牌，试着换出。',
        tip:'选同一门的三张数牌，或三张幺九字牌。幺九字牌包括一、九和所有字牌。',
        explain:'换入一、二、三筒。掷骰决定交换方向，换完不用定缺，可以保留三门。',voice:'1p'},
      {tiles:'23m',incoming:'1m',caption:'上家打出一万',prompt:'手里有二万、三万，现在能吃吗？',
        options:['吃一万','过'],answer:1,explain:'985 不能吃。轮到自己摸到一万，才可以把它们组成顺子。可以碰、杠，也可以吃胡。',voice:'1m'}
    ]},
    {title:'为什么不能胡',intro:'先成形，再找资格',steps:[
      {tiles:'123m 123p 235s 567m 55p',caption:'普通牌形要四组和一对将。顺子是同门连续三张，刻子是三张相同，杠也算一组。',
        prompt:'这手牌少了什么？',options:['没凑齐四组','成形了，只缺资格','可以胡'],answer:0,focus:'235s',
        explain:'二、三、五索不连续。把五索换成一索或四索才能成形，下一题再判断哪张能胡。',voice:'5s'},
      {tiles:waits,caption:'门清 · 没有宝牌',prompt:'一索和四索都能凑齐四组牌和一对将。哪张能胡？',
        options:['只胡一索','只胡四索','两张都能胡'],answer:0,choiceTiles:['1s','4s'],waitExample:true,
        explain:'一索补成三色同顺，'+one.qualifications[0].fan+' 番加门清 2 番，共 '+one.totalFan+' 番。四索只有门清 '+four.totalFan+' 番，缺少胡牌资格。',voice:'three-color-straight'},
      {tiles:'123m 123p 234s 567m 55p',caption:'换成四索 · 牌形完整',prompt:'如果已经立直，门清加立直能单独取得胡牌资格吗？',
        options:['有 4 番就能胡','仍然不能胡'],answer:1,explain:'门清和立直各加 2 番。要先有胡牌资格，这些加番才计入赢分。',voice:'riichi'}
    ]},
    {title:'认出胡牌型',intro:'全部资格与实牌',steps:[
      {overview:true,tiles:'',prompt:'牌形已齐，下面哪项只能加番？',
        options:['混一色','门清','三宝牌'],answer:1,
        explain:'门清只加 2 番。上面每项都能给资格，满足一项就够。点任意一行可看示例牌。'},
      {tiles:'123m 456m 789m 345p 东东',caption:'看前三组万子',prompt:'同一门凑齐一到九，分成三组顺子，叫什么？',
        options:['三色同顺','一条龙','清一色'],answer:1,focus:'123456789m',
        explain:'一条龙有 3 番。三色同顺则要万、筒、索各有一组数字相同的顺子。',voice:'straight'},
      {tiles:'222m 555p 666s 东东东 白白',caption:'第一组二万已经碰出',prompt:'四组刻子加一对将，取得了哪种资格？',
        options:['对对胡','七对','四暗刻'],answer:0,explain:'这是对对胡，计 3 番。碰过的刻子也算；四暗刻则要求四组都是暗刻或暗杠。',voice:'all-triplets'},
      {tiles:'11m 55m 22p 88p 33s 东东 白白',caption:'没有碰杠',prompt:'这副手牌没有顺子和刻子，能胡吗？',
        options:['不能胡','可以胡七对'],answer:1,explain:'七对是独立的胡牌型，这手计 5 番，门清不再重复加番。',voice:'seven-pairs'},
      {tiles:'19m 19p 19s 东南西北 中发白 白',caption:'三门的一和九，加上七种字牌，白板有两张 · 没有碰杠',
        prompt:'这手既不是四组一对，也不是七对，能胡吗？',
        options:['不能胡','可以胡国士无双'],answer:1,focus:'白白',
        explain:'国士无双是另一种完成形。十三种幺九字牌各一张，再有其中任意一张重复就能胡。',voice:'kokushi'}
    ]},
    {title:'找宝牌',intro:'指示牌与三宝牌',steps:[
      {tiles:'345m 44m 678p 234s 东东',incoming:'3m',caption:'翻开的指示牌是三万',
        prompt:'指示牌的下一张是宝牌。手里有几张宝牌？',options:['一张','两张','三张'],answer:2,
        focus:'444m',explain:'宝牌是'+tileLabel(treasure)+'。三张宝牌本身可取得资格，每张 1 番。牌形也要完整才能胡。',voice:'three-dora'},
      {tiles:'9p',caption:'新翻开的指示牌',prompt:'九筒的下一张宝牌是哪张？',choiceTiles:['9p','1p','1s'],
        options:['九筒','一筒','一索'],answer:1,explain:'同一门从九回到一。字牌按东南西北中发白循环，北接中，白接东。杠后会再翻指示牌。',voice:'1p'}
    ]},
    {title:'门清与立直',intro:'听牌后的选择',steps:[
      {tiles:waits,caption:'门清 · 听一索 · 余牌充足',prompt:'立直之后，摸到一张普通牌，可以换打手里的牌吗？',
        options:['可以改打','只能打刚摸的牌'],answer:1,explain:'立直加 2 番。普通摸牌会自动打出，仍可胡牌，符合条件时还可暗杠。立直放炮要多付 2 番。',voice:'riichi'},
      {tiles:'22m 345m 678p 345s 东东',incoming:'2m',caption:'别人打出二万',prompt:'如果碰二万，门清还在吗？',
        options:['失去门清','仍是门清'],answer:0,explain:'碰或明杠会破门清，也不能再立直。暗杠保留门清。',voice:'pon'}
    ]},
    {title:'杠与抢杠胡',intro:'三种杠的收付',steps:[
      {tiles:'7777p',caption:'四张七筒都由自己摸到',prompt:'选择暗杠，其他三家各付多少？',
        options:['1 分','2 分','3 分'],answer:1,explain:'暗杠每家付 2 分。若手上有三张，别人打出第四张让你明杠，供牌人独付 3 分。胡牌时统一结算，流局不收杠分。',voice:'kong'},
      {tiles:'777p',incoming:'7p',caption:'已碰七筒，又摸到一张七筒',prompt:'把七筒补成公杠时，别人正好能胡它，会怎样？',
        options:['照常补牌','对方可抢杠胡'],answer:1,explain:'公杠成功每家付 1 分。被抢杠胡时，杠牌人包三份。暗杠只有国士无双能抢。',voice:'kong'}
    ]},
    {title:'避开包牌',intro:'九张落地与报警',steps:[
      {tiles:'222m 555p 777s',caption:'对家已经碰了三副',prompt:'出现「9张落地」，再让对家碰出第四副，一定包牌吗？',
        options:['一定包','还要看听口和番数'],answer:1,explain:'第四副落地时先判定满 6 番的听口。对方后来自摸当时达标的牌，且实际满 6 番，供牌人才包三份。',voice:'nine'},
      {tiles:'中中中 发发发',caption:'对家已碰红中和发财',prompt:'出现三元报警。现在打哪张要特别小心？',
        choiceTiles:['east','white','9s'],options:['东风','白板','九索'],answer:1,explain:'让他碰或明杠白板，之后他自摸大三元，你要包三份。亮出两种风牌则会触发四喜报警。',voice:'dragons'},
      {tiles:'东东东 南南南',caption:'对家已碰东风和南风',prompt:'四喜报警后，哪组牌可能让你承担四喜包牌？',
        options:['西风和北风','红中和白板'],answer:0,explain:'供出第三种风牌让他碰或明杠，之后他自摸大四喜或小四喜，供牌人包三份。',voice:'winds'}
    ]},
    {title:'算清输赢',intro:'胡分与庄码',steps:[
      {tiles:'123m 123p 123s 567m 55p',caption:'南家胡牌 · 西家放炮 · 共 5 番',prompt:'先算胡分。每番 2 分，谁来付？',
        options:['三家各付 10 分','西家付 10 分'],answer:1,explain:'放炮由放炮人独付。普通自摸才是其他三家各付一份。这里南家先赢 10 分，西家输 10 分。',voice:'discard-win'},
      {tiles:'3m 4p',caption:'东家坐庄 · 南家胡西家 · 翻两张庄码',prompt:'三万中西，四筒中北。这两张码让庄家赚还是亏？',
        tip:'数牌按东南西北循环，一五九归东，二六归南，三七归西，四八归北。码跟所中座位的收付。',
        options:['赚 10 分','不输不赢','亏 10 分'],answer:2,focus:'3m',
        explain:'三万跟着西家输，庄家另付南家 10 分。北家没收付，四筒不计分。合计东 '+ma[0]+'，南 +'+ma[1]+'，西 '+ma[2]+'，北 0。',voice:'3m'}
    ]}
  ]
}
module.exports={chapters,compareWaits,maExample,rack}
