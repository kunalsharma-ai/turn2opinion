# Turn2Opinion website with the member dashboard, built by .github/workflows/images.yml with Project/frontend-1 as its
# folder. It lives here because .gitignore leaves every file named "Dockerfile" to the server.
#   docker build -f .github/docker/website.Dockerfile Project/frontend-1
FROM node:24-alpine AS build
WORKDIR /frfs
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

# Serves the prerendered site; HTTPS is the gateway's part (nginx.conf explains it).
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /frfs/dist/client/ /usr/share/nginx/html/
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
