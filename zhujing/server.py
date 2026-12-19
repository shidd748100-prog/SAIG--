"""筑景 · 仅本机运行。客户数据与静态文件分开存放。"""
import os, sys, json, re, base64, sqlite3, threading, traceback, time, mimetypes, webbrowser
from contextlib import closing
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
from urllib.parse import urlsplit,unquote
from zipfile import ZipFile, ZIP_DEFLATED
from datetime import datetime
from http.client import HTTPConnection
from planpdf import convert_pdf
import exports
ROOT=Path(__file__).resolve().parent
PUB=ROOT/'public'
DATA=Path(os.environ.get('ZJ_DATA',ROOT/'data'))
PORT=int(os.environ.get('ZJ_PORT',8626))
INSTALL_PORT=int(os.environ.get('ZJ_INSTALL_PORT',8628))
MAX=96*1024*1024
lock=threading.BoundedSemaphore(2)
def connect():
    return sqlite3.connect(DATA/'workshop.db',timeout=15)
def init():
    DATA.mkdir(parents=True,exist_ok=True)
    with closing(connect()) as db,db:
        db.execute('CREATE TABLE IF NOT EXISTS projects(id text primary key, title text, rev integer, content text)')
def has_trash(db):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_trash'").fetchone() is not None
def move_project(action,d):
    key=d.get('id')
    if not isinstance(key,str) or not re.fullmatch('[a-z0-9-]{1,80}',key) or type(d.get('rev')) is not int:
        raise ValueError('项目编号或版本无效')
    if key in ('hall','garden'):raise ValueError('内置示例仅支持恢复原版')
    # Moving the record and changing its revision share one transaction.
    # This prevents an older editor tab from writing back a removed project.
    with closing(connect()) as db,db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS project_trash(id text primary key, title text, rev integer, content text)')
        src,dst=('projects','project_trash') if action=='trash' else ('project_trash','projects')
        current=db.execute(f'SELECT rev FROM {src} WHERE id=?',(key,)).fetchone()
        if not current:return {'error':'方案已移除或状态已改变，请重新查看项目库'},404
        if current[0]!=d['rev']:return {'error':'其他窗口已更新方案，请核对最新版本后重试'},409
        rev=max(current[0]+1,int(time.time()*1000))
        if action!='purge':
            db.execute(f'INSERT INTO {dst}(id,title,rev,content) SELECT id,title,?,content FROM {src} WHERE id=?',(rev,key))
        db.execute(f'DELETE FROM {src} WHERE id=?',(key,))
    return {'ok':True,'rev':rev},200
def extract(s):
    if not s or not isinstance(s,str):return b''
    if not re.match(r'^data:image/(?:jpeg|png|webp);base64,',s):raise ValueError('图片格式不正确')
    return base64.b64decode(s.split(',',1)[1],validate=True)
def transfer(packet):
    if len(packet)>24*1024*1024:raise ValueError('点位文件超过 24 MB，请缩小底图。')
    def local(path,body=None):
        c=HTTPConnection('127.0.0.1',INSTALL_PORT,timeout=14)
        try:
            c.request('POST' if body else 'GET',path,body,{'X-Zhudian':'1','Content-Type':'application/json'})
            res=c.getresponse();data=json.loads(res.read(16384))
            if res.status!=200:raise ValueError(data.get('error','筑点无法导入这份方案'))
            return data
        finally:c.close()
    try:
        state=local('/health')
        if state.get('app')!='zhudian28' or not state.get('zhujingImport'):
            raise ValueError('请先启动支持筑景导入的新版筑点，或下载点位文件。')
        result=local('/api/import-zhujing',packet)
        if not result.get('ok') or not re.fullmatch('p[a-f0-9]{16}',str(result.get('project',''))):
            raise ValueError('未能确认结果，请到筑点查看项目库。')
        return dict(count=result['count'],url=f"http://127.0.0.1:{INSTALL_PORT}/?zhujing="+result['project'])
    except (OSError,json.JSONDecodeError):
        raise ValueError('未连接本机筑点，请启动筑点后重试，也可先下载点位文件。') from None
