# The world and its 3D view in one: see "With Docker" in README.md.

FROM node:24-slim AS page
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npx vite build

FROM python:3.13-slim AS program
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
# What it needs changes less often than the simulation itself.
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY config ./config
COPY src ./src
RUN uv sync --frozen --no-dev

# Only what is needed to run it, without the tools that made it.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PATH=/app/.venv/bin:$PATH
WORKDIR /app
COPY --from=program /app ./
COPY --from=page /app/frontend/dist ./frontend/dist
EXPOSE 8765
# Asked to stop, it first hands the world over to the page that is open, which keeps it.
ENTRYPOINT ["tonglands", "--host", "0.0.0.0", "--pages", "frontend/dist"]
