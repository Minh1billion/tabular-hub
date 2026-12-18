FROM python:3.11-slim AS builder

WORKDIR /code

RUN pip install --no-cache-dir --only-binary :all: "uv==0.13.12"

ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project --no-build

RUN /opt/venv/bin/python -c "import importlib.metadata as m; print('tabular-manner', m.version('tabular-manner'))"

FROM python:3.11-slim

WORKDIR /code

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --home-dir /code --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /code/.tm \
    && chown -R app:app /code

COPY --from=builder /opt/venv /opt/venv
COPY --chown=app:app app ./app
COPY --chown=app:app alembic ./alembic
COPY --chown=app:app alembic.ini ./
COPY --chown=app:app --chmod=755 entrypoint.sh ./

ENV PATH="/opt/venv/bin:${PATH}"
USER app

EXPOSE 8000

ENTRYPOINT ["./entrypoint.sh"]