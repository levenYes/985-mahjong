"""One durable operation at a time. A failed read never means a resource is gone."""
import json, os, socketserver, time, threading, subprocess, ipaddress, fcntl, socket, struct
from pathlib import Path
from controller import Control, Conflict
from provider import COMPONENTS, TTL, Provider, Drift, require, nonce, guard_record
from aliyun import Cloud, CloudError
from edge import peer, bind

def dns_answers(cfg):
    name=cfg['rr']+'.'+cfg['domain']
    answers=[]
    for resolver in cfg['ns']:
        r=subprocess.run(['/usr/bin/dig','@'+resolver,'+time=3','+tries=1','+subnet=165.21.0.0/24',
                          '+short',name,'A'],capture_output=True,text=True,timeout=8)
        answers.append(set(r.stdout.split()) if r.returncode==0 else set())
    return answers

class Lifecycle:
    def __init__(self,ctrl,provider,resolver=dns_answers):
        self.ctrl=ctrl
        self.cloud=provider
        self.resolve=resolver
        self.checked=0
        self.last_usage=0
        self.failures=0

    def sync_pending(self,s):
        # No retries of a DNS write before reconciling the exact previously absent, owned IP.
        p=self.cloud
        if not s.get('adding'):return False
        ip=s['adding']
        require(ip in s['ips'])
        rows=p.dns()
        match=[d for d in rows if d['Value']==ip]
        require(len(match)<=1)
        if match:
            guard_record(match[0],p.cfg,ip)
            rid=match[0]['RecordId']
            require(rid not in p.cfg['trialRecords'])
            self.ctrl.update(records={**s.get('records',{}),ip:rid},adding=None)
            return True
        p.lines(s)
        if s['phase']=='closing':
            if time.time()-s['addAt']>=60:self.ctrl.update(adding=None)
            return True
        rid=p.add(ip)
        self.ctrl.update(records={**s.get('records',{}),ip:rid},adding=None)
        return True

    def opening(self,s,now):
        c,p=self.ctrl,self.cloud
        if 'id' not in s:
            require(c.last_edge and now-c.last_edge<=75)
            require(not p.dns())
            own=p.names()
            require(not own or len(own)==1 and own[0]['Name']==s['name'])
            if own:aid=own[0]['AcceleratorId']
            else:
                c.update(requested=True)
                aid=p.ga('CreateAccelerator',InstanceChargeType='POSTPAY',BandwidthBillingType='CDT',
                         Name=s['name'],ClientToken=nonce(s,'create'))['AcceleratorId']
            require(aid!=p.cfg['trial']['id'])
            c.update(id=aid,step='正在开通跨境线路')
            return
        d=p.gate(s)
        if not d or d['State']!='active':return
        if not d['CrossBorderStatus']:
            p.ga('UpdateAcceleratorCrossBorderStatus',AcceleratorId=s['id'],CrossBorderStatus=True,ClientToken=nonce(s,'cross'))
            return
        for key,kind,field in COMPONENTS:
            if key in s.get('active',[]):continue
            r=p.part(s,key)
            if r is None:
                if key not in s:
                    c.update(**{key:p.create_part(s,key)})
                return
            c.update(**{key:r[field]})
            if r['State']!='active':return
            patch={}
            if key=='set':
                ips=r['IpAddressList']
                require(len(ips)==2 and len(set(ips))==2 and now>p.cfg['trial']['until'])
                patch['ips']=ips
            c.update(active=s.get('active',[])+[key],step={'set':'正在配置转发','listener':'正在连接深圳服务器','group':'正在测试加速线路'}[key],**patch)
            return
        if not s.get('probed'):
            if p.health(s) and all(p.probe(ip) for ip in s['ips']):
                c.update(probed=True,step='正在配置新加坡解析')
            return
        if self.sync_pending(s):return
        rows=p.lines(s)
        if len(rows)!=len(s.get('records',{})):return
        for ip in s['ips']:
            if ip not in s.get('records',{}):
                c.update(adding=ip,addAt=now)
                return
        if not s.get('job'):
            c.update(job=p.arm(s),step='正在核对到期回收')
            return
        if not p.armed(s):return
        if all(v==set(s['ips']) for v in self.resolve(p.cfg)) and p.health(s):
            with c.lock:
                if c.s['phase']=='opening':c.change('on',ready=now,step='')

    def closing(self,s,now):
        c,p=self.ctrl,self.cloud
        require(s['name'].startswith('mj985-sg-') and s['name']!=p.cfg['trial']['name'])
        if 'id' not in s:
            own=[a for a in p.names() if a['Name']==s['name']]
            if own:
                require(len(own)==1)
                c.update(id=own[0]['AcceleratorId'])
            elif not s.get('requested') or now>=s['created']+120:c.off(now,s['why'])
            return
        require(s['id']!=p.cfg['trial']['id'])
        if self.sync_pending(s):return
        if s.get('records'):
            rows=p.lines(s)
            if rows:
                p.drop(rows[0])
                return
            if not s.get('drain'):
                if not all(v=={p.cfg['public']} for v in self.resolve(p.cfg)):return
                c.update(drain=now+TTL+30,step='已恢复直连，等待缓存过期')
                return
            if now<s['drain']:return
            if not all(v=={p.cfg['public']} for v in self.resolve(p.cfg)):return
        d=p.gate(s)
        if not d:
            c.off(now,s['why'])
            return
        if d['State']!='active':return
        for key,kind,field in reversed(COMPONENTS):
            r=p.part(s,key)
            if not r:continue
            if key not in s:
                c.update(**{key:r[field]})
            elif r['State']=='active':p.remove(s,key)
            return
        if p.gate(s):p.remove(s,'id')

    def tick(self,now):
        c,p=self.ctrl,self.cloud
        with c.lock:
            s=c.s
            why=c.reason(now)
            if why in ('idle','unused'):
                if not c.last_edge or now-c.last_edge>75:raise Drift('room state unknown')
                # Never close from a pre-deadline sample if a game just started.
                if c.last_edge<c.deadline():return
            if why:
                c.change('closing',why=why,step='正在恢复直连')
                s=c.s
        if s['phase']=='trial':
            if now>=s['until']:
                if p.gate(s) is None and not p.dns():c.retire_trial()
                else:raise Drift('trial pending')
            elif now>=self.checked and now<s['dnsEnd']:
                rows=p.dns()
                require({d['RecordId'] for d in rows}==set(p.cfg['trialRecords']))
                require(p.gate(s) and p.health(s))
                self.checked=now+180
        elif s['phase']=='off':
            if now>=self.checked:
                require(not p.names() and not p.dns())
                self.checked=now+300
        elif s['phase']=='opening':self.opening(s,now)
        elif s['phase']=='closing':self.closing(s,now)
        elif s['phase']=='on' and now>=self.checked:
            require(len(p.lines(s))==2 and p.gate(s) and p.health(s))
            self.checked=now+180
        if s['phase'] in ('trial','on') and now>=self.last_usage and c.s['phase']==s['phase']:
            self.last_usage=now+180
            try:c.update(**p.traffic(s,now))
            except Exception:print('usage temporarily unavailable',flush=True)

    def run(self):
        c=self.ctrl
        while True:
            now=int(time.time())
            try:
                self.tick(now)
                self.failures=0
                c.alert=''
            except Exception as exc:
                self.failures+=1
                print(c.s['phase'],type(exc).__name__,exc.args[:2] if isinstance(exc,CloudError) else '',flush=True)
                c.alert='线路核验异常，正在重查'
                with c.lock:
                    if c.s['phase']=='opening' and (isinstance(exc,Drift) or self.failures>=4):
                        c.change('closing',why='error',step='开通失败，正在回收')
            delay={'trial':60,'off':45,'opening':5,'on':12,'closing':8}[c.s['phase']]
            c.wake.wait(delay)
            c.wake.clear()

