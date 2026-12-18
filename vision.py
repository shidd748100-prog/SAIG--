"""Offline comparison of two views of a construction point.

Only image pixels are used. Scores describe visual agreement, not probabilities.
No I/O, persistence, network access or shared per-request state.
"""
import numpy as np
from PIL import Image, ImageOps


_GRID = 32
_HUES = 24


def _weights(size):
    # Give the centre of the frame more influence than the sky and pavement.
    axis = np.linspace(-1, 1, size, dtype=np.float32)
    return 0.18 + np.exp(-2.7 * (axis[None, :] ** 2 + axis[:, None] ** 2))


_SPATIAL = _weights(_GRID)
_CENTER = _weights(4 * _GRID)


def _rgb(image):
    image = ImageOps.exif_transpose(image)
    if 'A' in image.getbands() or 'transparency' in image.info:
        rgba = image.convert("RGBA")
        image = Image.new("RGB", rgba.size, "white")
        image.paste(rgba, mask=rgba.getchannel("A"))
    return image.convert("RGB").resize((4 * _GRID, 4 * _GRID), Image.Resampling.LANCZOS)


def _quality(rgb):
    if (rgb.max(axis=2) <= .07).mean() > .96:
        return '画面过暗'
    if (rgb.min(axis=2) >= .96).mean() > .96:
        return '画面过亮或空白'
    if rgb.std(axis=(0, 1)).max() < .028:
        return '画面近乎单色，缺少可比细节'
    return None


def _detail(rgb):
    laplacian = (4 * rgb[1:-1, 1:-1] - rgb[:-2, 1:-1] - rgb[2:, 1:-1]
                 - rgb[1:-1, :-2] - rgb[1:-1, 2:])
    return float(np.sqrt(np.mean(laplacian ** 2)))


def _chroma(rgb):
    return np.clip((np.ptp(rgb, axis=2) - .085) / .36, 0, 1) ** 1.55


def _hue_histogram(rgb):
    # Circular interpolation avoids an artificial split between two reds
    # around 0/360 degrees. Ignore weak hues such as neutral shadows.
    im = Image.fromarray(np.rint(rgb * 255).astype(np.uint8))
    hue = np.asarray(im.convert("HSV").getchannel(0), dtype=np.float32) * (_HUES / 255)
    weight = _CENTER * _chroma(rgb) / _CENTER.sum()
    base = np.floor(hue).astype(np.int32)
    frac = hue - base
    hist = np.zeros(_HUES, dtype=np.float32)
    np.add.at(hist, base % _HUES, weight * (1 - frac))
    np.add.at(hist, (base + 1) % _HUES, weight * frac)
    return hist * .74 + .13 * (np.roll(hist, 1) + np.roll(hist, -1))


def _hue_name(index):
    return ('红','橙红','橙','橙黄','黄','黄绿','草绿','绿','绿','绿','翠绿','青绿',
            '青','青蓝','蓝','蓝','蓝','蓝紫','紫','紫','紫红','玫红','粉红','红')[index]


def _colors(a, b):
    ref = _hue_histogram(a)
    shot = _hue_histogram(b)
    mass = max(ref.sum(), shot.sum())
    lost = mass - np.minimum(ref, shot).sum()
    score = np.clip(1 - lost / max(.065, mass), 0, 1)
    before, after = int(np.argmax(ref - shot)), int(np.argmax(shot - ref))
    separation = abs(before - after)
    if min(separation, _HUES - separation) >= 3 and min(
            (ref - shot).max(), (shot - ref).max()) > .018:
        reason = f'色彩差异明显，效果图偏{_hue_name(before)}，实拍偏{_hue_name(after)}'
    else:
        reason = '主要色块或色彩占比与效果图差异明显'
    return float(score), reason


def _features(rgb, size):
    # Pool directional edge strengths over 4x4 blocks. Smoothing adjacent
    # blocks reduces sensitivity to small shifts, compression and sensor noise.
    if size != _GRID:
        image = Image.fromarray(np.rint(rgb * 255).astype(np.uint8))
        rgb = np.asarray(image.resize((4 * size, 4 * size), Image.Resampling.BILINEAR),
                         dtype=np.float32) / 255
    pad = np.pad(rgb, ((1, 1), (1, 1), (0, 0)), mode='edge')
    dx = np.abs(pad[1:-1, 2:] - pad[1:-1, :-2]).max(axis=2)
    dy = np.abs(pad[2:, 1:-1] - pad[:-2, 1:-1]).max(axis=2)
    cells = np.dstack((rgb, dx, dy, _chroma(rgb)))
    cells = cells.reshape(size, 4, size, 4, 6).mean(axis=(1, 3))
    pad = np.pad(cells, ((1, 1), (1, 1), (0, 0)), mode='edge')
    return (.52 * cells + .12 * (pad[1:-1, 2:] + pad[1:-1, :-2]
                                 + pad[2:, 1:-1] + pad[:-2, 1:-1]))


