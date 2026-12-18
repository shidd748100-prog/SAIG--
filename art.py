"""武汉江滩活动布置效果示意图。全部以几何图元绘制，不读取项目照片。"""
from functools import lru_cache
from math import sin, cos, pi
from random import Random
from PIL import Image, ImageDraw, ImageFont, ImageColor

W, H, S = 900, 600, 2
PALETTE = {
    'teal': ('#00867c', '#b9f186'),
    'blue': ('#235cc9', '#75deff'),
    'red': ('#c9314b', '#ffaf94'),
    'orange': ('#e66121', '#ffdc73'),
    'yellow': ('#edb918', '#fff5b7'),
}
SWAP = {'teal':'red','red':'teal','blue':'orange','orange':'blue','yellow':'blue'}
WHITE, INK = '#fffdf1', '#12393c'


@lru_cache(maxsize=1024)
def rgb(c):
    return ImageColor.getrgb(c) if isinstance(c, str) else c


def mix(a,b,t):
    return tuple(round(i*(1-t)+j*t) for i,j in zip(rgb(a),rgb(b)))


@lru_cache(maxsize=90)
def font(face, size):
    for path in (('msyhbd.ttc', 'simhei.ttf','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc')
                 if face=='zh' else ('arialbd.ttf', 'DejaVuSans-Bold.ttf')):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


class Drawing:
    def __init__(self, canvas, dx=0, dy=0):
        self.canvas = canvas
        self.d = ImageDraw.Draw(canvas, 'RGBA')
        self.x, self.y = dx, dy

    def coords(self,a):
        return [round((self.x + n if i%2 == 0 else self.y+n)*S) for i,n in enumerate(a)]

    def box(self, c, *a):
        self.d.rectangle(self.coords(a), fill=c)

    def poly(self, c, *a):
        self.d.polygon(self.coords(a), fill=c)

    def line(self, c, w, *a):
        self.d.line(self.coords(a), fill=c, width=max(1,round(w*S)), joint="curve")

    def dot(self, c, x,y,rx,ry=None):
        ry = rx if ry is None else ry
        self.d.ellipse(self.coords((x-rx,y-ry,x+rx,y+ry)), fill=c)

    def text(self, c, x,y, size, s, width, face='en', anchor='mm'):
        sz = int(size*S)
        f = font(face,sz)
        length = f.getlength(s)
        if length > width*S:
            f = font(face,max(4,int(sz*width*S/length)))
        self.d.text(self.coords((x,y)), s, font=f, anchor=anchor, fill=c)

    def gradient(self, top, bottom, a, b):
        for y in range(top*S,bottom*S):
            self.d.line((0,y,W*S,y),fill=mix(a,b,(y/S-top)/(bottom-top)))

    def tree(self, x,y,scale, r):
        def branch(x1,y1,x2,y2,w):
            self.line('#494e44',w*scale,x+x1*scale,y+y1*scale,x+x2*scale,y+y2*scale)
            self.line('#967f66',w*.27*scale,x+(x1-0.32*w)*scale,y+y1*scale,x+(x2-0.32*w)*scale,y+y2*scale)
        self.dot((17,46,55,40),x+22*scale,y,63*scale,6*scale)
        branch(0,0,7,-152,14)
        branch(6,-87,-55,-163,7)
        branch(5,-107,60,-184,6)
        branch(5,-71,46,-137,5)
        for px,py,size in [(-50,-174,48),(51,-166,45),(0,-202,64),(-8,-149,34)]:
            u,v,s = x+px*scale,y+py*scale,size*scale
            self.dot('#416451',u,v,s,s*.85)
            for j in range(55):
                a=r.random()*pi*2
                k=s*r.random()**.48
                bx, by=u+k*cos(a),v+k*.86*sin(a)
                c=r.choice(['#406952','#487552','#578456'] if by>v-7 else ['#619259','#749e5d','#89ad61'])
                self.dot(c,bx,by,s*r.uniform(.11,.35),s*r.uniform(.1,.27))
                if by < v:
                    self.dot('#a6bf6c',bx-4*scale,by-4*scale,s*.11,s*.06)


