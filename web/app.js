import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { connect } from './render.js'

const prefix='score985:web:'
const profileKey='score985-cloud-profile-v1'
const inviteUrl=page=>new URL('./'+page.inviteQuery(),location.href).href
const storage={
  getStorageSync(k){return JSON.parse(localStorage.getItem(prefix+k) || 'null')},
  setStorageSync(k,v){localStorage.setItem(prefix+k,JSON.stringify(v))},
  removeStorageSync(k){localStorage.removeItem(prefix+k)}
}
async function post(action,payload,token='') {
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),7500)
  try {
    const response=await fetch('./api/'+action,{method:'POST',credentials:'omit',
      headers:{'Content-Type':'application/json','X-Demo-Session':token},body:JSON.stringify(payload),signal:abort.signal})
    const data=await response.json()
    return {statusCode:response.status,data}
  } finally {clearTimeout(timer)}
}
async function readQr(file){
  const url=URL.createObjectURL(file)
  try {
    const image=new Image()
    await new Promise((ok,fail)=>{image.onload=ok;image.onerror=fail;image.src=url})
    const scale=Math.min(1,1600/Math.max(image.width,image.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
    return jsQR(pixels.data,pixels.width,pixels.height)?.data || ''
  } finally{URL.revokeObjectURL(url)}
}
window.wx={...storage,
  async request(opts){
    try {
      const action=new URL(opts.url).pathname.split('/').pop()
      opts.success(await post(action,opts.data,opts.header['X-Demo-Session']))
    }catch{opts.fail()}
  },
  showModal(opts){opts.success({confirm:window.confirm(opts.title+'\n'+opts.content)})},
  scanCode(opts){
    const picker=document.createElement('input')
    picker.type='file';picker.accept='image/*'
    picker.onchange=async()=>{
      try{
        const file=picker.files[0]
        if(!file)return
        const raw=await readQr(file)
        let result=raw
        try{
          const url=new URL(raw)
          if(url.origin===location.origin && url.pathname==='/985-score/') result='table-score:room:'+url.searchParams.get('room')
        }catch{}
        opts.success({result})
      }catch{opts.fail({errMsg:'识别失败'})}
    }
    picker.click()
  }
}
const account=require('../miniprogram/account')
window.getApp=()=>({account})
window.Page=page=>{
  page.data.webClient=true
  connect(page)
  account.loginProfile=async function(){
    const obtain=async()=>{
      let profile=storage.getStorageSync(profileKey)
      if(!profile){
        const res=await post('profile',{name:page.data.name})
        if(res.statusCode!==200) throw new Error(res.data.error || '创建网页身份失败，请重试')
        profile=res.data
        storage.setStorageSync(profileKey,profile)
      }
      this.profile=profile
      page.showName(profile.name)
    }
    try {if(navigator.locks) await navigator.locks.request(prefix+'identity',obtain);else await obtain()}
    catch(e){throw new Error(e.message==='Failed to fetch'?'暂时连不上记分服务，请重试。':e.message)}
  }
  page.invitation=async function(){
    this.setData({sheet:'invite',qr:'',shareLink:''})
    const link=inviteUrl(this)
    this.setData({qr:await QRCode.toDataURL(link,{width:280,margin:3})})
  }
  page.share=async function(){
    const link=inviteUrl(this)
    try{await navigator.clipboard.writeText(link);this.setData({error:'邀请链接已复制，可以发给牌友。'})}
    catch{this.setData({shareLink:link,error:'长按链接复制后发给牌友。'});queueMicrotask(()=>document.querySelector('.webShare')?.select())}
  }
  const query=new URLSearchParams(location.search)
  const initial=query.get('room'),number=query.get('number')
  const invited=/^(?:[1-9]\d|\d{6})$/.test(initial || '')?initial:''
  try{
    // Opening a link only shows the invitation. A seat is taken on explicit confirmation.
    storage.setStorageSync('available',true);storage.removeStorageSync('available')
    if(storage.getStorageSync(profileKey)) page.onLoad({room:invited,number})
    else {
      page.showName('牌友'+(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000))
      page.invite=invited;page.inviteNumber=number;page.openInvite()
    }
  }catch{page.setData({error:'请允许当前浏览器保存网站数据，再刷新页面。'});return}
  if(initial && !invited) page.setData({error:'邀请链接里的房间号无效，请输入两位房间号。'})
  const join=page.join.bind(page)
  page.join=async function(){
    await join()
    if(this.data.screen==='room' && this.data.sheet!=='join' && location.search) history.replaceState(null,'',location.pathname)
  }
  page.onShow()
  document.addEventListener('visibilitychange',()=>document.hidden?page.onHide():page.onShow())
  window.addEventListener('pagehide',()=>page.onHide())
  window.addEventListener('pageshow',e=>{if(e.persisted)page.onShow()})
}
require('../miniprogram/pages/table/table.js')
