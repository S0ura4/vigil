FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/db/package.json packages/db/
COPY apps/web/package.json apps/web/
RUN npm install --workspace @vigil/web --workspace @vigil/db --include-workspace-root=false --no-audit --no-fund
COPY packages/db packages/db
COPY apps/web apps/web
RUN npm -w @vigil/web run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
