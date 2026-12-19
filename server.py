"""筑点 • local project server. No outgoing HTTP requests or cloud dependencies."""
import os, sys, time, json, threading, sqlite3, socket, secrets, traceback, io, base64
from contextlib import closing
from pathlib import Path
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit, parse_qs, quote
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from PIL import Image, ImageOps
from reportlab.graphics.barcode.qrencoder import QRCode
from vision import compare
from report import workbook

ROOT = Path(__file__).resolve().parent
VERSION = (ROOT/'VERSION').read_text(encoding='utf-8').strip()
PUB = ROOT/'public'
DATA = Path(os.environ.get('ZHUDIAN_DATA', ROOT/'data'))
DB = DATA/'project.sqlite3'
PORT = int(os.environ.get('ZHUDIAN_PORT','8628'))
POINTS = {p['id']:p for p in json.loads((PUB/'points.json').read_text('utf-8-sig'))}
assert len(POINTS)==20
CST = timezone(timedelta(hours=8))
LOCK = threading.RLock()
TASKS = threading.BoundedSemaphore(3)
LAN = {}
Image.MAX_IMAGE_PIXELS = 32_000_000

def now():
    return datetime.now(CST)
def stamp(when=None):
    return (when or now()).strftime('%Y-%m-%d %H:%M:%S')
def fresh():
    return secrets.token_hex(8)
class RequestError(Exception):
    def __init__(self, code, msg):
        self.code, self.msg = code, msg
def require(condition, message='请刷新当前项目再试', code=400):
    if not condition:
        raise RequestError(code,message)

def jpeg(im):
    buffer = io.BytesIO()
    im.convert('RGB').save(buffer,format='JPEG',quality=91)
    return buffer.getvalue()
def normalize(raw,side=1800):
    try:
        with Image.open(io.BytesIO(raw),formats=['JPEG','PNG','WEBP','BMP']) as im:
            require(0<im.width*im.height<=32_000_000,'照片过大，请选择 3200 万像素以内的照片')
            im.draft('RGB',(side,side))
            im=ImageOps.exif_transpose(im)
            im.thumbnail((side,side),Image.Resampling.LANCZOS)
            return jpeg(im)
    except RequestError: raise
    except Exception:
        raise RequestError(422,'无法读取图片，请使用 JPG、PNG 或 WebP 照片')
def image(data):
    with Image.open(io.BytesIO(data)) as im:
        return im.convert('RGB')
def analyze(ref,photo):
    return compare(image(ref),image(photo))
def asset(pid,kind='reference'):
    path=ROOT/'samples'/f'{pid}-{kind}.jpg'
    if not path.is_file():
        import art
        return jpeg(art.render(POINTS[pid],kind))
    return path.read_bytes()
def connect():
    db=sqlite3.connect(DB,timeout=12)
    db.row_factory=sqlite3.Row
    db.execute('PRAGMA secure_delete=ON')
    return db
def encode(d):
    return json.dumps(d,ensure_ascii=False,separators=(',',':'))
def fields(src,limits,required=()):
    require(isinstance(src,dict),'数据格式错误')
    out={}
    for k,limit in limits.items():
        v=src.get(k,'')
        require(isinstance(v,str),'请填写正确的文字')
        v=''.join(c for c in v if c.isprintable() or (c=='\n' and k in ('tip','hint'))).strip()
        require(len(v)<=limit and (k not in required or v),'请检查必填项和字数限制')
        out[k]=v
    return out
def coordinates(src):
    require(isinstance(src,dict),'请在场地图上标注位置')
    x,y=src.get('x'),src.get('y')
    require(type(x) in (int,float) and type(y) in (int,float) and 0<=x<=1200 and 0<=y<=620,'点位超出场地图')
    return {'x':round(x,2),'y':round(y,2)}
def upload_data(value,plan=False):
    if value is None:return None
    require(isinstance(value,str) and value.startswith('data:image/') and ';base64,' in value,'图片格式错误')
    try: raw=base64.b64decode(value.split(';base64,',1)[1],validate=True)
    except Exception:raise RequestError(422,'照片解析失败')
    return normalize(raw,3000 if plan else 1800)

def default_plan():
    return dict(name='江岸生活节',location='武汉 · 汉口江滩一期',manager='',tip='',
                layout='stock',width=1200,height=620)
