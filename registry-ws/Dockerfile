FROM node:24-alpine AS build
WORKDIR /app/registry-ws
COPY registry-ws/package.json registry-ws/package-lock.json ./
RUN npm ci
COPY registry-ws/ ./
COPY schema/ /app/schema/
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production PORT=3100
WORKDIR /app/registry-ws
COPY --from=build --chown=root:root /app/registry-ws/node_modules ./node_modules
COPY --from=build --chown=root:root /app/registry-ws/dist ./dist
COPY --from=build --chown=root:root /app/registry-ws/assets ./assets
COPY --from=build --chown=root:root /app/registry-ws/package.json ./
COPY --from=build --chown=root:root /app/schema /app/schema
USER node
EXPOSE 3100
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main"]
