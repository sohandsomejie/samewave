FROM node:24-alpine AS build
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @samewave/server... build
RUN pnpm --filter @samewave/server deploy --legacy --prod /prod/server

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
WORKDIR /app
COPY --from=build --chown=node:node /prod/server ./
USER node
EXPOSE 3001
CMD ["node", "dist/index.js"]
