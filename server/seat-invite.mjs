// No player data is included in the public invitation. Joining still uses the authenticated room API.
export function seatInvitationPage(room) {
  const available=room && !room.started && room.seated<4
  const title=room ? '985 麻将 · '+room.number+' 号房' : '这张邀请已失效'
  const note=available ? room.rounds+' 局 · '+room.ma+' 码起 · '+room.seated+'/4 人已入座'
    : room ? (room.started ? '牌局已经开始' : '这桌已经坐满') : '请让牌友发一张新邀请。'
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#12392e;color:#243e30;font:16px/1.6 system-ui,sans-serif}
main{width:min(100%,380px);padding:30px;border-radius:16px;background:#faf3df}h1{font:700 30px/1.3 serif;margin:0 0 6px}p{margin:8px 0 20px}button{width:100%;padding:12px;background:#a5402f;color:white;border:0;border-radius:8px;font:inherit;font-weight:600}small{display:block;margin-top:15px;color:#536353}
</style><main><h1>${title}</h1><p>${note}</p>${available ? `<button id="copy">复制入座邀请</button><small id="help">打开微信最近使用的「985记分」体验版，进入「985麻将」，点「粘贴邀请」。</small>
<script>document.getElementById('copy').onclick=async function(){try{await navigator.clipboard.writeText(location.origin+location.pathname);this.textContent='已复制入座邀请'}catch{document.getElementById('help').textContent='请点微信右上角「···」复制链接，再打开「985记分」体验版，到麻将大厅点「粘贴邀请」。'}}</script>` : ''}</main></html>`
}
