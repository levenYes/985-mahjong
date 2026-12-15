import hashlib,hmac,tempfile,unittest
from pathlib import Path
from controller import Forbidden
from assist import Assist

class TestAssist(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'last'
        self.key='ab'*32
        self.a=Assist(self.key,self.path)
        self.state=dict(phase='off',canStart=True,auto=True,revision='v')
        self.calls=[]
        self.absent=True
    def send(self,m):
        self.calls.append(m)
        if m['action']=='start':return 200,{'phase':'opening'}
        return 200,self.state
    def signed(self,action='help',nonce='aa'*16,t=10000):
        sig=hmac.new(self.key.encode(),f'sg985-v1|{action}|{t}|{nonce}'.encode(),'sha256').hexdigest()
        return dict(action=action,ts=t,nonce=nonce,mac=sig)
    def run_msg(self,msg):
        return self.a.handle(msg,10000,self.send,lambda:self.absent)
    def test_once(self):
        self.assertEqual(self.run_msg(self.signed()),'opening')
        self.assertEqual(self.calls[-1],{'action':'start','revision':'v'})
        with self.assertRaises(Forbidden):self.run_msg(self.signed())
        self.a=Assist(self.key,self.path)
        self.assertEqual(self.run_msg(self.signed(nonce='bb'*16)),'unavailable')
        self.assertEqual(sum(c['action']=='start' for c in self.calls),1)
    def test_guard(self):
        for m in [self.signed('stop'),self.signed(t=9800),dict(self.signed('check'),action='help'),{},dict(self.signed(),ts=True)]:
            with self.assertRaises(Forbidden):self.run_msg(m)
        self.assertFalse(self.calls)
        self.assertEqual(self.run_msg(self.signed('check')),'ok')
        for n,change in enumerate([{'auto':False},{'canStart':False},{'phase':'closing'},{'phase':'on'},{'phase':'opening'},{}]):
            before=self.state
            self.state={**before,**change}
            self.absent=bool(change)
            self.run_msg(self.signed(nonce=str(n)*32))
            self.state=before
        self.absent=True
        self.run_msg(self.signed('status',nonce='cd'*16))
        self.assertTrue(all(m=={'action':'status'} for m in self.calls))
