# SAIG · 活动空间策划与现场验收

**[筑景 · 活动布置方案智能体 #26](zhujing/)**　·　[开幕式需求 PDF](zhujing/public/assets/opening.pdf)　·　[花园市集需求 PDF](zhujing/public/assets/market.pdf)

筑景负责需求解析、场地与点位规划、效果示意和物料报价。打开 [筑景演示与启动说明](zhujing/README.md) 查看两个模拟案例。下方为筑点的施工进度和现场验收工具。

---

# 筑点 v3.2.0 · 施工进度与现场验收打卡

[服务器部署](deploy/README.md) · [版本记录](CHANGELOG.md) · [本机操作说明](使用说明.txt) · [算法与引用](#模型来源算法与引用)

可在 Windows 项目电脑或团队独立服务器运行的现场验收工具。负责人在场地俯视图上标点、配置验收要求，师傅用手机按点位拍照。总览和报表显示已完成、缺项、效果图不符、待复核四种状态。

![汉口江滩演示项目的施工总览，20 个模拟点位](docs/overview.png)

## 选择运行方式

| 方式 | 启动 | 数据位置 |
| --- | --- | --- |
| Windows 本机与项目内网 | 首次运行 `首次安装并启动.cmd`，之后双击 `启动筑点.cmd` | 项目电脑的 `data/project.sqlite3` |
| Linux 独立服务器 | 配好域名和 Docker 后执行 `sh deploy/start.sh 你的域名`，详见 [部署手册](deploy/README.md) | 服务器的 SQLite 数据卷 |

服务器版将 [网页静态资源](public/) 与 [Python API](hosted.py) 分开部署，共用同一个 HTTPS 域名。管理员用独立密钥登录，手机扫码后按角色访问。两种方式的数据独立，部署包不包含现有项目的照片和记录。

## 用演示项目验证

1. 启动后打开本机页面，选择“江岸生活节”演示项目。初始状态为 12 个完成、5 个缺项、3 个效果图不符，完成率为 60%。
2. 在 A 区选择 01 号主入口门楼，点“错色示例”。在样例中，红色门楼与松石绿色效果图的相似度为 35%，系统标记为不符，完成率保持 60%。
3. 在同一点位点“合格示例”模拟整改复拍。相似度为 93%，完成率升至 65%。打开“进度报表”导出 Excel，核对剩余 4 个缺项和 3 个不符。
4. 新建项目，上传 [8 个圆形色标的练习图](docs/site-plan.png)，选择“识别色标”，核实位置后点“添加所选”。也可以从 PDF 选页、手动标注、拖动编号并按编号批量配图。

示例地图以武汉汉口江滩一期为背景。20 处设施、坐标和打卡内容均为模拟数据，图面用于演示。见 [地图说明](work/map-sources.md)。

## Windows 从源码启动

**Windows 一键安装**　解压后双击 [首次安装并启动.cmd](首次安装并启动.cmd)。便携版优先使用自带的 Python。源码版需要先安装 [Python 3.12 x64](https://www.python.org/downloads/windows/)，首次运行会在项目目录创建 `.venv` 并联网安装依赖。之后双击 `启动筑点.cmd` 即可离线使用。

也可以在包含 `server.py` 的目录打开 PowerShell 手动安装。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -X utf8 launcher.py
```

在项目电脑访问 [本机工作台](http://127.0.0.1:8628/)。关闭浏览器后服务仍会运行，收工请双击 `停止服务.cmd`。

## 现场使用

- **负责人**在“项目管理”中创建项目，上传 JPG、PNG、WebP 或 PDF。可设置统一提示和逐点提示。场地图、效果图和演示样例可替换。
- **本机版师傅**与项目电脑连接同一可信 Wi-Fi。负责人打开“手机接入”，选择电脑的局域网地址并开启接入。师傅扫描打卡二维码，选点位、拍照、确认使用，照片自动提交。手机请使用二维码中的地址。
- **服务器版成员**从管理员处获取邀请，扫码或打开项目链接即可进入。项目邀请最长有效 8 小时，切换邀请或关闭接入会撤销旧链接。
- **复核和交付**由本机负责人或服务器管理员查看对照图并复核。只读入口提供进度和无照片的 Excel。验收进度按已完成数除以当前项目点位数计算，重拍替换该点位的最新记录。

## 模型来源、算法与引用

**模型来源不适用。** 当前版本没有接入大语言模型、预训练视觉模型、外部模型权重或第三方推理 API。识别逻辑由本项目代码实现，运行时直接比较参考图和现场照片，不需要模型密钥。照片只送到所连接的项目服务，文字提示供人工核对。

| 功能 | 算法、实现及参考资料 |
| --- | --- |
| 照片比对 | [vision.py](vision.py) 用 [Pillow](https://pillow.readthedocs.io/en/stable/) 做方向校正、缩放与 HSV 转换，用 [NumPy](https://numpy.org/doc/stable/) 对齐图像、比较色相分布、色块位置和边缘。 |
| 判定与复核 | [vision.py 中的 compare](vision.py#L147) 根据画质、单项阈值和综合分判定。色彩 36%、布局 32%、轮廓 32% 为项目自设评分系数，相似度不能解释为识别准确率或置信概率。缺少效果图或画质不足时安排复核。 |
| 俯视图色标 | [public/plan.js](public/plan.js#L22) 通过 [Canvas 像素读取](https://developer.mozilla.org/zh-CN/docs/Web/API/CanvasRenderingContext2D/getImageData)、色相筛选和八邻域连通域分析提取圆形候选点，由负责人确认。 |
| PDF 与二维码 | [planpdf.py](planpdf.py) 用 [pypdfium2](https://pypdfium2.readthedocs.io/en/stable/) 在项目服务内渲染选中页。[server.py](server.py) 用 [ReportLab](https://docs.reportlab.com/) 编码邀请二维码。 |
| 数据与样例 | [SQLite](https://docs.python.org/3.12/library/sqlite3.html) 保存项目和照片。[art.py](art.py) 与 [prepare.py](prepare.py) 绘制模拟素材，未使用真实现场拍摄数据训练或评估模型。[地图说明](work/map-sources.md) 列明四处地理资料出处。 |

依赖版本范围见 [requirements.txt](requirements.txt)。照片清晰度、光线、遮挡和拍摄角度会改变结果。尺寸、固定强度和现场安全需由专业人员核验。

## 项目隐私

仓库只包含源代码、程序绘制的样例、模板及模拟演示截图。照片与打卡记录仅限项目内部使用，保存到所选部署的数据库中。请勿将数据目录、备份、密钥或项目邀请提交至仓库。数据库文件未另行加密，需保护设备与存储卷。本机版的局域网接入使用 HTTP，仅限可信项目内网，二维码和链接只发给对应角色，结束后关闭接入。请勿将本机管理端直接暴露到公网。

## 源码与回归测试

- [server.py](server.py) 处理项目业务和本机接入，[launcher.py](launcher.py) 启动 Windows 工作台。[hosted.py](hosted.py) 为服务器单独提供认证和 API 入口。
- `public/` 包含手机界面、总览、地图标注和项目配置。
- `vision.py` 负责图像比对，`planpdf.py` 在本机转换 PDF，`report.py` 使用 `progress.xlsx` 作为报表模板。
- `samples/` 中的三组样例由 `art.py` 与 `prepare.py` 生成。重新运行 `prepare.py` 会覆盖对应样例。

[VERSION](VERSION) 是版本号来源。可访问本机 [/health](http://127.0.0.1:8628/health) 查看运行版本。以下命令在项目根目录执行，第一条检查依赖和交付文件，第二条运行隔离测试。

```powershell
.\.venv\Scripts\python.exe -B -X utf8 doctor.py
.\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s work -p "test_*.py"
```
