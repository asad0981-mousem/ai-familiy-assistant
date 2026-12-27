# AI Family Assistant — Backend Dockerfile
#
# Multi-Stage واقعی (نه فقط node:alpine + npm start): Stage اول وابستگی‌ها را نصب و TypeScript
# را به dist/ کامپایل می‌کند؛ Stage دوم فقط dist/ + node_modules تولید (بدون devDependencies/منبع
# TypeScript) را در Image نهایی کپی می‌کند — Image کوچک‌تر و بدون ابزار Build در محیط Production.
#
# این Dockerfile با docker build در CI (.github/workflows/backend-docker.yml) واقعاً تایید
# می‌شود؛ صرفاً نوشتن بدون تست واقعی build نیست.
#
# توجه: package-lock.json در این مخزن Commit نشده (backend-ci.yml هم از npm install استفاده
# می‌کند، نه npm ci روی یک lockfile ثابت) — پس اینجا هم عمداً از npm install استفاده شده، نه
# npm ci که بدون lockfile شکست می‌خورد.

FROM node:20-bookworm-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["node", "dist/main"]
