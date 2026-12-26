#!/bin/sh
set -e

echo "Applying Prisma migrations..."
./apps/api/node_modules/.bin/prisma migrate deploy --schema=apps/api/prisma/schema.prisma

echo "Running idempotent seed..."
node apps/api/dist/db/seed.js

echo "Starting Krikbuzz API..."
exec node apps/api/dist/server.js
