FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/db/package.json packages/db/
COPY apps/worker/package.json apps/worker/
RUN npm install --workspace @vigil/worker --workspace @vigil/db --include-workspace-root=false --no-audit --no-fund
COPY packages/db packages/db
COPY apps/worker apps/worker
ENV NODE_ENV=production
CMD ["npm", "-w", "@vigil/worker", "run", "start"]
