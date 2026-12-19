import os, sys, time, json, webbrowser, subprocess
from pathlib import Path
from http.client import HTTPConnection
ROOT=Path(__file__).resolve().parent
PORT=8626
def active(stop=False):
    conn=HTTPConnection('127.0.0.1',PORT,timeout=2)
    try:
        if stop:conn.request('POST','/api/stop',b'',{'X-Zhujing':'1'})
        else:conn.request('GET','/health')
        r=json.loads(conn.getresponse().read())
        return r.get('ok') if stop else r.get('app')=='zhujing26'
    except (OSError,ValueError):return False
    finally:conn.close()
if '--stop' in sys.argv:
    if active():active(True)
    print('筑景已停止');sys.exit()
if not active():
    (ROOT/'data').mkdir(exist_ok=True)
    with open(ROOT/'data'/'service.log','ab') as log:
        child=subprocess.Popen([sys.executable,'-B','-X','utf8',str(ROOT/'server.py')],cwd=ROOT,stdin=subprocess.DEVNULL,stdout=log,stderr=log,creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(75):
        if active():break
        if child.poll() is not None:break
        time.sleep(.25)
if not active():sys.exit('启动失败，请检查 8626 端口和 data/service.log。')
print('筑景已启动 http://127.0.0.1:8626/')
if '--background' not in sys.argv:webbrowser.open('http://127.0.0.1:8626/')

