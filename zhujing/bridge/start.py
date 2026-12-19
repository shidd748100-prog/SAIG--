"""Run the local 筑景 import adapter against the original 筑点 v3.2.0 checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PATCHED = ('server.py', 'public/app.js', 'public/admin.js', 'public/admin.css', 'public/pointform.js')
PUBLIC = ('index.html', 'style.css', 'logo.svg', 'map.svg', 'plan.js', 'plan.css', 'pointform.css', 'points.json')
STATIC = ('VERSION', 'vision.py', 'report.py', 'progress.xlsx', 'art.py', 'planpdf.py')


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def stage(work):
    if not (ROOT / 'VERSION').is_file() or (ROOT / 'VERSION').read_text('utf-8-sig').strip() != '3.2.0':
        raise SystemExit('请保留完整的筑点 3.2.0 仓库目录，使用其中的 zhujing/bridge/start.py。')
    changes = json.loads((HERE / 'patches.json').read_text('utf-8'))
    (work / 'public').mkdir()
    for name in PATCHED:
        patch = changes[name]
        source = (ROOT / name).read_text('utf-8-sig').rstrip('\n') + '\n'
        if digest(source) != patch['before']:
            raise SystemExit(f'{name} 与筑点 3.2.0 原版不一致。请使用未修改的原版文件。')
        lines = source.splitlines(keepends=True)
        for start, end, replacement in reversed(patch['edits']):
            lines[start:end] = replacement
        output = ''.join(lines)
        if digest(output) != patch['after']:
            raise SystemExit(f'{name} 的兼容补丁校验失败。请重新获取完整目录。')
        (work / name).write_text(output, encoding='utf-8', newline='\n')
    for name in (*STATIC, *('public/' + f for f in PUBLIC)):
        shutil.copyfile(ROOT / name, work / name)
    (work / 'samples').mkdir()
    for n in range(1, 21):
        for mode in ('reference', 'match', 'wrong'):
            sample = ROOT / 'samples' / f'{n:02}-{mode}.jpg'
            if sample.is_file():
                shutil.copyfile(sample, work / 'samples' / sample.name)


def main():
    cli = argparse.ArgumentParser(description='启动支持筑景点位图导入的本机筑点')
    cli.add_argument('--port', type=int, default=8628)
    args = cli.parse_args()
    if not 1 <= args.port <= 65535:
        cli.error('端口范围为 1 至 65535')
    data = HERE / 'data'
    if data.resolve() != data:
        raise SystemExit('本地数据目录应位于 bridge 内。')
    os.environ['ZHUDIAN_DATA'] = str(data)
    os.environ['ZHUDIAN_PORT'] = str(args.port)
    sys.dont_write_bytecode = True
    with TemporaryDirectory(prefix='zhudian-local-') as path:
        work = Path(path).resolve()
        stage(work)
        sys.path.insert(0, path)
        try:
            runpy.run_path(str(work / 'server.py'), run_name='__main__')
        except OSError as exc:
            if getattr(exc, 'winerror', None) == 10048 or exc.errno in (48, 98):
                raise SystemExit(f'端口 {args.port} 正在使用。请先关闭占用该端口的服务，或用 --port 指定其他端口。') from None
            raise
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()

