"""Single-threaded gateway. Signed requests can only start the bound player's line."""
import hashlib,hmac,re
from controller import Forbidden

class Assist:
    def __init__(self,key,path):
        if not re.fullmatch('[0-9a-f]{64}',key):raise ValueError('invalid assist key')
        self.key=key.encode()
        self.path=path
        self.seen={}

    def handle(self,msg,now,send,absent):
        if not isinstance(msg,dict) or set(msg)!={'action','ts','nonce','mac'}:raise Forbidden()
        action,ts,nonce,mac=(msg[k] for k in ('action','ts','nonce','mac'))
        if action not in ('help','status','check') or type(ts) is not int or abs(now-ts)>30:raise Forbidden()
        if not isinstance(nonce,str) or not re.fullmatch('[0-9a-f]{32}',nonce):raise Forbidden()
        if not isinstance(mac,str) or not re.fullmatch('[0-9a-f]{64}',mac):raise Forbidden()
        body=f'sg985-v1|{action}|{ts}|{nonce}'.encode()
        if not hmac.compare_digest(hmac.new(self.key,body,hashlib.sha256).hexdigest(),mac):raise Forbidden()
        self.seen={k:t for k,t in self.seen.items() if t>=now}
        if nonce in self.seen:raise Forbidden()
        self.seen[nonce]=ts+30
        code,s=send({'action':'status'})
        if code!=200:return 'unavailable'
        if action=='check':return 'ok'
        if s['phase'] in ('opening','on'):return s['phase']
        if action!='help' or not s['auto'] or s['phase']!='off' or not s['canStart'] or not absent():
            return 'unavailable'
        # Reserve before sending. A lost response, process restart or app restart
        # must not create another billable attempt for the same outage.
        if self.path.exists() and now-int(self.path.read_text())<3600:return 'unavailable'
        temp=self.path.with_suffix('.tmp')
        temp.write_text(str(now))
        temp.replace(self.path)
        # A concurrent pause or room-triggered start invalidates the revision.
        code,result=send({'action':'start','revision':s['revision']})
        return 'opening' if code==200 and result['phase']=='opening' else 'unavailable'