def original(pid):
    return {**POINTS[pid],'hint':'','builtin':True,'matchStock':True,'wrongStock':True}
def init():
    DATA.mkdir(parents=True,exist_ok=True)
    with closing(connect()) as db,db:
        db.execute('BEGIN IMMEDIATE')
        db.execute("""CREATE TABLE IF NOT EXISTS points (
            project text, id text, revision text, ref blob, photo blob, info text,
            primary key(project,id))""")
        db.execute("""CREATE TABLE IF NOT EXISTS projects (
            key TEXT PRIMARY KEY, settings TEXT NOT NULL, plan BLOB,
            rev TEXT NOT NULL, nextid INTEGER NOT NULL)""")
        existing=[row[1] for row in db.execute("PRAGMA table_info(points)")]
        for col,kind in [('config','TEXT'),('matchSample','BLOB'),('wrongSample','BLOB')]:
            if col not in existing:db.execute(f'ALTER TABLE points ADD COLUMN {col} {kind}')
        for key in ('demo','live'):
            if db.execute('SELECT 1 FROM projects WHERE key=?',(key,)).fetchone(): continue
            db.execute("INSERT INTO projects VALUES(?,?,NULL,?,21)",(key,encode(default_plan()),fresh()))
            if not db.execute('SELECT 1 FROM points WHERE project=?',(key,)).fetchone():
                if key=='live':
                    db.executemany("INSERT INTO points(project,id,revision,info) VALUES('live',?,?,'{}')",[(pid,fresh()) for pid in POINTS])
                else:seed(db)
            for pid in POINTS:
                db.execute('UPDATE points SET config=? WHERE project=? AND id=? AND config IS NULL',(encode(original(pid)),key,pid))
