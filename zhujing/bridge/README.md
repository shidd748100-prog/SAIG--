# 筑点本机导入版

在完整 SAIG-- 仓库根目录运行。使用已安装筑景依赖的 Python 3.12，另需仓库根目录 requirements.txt 中的筑点依赖。

```powershell
.\zhujing\.venv\Scripts\python.exe -m pip install -r .\requirements.txt
.\zhujing\.venv\Scripts\python.exe -B -X utf8 .\zhujing\bridge\start.py
```

也可将上述解释器路径替换为已安装依赖的 Python 3.12。保持终端开启，访问 [本机筑点](http://127.0.0.1:8628/)。如 8628 已被原版占用，可先关闭原版，或在启动命令末尾加 `--port 18668`，改用文件导入。

1. 在筑景复核并确认方案。默认端口下可点“发送到筑点”。也可以导出 .zhudian.json 文件，在筑点“项目管理”点“导入筑景点位图”选取该文件。
2. 每次导入均创建独立施工项目。核对编号和位置，在“验收要求”补充点位参考图。未配图的点位打卡后需人工复核。
3. 按 Ctrl+C 停止。兼容版项目与照片保存在本目录 data/，请仅在项目内部保存与备份。

启动器校验仓库内筑点 3.2.0 的五个源文件，在临时目录应用导入补丁。仓库原有筑点代码、原版项目与照片保持不变。仅本机负责人可导入。

