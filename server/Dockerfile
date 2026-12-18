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

COPY --from=builder /opt/venv /opt/venv
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./
COPY entrypoint.sh ./

ENV PATH="/opt/venv/bin:${PATH}"
RUN chmod +x entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["./entrypoint.sh"]