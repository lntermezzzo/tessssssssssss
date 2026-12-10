FROM node:20-bookworm-slim

# better-sqlite3 butuh toolchain untuk compile native binding di ARM (STB Amlogic).
# Build tools dihapus lagi di layer yang sama supaya image tetap kecil.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev \
 && apt-get purge -y make g++ \
 && apt-get autoremove -y \
 && npm cache clean --force

COPY src ./src
COPY scripts ./scripts
COPY openapi.json ./openapi.json

RUN mkdir -p /app/data

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/index.js"]
