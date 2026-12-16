const { PORT } = require('./config/env');
const { createApp } = require('./app');
const { prisma } = require('./lib/prisma');

const app = createApp();

const server = app.listen(PORT, () => {
  console.log(`FreelanceFlow API listening on http://localhost:${PORT}`);
});

async function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
