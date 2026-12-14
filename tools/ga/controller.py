"""Persistent, single-owner state machine. No cloud calls under the request lock."""
import json, os, secrets, threading
from pathlib import Path

class Forbidden(Exception): pass
class Conflict(Exception): pass

def atomic(path,obj):
    tmp=path.with_suffix('.new')
    with tmp.open('w') as f:
        json.dump(obj,f)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)
    fd=os.open(path.parent,os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)

class Control:
    def __init__(self,path,cfg,now=None):
        self.path=Path(path)
        self.lock=threading.RLock()
        self.wake=threading.Event()
        self.people={}
        self.cfg=cfg
        self.s=json.loads(self.path.read_text()) if self.path.exists() else dict(
            cfg['trial'],phase='trial',revision=secrets.token_hex(16),starts=[],last=0)
        self.alert=''
        self.last_edge=0

    def update(self,**fields):
        with self.lock:
            new={**self.s,**fields}
            atomic(self.path,new)
            self.s=new

    def change(self,phase,**fields):
        self.update(phase=phase,revision=secrets.token_hex(16),**fields)

    def off(self,now,reason):
        with self.lock:
            new=dict(phase='off',revision=secrets.token_hex(16),starts=self.s['starts'],
                     ended=now,why=reason,last=0)
            atomic(self.path,new)
            self.s=new
            self.people.clear()
            self.alert=''

    def retire_trial(self):
        if self.s['phase']!='trial':raise Conflict()
        self.off(0,'trial')

    def command(self,action,rev,now):
        with self.lock:
            s=self.s
            if rev!=s['revision'] or s['phase']=='trial' or (action=='start' and self.alert):raise Conflict()
            if action=='start' and s['phase']=='off':
                starts=[n for n in s['starts'] if n>now-86400]
                if len(starts)>=4 or now-s['ended']<120:raise Conflict()
                name='mj985-sg-'+secrets.token_hex(10)
                self.change('opening',created=now,until=now+8*3600,name=name,
                            starts=starts+[now],step='预检线路',last=0,why='')
            elif action=='stop' and s['phase'] in ('opening','on'):
                self.change('closing',why='manual',step='正在恢复直连')
            else:raise Conflict()
            self.wake.set()

    def pulse(self,person,now):
        with self.lock:
            if self.s['phase'] not in ('on','trial','opening','closing'):return
            self.people={k:v for k,v in self.people.items() if v>now-90}
            self.people[person]=now
            if now-self.s.get('last',0)>=15:self.update(last=now)

    def reason(self,now):
        s=self.s
        if s['phase'] not in ('opening','on'):return None
        if now>=s['until']:return 'limit'
        if s['phase']=='opening':
            return 'startup' if now>=s['created']+1200 else None
        last=max([s['last'],*self.people.values()])
        if last:return 'idle' if now-last>=900 else None
        return 'unused' if now-s['ready']>=1800 else None

    def report(self,now):
        with self.lock:
            s=self.s
            last=max([s.get('last',0),*self.people.values()])
            active=sum(t>now-90 for t in self.people.values())
            started=s.get('created',now)
            end=s.get('until',0)
            if s['phase']=='on':end=min(end,last+900 if last else s['ready']+1800)
            if s['phase']=='trial':end=s['dnsEnd']
            if s['phase']=='closing':end=s.get('drain',0)
            hours=now//3600-started//3600+1 if s['phase']!='off' else 0
            mb=s.get('mb')
            return dict(phase=s['phase'],revision=s['revision'],players=active,
                elapsed=max(0,now-started),remaining=max(0,end-now),why=s.get('why',''),
                step=s.get('step',''),alert=self.alert,used=bool(last),
                until=s.get('until',0),traffic=mb,measured=s.get('measured',0),
                estimated=round(hours*.137+(mb or 0)*7.486/1000,2),
                canStart=s['phase']=='off' and not self.alert and now-s['ended']>=120
                         and sum(t>now-86400 for t in s['starts'])<4,
                canStop=s['phase'] in ('on','opening'))