class Handle(socketserver.StreamRequestHandler):
    def handle(self):
        if not peer(self.connection,'score985'):return
        pid=struct.unpack('3i',self.connection.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[0]
        if not any(v.endswith('/mj985edge.service') for v in Path('/proc',str(pid),'cgroup').read_text().splitlines()):return
        self.connection.settimeout(2)
        c=self.server.ctrl
        msg=json.loads(self.rfile.readline(2048))
        action=msg['action']
        now=int(time.time())
        try:
            if action=='alive':
                c.sample(*msg['room'],now)
                reply=[200,{}]
            elif action=='pulse':
                via=ipaddress.ip_address(msg['via'])
                # Only nginx's actual VPC peer can trigger this path. During trial
                # also require an exact match with the four verified managed ENIs.
                if via in self.server.network and (c.s['phase']!='trial' or str(via) in self.server.trial_peers):
                    c.pulse(msg['person'],now)
                reply=[200,{}]
            else:
                if action!='status':c.command(action,msg.get('revision'),now)
                reply=[200,c.report(now)]
        except Conflict:reply=[409,{'error':'状态已变化，请刷新确认'}]
        try:self.wfile.write(json.dumps(reply).encode())
        except (BrokenPipeError,ConnectionResetError):pass

if __name__=='__main__':
    creds=Path(os.environ['CREDENTIALS_DIRECTORY'])
    data=lambda key:json.loads((creds/key).read_text())
    cfg=data('config')
    root=Path('/var/lib/mj985ga')
    lock=(root/'writer.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    ctrl=Control(root/'state.json',cfg)
    provider=Provider(Cloud(data('cloud')),cfg)
    path='/run/mj985ga/control'
    Path(path).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(path,Handle) as server:
        server.ctrl=ctrl
        server.network=ipaddress.ip_network(cfg['network'])
        server.trial_peers=set(data('peers'))
        threading.Thread(target=Lifecycle(ctrl,provider).run,daemon=True).start()
        bind(server)
