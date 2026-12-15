"""Persistent, single-owner state machine. No cloud calls under the request lock."""
import json, os, re, secrets, threading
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
                     ended=now,why=reason,auto=self.s.get('auto',False),handled=self.s.get('handled',''))
            atomic(self.path,new)
            self.s=new
            self.people.clear()
            self.alert=''

    def retire_trial(self):
        if self.s['phase']!='trial':raise Conflict()
        self.off(0,'trial')

    def can_start(self,now):
        s=self.s
        return (s['phase']=='off' and not self.alert and now-s['ended']>=120 and
                sum(t>now-86400 for t in s['starts'])<4)

    def start(self,now,room=''):
        if not self.can_start(now):raise Conflict()
        starts=[n for n in self.s['starts'] if n>now-86400]
        # Record the consumed table in the same durable write as the billable intent.
        self.change('opening',created=now,until=now+8*3600,name='mj985-sg-'+secrets.token_hex(10),
                    starts=starts+[now],step='预检线路',playing=False,idleSince=0,why='',
                    automatic=bool(room),handled=room or self.s.get('handled',''))
        self.wake.set()

    def command(self,action,rev,now):
        with self.lock:
            s=self.s
            if rev!=s['revision'] or s['phase']=='trial':raise Conflict()
            if action=='start':return self.start(now)
            if action in ('pause','resume'):
                setting=action=='resume'
                if setting==s.get('auto',False):raise Conflict()
                self.change(s['phase'],auto=setting)
            elif action=='stop' and s['phase'] in ('opening','on'):
                self.change('closing',why='manual',step='正在恢复直连')
            else:raise Conflict()
            self.wake.set()

    def sample(self,state,key,previous,now):
        if state not in ('waiting','playing','finished','absent'):raise ValueError('unknown phase')
        if state=='absent':
            if key or previous:raise ValueError('unexpected table')
        elif not re.fullmatch('[0-9a-f]{64}',key) or (previous and not re.fullmatch('[0-9a-f]{64}',previous)):
            raise ValueError('invalid table')
        with self.lock:
            s=self.s
            eligible=state in ('waiting','playing')
            handled=s.get('handled','')
            if eligible and key!=handled and s['phase']!='trial':
                if s['phase'] in ('opening','on') or (previous and previous==handled):
                    self.update(handled=key)
                elif s.get('auto') and self.can_start(now):
                    self.start(now,key)
            self.observe(state=='playing',now)

    def pulse(self,person,now):
        with self.lock:
            if self.s['phase'] not in ('on','trial','opening','closing'):return
            self.people={k:v for k,v in self.people.items() if v>now-90}
            self.people[person]=now

    def observe(self,playing,now):
        # Only the trusted, read-only gateway can report the selected player's
        # table. Keep just the current transition, never an account or game log.
        with self.lock:
            if type(playing) is not bool:raise ValueError('room state required')
            if self.s['phase'] in ('opening','on') and self.s.get('playing')!=playing:
                self.update(playing=playing,idleSince=0 if playing else now)
            self.last_edge=now

    def deadline(self):
        s=self.s
        if s.get('playing'):return s['until']
        return s['idleSince']+900 if s.get('idleSince') else s['ready']+1800

    def reason(self,now):
        s=self.s
        if s['phase'] not in ('opening','on'):return None
        if now>=s['until']:return 'limit'
        if s['phase']=='opening':
            return 'startup' if now>=s['created']+1200 else None
        if now>=self.deadline():return 'idle' if s.get('idleSince') else 'unused'
        return None

    def report(self,now):
        with self.lock:
            s=self.s
            known=s['phase']=='on' and self.last_edge and now-self.last_edge<=75
            active=sum(t>now-90 for t in self.people.values())
            started=s.get('created',now)
            end=s.get('until',0)
            if s['phase']=='on':end=min(end,self.deadline())
            if s['phase']=='trial':end=s['dnsEnd']
            if s['phase']=='closing':end=s.get('drain',0)
            hours=now//3600-started//3600+1 if s['phase']!='off' else 0
            mb=s.get('mb')
            return dict(phase=s['phase'],revision=s['revision'],players=active,
                elapsed=max(0,now-started),remaining=max(0,end-now),why=s.get('why',''),
                step=s.get('step',''),alert=self.alert,playerPlaying=s.get('playing') if known else None,
                afterMatch=bool(s.get('idleSince')),
                until=s.get('until',0),traffic=mb,measured=s.get('measured',0),
                estimated=round(hours*.137+(mb or 0)*7.486/1000,2),
                auto=s.get('auto',False),automatic=s.get('automatic',False),canStart=self.can_start(now),
                canStop=s['phase'] in ('on','opening'))
