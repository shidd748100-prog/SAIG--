"""Read-only package and dependency checks. No project database is opened."""
from importlib import import_module, metadata
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent


def check():
    version = (ROOT / 'VERSION').read_text('utf-8').strip()
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('VERSION 应为三个以点分隔的数字')
    print(f'筑点 v{version} · Python {sys.version.split()[0]}')
    if sys.version_info < (3, 10):
        raise ValueError('请使用 Python 3.12')
    modules = {'pillow': 'PIL.Image', 'numpy': 'numpy',
               'reportlab': 'reportlab.graphics.barcode.qrencoder', 'pypdfium2': 'pypdfium2'}
    for line in (ROOT / 'requirements.txt').read_text('utf-8-sig').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        name, op, needed = re.fullmatch(r'(\w+)(==|>=)([0-9.]+)', line.strip()).groups()
        found = metadata.version(name)
        if op == '==':
            good = found == needed
        else:
            good = tuple(map(int, found.split('.')[:2])) >= tuple(map(int, needed.split('.')[:2]))
        if not good:
            raise ValueError(f'需要 {line}，当前为 {found}')
        import_module(modules[name.lower()])
        print(f'  {name} {found}')
    from PIL import Image
    import sqlite3
    print(f'  SQLite {sqlite3.sqlite_version}')
    for path in ('server.py', 'launcher.py', 'vision.py', 'report.py', 'planpdf.py',
                 'public/index.html', 'public/map.svg', 'public/logo.svg', 'hosted.py',
                 'Dockerfile', 'compose.yaml', 'deploy/start.sh', 'deploy/Caddyfile'):
        if not (ROOT / path).is_file():
            raise FileNotFoundError(path)
    web_config = (ROOT / 'deploy/Caddyfile').read_text('utf-8')
    docker_ignore = (ROOT / '.dockerignore').read_text('utf-8').splitlines()
    html = (ROOT / 'public/index.html').read_text('utf-8')
    for name in re.findall(r'(?:href|src)="/([^"]+)"', html):
        if not (ROOT / 'public' / name).is_file():
            raise FileNotFoundError(name)
        if '/' + name not in web_config or '!public/' + name not in docker_ignore:
            raise ValueError(f'部署缺少前端文件 {name}')
    points = json.loads((ROOT / 'public/points.json').read_text('utf-8-sig'))
    if len(points) != 20 or {p['id'] for p in points} != {f'{i:02}' for i in range(1, 21)}:
        raise ValueError('内置点位清单不完整')
    for point in points:
        for kind in ('reference', 'match', 'wrong'):
            with Image.open(ROOT / 'samples' / f"{point['id']}-{kind}.jpg") as image:
                image.verify()
    with ZipFile(ROOT / 'progress.xlsx') as template:
        if template.testzip() or 'xl/worksheets/sheet1.xml' not in template.namelist():
            raise ValueError('Excel 模板损坏')
    print('自检通过，前端资源、20 个示例点位、60 张模拟图及报表模板齐全。')


if __name__ == '__main__':
    try:
        check()
    except Exception as exc:
        print(f'自检失败，{exc}', file=sys.stderr)
        raise SystemExit(1)
