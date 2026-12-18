#!/bin/sh
set -e

echo "[api] Running Prisma migrations..."
npx prisma migrate deploy

if [ "${RUN_DEV_SEED}" = "true" ] && [ "${NODE_ENV}" != "production" ]; then
  echo "[api] Running idempotent development seed..."
  npm run db:seed
fi

echo "[api] Starting VocabStudy API..."
exec node dist/src/main.js

