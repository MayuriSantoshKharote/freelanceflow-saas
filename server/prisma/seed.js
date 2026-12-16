const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { prisma } = require('../src/lib/prisma');
const {
  readSeedFile,
  mapClientData,
  mapProjectData,
  mapTaskData,
  mapTimeLogData,
} = require('../src/lib/sampleLoader');

const BCRYPT_ROUNDS = 12;

function toSeedEmail(userRow) {
  const slug = userRow.displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return `${slug}.${userRow.id.toLowerCase()}@example.invalid`;
}

async function seedDatabase() {
  const seed = readSeedFile();
  const userIdMap = new Map();
  const clientIdMap = new Map();
  const projectIdMap = new Map();

  for (const u of seed.users || []) {
    const id = `seed-${u.id.toLowerCase()}`;
    const email = toSeedEmail(u);
    userIdMap.set(u.id, id);

    const existing = await prisma.user.findUnique({
      where: { id },
      select: { id: true },
    });

    if (existing) {
      await prisma.user.update({
        where: { id },
        data: { name: u.displayName, email },
      });
    } else {
      const secret = process.env.DEMO_SEED_PASSWORD || crypto.randomBytes(16).toString('hex');
      const passwordHash = await bcrypt.hash(secret, BCRYPT_ROUNDS);
      await prisma.user.create({
        data: {
          id,
          email,
          name: u.displayName,
          passwordHash,
          plan: 'FREE',
        },
      });
      if (!process.env.DEMO_SEED_PASSWORD) {
        console.log(`Created seeded lab user ${email} (${id}) with generated one-time password.`);
      }
    }
  }

  for (const c of seed.clients || []) {
    const id = `seed-${c.id.toLowerCase()}`;
    const ownerId = userIdMap.get(c.ownerId);
    if (!ownerId) continue;
    clientIdMap.set(c.id, id);

    const data = mapClientData(c, ownerId);
    await prisma.client.upsert({
      where: { id },
      create: { id, ...data },
      update: {
        name: data.name,
        email: data.email,
        defaultRateMinor: data.defaultRateMinor,
        currency: data.currency,
      },
    });
  }

  for (const p of seed.projects || []) {
    const id = `seed-${p.id.toLowerCase()}`;
    const ownerId = userIdMap.get(p.ownerId);
    const clientId = clientIdMap.get(p.clientId);
    if (!ownerId || !clientId) continue;
    projectIdMap.set(p.id, id);

    const data = mapProjectData(p, ownerId, clientId);
    await prisma.project.upsert({
      where: { id },
      create: { id, ...data },
      update: {
        title: data.title,
        budgetMinor: data.budgetMinor,
      },
    });
  }

  for (const t of seed.tasks || []) {
    const id = `seed-${t.id.toLowerCase()}`;
    const ownerId = userIdMap.get(t.ownerId);
    const projectId = projectIdMap.get(t.projectId);
    if (!ownerId || !projectId) continue;

    const data = mapTaskData(t, ownerId, projectId);
    await prisma.task.upsert({
      where: { id },
      create: { id, ...data },
      update: {
        title: data.title,
        dueDate: data.dueDate,
      },
    });
  }

  const timeLogs = seed.timeLogs || [];
  for (let i = 0; i < timeLogs.length; i += 1) {
    const tl = timeLogs[i];
    const id = `seed-${tl.id.toLowerCase()}`;
    const ownerId = userIdMap.get(tl.ownerId);
    const projectId = projectIdMap.get(tl.projectId);
    if (!ownerId || !projectId) continue;

    const data = mapTimeLogData(tl, ownerId, projectId, i);
    await prisma.timeLog.upsert({
      where: { id },
      create: { id, ...data },
      update: {
        durationSeconds: data.durationSeconds,
        hourlyRateMinorSnapshot: data.hourlyRateMinorSnapshot,
        currencySnapshot: data.currencySnapshot,
      },
    });
  }

  console.log('Seed completed idempotently.');
}

if (require.main === module) {
  seedDatabase()
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

module.exports = { seedDatabase };
