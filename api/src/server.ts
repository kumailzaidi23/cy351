import { app } from './app';
import { config } from './config';
import { prisma } from './db';
import { redis } from './redis';
import { scheduleSettlement } from './modules/merchant/settlement.job';

scheduleSettlement(config.settlementIntervalMs);

const server = app.listen(config.port, () => {
  console.log(`Finora API listening on :${config.port}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
