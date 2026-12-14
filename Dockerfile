FROM node:24-trixie-slim

ENV NODE_ENV=production \
    LD_LIBRARY_PATH=/opt/host-libs:/opt/host-libs/blas:/opt/host-libs/lapack:/opt/host-libs/pulseaudio \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    HOME=/data \
    CODEX_HOME=/data/codex \
    WATCH_CODEX_HOME=/data/codex \
    WATCH_AGY_HOME=/data/agy \
    WATCH_CLAUDE_HOME=/data/claude \
    WATCH_DATA_DIR=/data/state

WORKDIR /app
COPY package.json package-lock.json ./
COPY audio-runtime/package.json ./audio-runtime/
ARG WATCH_AUDIO_RUNTIME=false
# Main application packages are supplied by the read-only host node_modules mount.
RUN mkdir -p /app/node_modules /opt/host-openai /opt/host-agy-bin /opt/host-anthropic /ms-playwright \
    && ln -s /opt/host-openai/codex/bin/codex.js /usr/local/bin/codex \
    && ln -s /opt/host-agy-bin/agy /usr/local/bin/agy \
    && ln -s /opt/host-anthropic/claude-code/bin/claude.exe /usr/local/bin/claude

# Opt in at build time; no model downloads or change to existing runtime settings.
RUN if [ "$WATCH_AUDIO_RUNTIME" = "true" ]; then \
      npm install --prefix audio-runtime --omit=dev --no-audit --no-fund \
      && rm -rf /root/.npm; \
    fi

RUN groupadd --gid 10001 watchvideo \
    && useradd --uid 10001 --gid watchvideo --home-dir /data --no-create-home --shell /usr/sbin/nologin watchvideo \
    && mkdir -p /data/state /data/codex /data/agy /data/claude /data/auth \
    && chown -R watchvideo:watchvideo /data
COPY lib ./lib
COPY scripts ./scripts
COPY deploy/container-entrypoint.sh /usr/local/bin/watch-video-entrypoint
RUN chmod 0555 /usr/local/bin/watch-video-entrypoint \
    && chmod -R go-w /app

USER 10001:10001
ENTRYPOINT ["/usr/local/bin/watch-video-entrypoint"]
CMD ["node", "scripts/start.mjs"]