def output(d,kind):
    p,q,imgs=d['p'],d['q'],d['images']
    for key in ['photo','plan']:
        val=p.get(key,'')
        if val.startswith('/assets/') and re.fullmatch('/assets/(hall|garden)(-plan)?.png',val):
            p[key]='data:image/png;base64,'+base64.b64encode((PUB/val[1:]).read_bytes()).decode('ascii')
        elif val:extract(val)
    if len(p['points'])>200:raise ValueError('单个方案最多支持 200 个点位')
    if kind=='xlsx':return exports.xlsx(p,q)
    pdf=exports.pdf(p,q,imgs)
    if kind=='pdf':return pdf
    out=BytesIO()
    with ZipFile(out,'w',ZIP_DEFLATED) as z:
        z.writestr('01-活动布置方案.pdf',pdf)
        z.writestr('02-平面点位图.png',extract(imgs['plan']))
        if imgs.get('handoff') and p.get('approval',{}).get('confirmedAt'):
            z.writestr('05-筑点施工点位图.zhudian.json',json.dumps(imgs['handoff'],ensure_ascii=False,separators=(',',':')))
        if imgs.get('survey'):z.writestr('02-确认场地底图.png',extract(imgs['survey']))
        if imgs.get('dxf') and isinstance(imgs['dxf'],str) and imgs['dxf'].startswith('0') and len(imgs['dxf'])<5000000:
            z.writestr('02-确认场地底图-毫米.dxf',imgs['dxf'].encode('utf-8'))
        for key,name in [('concept','主视觉'),('hero','主视角'),('aerial','鸟瞰'),('photoView','照片叠加')]:
            if imgs.get(key):z.writestr('03-'+name+'效果图-示意.jpg',extract(imgs[key]))
        z.writestr('04-物料清单与报价.xlsx',exports.xlsx(p,q))
    return out.getvalue()
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def respond(self,obj,code=200,mime=None):
        if mime is None:
            obj=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode('utf8')
            mime='application/json; charset=utf-8'
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(obj)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        self.end_headers()
        self.wfile.write(obj)
    def route(self,post=False):
        if self.headers.get('Host') not in (f'127.0.0.1:{PORT}',f'localhost:{PORT}'):return self.respond({'error':'仅限本机访问'},403)
        path=unquote(urlsplit(self.path).path)
        if not post:
            if path=='/health':return self.respond({'app':'zhujing26','ok':True})
            if path=='/api/list':
                with closing(connect()) as db:
                    data=db.execute('SELECT id,title,rev FROM projects ORDER BY rev DESC').fetchall()
                return self.respond([dict(id=i,name=n,rev=r) for i,n,r in data])
            if path=='/api/trash':
                with closing(connect()) as db:
                    data=db.execute('SELECT id,title,rev FROM project_trash ORDER BY rev DESC').fetchall() if has_trash(db) else []
                return self.respond([dict(id=i,name=n,rev=r) for i,n,r in data])
            if path.startswith('/api/project/'):
                with closing(connect()) as db:
                    item=db.execute('SELECT content,rev FROM projects WHERE id=?',(path.rsplit('/',1)[-1],)).fetchone()
                if not item:return self.respond({'error':'没有找到项目'},404)
                return self.respond(dict(p=json.loads(item[0]),rev=item[1]))
            f=(PUB/('index.html' if path=='/' else path.lstrip('/'))).resolve()
            if not f.is_relative_to(PUB) or not f.is_file():return self.respond({'error':'文件不存在'},404)
            mime={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'}.get(f.suffix,'application/octet-stream')
            return self.respond(f.read_bytes(),mime=mime)
        if self.headers.get('X-Zhujing')!='1':return self.respond({'error':'只接受本机应用请求'},403)
        size=int(self.headers.get('Content-Length','0'))
        if size<0 or size>MAX:raise ValueError('文件过大，请缩小原图')
        raw=self.rfile.read(size)
        if path=='/api/brief':
            if len(raw)>32*1024*1024:raise ValueError('需求文件最大为 32 MB')
            import brief
            with lock:result=brief.extract(raw,unquote(self.headers.get('X-Filename',''))[:256])
            return self.respond(result)
        if path=='/api/handoff':return self.respond(transfer(raw))
        if path=='/api/survey/doc':
            import survey
            with lock:result=survey.document(raw,unquote(self.headers.get('X-Filename',''))[:256])
            return self.respond(result)
        if path in ('/api/survey/photo','/api/survey/compile'):
            import survey
            with lock:
                args=json.loads(raw)
                result=survey.photo(args) if path.endswith('photo') else survey.compile_survey(args)
            return self.respond(result)
        if path=='/api/pdf-page':
            pic,total=convert_pdf(raw,int(self.headers.get('X-Page','1')))
            return self.respond(dict(data='data:image/jpeg;base64,'+base64.b64encode(pic).decode('ascii'),total=total))
        if path=='/api/stop':
            threading.Thread(target=self.server.shutdown,daemon=True).start()
            return self.respond({'ok':True})
        d=json.loads(raw)
        if path in ('/api/trash','/api/recover','/api/purge'):
            return self.respond(*move_project(path.rsplit('/',1)[1],d))
        if path=='/api/save':
            p=d['p']; key=p['id']
            if not re.fullmatch('[a-z0-9-]{1,80}',key) or not p['name'].strip():raise ValueError('项目信息不完整')
            with closing(connect()) as db,db:
                db.execute('BEGIN IMMEDIATE')
                old=db.execute('SELECT rev FROM projects WHERE id=?',(key,)).fetchone()
                if not old and has_trash(db) and db.execute('SELECT 1 FROM project_trash WHERE id=?',(key,)).fetchone():
                    return self.respond({'error':'该方案已移至回收站，请复制当前修改或从项目库恢复原方案'},409)
                if (old[0] if old else 0)!=d.get('rev',0):return self.respond({'error':'另一窗口已保存新版，请复制本方案或刷新页面'},409)
                rev=max(old[0]+1 if old else 1,int(time.time()*1000))
                db.execute('INSERT OR REPLACE INTO projects VALUES(?,?,?,?)',(key,p['name'],rev,json.dumps(p,ensure_ascii=False,separators=(',',':'))))
            return self.respond({'rev':rev})
        if path in ['/api/export/pdf','/api/export/xlsx','/api/export/zip']:
            kind=path.rsplit('/',1)[-1]
            with lock: binary=output(d,kind)
            return self.respond(binary,mime={'pdf':'application/pdf','xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','zip':'application/zip'}[kind])
        return self.respond({'error':'请求不存在'},404)
    def handle_call(self,post):
        try:self.route(post)
        except (ConnectionResetError,ConnectionAbortedError,BrokenPipeError):pass
        except (ValueError,TypeError,KeyError) as exc:self.respond({'error':str(exc)[:250]},400)
        except Exception:
            traceback.print_exc()
            self.respond({'error':'本机处理失败，请核对图片与输入内容后重试。'},500)
    def do_GET(self):self.handle_call(False)
    def do_POST(self):self.handle_call(True)
if __name__=='__main__':
    init()
    with ThreadingHTTPServer(('127.0.0.1',PORT),Handler) as server:
        print('http://127.0.0.1:'+str(PORT)+'/',flush=True)
        server.serve_forever()