@lru_cache(maxsize=4)
def landscape(seed):
    img=Image.new('RGB',(W*S,H*S))
    p=Drawing(img)
    r=Random(seed+79)
    p.gradient(0,320,'#89c7ea','#f4f5e9')
    for x,y,k in [(138,102,1),(708,54,.6),(526,158,1),(818,135,1),(242,29,.43)]:
        for i in range(12):
            d=r.uniform(-1,1)
            p.dot((255,255,255,115),x+102*k*d,y-k*(1-abs(d))*r.uniform(5,20),r.uniform(24,49)*k,k*r.uniform(6,18))
    for x,y in [(126,93),(154,74),(757,140),(788,121),(729,109)]:
        p.line('#5b7382',1.8,x-8,y-3,x-3,y-2,x,y+1,x+6,y-4,x+10,y-4)
    # 远岸片区、楼窗及水上航船。
    for i in range(62):
        x=r.randrange(900)
        h=r.randint(10,78)
        p.box('#b8cdd1',x,313-h,x+r.randint(12,52),313)
    for x in range(-20,940,34):
        y=r.randint(235,300)
        if 124<x<168 or 675<x<719:
            y-=66
            p.line('#749aaa',1.5,x+13,y-29,x+13,y)
            p.box('#a5bec8',x+5,y-6,x+21,y+2)
        w=r.randint(15,31)
        p.box(r.choice(['#a6bdc4','#8daebc','#afc3c1']),x,y,x+w,317)
        p.box('#799bab',x+w*.72,y,x+w,317)
        for wy in range(y+6,313,7):
            p.line('#c8d5d1',1,x+2,wy,x+w*.72-2,wy)
    for i in range(100):
        p.dot('#789790',r.randint(-20,920),318,14,r.randint(5,12))
    p.gradient(317,415,'#90b7c3','#6f9da4')
    for i in range(290):
        x,y=r.randint(-20,925),r.randint(317,400)
        p.line((238,248,244,r.randrange(40,180)),1,x,y,x+r.randrange(7,37),y)
    x=145+seed*179
    p.line('#dcedeb',2,x-86,342,x-13,342)
    p.poly('#355768',x-35,333,x+40,333,x+29,340,x-31,340)
    p.box('#f4f7e8',x-30,324,x+21,333)
    p.box('#f4f7e8',x-25,318,x-6,325)
    p.box('#758e98',x-25,327,x+16,330)
    # 滨江栏杆与铺装
    p.gradient(398,600,'#d2d0c2','#e7dfd0')
    for y in (410,427,451,483,527,584):
        p.line('#b9b8ad',1.3,0,y,900,y)
        p.line('#f0eee3',1,0,y+1.2,900,y+1.2)
    for x in range(-2000,3100,180):
        p.line('#c4c2b8',1,450+(x-450)*.21,398,x,600)
    for y in (358,372,385):
        p.box('#667f81',0,y,900,y+3)
        p.line('#ecf3e7',1,0,y,900,y)
    for x in range(8,925,65):
        p.box('#74817b',x,354,x+6,399)
        p.box('#ecebe1',x,354,x+2,399)
        p.box('#637574',x-2,353,x+8,357)
    for x in (17+seed*8,873-seed*9):
        p.tree(x,419,1.36,r)
        p.box('#999c8d',x-104,396,x+96,437)
        p.box('#ded9c6',x-104,396,x+96,401)
        for i in range(62):
            p.dot(r.choice(['#488264','#689652','#7b9952','#a2b468']),x+r.randint(-104,98),r.randint(372,387),r.randint(5,14))
    p.poly((29,57,66,27),0,425,117,434,211,506,0,491)
    p.poly((29,57,66,27),739,439,900,428,900,537)
    return img