def _agreement(ref, shot):
    # Highlight saturated areas (e.g. the installation) without dropping
    # neutral structures such as steel frames or black-and-white signage.
    weight = _SPATIAL * (1 + 1.8 * np.maximum(ref[:, :, 5], shot[:, :, 5]))
    weight /= weight.sum()
    distance = np.abs(ref[:, :, :3] - shot[:, :, :3]).max(axis=2)
    layout = max(0., 1. - 1.95 * np.sqrt((weight * distance ** 2).sum()))
    # Centred edge correlation suppresses a match between unrelated textures.
    weight = weight[:, :, None]
    u, v = ref[:, :, 3:5], shot[:, :, 3:5]
    u = u - (u * weight).sum(axis=(0, 1))
    v = v - (v * weight).sum(axis=(0, 1))
    energy = ((u * u + v * v) * weight).sum()
    structure = np.clip((2 * (u * v * weight).sum() + 1e-6) / (energy + 1e-6), 0., 1.)
    return float(layout), float(structure)


def _align(a, b):
    # Compare the best shared alignment for both metrics, allowing ~6% shift
    # and scale variation. Keep the full reference frame, including its edges.
    ref = _features(a, _GRID)
    best = (-1., 0., 0.)
    for size in (_GRID, _GRID - 2, _GRID + 2):
        candidate = np.pad(_features(b, size), ((3, 3), (3, 3), (0, 0)), mode='edge')
        origin = 3 + (size - _GRID) // 2
        shifts = range(origin - 2, origin + 3)
        for y in shifts:
            for x in shifts:
                layout, structure = _agreement(ref, candidate[y:y + _GRID, x:x + _GRID])
                best = max(best, (layout + structure, layout, structure))
                if best[0] >= 1.99:
                    return best[1:]
    return best[1:]


def _result(status, reason, color=0., layout=0., structure=0.):
    metrics = dict(color=round(100 * color), layout=round(100 * layout),
                   structure=round(100 * structure))
    return dict(status=status, reason=reason, metrics=metrics,
                score=round(36 * color + 32 * layout + 32 * structure))


def compare(reference: Image.Image, photo: Image.Image) -> dict:
    """Compare two PIL images. A poor or ambiguous view requires review."""
    arrays = []
    for image, label, remedy in ((reference, '效果图', '请检查参考图'),
                                 (photo, '实拍', '请重新拍摄')):
        if min(image.size) < 40:
            return _result('review', f'{label}分辨率太低，{remedy}')
        arr = np.asarray(_rgb(image), dtype=np.float32) / 255
        problem = _quality(arr)
        if problem:
            return _result('review', f'{label}{problem}，{remedy}')
        arrays.append(arr)
    a, b = arrays
    # Compensate for a limited exposure difference. Do not normalize each
    # channel independently, which would mask a genuine color substitution.
    gain = np.clip(max(.12, np.percentile(a, 85)) / max(.12, np.percentile(b, 85)), .75, 1.35)
    b = np.clip(b * np.float32(gain), 0, 1)
    if _detail(b) < min(.018, .30 * _detail(a)):
        return _result('review', '实拍缺少清晰边缘，请对焦后重新拍摄')
    color, color_reason = _colors(a, b)
    layout, structure = _align(a, b)
    score = .36 * color + .32 * layout + .32 * structure
    if color < .49:
        status, reason = 'mismatch', color_reason
    elif layout < .50:
        status, reason = 'mismatch', '主要色块的位置或面积与效果图差异明显'
    elif (structure < .34 and layout < .80) or score < .57:
        status, reason = 'mismatch', '主体轮廓或构件分布与效果图差异明显'
    elif score >= .80 and color >= .68 and layout >= .72 and structure >= .65:
        status, reason = 'done', '主要颜色、布局和轮廓与效果图接近'
    else:
        status, reason = 'review', '对照结果不明确，请按效果图角度补拍或人工复核'
    return _result(status, reason, color, layout, structure)
