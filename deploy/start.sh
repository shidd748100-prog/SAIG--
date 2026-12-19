#!/bin/sh
# 筑点 3.2.0 — Linux, Docker Compose v2, one HTTPS hostname.
set +x
set -eu
umask 077
export LC_ALL=C
CDPATH='' cd "$(dirname "$0")/.."

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}
[ "$#" -le 1 ] || fail '用法: sh deploy/start.sh [域名]'
[ ! -L .env ] || fail '.env 必须是普通文件。'
domain=${1:-}
if [ -e .env ]; then
    [ -f .env ] || fail '.env 必须是普通文件。'
    saved=$(sed -n 's/^ZHUDIAN_DOMAIN=//p' .env | tr -d '\r')
    [ -z "$domain" ] || [ "$domain" = "$saved" ] || fail '域名与已有 .env 不符。若要切换站点，请先核实并更新 ZHUDIAN_DOMAIN。'
    domain=$saved
fi
case "$domain" in
    ''|*[!a-z0-9.-]*|.*|*.|*..*|*.localhost)
        fail '请输入小写域名，例如 sh deploy/start.sh site.example.com，不含协议、端口或路径。' ;;
esac
printf '%s\n' "$domain" | awk -F. '
    NF < 2 || length($0) > 253 || $NF !~ /[a-z]/ { exit 1 }
    { for (i = 1; i <= NF; i++) if (length($i) > 63 || $i ~ /^-|-$|^$/) exit 1 }
' || fail '请提供有效的站点域名，不能使用 IP。'

docker compose version >/dev/null 2>&1 || fail '需要 Docker Engine 和 Docker Compose v2（支持 up --wait）。'
security=$(docker info --format '{{json .SecurityOptions}}') || fail '无法访问 Docker 服务，请检查运行状态及当前用户权限。'
if [ ! -e .env ]; then
    (set -C; printf 'ZHUDIAN_DOMAIN=%s\n' "$domain" > .env)
fi
[ ! -L .secrets ] || fail '.secrets 必须是本机私有目录。'
mkdir -p .secrets
chmod 0700 .secrets
key=.secrets/admin_key
[ ! -L "$key" ] || fail '管理员密钥必须是普通文件。'
if [ ! -e "$key" ]; then
    command -v openssl >/dev/null || fail '首次生成密钥需要 OpenSSL。'
    (set -C; openssl rand -hex 32 > "$key")
fi
[ -f "$key" ] || fail '管理员密钥必须是普通文件。'
awk 'NR != 1 || length($0) < 32 || length($0) > 96 || /[^A-Za-z0-9_-]/ { exit 1 }
     END { if (NR != 1) exit 1 }' "$key" || fail '现有管理员密钥格式错误，未覆盖。请检查 .secrets/admin_key。'
# Compose bind-mounts the secret file. Keep the parent directory owner-only.
chmod 0440 "$key"
case "$security" in
    *rootless*) ZHUDIAN_SECRET_GID=0 ;;
    *) ZHUDIAN_SECRET_GID=$(stat -c '%g' "$key") ;;
esac
ZHUDIAN_DOMAIN=$domain
export ZHUDIAN_DOMAIN ZHUDIAN_SECRET_GID
compose() {
    docker compose --env-file .env -f compose.yaml "$@"
}
compose config --quiet
compose up --build --detach --wait --wait-timeout 180

printf '容器已启动。请在服务器上妥善保管 %s/%s，切勿提交到仓库或发送给他人。\n' "$PWD" "$key"
printf '站点 https://%s/\n' "$domain"
if command -v curl >/dev/null; then
    # The first ACME certificate may take a moment to issue.
    n=0
    until curl -fs --max-time 5 "https://$domain/health" | grep -Eq '"hosted"[[:space:]]*:[[:space:]]*true'; do
        n=$((n + 1))
        [ "$n" -lt 15 ] || fail 'HTTPS 检查尚未通过，容器保持运行。请核对 DNS、80/443 端口和 docker compose logs web。'
        sleep 4
    done
    printf '%s\n' 'HTTPS 健康检查通过。'
else
    printf '未找到 curl。请自行在浏览器验证 https://%s/health\n' "$domain"
fi