def render(point:dict, variant:str='reference') -> Image.Image:
    """按点位绘制效果图或可复现的模拟打卡样例，返回 900×600 RGB。"""
    if variant not in ('reference','match','wrong'):
        raise ValueError('未知样例类型')
    idx=str(point['id']).zfill(2)
    num=int(idx)
    kind=point['kind']
    name=point['name']
    wrong=variant=='wrong'
    color=point['color']
    if wrong:
        color=SWAP[color]
    c, accent=PALETTE[color]
    text=INK if color=='yellow' else WHITE
    dark, shade, light=mix(c,INK,.54),mix(c,INK,.27),mix(c,WHITE,.23)
    img=landscape(num%4).copy()
    p=Drawing(img,0 if variant=='reference' else (8 if num%2 else -10),0 if variant=='reference' else 5)
    title='江岸生活节' if not wrong else '江岸市集'
    def wave(x,y,w,h,cycle=1.3):
        if wrong:
            for i in range(6):
                v=x+i*w/6
                p.poly(shade if i%2 else light,v,y+h,v+w/6,y,v+w/6,y+h)
            return
        for i,fill in enumerate((light,shade,dark)):
            pts=[]
            for j in range(81):
                t=j/80
                pts.extend([x+t*w, y+h*(.31+.2*i+.22*sin(cycle*t*2*pi+i+num*.65))])
            p.poly(fill,*pts,x+w,y+h,x,y+h)
    def logo(x,y,k):
        p.dot(accent,x,y-4*k,13*k)
        for j in range(3):
            a=y+k*(2+6*j)
            p.line(text,3*k,x-22*k,a,x-8*k,a-4*k,x+7*k,a,x+22*k,a-4*k)
    def panel(x,y,w,h,d=18):
        p.poly(dark,x+w,y,x+w+d,y-9,x+w+d,y+h-10,x+w,y+h)
        p.poly(light,x,y,x+d,y-9,x+w+d,y-9,x+w,y)
        p.box(c,x,y,x+w,y+h)
    def ground(x,w):
        p.poly((31,54,64,49),x,512,x+102,456,x+w+105,456,x+w,512)
        for i in range(5):
            p.dot((24,40,48,20),x+w/2,508,w/2+15-2*i,15-i*2)
    def foot(x,w):
        p.poly('#8e9999',x-12,503,x+12,493,x+w+29,493,x+w+6,503)
        p.box('#3a4f54',x-12,503,x+w+6,514)
        p.poly('#273b3c',x+w+6,503,x+w+29,493,x+w+29,504,x+w+6,514)
    if kind=='arch':
        ground(118,641)
        for cx in [118,655]:
            foot(cx,100)
            panel(cx,174,100,329,26)
            wave(cx,347,100,156,.78)
            p.line(shade,7,cx,202,cx+100,202)
            logo(cx+50,271,1.33)
            p.text(text,cx+50,325,15,'JIANG AN',86)
        panel(100,64,676,140,26)
        p.dot(accent,690,130,49)
        wave(568,110,208,94,1.1)
        p.text(text,339,116,65,title,363,'zh')
        p.text(text,337,173,21,'R I V E R S I D E    2 0 2 6',390)
        p.line(text,2,147,91,147,181)
    elif kind=='sign':
        ground(254,384)
        foot(259,358)
        panel(260,66,350,437,28)
        p.text(text,292,111,20,'RIVERSIDE   /   26',239,anchor='lm')
        logo(551,110,1)
        p.line(text,1,292,148,578,148)
        p.text(text,435,193,43,name,296,'zh')
        p.text(text,353,299,86,idx,128)
        p.line(text,12,457,297,564,297)
        p.line(text,12,526,257,566,297,526,337)
        p.dot(accent,510,413,54)
        wave(260,374,350,129)
    elif kind=='backdrop':
        ground(112,656)
        for cx in (125,659):
            foot(cx,100)
        panel(108,96,660,407,24)
        logo(179,160,1.45)
        p.text(text,228,156,22,'RIVERSIDE     2026',296,anchor='lm')
        p.text(text,438,243,78,title,566,'zh')
        p.text(text,438,322,27,'武 汉   /   汉 口 江 滩',418,'zh')
        p.dot(accent,652,373,77)
        wave(108,340,660,163)
    elif kind=='booth':
        ground(156,559)
        for x in (184,676):
            p.box('#344f50',x,155,x+14,498)
            p.box('#dae6e1',x+2,155,x+6,498)
        p.box(shade,204,158,673,425)
        p.box(dark,204,164,673,230)
        logo(440,276,1.85)
        p.text(text,439,326,19,'R I V E R S I D E',266)
        p.poly(c,134,143,207,65,657,65,741,143)
        p.poly(light,134,143,207,65,269,65,220,143)
        p.poly(shade,652,143,610,65,657,65,741,143)
        p.box(c,134,143,741,211)
        p.line(light,2,134,144,741,144)
        p.text(text,437,174,40,name,438,'zh')
        for x in [174,692]:
            p.dot(accent,x,178,11)
        for x in [245,565]:
            p.box(WHITE,x,286,x+51,365)
            p.box(c,x+6,291,x+45,325)
            for i in (334,340,346):
                p.line('#506668',1,x+6,i,x+42,i)
        panel(165,373,534,139)
        wave(509,400,190,112)
        p.text(text,341,442,48,title,278,'zh')
        p.box('#fff5e1',153,359,712,373)
        p.box('#745b46',153,373,712,379)
    elif kind=='flag':
        for j,x in enumerate((154,358,562)):
            y=52+abs(1-j)*46
            ground(x,135)
            foot(x,130)
            p.box('#40565e',x,y-14,x+7,502)
            p.box('#dfebe9',x+2,y-14,x+4,502)
            p.dot('#3b5355',x+3,y-13,6)
            p.box('#344949',x,y-2,x+172,y+3)
            p.box(c,x+8,y,x+169,y+337)
            p.box(shade,x+8,y,x+13,y+337)
            logo(x+88,y+43,1.25)
            for i,ch in enumerate(title):
                p.text(text,x+88,y+91+i*39,36,ch,78,'zh')
            p.text(text,x+88,y+278,13,'R I V E R S I D E',138)
            wave(x+8,y+288,161,49,.85)
    else:
        raise ValueError('未知布置类型')
    if variant!='reference':
        p.box((25,31,48,12),-12,-12,W+12,H+12)
    return img.resize((W,H), Image.Resampling.LANCZOS)
