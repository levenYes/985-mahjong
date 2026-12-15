import hashlib,json,sqlite3,tempfile,unittest
from pathlib import Path

from controller import Control,Forbidden
from edge import player_room,authorize
from worker import Lifecycle,Drift

class Rooms(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE mahjong_members(person TEXT PRIMARY KEY,room TEXT);
            CREATE TABLE wechat_accounts(person TEXT);
            CREATE TABLE mahjong_rooms(id TEXT PRIMARY KEY,number TEXT,updated INTEGER,data TEXT);
            INSERT INTO wechat_accounts VALUES('fixed'),('namesake');
            INSERT INTO mahjong_members VALUES('fixed','a'),('namesake','b');
        """)
        self.now=10000000
        self.target=hashlib.sha256(b'fixed').hexdigest()
        self.seat('b','turn')
    def seat(self,rid,phase,number='1',round=1,age=0,**attrs):
        data=dict(game=dict(phase=phase,round=round) if phase else None,roundLimit=4,**attrs)
        self.db.execute('INSERT OR REPLACE INTO mahjong_rooms VALUES(?,?,?,?)',
                        (rid,number,self.now-age,json.dumps(data)))
    def playing(self):
        return player_room(self.db,self.target,self.now)[0]=='playing'
    def test_selected_only_between_hands_and_rematch(self):
        self.assertFalse(self.playing())
        self.seat('a',None)
        self.assertEqual(player_room(self.db,self.target,self.now)[0],'waiting')
        self.assertFalse(self.playing())
        for phase in ['exchange','dingque','turn','response','ended']:
            self.seat('a',phase,round=3)
            self.assertTrue(self.playing(),phase)
        self.seat('a','ended',round=4)
        self.assertFalse(self.playing())
        self.seat('new','exchange',previousMatch='a')
        self.db.execute("UPDATE mahjong_members SET room='new' WHERE person='fixed'")
        self.assertTrue(self.playing())
        self.db.execute("DELETE FROM mahjong_members WHERE person='fixed'")
        self.assertFalse(self.playing())
    def test_no_practice_contest_or_expired_room(self):
        for options in [dict(practice=True),dict(peak={}),dict(weekend={}),dict(number=None),dict(number='12'),dict(age=3600000)]:
            self.seat('a','turn',**options)
            self.assertFalse(self.playing(),options)
        self.seat('a','turn',age=3599999)
        self.assertTrue(self.playing())
        self.db.execute("DELETE FROM mahjong_rooms WHERE id='a'")
        self.assertFalse(self.playing())
        with self.assertRaises(Forbidden):authorize('me','me',dict(action='alive',playing=True))

class Policy(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'state'
        self.cfg={'trial':{}}
        c=self.c=Control(self.path,self.cfg)
        c.retire_trial()
        c.observe(True,1200)
        self.assertEqual(c.s['phase'],'off')
        c.command('start',c.s['revision'],1400)
        c.change('on',ready=1600)
    def test_never_used_does_not_extend_for_other_tables(self):
        c=self.c
        c.observe(False,3399)
        c.pulse('elsewhere',3399)
        self.assertEqual(c.report(3399)['players'],1)
        self.assertEqual(c.report(3399)['remaining'],1)
        self.assertEqual(c.reason(3400),'unused')
        life=Lifecycle(c,None)
        life.checked=life.last_usage=5000
        life.tick(3400)
        self.assertEqual(c.s['phase'],'on') # wait for an observation at or after deadline
        c.observe(True,3401)
        life.tick(3402)
        self.assertEqual(c.s['phase'],'on')
        self.assertIsNone(c.reason(10000))
    def test_direct_only_grace_and_restart(self):
        c=self.c
        c.observe(True,1650)
        c.observe(True,4000)
        self.assertIsNone(c.reason(4000))
        self.assertEqual(c.report(4000)['players'],0)
        self.assertTrue(c.report(4000)['playerPlaying'])
        c.observe(False,4010)
        c.observe(False,4100)
        c=Control(self.path,self.cfg)
        c.observe(False,4250)
        self.assertEqual(c.report(4250)['remaining'],660)
        self.assertIsNone(c.reason(4909))
        c.pulse('other',4909)
        self.assertEqual(c.reason(4910),'idle')
        c.observe(True,4910)
        self.assertIsNone(c.reason(6000))
        self.assertEqual(c.reason(1400+28800),'limit')
        c.command('stop',c.s['revision'],6010)
        c.observe(True,6020)
        self.assertEqual(c.s['phase'],'closing')
    def test_unknown_is_not_idle_but_limit_still_works(self):
        c=self.c
        c.observe(False,1600)
        with self.assertRaises(Drift):Lifecycle(c,None).tick(3500)
        self.assertIsNone(c.report(3500)['playerPlaying'])
        self.assertEqual(c.reason(30200),'limit')
        with self.assertRaises(ValueError):c.observe('false',3501)
        self.assertEqual(c.last_edge,1600)

class Automatic(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'state'
        self.cfg={'trial':{}}
        self.c=Control(self.path,self.cfg)
        self.c.retire_trial()
        self.c.update(auto=True)
        self.key='a'*64
    def test_existing_game_and_new_seat(self):
        c=self.c
        c.sample('absent','', '',10000)
        c.sample('finished',self.key,'',10001)
        self.assertEqual(c.s['phase'],'off')
        c.sample('playing',self.key,'',10002)
        self.assertEqual(c.s['phase'],'opening')
        self.assertTrue(c.s['playing'])
        c=Control(self.path,self.cfg)
        c.sample('playing',self.key,'',10003)
        c.command('stop',c.s['revision'],10004)
        c.off(10700,'manual')
        c.sample('absent','','',11000)
        c.sample('playing',self.key,'',11001)
        c.sample('playing','b'*64,self.key,11002)
        self.assertEqual(c.s['phase'],'off')
        c.sample('waiting','c'*64,'',11003)
        self.assertEqual(c.s['phase'],'opening')
        self.assertEqual(c.s['starts'],[10002,11003])
        self.assertFalse(c.s['playing'])
        self.assertNotIn(self.key,str(c.report(11004)))
    def test_cooldown_and_cap_and_pause(self):
        c=self.c
        c.command('pause',c.s['revision'],10000)
        c.sample('waiting',self.key,'',10001)
        self.assertEqual(c.s['phase'],'off')
        c.command('resume',c.s['revision'],10002)
        c.update(ended=10000)
        c.sample('waiting',self.key,'',10119)
        self.assertEqual(c.s['phase'],'off')
        c.update(starts=[100,200,300,400])
        c.sample('waiting',self.key,'',10121)
        self.assertEqual(c.s['phase'],'off')
        c.sample('waiting',self.key,'',86501)
        self.assertEqual(c.s['phase'],'opening')
        c.command('pause',c.s['revision'],86502)
        self.assertEqual(c.s['phase'],'opening')
        c.off(86600,'error')
        self.assertFalse(c.report(86601)['auto'])
    def test_wait_without_game_no_reopening_after_timeout(self):
        c=self.c
        c.sample('waiting',self.key,'',10000)
        c.change('on',ready=10200)
        c.sample('waiting',self.key,'',12000)
        self.assertEqual(c.reason(12000),'unused')
        c.off(12700,'unused')
        c.sample('waiting',self.key,'',13000)
        self.assertEqual(c.s['phase'],'off')
        with self.assertRaises(ValueError):c.sample('playing','invalid','',13005)
