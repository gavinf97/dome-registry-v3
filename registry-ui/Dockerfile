# Build from the repository root:
#   docker build -f registry-ui/Dockerfile -t registry-ui .
FROM node:24-alpine AS build
WORKDIR /app/registry-ui
COPY registry-ui/package.json registry-ui/package-lock.json ./
RUN npm ci
COPY registry-ui/ ./
RUN npx ng build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY registry-ui/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/registry-ui/dist/registry-ui/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget --quiet --spider http://127.0.0.1:8080/index.html || exit 1
