"""Nginx-only endpoint. Read-only score DB, no RAM credentials or cloud requests."""
import hashlib, hmac, json, os, pwd, socket, socketserver, sqlite3, struct, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from controller import Forbidden

def identity(db,ticket,now):
    if not isinstance(ticket,str) or not 1<=len(ticket)<=128:raise Forbidden()
    row=db.execute("""SELECT s.person, EXISTS(SELECT 1 FROM mahjong_members m WHERE m.person=s.person)
       FROM wechat_sessions s JOIN wechat_accounts w ON w.person=s.person
       WHERE s.digest=? AND s.expires>?""",(hashlib.sha256(ticket.encode()).hexdigest(),now)).fetchone()
    if not row:raise Forbidden()
    return hashlib.sha256(row[0].encode()).hexdigest(),bool(row[1])

def peer(conn,user):
    uid=struct.unpack('3i',conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
    return uid==pwd.getpwnam(user).pw_uid

class Gateway(socketserver.UnixStreamServer):
    heartbeat=0
    def service_actions(self):
        if time.monotonic()-self.heartbeat<25:return
        try:
            self.db.execute('SELECT digest FROM wechat_sessions LIMIT 0')
            result=transmit({'action':'alive'})
            if not self.heartbeat:
                status,data=transmit({'action':'status'})
                if result[0]!=200 or status!=200:raise Forbidden()
                print('control channel ready',data['phase'],flush=True)
            self.heartbeat=time.monotonic()
        except Exception:
            if not self.heartbeat:print('control channel unavailable',flush=True)
            self.heartbeat=time.monotonic()-20

def bind(server):
    os.chmod(server.server_address,0o666)
    server.serve_forever()

def transmit(msg):
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(2)
        s.connect('/run/mj985ga/control')
        s.sendall(json.dumps(msg).encode()+b'\n')
        return json.loads(s.makefile('rb').readline(4096))

def authorize(person,owner,msg):
    if not hmac.compare_digest(person,owner):
        if msg=={'action':'access'}:return False
        raise Forbidden()
    if not isinstance(msg,dict) or set(msg)-{'action','revision'} or msg.get('action') not in ('access','status','start','stop'):
        raise Forbidden()
    return True

class Edge(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def reply(self,status,obj):
        raw=b'' if status==204 else json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(raw)))
        try:
            self.end_headers()
            if raw:self.wfile.write(raw)
        except (BrokenPipeError,ConnectionResetError):
            pass  # Background nginx mirrors may close without consuming the response.

    def do_POST(self):
        try:
            if not peer(self.connection,'www-data'):raise Forbidden()
            route=self.headers.get('X-985-Route')
            person,seated=identity(self.server.db,self.headers.get('X-Demo-Session'),int(time.time()*1000))
            if route=='pulse':
                if seated:
                    prev=self.server.seen.get(person,0)
                    if time.monotonic()-prev>=12:
                        transmit({'action':'pulse','person':person,'via':self.headers['X-985-Via']})
                        self.server.seen[person]=time.monotonic()
                return self.reply(204,{})
            if route!='control':raise Forbidden()
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=512:raise Forbidden()
            msg=json.loads(self.rfile.read(n))
            allowed=authorize(person,self.server.owner,msg)
            if msg['action']=='access':return self.reply(200,{'allowed':allowed})
            status,reply=transmit(msg)
            return self.reply(status,reply)
        except Forbidden:self.reply(403,{'error':'没有操作权限'})
        except Exception:self.reply(503,{'error':'加速管理暂不可用，请稍后刷新'})

if __name__=='__main__':
    path='/run/mj985edge/gateway'
    Path(path).unlink(missing_ok=True)
    with Gateway(path,Edge) as server:
        server.owner=(Path(os.environ['CREDENTIALS_DIRECTORY'])/'owner').read_text().strip()
        if len(server.owner)!=64:raise ValueError('owner binding')
        server.db=sqlite3.connect('file:/run/room-ro/rooms.sqlite?mode=ro',uri=True,timeout=.1)
        server.db.execute('PRAGMA query_only=on')
        server.seen={}
        bind(server)
