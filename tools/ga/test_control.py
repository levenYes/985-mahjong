import unittest
from controller import Control, Forbidden, Conflict
from aliyun import Cloud, CloudError

class Safety(unittest.TestCase):
    def test_refuse_unlisted_api(self):
        with self.assertRaises(ValueError):
            Cloud(['unused','unused']).call('dns','UpdateDomainRecord',RecordId='foreign')
from tempfile import TemporaryDirectory
from pathlib import Path
from edge import identity
import sqlite3, hashlib
class Gates(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'state'
        self.cfg={'trial':{'until':1200,'dnsEnd':300,'created':1,'name':'trial','id':'trial-id'}}
        self.c=Control(self.path,self.cfg,now=0)
    def test_trial_is_readonly_and_expiry_does_not_claim_other_resources(self):
        c=self.c
        self.assertEqual(c.report(100)['phase'],'trial')
        with self.assertRaises(Conflict):c.command('start',c.report(100)['revision'],100)
        with self.assertRaises(Conflict):c.command('stop',c.report(100)['revision'],100)
        self.assertIsNone(c.reason(30000))
    def test_single_use_and_crash(self):
        self.c.retire_trial()
        rev=self.c.report(1300)['revision']
        self.c.command('start',rev,1300)
        with self.assertRaises(Conflict):self.c.command('start',rev,1300)
        c=Control(self.path,self.cfg,now=1310)
        self.assertEqual(c.report(1310)['phase'],'opening')
        self.assertEqual(c.reason(1300+1201),'startup')
        with self.assertRaises(Conflict):c.command('stop',rev,1320)
    def test_wait_activity_renew_and_ceiling(self):
        c=self.c
        c.retire_trial()
        c.command('start',c.report(1400)['revision'],1400)
        c.change('on',ready=1600)
        self.assertIsNone(c.reason(3399))
        self.assertEqual(c.reason(3400),'unused')
        c.pulse('one',3300)
        c.pulse('one',3310)
        c.pulse('two',3310)
        self.assertEqual(c.report(3320)['players'],2)
        c.observe(True,3320)
        self.assertIsNone(c.reason(4209))
        c.observe(False,4210)
        self.assertIsNone(c.reason(5109))
        self.assertEqual(c.reason(5110),'idle')
        c.pulse('one',1400+28799)
        self.assertEqual(c.reason(1400+28800),'limit')
    def test_session_only(self):
        d=sqlite3.connect(':memory:')
        d.executescript('CREATE TABLE wechat_sessions(digest,expires,person); CREATE TABLE wechat_accounts(person); CREATE TABLE mahjong_members(person);')
        d.execute("INSERT INTO wechat_accounts VALUES ('p')")
        d.execute("INSERT INTO wechat_sessions VALUES (?,5000,'p')",(hashlib.sha256(b'ticket').hexdigest(),))
        for bad in ['','p','anything']:
            with self.assertRaises(Forbidden):identity(d,bad,1)
        with self.assertRaises(Forbidden):identity(d,'ticket',5000)
        digest,seated=identity(d,'ticket',2)
        self.assertEqual(digest,hashlib.sha256(b'p').hexdigest())
        self.assertFalse(seated)
        d.execute("INSERT INTO mahjong_members VALUES ('p')")
        self.assertTrue(identity(d,'ticket',2)[1])

    def test_owner_only(self):
        from edge import authorize
        self.assertFalse(authorize('p','owner',{'action':'access'}))
        self.assertTrue(authorize('owner','owner',{'action':'status'}))
        for who,msg in [('p',{'action':'start'}),('p',{'action':'resume'}),('p',{'action':'pause'}),('p',{'action':'status'}),('owner',{'action':'start','person':'owner'}),('owner',{'action':'pulse'}),('owner',{'action':'stop','instance':'forged'})]:
            with self.assertRaises(Forbidden):authorize(who,'owner',msg)

from provider import Provider, Drift, expiry, SG, COMPONENTS
from worker import Lifecycle
from types import SimpleNamespace
from unittest.mock import patch

class Fake(Provider):
    def __init__(self,cfg):
        self.cfg=cfg
        self.instance=None
        self.rows=[]
        self.parts={}
        self.log=[]
        self.up=True
        self.loss=''
    def lose(self,where):
        if self.loss==where:
            self.loss=''
            raise CloudError('lost reply')
    def names(self):return [self.instance] if self.instance else []
    def dns(self):return list(self.rows)
    def ga(self,a,**kw):
        if a!='CreateAccelerator':raise AssertionError(a)
        self.log.append('create')
        self.instance=dict(Name=kw['Name'],State='active',AcceleratorId='our-id',CrossBorderStatus=True)
        self.lose('create')
        return self.instance
    def gate(self,s):
        if self.instance:assert self.instance['AcceleratorId']==s['id']
        return self.instance
    def create_part(self,s,key):
        self.log.append(key)
        part=next(t for t in COMPONENTS if t[0]==key)
        self.parts[key]={part[2]:key+'-id','State':'active','IpAddressList':['1.1.1.1','1.0.0.1']}
        self.lose(key)
        return self.parts[key][part[2]]
    def part(self,s,key):return self.parts.get(key)
    def probe(self,ip):return self.up
    def health(self,s):return self.up
    def add(self,ip):
        rid='record-'+ip
        self.rows.append(dict(RecordId=rid,RR='sg985',Type='A',Line=SG,Value=ip,TTL=600,Status='ENABLE'))
        self.log.append('add')
        self.lose('add')
        return rid
    def drop(self,d):
        self.log.append('drop')
        self.rows.remove(d)
        self.lose('drop')
    def remove(self,s,key):
        self.log.append('del-'+key)
        if key=='id':
            assert not self.parts
            self.instance=None
        else:self.parts.pop(key)
        self.lose('del-'+key)
    def arm(self,s):
        self.log.append('deadline')
        self.template=expiry(s,self.cfg)
        return 'job'
    def armed(self,s):return True
    def traffic(self,s,now):return {}

class Flow(unittest.TestCase):
    def new(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cfg=dict(trial=dict(name='trial',id='trial-id',until=900,dnsEnd=800,created=1,
                     group='g',listener='l',set='i'),baseline='base',rr='sg985',domain='example.test',
                     public='2.2.2.2',trialIps=['8.8.8.8'],trialRecords=['old'])
        self.path=Path(tmp.name)/'state'
        self.p=Fake(self.cfg)
        self.t=10000
        self.l=self.reload()
        self.tick()
        self.c.command('start',self.c.report(self.t)['revision'],self.t)
    def reload(self):
        self.c=Control(self.path,self.cfg)
        return Lifecycle(self.c,self.p,lambda cfg:[{d['Value'] for d in self.p.rows} or {cfg['public']}]*2)
    def tick(self):
        self.t+=10
        self.c.last_edge=self.t
        try:
            with patch('worker.time.time',return_value=self.t):self.l.tick(self.t)
        except CloudError:self.l=self.reload()
    def until(self,phase,limit=155):
        for _ in range(limit):
            self.tick()
            if self.c.s['phase']==phase:return
        self.fail(self.c.s['phase'])
    def test_recover_after_unknown_outcomes_in_each_stage(self):
        for step in ['create','set','listener','group','add','drop','del-set','del-listener','del-group','del-id']:
            with self.subTest(step=step):
                self.new()
                self.p.loss=step
                self.until('on')
                self.assertEqual(len(self.p.rows),2)
                self.assertEqual(self.p.log.count('create'),1)
                self.assertEqual(self.p.log.count('add'),2)
                self.assertNotIn('trial-id',str(self.p.template))
                self.assertNotIn('base',str(self.p.template))
                self.assertIn('example.test:sg985:os_asia_sg:A:',str(self.p.template))
                self.c.command('stop',self.c.report(self.t)['revision'],self.t)
                for _ in range(50):self.tick()
                self.assertFalse(self.p.rows)
                self.assertEqual(len(self.p.parts),3)
                self.until('off')
                self.assertEqual(self.p.log[-4:],['del-group','del-listener','del-set','del-id'])
    def test_automatic_friend_room_full_cycle(self):
        self.new()
        self.c.off(self.t,'manual')
        self.c.update(auto=True)
        self.t+=130
        self.c.sample('waiting','a'*64,'',self.t)
        self.until('on')
        self.assertTrue(self.c.report(self.t)['automatic'])
        self.c.sample('playing','a'*64,'',self.t)
        self.t+=2400
        self.l=self.reload()
        self.c.sample('playing','a'*64,'',self.t)
        self.tick()
        self.assertEqual(self.c.s['phase'],'on')
        self.assertEqual(self.c.report(self.t)['players'],0)
        self.c.sample('finished','a'*64,'',self.t)
        self.t+=880
        self.tick()
        self.c.sample('playing','b'*64,'a'*64,self.t)
        self.tick()
        self.assertEqual(self.c.s['phase'],'on')
        self.c.sample('absent','','',self.t)
        self.until('off',180)
        self.assertEqual(self.c.s['why'],'idle')
        self.assertTrue(self.c.s['auto'])
        self.assertEqual(self.p.log.count('create'),1)
        self.assertEqual(self.p.log.count('del-id'),1)
        self.assertFalse(self.p.rows)

    def test_failed_probes_no_dns(self):
        self.new()
        self.p.up=False
        self.until('off')
        self.assertNotIn('add',self.p.log)
    def test_foreign_dns_freezes_close(self):
        self.new()
        self.until('on')
        self.p.rows[0]['RecordId']='foreign'
        self.c.command('stop',self.c.report(self.t)['revision'],self.t)
        with self.assertRaises(Drift):self.tick()
        self.assertNotIn('drop',self.p.log)
    def test_idle_resume_and_double_admin_tap(self):
        self.new()
        self.until('on')
        self.c.observe(True,self.t)
        self.c.observe(False,self.t)
        self.t+=830
        self.tick()
        self.c.observe(True,self.t)
        self.t+=400
        self.tick()
        self.assertEqual(self.c.s['phase'],'on')
        self.c.observe(False,self.t)
        self.until('off',180)
        self.assertEqual(self.c.s['why'],'idle')

class Dedicated(unittest.TestCase):
    def test_never_modify_www_or_default_line(self):
        from provider import guard_record
        cfg=dict(rr='sg985',domain='example.test',baseline='base',trialRecords=['old'])
        d=dict(RecordId='owned',RR='sg985',Type='A',Line=SG,Value='1.1.1.1',TTL=600,Status='ENABLE')
        guard_record(d,cfg,d['Value'])
        for change in [dict(RR='www'),dict(Line='default'),dict(RecordId='base')]:
            with self.assertRaises(Drift):guard_record({**d,**change},cfg,d['Value'])
        with self.assertRaises(Drift):
            Provider(SimpleNamespace(call=lambda *a,**kw:self.fail('cloud write')),dict(cfg,rr='www')).add(d['Value'])

    def test_only_sg_line_of_dedicated_host(self):
        calls=[]
        p=Provider(SimpleNamespace(call=lambda *a,**kw:calls.append((a,kw)) or {'RecordId':'new'}),
                   dict(rr='sg985',domain='example.test'))
        p.add('1.1.1.1')
        self.assertEqual(calls,[(('dns','AddDomainRecord'),dict(DomainName='example.test',RR='sg985',
                              Type='A',Value='1.1.1.1',Line='os_asia_sg',TTL=600))])
