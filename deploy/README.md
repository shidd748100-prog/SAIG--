# 筑点 v3.2.0 独立服务器部署

适用于单台 Linux 服务器、一个专用域名和一个项目团队。首次部署自带 20 点位模拟项目。仓库不提供已开通的云主机或在线访问地址。Windows 版可继续独立运行。

## 准备

- 服务器安装 Docker Engine、支持 `up --wait --wait-timeout` 的 Docker Compose v2、OpenSSL 和 curl。检查 `docker info`、`docker compose version`。
- 将专用域名的 A 记录指向服务器。仅在服务器具备 IPv6 连通性时添加 AAAA 记录。
- 允许外部通过 TCP 80 和 443 访问 Caddy。UDP 443 可用于 HTTP/3。若端口已被其他站点占用，请先安排独立入口，保留现有服务。
- 只将版本化源码传到服务器。请勿复制桌面工作目录、现场数据库、备份、个人凭据或照片。首次构建需要访问镜像仓库与软件包源。
- 确认团队允许把以后的项目照片存储在这台服务器上。服务为一个项目团队设计，不提供多租户或多实例共享存储。

## 启动与验证

在包含 `compose.yaml` 的源码根目录执行。将示例域名替换为已解析的真实域名。

```sh
sh deploy/start.sh site.example.com
```

脚本会核对域名、初始化本机配置和密钥、检查 Compose 配置、构建镜像并等待服务就绪。首次生成的 `.env` 保存域名，`.secrets/admin_key` 保存管理员登录密钥。以后在同一目录、同一系统账户下运行 `sh deploy/start.sh` 更新，保留现有密钥和命名卷。

1. 访问 `https://site.example.com/health`，确认 `ready` 和 `hosted` 为 true，`version` 为 3.2.0。浏览器访问站点首页应出现登录界面。匿名请求 `/api/state` 应返回 HTTP 401。
2. 管理员在可信终端从密钥文件取值，在网页中登录。请勿把密钥贴到聊天、工单、命令参数或 GitHub。关闭终端录屏及日志采集后再查看。
3. 在演示项目中打开“手机接入”，点击“开启项目邀请”。用独立的浏览器会话扫码并测试师傅、只读和配置入口。一个浏览器共享一个登录角色，测试不同角色时请用独立设备或浏览器配置文件。
4. 在 01 号门楼依次点错色与合格示例，核对完成率从 60% 变为 65%，然后导出 Excel。结束后关闭邀请，并在账户菜单退出登录。

## 网络和权限

[Compose 配置](../compose.yaml) 只发布 Web 服务端口。[Caddy 配置](Caddyfile) 提供白名单内的静态页面和 HTTPS，将 `/api/*` 与 `/health` 转发至内部服务 `api:8628`。管理员密钥通过文件只读挂载。请勿把 8628 或 8629 转发到公网。

| 入口 | 权限 |
| --- | --- |
| 项目管理员 | 管理所有项目，查看现场照片、复核、邀请和导出 |
| 师傅打卡 | 查看所邀项目的参考图和进度，按点位提交照片 |
| 负责人配置 | 配置当前项目的场地、点位、效果图和验收提示 |
| 负责人只读 | 查看进度，导出无照片报表 |

管理员和成员会话最长 8 小时。成员会话同时受项目邀请时限约束。每次只能开启一个项目的邀请。关闭或替换邀请会同时撤销相应成员的访问。管理员退出仅结束自己的当前会话。API 进程重启会清空所有会话和邀请。

## 保存、备份和更新

- `zhudian_data` 命名卷的 `/data/project.sqlite3` 存放项目、图纸和照片。Caddy 的证书和配置分别位于 `zhudian_caddy_data`、`zhudian_caddy_config`。独立部署不会同步桌面版数据库。
- 更新前请在服务器上做一次一致性备份。以下命令在运行中的 API 容器内调用 SQLite 在线备份，保存到数据卷，随后复制至源码目录外的受限目录。

```sh
umask 077
mkdir -p "$HOME/zhudian-backups"
docker compose exec -T api python -B -c 'import sqlite3 as s; a=s.connect("file:/data/project.sqlite3?mode=ro",uri=True); b=s.connect("/data/snapshot.sqlite3"); a.backup(b); assert b.execute("PRAGMA quick_check").fetchone()==("ok",); b.close(); a.close()' &&
docker compose cp api:/data/snapshot.sqlite3 "$HOME/zhudian-backups/zhudian-$(date +%Y%m%d-%H%M%S).sqlite3"
```

- 备份含照片，按项目规定限制访问、加密保存和到期清理。恢复前暂停写入，备份现有数据库，停止 API，用已验证的备份替换卷内数据库，确保 API UID 10001 可读写，然后重启核对项目和照片。不要在数据库运行时直接覆盖文件。
- 查看状态用 `docker compose ps`。停止用 `docker compose stop`。恢复或升级用 `sh deploy/start.sh`。不要删除命名卷或执行带 `-v` 的清理命令。
- 密钥轮换时在受控终端使用高强度随机值更换 `.secrets/admin_key`，保留文件权限。重新创建 API 容器以重新挂载新文件并令旧会话失效。不要只修改文件后继续使用原进程。
- 服务端入口依赖 `ZHUDIAN_SITE_URL`、`ZHUDIAN_DATA`、`ZHUDIAN_ADMIN_KEY_FILE`，由 Compose 注入。每个部署使用独立数据卷。不要将 Windows 版的 `server.py` 直接用作公网入口。

## 排查

- 启动检查失败时先运行 `docker compose ps`、`docker compose logs --tail 60 api web`，检查域名解析、证书签发、端口占用、镜像拉取和密钥文件读取权限。排查时不要公开粘贴凭据和项目日志。
- 若网页返回 403，请核对域名、HTTPS 及代理传入的 Host 和 Origin。若客户端提示邀请失效，请重新生成二维码。
- 官方参考资料包括 [Docker Compose 密钥](https://docs.docker.com/compose/how-tos/use-secrets/)、[Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https) 和 [SQLite 在线备份](https://docs.python.org/3.12/library/sqlite3.html#sqlite3.Connection.backup)。
