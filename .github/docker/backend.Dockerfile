# Turn2Opinion API, built by .github/workflows/images.yml with Project/backend as its folder. It lives here because
# .gitignore leaves every file named "Dockerfile" to the server.
#   docker build -f .github/docker/backend.Dockerfile Project/backend
# Settings come from the environment (mongodb, port, JWT_SECRET, ...). The code reads /src/public and /data: mount them as
# on the server today.
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
# "logs" is an empty file in the repository; the scripts write into a folder of that name
RUN rm -f logs && mkdir -p app/logs logs public uploads/social

FROM node:22-alpine
WORKDIR /src
ENV NODE_ENV=production port=3000
COPY --from=build /src ./
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.port||3000)+'/',()=>process.exit(0)).on('error',()=>process.exit(1))"
CMD ["node", "app/server.js"]