def seed(db):
    batch=[]
    for pid in POINTS:
        photo=None
        info={}
        if pid not in ('01','07','15','17','18'):
            variant='wrong' if pid in ('04','11','19') else 'match'
            photo=asset(pid,variant)
            info=analyze(asset(pid),photo)
            info.update(source='模拟样例',example=variant,person=['张师傅','王师傅','李师傅','陈师傅'][(int(pid)-1)//5],
                time=stamp(now()-timedelta(minutes=95-4*int(pid))),attempts=1)
        batch.append((pid,fresh(),photo,encode(info),encode(original(pid))))
    db.execute("DELETE FROM points WHERE project='demo'")
    db.executemany("INSERT INTO points(project,id,revision,photo,info,config) VALUES('demo',?,?,?,?,?)",batch)
    db.execute("UPDATE projects SET settings=?,plan=NULL,rev=?,nextid=21 WHERE key='demo'",(encode(default_plan()),fresh()))
def record(project,pid):
    with closing(connect()) as db:
        row=db.execute("SELECT * FROM points WHERE project=? AND id=?",(project,pid)).fetchone()
    require(row is not None,'点位已移除，请刷新清单',404)
    return row
def get_meta(db,project):
    r=db.execute('SELECT settings,rev,nextid FROM projects WHERE key=?',(project,)).fetchone()
    require(r,'项目不存在或已移除',400)
    return dict(**json.loads(r['settings']),revision=r['rev'],nextId=str(r['nextid']).zfill(2))
def projects():
    with closing(connect()) as db:
        return [dict(id=r['key'],total=r['total'],**get_meta(db,r['key'])) for r in db.execute(
            'SELECT key,(SELECT count(*) FROM points WHERE project=key) AS total FROM projects ORDER BY rowid DESC')]
def collect(project):
    with closing(connect()) as db:
        db.execute('BEGIN')
        meta=get_meta(db,project)
        items=[]
        for r in db.execute("""SELECT id,revision,config,ref IS NOT NULL AS custom,info,
             matchSample IS NOT NULL AS good,wrongSample IS NOT NULL AS bad
             FROM points WHERE project=? ORDER BY CAST(id AS INTEGER)""",(project,)):
            c=json.loads(r['config'])
            items.append({**c,'id':r['id'],'revision':r['revision'],'custom':bool(r['custom']),
                'hasRef':bool(r['custom'] or c.get('builtin')),
                'hasMatch':project=='demo' and bool(r['good'] or c.get('matchStock')),
                'hasWrong':project=='demo' and bool(r['bad'] or c.get('wrongStock')),
                'status':'missing','reason':'尚未提交现场照片','attempts':0,**json.loads(r['info'])})
        return meta,items
def snapshot(project):
    return collect(project)[1]
def sample_data(r,variant):
    c=json.loads(r['config'])
    if variant=='ref':return r['ref'] or (asset(r['id']) if c.get('builtin') else None)
    require(variant in ('match','wrong') and r['project']=='demo','无权使用样例',403)
    return r[variant+'Sample'] or (asset(r['id'],variant) if c.get(variant+'Stock') else None)
def judge(ref,photo):
    return analyze(ref,photo) if ref else dict(status='review',score=None,reason='负责人尚未提供效果图，请结合验收提示人工复核')
def recheck(ref,photo,info):
    if not photo:return {}
    return {**judge(ref,photo),**{k:info[k] for k in ('time','attempts','source','person','example') if k in info}}

def configure(project,action,args,raw,shared_project=None):
    try: payload=json.loads(raw)
    except Exception: raise RequestError(400,'提交内容不完整')
    require(isinstance(payload,dict))
    result={'ok':True,'project':project}
    stale='其他成员刚更新了内容，请刷新后再试'
    with closing(connect()) as db,db:
        db.execute('BEGIN IMMEDIATE')
        meta=get_meta(db,project)
        if action in ('new-project','project'):
            params=fields(payload,dict(name=48,location=64,manager=24,tip=300),('name',))
            creating=action=='new-project'
            if creating:
                project='p'+fresh()
                meta={'layout':'blank','width':1200,'height':620}
                db.execute("INSERT INTO projects VALUES(?,'{}',NULL,?,1)",(project,fresh()))
            else:require(meta['revision']==args.get('rev'),stale,409)
            params.update({k:meta[k] for k in ('layout','width','height')})
            params['mapKey']=meta.get('mapKey','')
            if 'plan' in payload:
                data=upload_data(payload['plan'],True)
                w,h=image(data).size if data else (1200,620)
                require(min(w,h)>=32 and max(w,h)/min(w,h)<=15,'请上传宽高比在 1:15 到 15:1 之间的清晰场地图')
                params.update(layout='image' if data else 'blank',width=w,height=h,mapKey=fresh())
                db.execute('UPDATE projects SET plan=? WHERE key=?',(data,project))
            db.execute('UPDATE projects SET settings=?,rev=? WHERE key=?',(encode(params),fresh(),project))
            return dict(ok=True,project=project)
        if action=='delete-project':
            require(project.startswith('p') and project!=(shared_project() if shared_project else LAN.get('project')),'预置项目或正在共享的项目不可删除')
            require(args.get('rev')==meta['revision'] and payload.get('name')==meta['name'],stale,409)
            db.execute("DELETE FROM points WHERE project=?",(project,))
            db.execute("DELETE FROM projects WHERE key=?",(project,))
            return dict(ok=True,project='demo')
        pid=args.get('id')
        if action in ('add','batch'):
            coords=payload.get('coords') if action=='batch' else [payload]
            require(isinstance(coords,list) and 0<len(coords)<=300,'未选中点位或数量超限')
            require(args.get('rev')==meta['revision'],stale,409)
            n=db.execute('SELECT COUNT(*) FROM points WHERE project=?',(project,)).fetchone()[0]
            require(n+len(coords)<=300,'一个项目最多 300 个点位')
            start=int(meta['nextId'])
            pids=[]
            for offset,item in enumerate(coords):
                pid=str(start+offset).zfill(2)
                pids.append(pid)
                c={**coordinates(item),'id':pid,'name':'点位 '+pid,'area':'默认区域','landmark':'','hint':'','kind':'','color':''}
                db.execute("INSERT INTO points(project,id,revision,info,config) VALUES(?,?,?,'{}',?)",
                            (project,pid,fresh(),encode(c)))
            db.execute('UPDATE projects SET nextid=?,rev=? WHERE key=?',(start+len(coords),fresh(),project))
            result.update(id=pid,ids=pids)
            if action=='batch':return result
        r=db.execute('SELECT * FROM points WHERE project=? AND id=?',(project,pid)).fetchone()
        require(r and (action=='add' or args.get('rev')==r['revision']),stale,409)
        if action=='remove':
            db.execute('DELETE FROM points WHERE project=? AND id=?',(project,pid))
            db.execute('UPDATE projects SET rev=? WHERE key=?',(fresh(),project))
            return result
        c=json.loads(r['config'])
        db.execute('UPDATE projects SET rev=? WHERE key=?',(fresh(),project))
        if action=='move':
            c.update(coordinates(payload))
            db.execute('UPDATE points SET config=?,revision=? WHERE project=? AND id=?',(encode(c),fresh(),project,pid))
            return result
        require(action in ('edit','add'))
        c.update(fields(payload,dict(name=30,area=16,landmark=28,hint=280),('name','area')))
        info=json.loads(r['info'])
        ref,match,wrong=r['ref'],r['matchSample'],r['wrongSample']
        if 'ref' in payload:
            ref=upload_data(payload['ref'])
            c['builtin']=False
            info=recheck(ref,r['photo'],info)
        if 'match' in payload or 'wrong' in payload:
            require(project=='demo','现场项目禁止设置模拟打卡样例',403)
            if 'match' in payload:
                match=upload_data(payload['match'])
                c['matchStock']=False
            if 'wrong' in payload:
                wrong=upload_data(payload['wrong'])
                c['wrongStock']=False
        db.execute("""UPDATE points SET config=?,revision=?,ref=?,matchSample=?,wrongSample=?,info=?
                     WHERE project=? AND id=?""",(encode(c),fresh(),ref,match,wrong,encode(info),project,pid))
        return result

def update(project,pid,rev,action,args,raw,role):
    row=record(project,pid)
    stale='此点位已更新，请重新确认后再提交'
    require(row['revision']==rev,stale,409)
    ref,photo,info=row['ref'],row['photo'],json.loads(row['info'])
    if action in ('submit','sample'):
        if action=='sample':
            variant=args.get('variant')
            photo=sample_data(row,variant)
            require(photo,'本点位暂无此示例',404)
        else:photo=normalize(raw)
        person=''.join(c for c in args.get('person','') if c.isprintable()).strip()[:16]
        info={**judge(sample_data(row,'ref'),photo), 'time':stamp(), 'attempts':info.get('attempts',0)+1,
              'source':'模拟样例' if action=='sample' else '现场上传','person':person or ('现场师傅' if role=='worker' else '现场负责人')}
        if action=='sample': info['example']=variant
    elif action=='reference':
        ref=normalize(raw)
        info=recheck(ref,photo,info)
    elif action=='review':
        status=args.get('status')
        require(photo and status in ('done','mismatch','review'),'请先上传照片')
        info.setdefault('automatic',info['status'])
        info.update(status=status,reviewed=stamp(),note=''.join(c for c in args.get('note','') if c.isprintable()).strip()[:70])
    elif action=='clear':
        photo=None
        info={}
    else: raise RequestError(404,'未知操作')
    with closing(connect()) as db,db:
        res=db.execute("""UPDATE points SET revision=?,ref=?,photo=?,info=?
                          WHERE project=? AND id=? AND revision=?""",
                          (fresh(),ref,photo,encode(info),project,pid,rev))
        require(res.rowcount==1,stale,409)
        db.execute('UPDATE projects SET rev=? WHERE key=?',(fresh(),project))

def addresses():
    try:
        import ipaddress
        nets=[ipaddress.ip_network(p) for p in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]
        return list(dict.fromkeys(ip for ip in socket.gethostbyname_ex(socket.gethostname())[2]
                if any(ipaddress.ip_address(ip) in net for net in nets)))
    except OSError:
        return []
def qr(url):
    code=QRCode(None,1)
    code.addData(url)
    code.make()
    size=code.getModuleCount()
    cells=''.join(f'M{x+4},{y+4}h1v1h-1z' for y in range(size) for x in range(size) if code.isDark(y,x))
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size+8} {size+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="#192532" d="{cells}"/></svg>'
    return 'data:image/svg+xml;base64,'+base64.b64encode(svg.encode()).decode()
def close_lan():
    server=LAN.get('server')
    LAN.clear()
    if server:
        server.shutdown()
        server.server_close()
def open_lan(project,ip):
    require(ip in addresses(),'请选择当前局域网的地址')
    close_lan()
    try:
        server=Server((ip,PORT+1),Handler)
    except OSError:
        raise RequestError(409,'局域网端口不可用，请检查网络和端口')
    LAN.update(server=server,ip=ip,project=project,expires=time.time()+8*3600,
        keys={k:secrets.token_urlsafe(24) for k in ('worker','reader','manager')})
    threading.Thread(target=server.serve_forever,daemon=True).start()
def lan_info():
    info={'addresses':addresses(),'enabled':bool(LAN)}
    if LAN:
        info.update(ip=LAN['ip'],project=LAN['project'],until=stamp(datetime.fromtimestamp(LAN['expires'],CST)))
        for role,key in LAN['keys'].items():
            url=f"http://{LAN['ip']}:{PORT+1}/#{key}"
            info[role]={'url':url,'qr':qr(url)}
    return info

class Server(ThreadingHTTPServer):
    daemon_threads=True
    request_queue_size=32
    def get_request(self):
        sock,addr=super().get_request()
        sock.settimeout(25)
        return sock,addr
    def service_actions(self):
        if self.server_address[0]=='127.0.0.1' and LAN and time.time()>=LAN.get('expires',float('inf')):
            with LOCK:
                if LAN and time.time()>=LAN['expires']: close_lan()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def send(self,content,mime='application/json; charset=utf-8',code=200,headers=None):
        if isinstance(content,dict):content=json.dumps(content,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(content)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
        for k,v in (headers or {}).items(): self.send_header(k,v)
        self.end_headers()
        self.wfile.write(content)
    def do_GET(self): self.dispatch(False)
    def do_POST(self): self.dispatch(True)
    def dispatch(self,post):
        try:
            self.route(post)
        except RequestError as err:
            self.send({'error':err.msg},code=err.code)
        except (ConnectionError,TimeoutError): pass
        except Exception:
            traceback.print_exc()
            self.send({'error':'暂时无法处理，请检查本机服务后重试'},code=500)
    def route(self,post):
        address,port=self.server.server_address
        local=address=='127.0.0.1'
        host=self.headers.get('Host','').lower()
        require(host==f'{address}:{port}' or (local and host==f'localhost:{port}'),'无效主机',403)
        require(self.headers.get('Origin',f'http://{host}')==f'http://{host}','禁止跨站请求',403)
        url=urlsplit(self.path)
        path=url.path
        args={k:v[0] for k,v in parse_qs(url.query).items()}
        static={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/map.svg':'map.svg','/logo.svg':'logo.svg'}
        for f in ('admin.js','admin.css','pointform.js','pointform.css','plan.js','plan.css'):static['/'+f]=f
        if not post and path in static:
            file=PUB/static[path]
            return self.send(file.read_bytes(),{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
                '.css':'text/css; charset=utf-8','.svg':'image/svg+xml'}[file.suffix])
        if not post and path=='/health': return self.send({'app':'zhudian28','ready':True,'version':VERSION,'hosted':False})
        if post:
            require(self.headers.get('X-Zhudian')=='1','无法验证请求',403)
            size=self.headers.get('Content-Length','0')
            limit=32 if path in ('/api/pdf','/api/add','/api/edit','/api/project','/api/new-project') else 12
            require(size.isdigit() and int(size)<=limit*1024*1024,f'文件不能超过 {limit} MB',413)
        project=args.get('project','demo')
        require(1<=len(project)<=20 and project.isascii() and project.isalnum())
        role='admin'
        if not local:
            from http.cookies import SimpleCookie
            cookie=SimpleCookie(self.headers.get('Cookie','')).get('zd_access')
            join=post and path=='/api/join'
            token=self.headers.get('X-Invite','') if join else (cookie.value if cookie else '')
            with LOCK:
                require(self.server is LAN.get('server') and LAN.get('expires',0)>time.time(),'接入已关闭',401)
                role=next((r for r,k in LAN['keys'].items() if secrets.compare_digest(k,token)),None)
                require(role,'请扫描电脑端“手机接入”中的有效二维码',401)
                project=LAN['project']
            if join:
                return self.send({'role':role},headers={'Set-Cookie':f'zd_access={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'})
        return self.serve_project(post,path,args,size if post else 0,role,project)

    def shared_project(self):
        return LAN.get('project')

    def invitations(self,project,change=None):
        with LOCK:
            if change is not None:
                if change.get('enable')=='1':
                    collect(project)
                    open_lan(project,change.get('ip'))
                else:
                    close_lan()
            return lan_info()

    def serve_project(self,post,path,args,size,role,project):
        # Both transports have authenticated the caller and bound the project.
        admin=role=='admin'
        pid=args.get('id')
        if not post:
            if path=='/api/projects' and admin:return self.send({'projects':projects()})
            if path=='/api/plan':
                require(role!='reader','只读报表不含场地图',403)
                with closing(connect()) as db:
                    row=db.execute('SELECT plan FROM projects WHERE key=?',(project,)).fetchone()
                require(row and row['plan'],'请先上传场地图',404)
                return self.send(row['plan'],'image/jpeg')
            if path=='/api/state':
                meta,pts=collect(project)
                if role=='worker':
                    for p in pts:p.pop('person',None)
                return self.send(dict(points=pts,meta=meta,project=project,role=role,now=stamp(),sharing=(admin and self.shared_project()==project)))
            if path=='/api/image':
                require(role!='reader' and pid,'无权访问这张照片',403)
                row=record(project,pid)
                if args.get('kind')=='photo':
                    require(role=='admin' or (role in ('worker','manager') and project=='demo' and json.loads(row['info']).get('example') in ('match','wrong')),'仅项目管理员可查阅现场照片',403)
                    data=row['photo']
                else:
                    variant=args.get('kind','ref')
                    if variant in ('wrong','match'):require(admin or role=='manager','仅负责人可维护样例',403)
                    data=sample_data(row,variant if variant in ('wrong','match') else 'ref')
                require(data,'暂无现场照片',404)
                return self.send(data,'image/jpeg')
            if path=='/api/report':
                require(role!='worker','无权导出进度表',403)
                meta,pts=collect(project)
                import re
                safe=re.sub(r'[\\/:*?"<>|]','_',meta['name'])
                name=quote(safe+'_'+('演示' if project=='demo' else '现场')+'_施工进度_'+now().strftime('%m%d_%H%M')+'.xlsx')
                return self.send(workbook(pts,project,stamp(),meta),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition':"attachment; filename*=UTF-8''"+name})
            if path=='/api/lan' and admin:
                return self.send(self.invitations(project))
            raise RequestError(404,'未找到资源')
        action=path.removeprefix('/api/')
        manager_actions=('submit','sample','reference','add','edit','batch','move','project','pdf')
        require(path.startswith('/api/') and (admin or (role=='worker' and action in ('submit','sample'))
                or (role=='manager' and action in manager_actions)),'此入口没有操作权限，请联系本机负责人',403)
        if action=='stop':
            self.send({'ok':True})
            threading.Thread(target=self.server.shutdown,daemon=True).start()
            return
        if action=='lan':
            return self.send(self.invitations(project,args))
        if action=='reset':
            require(project=='demo','只可重置演示数据',403)
            with LOCK,closing(connect()) as db,db: seed(db)
        else:
            require(TASKS.acquire(timeout=8),'其他照片正在处理，请稍后再试',429)
            try:
                raw=self.rfile.read(int(size)) if int(size) else b''
                if action=='pdf':
                    from planpdf import convert_pdf
                    try: data,total=convert_pdf(raw,int(args.get('page','1')))
                    except ValueError as err:raise RequestError(422,str(err))
                    return self.send({'image':'data:image/jpeg;base64,'+base64.b64encode(data).decode(),'total':total})
                if action in ('project','new-project','delete-project','edit','add','batch','move','remove'):
                    return self.send(configure(project,action,args,raw,self.shared_project))
                update(project,pid,args.get('rev'),action,args,raw,role)
            finally:
                TASKS.release()
        self.send({'ok':True})

if __name__=='__main__':
    with Server(('127.0.0.1',PORT),Handler) as server:
        init()
        if '--resume-access' in sys.argv:
            try:
                previous=json.loads(sys.stdin.buffer.readline(8192))
                if previous.get('enabled'):
                    expires=datetime.strptime(previous['until'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=CST).timestamp()
                    if time.time()<expires<=time.time()+28800:
                        with LOCK:
                            collect(previous['project'])
                            open_lan(previous['project'],previous['ip'])
                            LAN['expires']=expires
            except Exception: print('Previous network session unavailable',flush=True)
        print(f'http://127.0.0.1:{PORT}/',flush=True)
        try:server.serve_forever()
        except KeyboardInterrupt:pass
        finally:close_lan()
