import test from 'node:test'
import assert from 'node:assert/strict'
import avatars from '../miniprogram/profile-avatar.js'

const {avatarUrl,avatarList}=avatars
const birds=['sparrow',...Array.from({length:7},(_,i)=>'sparro'+(i+1))]
  .map(file=>'/assets/portraits/'+file+'.jpg')
const player=(name,tie)=>({name,avatar:'',botSeat:null,tie})

test('完整昵称决定单人头像，其他人撞款时仍保留自己独有的麻雀',()=>{
  const unique=new Map()
  let clash
  for(const [tie,suffix] of [...'东南西北春夏秋冬梅兰竹菊一二三四'].entries()){
    const row=player('同一个昵称尾'+suffix,tie)
    const url=avatarUrl(row.avatar,null,row.name)
    assert.ok(birds.includes(url))
    if(unique.has(url)) clash={url,pair:[unique.get(url),row]}
    else unique.set(url,row)
  }
  assert.ok(unique.size>1)
  const rows=[...unique.values()]
  assert.deepEqual(avatarList(rows),[...unique.keys()])
  assert.deepEqual(avatarList(rows.map((r,i)=>({...r,tie:100-i}))),[...unique.keys()])
  const [ownUrl,other]=[...unique].find(([url])=>url!==clash.url)
  const table=[...clash.pair,other]
  const assigned=avatarList(table)
  assert.equal(new Set(assigned).size,3)
  assert.equal(assigned[2],ownUrl)
  assert.deepEqual(avatarList(table.map((r,i)=>({...r,tie:2-i}))),assigned)
})

test('4 至 8 名未选头像的牌友不撞款，同名者换视角或按名次排列仍跟随本人',()=>{
  const players=['小雀🐦','阿明','小雀🐦','小雀🐦','阿明','七筒','🀄','阿明']
    .map((name,i)=>Object.freeze(player(name,[3,5,1,7,0,2,6,4][i])))
  for(let count=4;count<=8;count++){
    const seats=Object.freeze(players.slice(0,count))
    const urls=avatarList(seats)
    assert.equal(urls.length,count)
    assert.ok(urls.every(url=>birds.includes(url)))
    assert.equal(new Set(urls).size,count)
    const rotated=[...seats.slice(1),seats[0]]
    const ranked=[...seats].sort((a,b)=>b.tie-a.tie)
    for(const view of [rotated,ranked]) {
      assert.deepEqual(avatarList(view),view.map(row=>urls[seats.indexOf(row)]))
    }
  }
})

test('名单为空时返回空数组，超过八人时各款麻雀的使用次数相差至多一次',()=>{
  assert.deepEqual(avatarList([]),[])
  for(const count of [9,16,23]){
    const urls=avatarList(Array.from({length:count},(_,i)=>player('同名牌友',i)))
    const uses=birds.map(url=>urls.filter(item=>item===url).length)
    assert.equal(urls.length,count)
    assert.equal(uses.reduce((a,b)=>a+b,0),count)
    assert.ok(Math.max(...uses)-Math.min(...uses)<=1)
  }
})

test('混合名单保留照片、预设和机器人座次，未选头像的真人仍用自己的麻雀',()=>{
  const photo='a'.repeat(64),name='测试牌友'
  const rows=[{name,avatar:photo},player(name,1),{name,botSeat:0},{name,avatar:'p3'}]
  assert.deepEqual(avatarList(rows),[
    avatarUrl(photo),avatarUrl('',null,name),avatarUrl('',0),avatarUrl('p3')
  ])
})
