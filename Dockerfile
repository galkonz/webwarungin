FROM node:24-slim

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATABASE_PATH=/data/warungin.sqlite
ENV BACKUP_DIR=/data/backups
ENV TRUST_PROXY=true
ENV COOKIE_SECURE=true

WORKDIR /app

COPY package.json ./
COPY db ./db
COPY server ./server
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p /data/backups && chown -R node:node /app /data

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
