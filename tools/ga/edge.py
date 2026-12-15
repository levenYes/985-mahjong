"""Nginx-only endpoint. Read-only score DB, no RAM credentials or cloud requests."""
import hashlib, hmac, json, os, pwd, socket, socketserver, sqlite3, struct, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from controller import Forbidden
from assist import Assist

def identity(db,ticket,now):
    if not isinstance(ticket,str) or not 1<=len(ticket)<=128:raise Forbidden()
    row=db.execute("""SELECT s.person, EXISTS(SELECT 1 FROM mahjong_members m WHERE m.person=s.person)
       FROM wechat_sessions s JOIN wechat_accounts w ON w.person=s.person
       WHERE s.digest=? AND s.expires>?""",(hashlib.sha256(ticket.encode()).hexdigest(),now)).fetchone()
    if not row:raise Forbidden()
    return hashlib.sha256(row[0].encode()).hexdigest(),bool(row[1])

def player_room(db,target,now):
    # Mirror the server's friend-room lifecycle, including its one-hour expiry.
    # No session or network path is needed, and no room ID leaves this process.
    db.create_function('is_selected',1,lambda person:hmac.compare_digest(
        hashlib.sha256(person.encode()).hexdigest(),target))
    row=db.execute("""SELECT json_extract(r.data,'$.game.phase'),json_extract(r.data,'$.game.round'),
             json_extract(r.data,'$.roundLimit'),r.id,json_extract(r.data,'$.previousMatch')
        FROM mahjong_members m JOIN wechat_accounts a ON a.person=m.person
        JOIN mahjong_rooms r ON r.id=m.room
        WHERE is_selected(m.person)=1 AND r.number GLOB '[1-9]' AND r.updated>?
        AND NOT coalesce(json_extract(r.data,'$.practice'),0)
        AND json_extract(r.data,'$.weekend') IS NULL AND json_extract(r.data,'$.peak') IS NULL""",(now-3600000,)).fetchone()
    if not row:return ('absent','','')
    phase,hand,limit,rid,previous=row
    # Stable opaque keys distinguish a new table from a reconnect or rematch.
    key=lambda value:hashlib.sha256(value.encode()).hexdigest() if value else ''
    if phase is None and hand is None:state='waiting'
    elif not phase or not isinstance(hand,int):raise ValueError('unknown room state')
    elif phase=='ended' and hand>=(limit or 8):state='finished'
    else:state='playing'
    return state,key(rid),key(previous)

def peer(conn,user):
    uid=struct.unpack('3i',conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
    return uid==pwd.getpwnam(user).pw_uid

class Gateway(socketserver.UnixStreamServer):
    heartbeat=0
    def service_actions(self):
        if self.heartbeat and time.monotonic()-self.heartbeat<5:return
        try:
            self.db.execute('SELECT digest FROM wechat_sessions LIMIT 0')
            room=player_room(self.db,self.target,int(time.time()*1000))
            result=transmit({'action':'alive','room':room})
            if result[0]!=200:raise Forbidden()
            if not self.heartbeat:
                status,data=transmit({'action':'status'})
                if status!=200:raise Forbidden()
                print('control channel ready',data['phase'],flush=True)
            self.heartbeat=time.monotonic()
        except Exception:
            if not self.heartbeat:print('control channel unavailable',flush=True)
            self.heartbeat=time.monotonic()-2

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
    if not isinstance(msg,dict) or set(msg)-{'action','revision'} or msg.get('action') not in ('access','status','start','stop','pause','resume'):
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
            if route=='help':
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=512:raise Forbidden()
                try:msg=json.loads(self.rfile.read(n))
                except ValueError:raise Forbidden()
                now=int(time.time())
                state=self.server.assist.handle(msg,now,transmit,
                    lambda:player_room(self.server.db,self.server.target,now*1000)[0]=='absent')
                return self.reply(200,{'state':state})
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
        server.target=(Path(os.environ['CREDENTIALS_DIRECTORY'])/'target').read_text().strip()
        if len(server.owner)!=64 or len(server.target)!=64 or server.target==server.owner:
            raise ValueError('invalid or shared account binding')
        bytes.fromhex(server.target)
        server.db=sqlite3.connect('file:/run/room-ro/rooms.sqlite?mode=ro',uri=True,timeout=.1)
        server.db.execute('PRAGMA query_only=on')
        secret=(Path(os.environ['CREDENTIALS_DIRECTORY'])/'assist').read_text().strip()
        key=hmac.new(secret.encode(),server.target.encode(),hashlib.sha256).hexdigest()
        server.assist=Assist(key,Path(os.environ['STATE_DIRECTORY'])/'last-help')
        server.seen={}
        bind(server)
