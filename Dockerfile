# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm AS api
LABEL org.opencontainers.image.version="3.2.0"
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app
# PDFium needs the C++ runtime, and floor plans can reference Chinese fonts.
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o 10001 -g 10001 /data \
    && install -d -m 0755 /app/public /app/samples
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: -r requirements.txt \
    && python -c "import numpy, PIL, pypdfium2, reportlab"
COPY --chmod=0644 server.py hosted.py vision.py planpdf.py report.py VERSION progress.xlsx ./
COPY --chmod=0644 public/points.json ./public/
COPY --chmod=0644 samples/*.jpg ./samples/
USER 10001:10001
RUN python -B -c "import pathlib, os, server, planpdf; compile(pathlib.Path('hosted.py').read_bytes(), 'hosted.py', 'exec'); assert os.access('/data', os.W_OK); assert len(server.POINTS) == 20; assert len(list(pathlib.Path('samples').glob('*.jpg'))) == 60"
CMD ["python", "-B", "-X", "utf8", "hosted.py"]

FROM caddy:2-alpine AS web
LABEL org.opencontainers.image.version="3.2.0"
USER root
# A fresh copy strips the stock capability for binding privileged ports.
RUN cp /usr/bin/caddy /usr/bin/caddy-unprivileged && mv /usr/bin/caddy-unprivileged /usr/bin/caddy \
    && mkdir -p /data/caddy /config/caddy /srv/zhudian \
    && chown -R 10002:10002 /data /config \
    && chmod 0700 /data /config
COPY --chmod=0644 deploy/Caddyfile /etc/caddy/Caddyfile
COPY --chmod=0644 public/*.js public/*.css public/*.svg public/index.html /srv/zhudian/
USER 10002:10002
RUN ZHUDIAN_DOMAIN=site.example.com caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
