"""离线读取 PDF 俯视图。PDF 和转换结果仅经内存管道传送。"""
from contextlib import closing
from io import BytesIO
from math import isfinite
from pathlib import Path
import subprocess
import sys
from threading import BoundedSemaphore


_MAX_BYTES = 64 * 1024 * 1024
_LONG_EDGE = 3000
_RENDERERS = BoundedSemaphore(2)
_UNREADABLE = '无法读取 PDF，请检查文件是否损坏或加密，或改用 JPG、PNG 俯视图。'


def convert_pdf(raw: bytes, page: int = 1) -> tuple[bytes, int]:
    """返回指定页的 RGB JPEG 和 PDF 总页数。页码从 1 开始。"""
    if not isinstance(raw, bytes) or b'%PDF-' not in raw[:1024]:
        raise ValueError('请选择有效的 PDF 文件。')
    if len(raw) > _MAX_BYTES:
        raise ValueError('PDF 超过 64 MB，请先把需要的页面单独导出。')
    if type(page) is not int or not 1 <= page <= 2_147_483_647:
        raise ValueError('PDF 页码应为从 1 开始的整数。')
    if not _RENDERERS.acquire(timeout=5):
        raise ValueError('其他图纸正在转换，请稍后重试。')
    try:
        # 每份 PDF 使用独立进程，避免 PDFium 在多个服务线程间共享状态。
        # 转换进程超时或异常退出时，主服务和其他项目仍可继续使用。
        result = subprocess.run(
            [sys.executable, '-I', '-B', str(Path(__file__).resolve()), str(page)],
            input=raw, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=18,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
    except subprocess.TimeoutExpired:
        raise ValueError('PDF 页面转换超时，请简化图纸或将该页另存为图片。') from None
    except OSError:
        raise ValueError('无法启动本地图纸转换程序，请检查应用文件是否完整。') from None
    finally:
        _RENDERERS.release()
    if result.returncode == 3:
        raise ValueError('缺少 PDF 转换组件，请使用完整便携版或安装 pypdfium2。')
    if result.returncode or len(result.stdout) < 4:
        raise ValueError(_UNREADABLE)
    count = int.from_bytes(result.stdout[:4], 'big')
    if not count:
        raise ValueError('这份 PDF 没有可用页面。')
    if page > count:
        raise ValueError(f'这份 PDF 只有 {count} 页，请选择第 1 至 {count} 页。')
    jpeg = result.stdout[4:]
    if not jpeg.startswith(b'\xff\xd8') or not jpeg.endswith(b'\xff\xd9'):
        raise ValueError(_UNREADABLE)
    return jpeg, count


def _worker():
    import pypdfium2 as pdfium

    page = int(sys.argv[1])
    raw = sys.stdin.buffer.read(_MAX_BYTES + 1)
    if len(raw) > _MAX_BYTES or page < 1:
        raise ValueError()
    with closing(pdfium.PdfDocument(raw)) as document:
        total = len(document)
        sys.stdout.buffer.write(total.to_bytes(4, 'big'))
        if page > total:
            return
        with closing(document[page - 1]) as sheet:
            # PDFium 的 get_size 已计入页面自带的旋转和裁剪框。
            width, height = sheet.get_size()
            if not all(isfinite(side) and side > 0 for side in (width, height)):
                raise ValueError()
            # PDFium 对位图尺寸向上取整。避开浮点舍入导致的额外一像素。
            scale = (_LONG_EDGE - 1e-6) / max(width, height)
            with closing(sheet.render(
                scale=scale, fill_color=(255, 255, 255, 255), rev_byteorder=True,
                draw_annots=True, limit_image_cache=True,
            )) as bitmap:
                with bitmap.to_pil() as image:
                    if max(image.size) > _LONG_EDGE or image.mode != 'RGB':
                        raise ValueError()
                    # 4:4:4 采样，减少图纸上细彩线和小号文字的色边。
                    output = BytesIO()
                    image.save(output, 'JPEG', quality=94, subsampling=0)
                    sys.stdout.buffer.write(output.getbuffer())


if __name__ == '__main__':
    try:
        _worker()
    except ImportError:
        raise SystemExit(3)
    except Exception:
        raise SystemExit(2)
