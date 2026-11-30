# Built from the repository root: docker build -f registry-copilot/Dockerfile .
FROM python:3.13-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
COPY registry-copilot/requirements.txt /tmp/requirements.txt
# Wheels only, so nothing is compiled and no build script of a package runs.
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --only-binary :all: --require-hashes -r /tmp/requirements.txt \
 && /opt/venv/bin/python -m compileall -q /opt/venv \
 && /opt/venv/bin/pip uninstall -y pip

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=/opt/venv/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# The service installs nothing at run time.
RUN rm -rf /usr/local/lib/python3.13/site-packages/pip* /usr/local/lib/python3.13/ensurepip \
      /usr/local/bin/pip* \
 && groupadd --gid 1000 app && useradd --uid 1000 --gid 1000 --no-create-home --shell /usr/sbin/nologin app
COPY --from=build --chown=root:root /opt/venv /opt/venv
WORKDIR /app
COPY --chown=root:root registry-copilot/copilot ./copilot
COPY --chown=root:root registry-copilot/vendor ./vendor
# Checked against copilot/details.lock.json when the service starts.
COPY --chown=root:root schema/details ./schema/details
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=4 \
  CMD ["python", "-c", "import urllib.request as u; u.build_opener(u.ProxyHandler({})).open('http://127.0.0.1:8000/health', timeout=3)"]
CMD ["python", "-m", "copilot"]
