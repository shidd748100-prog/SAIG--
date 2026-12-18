"""Local launcher for Windows. Reuses an already running instance."""
import sys
import time
import json
import http.client
import webbrowser
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parent
def check(stop=False):
    conn=http.client.HTTPConnection('127.0.0.1',8628,timeout=1.5)
    try:
        if stop:conn.request('POST','/api/stop',b'',headers={'X-Zhudian':'1'})
        else:conn.request('GET','/health')
        data=json.loads(conn.getresponse().read())
        return data.get('ok') if stop else data.get('app')=='zhudian28'
    except (ValueError,OSError,http.client.HTTPException):
        return False
    finally:conn.close()

def main():
    if '--stop' in sys.argv:
        if check():check(True)
        print("已关闭筑点服务。")
        return
    if not check():
        (ROOT/'data').mkdir(exist_ok=True)
        with open(ROOT/'data'/'service.log','ab') as log:
            child=subprocess.Popen([sys.executable,'-B','-X','utf8',str(ROOT/'server.py')],
                cwd=ROOT,stdin=subprocess.DEVNULL,stdout=log,stderr=log,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        for _ in range(100):
            if check():break
            if child.poll() is not None:break
            time.sleep(.25)
    if not check():
        print('服务未启动。请检查 8628 端口是否占用，并查看 data/service.log。')
        raise SystemExit(1)
    print("筑点已启动   http://127.0.0.1:8628/")
    if '--background' not in sys.argv:
        webbrowser.open('http://127.0.0.1:8628/')
if __name__=='__main__':main()

