FROM node:22-bookworm-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS dependencies
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY app/package.json ./app/package.json
COPY desktop-app/package.json ./desktop-app/package.json
RUN pnpm install --filter hcp-crosswalk... --frozen-lockfile

FROM dependencies AS build
COPY app ./app
RUN pnpm --filter hcp-crosswalk build

FROM base AS runtime
ARG TARGETARCH
ARG BLAST_VERSION=2.17.0
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl libgomp1 libsqlite3-0 \
  && DETECTED_ARCH="${TARGETARCH:-$(dpkg --print-architecture)}" \
  && case "$DETECTED_ARCH" in \
       amd64) BLAST_ARCH="x64-linux" ;; \
       arm64) BLAST_ARCH="aarch64-linux" ;; \
       *) echo "Unsupported architecture: $DETECTED_ARCH" && exit 1 ;; \
     esac \
  && curl -fsSL "https://ftp.ncbi.nlm.nih.gov/blast/executables/blast+/${BLAST_VERSION}/ncbi-blast-${BLAST_VERSION}+-${BLAST_ARCH}.tar.gz" -o /tmp/blast.tar.gz \
  && tar -xzf /tmp/blast.tar.gz -C /opt \
  && ln -s "/opt/ncbi-blast-${BLAST_VERSION}+/bin/blastp" /usr/local/bin/blastp \
  && ln -s "/opt/ncbi-blast-${BLAST_VERSION}+/bin/makeblastdb" /usr/local/bin/makeblastdb \
  && rm -f /tmp/blast.tar.gz \
  && apt-get purge -y --auto-remove curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace/app
ENV NODE_ENV=production
ENV PORT=4317
ENV BLAST_THREADS=4
COPY --from=dependencies /workspace/node_modules /workspace/node_modules
COPY --from=dependencies /workspace/app/node_modules ./node_modules
COPY --from=build /workspace/app/dist ./dist
COPY --from=build /workspace/app/package.json ./package.json
COPY --from=build /workspace/app/serve.mjs ./serve.mjs

EXPOSE 4317
CMD ["node", "serve.mjs"]
