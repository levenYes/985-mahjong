// Bind the official WXML compiler's rendered tree to native browser controls.
const tags = {view:'div',text:'span',button:'button',label:'label',input:'input',switch:'input',image:'img','scroll-view':'div'}
const webText = new Map([
  ['好友在本程序「加入房间」中扫码','用微信扫一扫打开网页，或在小程序输入房间号'],
  ['分享给微信好友','复制邀请链接'],['扫码加入','识别房间二维码']
])
function patch(parent,index,spec) {
  let el=parent.childNodes[index]
  if (typeof spec !== 'object') {
    const text=webText.get(spec) || String(spec)
    if (el?.nodeType!==3) {
      const node=document.createTextNode(text)
      if (el) el.replaceWith(node); else parent.append(node)
    } else if (el.nodeValue!==text) el.nodeValue=text
    return
  }
  const type=spec.tag.replace(/^wx-/,'')
  const tag=tags[type]
  if (!tag) throw new Error('无法显示组件 '+type)
  if (el?.localName!==tag || el.dataset.component!==type) {
    const node=document.createElement(tag)
    node.dataset.component=type
    if(el) el.replaceWith(node); else parent.append(node)
    el=node
  }
  const a=spec.attr || {}
  const label=a.ariaLabel ?? a['aria-label']
  el.className=a.class || ''
  for (const name of ['data-id','data-amount','data-name','data-mode','data-sheet','data-field','data-code','aria-expanded','src','placeholder','maxlength']) {
    if (a[name]==null) el.removeAttribute(name)
    else if (el.getAttribute(name)!==String(a[name])) el.setAttribute(name,String(a[name]))
  }
  if (label==null) el.removeAttribute('aria-label')
  else el.setAttribute('aria-label',label)
  if (a.bindlongpress) el.dataset.hold=a.bindlongpress
  else delete el.dataset.hold
  el.dataset.action=a.bindtap || (a.openType==='share'?'share':'')
  if (tag==='button' || tag==='input') el.disabled=Boolean(a.disabled)
  if (type==='input') {
    el.type='text'
    el.inputMode=a.type==='digit'?'decimal':a.type==='number'?'numeric':'text'
    el.setAttribute('aria-label',label || a.placeholder || (a['data-field']==='nameInput'?'昵称':'房间人数'))
    const value=String(a.value ?? '')
    if (el.value!==value) el.value=value
  }
  if (type==='switch') {
    el.type='checkbox';el.setAttribute('role','switch');el.checked=Boolean(a.checked)
    el.dataset.change=a.bindchange
  }
  if (type==='image') el.alt='房间邀请二维码'
  if (el.classList.contains('modal')) {el.setAttribute('role','dialog');el.setAttribute('aria-modal','true')}
  if (el.classList.contains('error') || el.classList.contains('notice')) el.setAttribute('role','status')
  update(el,spec.children || [])
}
function update(parent,children) {
  for(let i=0;i<children.length;i++) patch(parent,i,children[i])
  while(parent.childNodes.length>children.length) parent.lastChild.remove()
}
export function connect(page) {
  const root=document.getElementById('app')
  const header=document.querySelector('header')
  const template=window.$gwx('pages/table/table.wxml')
  let scheduled=false,oldSheet,returnFocus
  function render() {
    scheduled=false
    const data=page.data
    header.hidden=data.screen==='room'
    if (!oldSheet && data.sheet) returnFocus=document.activeElement
    const tree=template(data)
    // Browser-only instructions and the manual copy fallback belong inside the existing sheet.
    const find=(node,cls)=>typeof node==='object' && (node.attr?.class===cls?node:(node.children || []).map(c=>find(c,cls)).find(Boolean))
    if (data.sheet==='help') find(tree,'pad').children.push({tag:'wx-text',attr:{class:'help'},children:['网页身份保存在当前浏览器，换浏览器或清除网站数据会换一个身份。网页昵称可点头像修改。']})
    if (data.sheet==='invite' && data.shareLink) find(tree,'invite').children.push({tag:'wx-input',attr:{class:'webShare','data-field':'shareLink',value:data.shareLink,'aria-label':'房间邀请链接'},children:[]})
    update(root,tree.children)
    if (data.sheet && oldSheet!==data.sheet) {
      const dialog=root.querySelector('.modal')
      dialog?.setAttribute('aria-label',dialog.querySelector('.heading')?.textContent || ({score:'输入分数',settings:'房间设置',rename:'修改昵称'}[data.sheet] || '牌桌操作'))
      const control=dialog?.querySelector('input:not([type=checkbox]),button:not(:disabled)')
      control?.focus({preventScroll:true})
    } else if(oldSheet && !data.sheet && returnFocus?.isConnected) returnFocus.focus({preventScroll:true})
    oldSheet=data.sheet
  }
  page.setData=values=>{
    Object.assign(page.data,values)
    if(!scheduled){scheduled=true;queueMicrotask(render)}
  }
  let holdTimer, origin, heldButton
  function cancelHold() {
    clearTimeout(holdTimer)
    origin=null
  }
  root.addEventListener('pointerdown',e=>{
    cancelHold()
    heldButton=null
    const row=e.target.closest('[data-hold]')
    if(!row || !e.isPrimary || e.button!==0 || (e.target.closest('button') && e.target.closest('button')!==row)) return
    const id=row.dataset.id
    origin={x:e.clientX,y:e.clientY}
    holdTimer=setTimeout(()=>{
      cancelHold()
      if(row.isConnected && row.dataset.id===id && row.dataset.hold) {
        if(row.tagName==='BUTTON') heldButton=row
        page[row.dataset.hold]({currentTarget:row})
      }
    },500)
  })
  window.addEventListener('pointermove',e=>{
    if(origin && Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>8) cancelHold()
  })
  for(const type of ['pointerup','pointercancel','blur','pagehide']) window.addEventListener(type,cancelHold)
  root.addEventListener('contextmenu',e=>{
    if(e.target.closest('[data-hold]')) e.preventDefault()
  })
  root.addEventListener('click',e=>{
    const control=e.target.closest('button')
    if(control && control===heldButton){heldButton=null;return}
    if(control && !control.disabled && control.dataset.action) page[control.dataset.action]({currentTarget:control})
  })
  root.addEventListener('input',e=>{
    if(e.target.dataset.field && e.target.dataset.field!=='shareLink') page.input({currentTarget:e.target,detail:{value:e.target.value}})
  })
  root.addEventListener('change',e=>{
    if(e.target.dataset.change) page[e.target.dataset.change]({detail:{value:e.target.checked}})
  })
  document.addEventListener('keydown',e=>{
    if(e.isComposing || !page.data.sheet) return
    if(e.key==='Escape') page.closeSheet()
    if(e.key==='Enter' && e.target.matches('.inputRow input') && !page.data.busy) {
      const actions={join:'join',score:'send',rename:'rename',settings:'settings'}
      const action=actions[page.data.sheet]
      if(action){e.preventDefault();page[action]({currentTarget:{dataset:{mode:'give'}}})}
    }
    if(e.key==='Tab'){
      const controls=[...root.querySelectorAll('.modal button:not(:disabled),.modal input:not(:disabled)')]
      if(!controls.length) return
      if(e.shiftKey && document.activeElement===controls[0]){e.preventDefault();controls.at(-1).focus()}
      else if(!e.shiftKey && document.activeElement===controls.at(-1)){e.preventDefault();controls[0].focus()}
    }
  })
  render()
}
