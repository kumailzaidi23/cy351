#!/bin/sh
set -e
node dist/prisma/seed.js
exec node dist/src/server.js
