const fs = require('node:fs');
const path = require('node:path');
const { prisma } = require('./prisma');
const { AppError } = require('./errors');

const SEED_PATH = path.resolve(__dirname, '../../../data/seed.json');
const FREE_CLIENT_LIMIT = 2;
const DEFAULT_SAMPLE_LOG_START = new Date('2025-04-01T09:00:00.000Z');

function readSeedFile() {
  const raw = fs.readFileSync(SEED_PATH, 'utf8');
  return JSON.parse(raw);
}

function mapClientData(clientRow, ownerId) {
  return {
    ownerId,
    name: clientRow.name,
    email: clientRow.contact,
    phone: null,
    defaultRateMinor: clientRow.hourlyRateMinor,
    currency: clientRow.currency || 'USD',
  };
}

function mapProjectData(projectRow, ownerId, clientId) {
  return {
    ownerId,
    clientId,
    title: projectRow.title,
    description: 'Sample project imported from starter seed data',
    status: 'ACTIVE',
    budgetMinor: projectRow.budgetMinor,
  };
}

function mapTaskData(taskRow, ownerId, projectId) {
  return {
    ownerId,
    projectId,
    title: taskRow.title,
    dueDate: taskRow.dueDate ? new Date(`${taskRow.dueDate}T00:00:00.000Z`) : null,
    isCompleted: false,
  };
}

function mapTimeLogData(logRow, ownerId, projectId, index = 0) {
  const startedAt = new Date(DEFAULT_SAMPLE_LOG_START.getTime() + index * 3600 * 1000);
  const endedAt = new Date(startedAt.getTime() + logRow.durationSeconds * 1000);

  return {
    ownerId,
    projectId,
    taskId: null,
    description: 'Sample unbilled work session',
    startedAt,
    endedAt,
    durationSeconds: logRow.durationSeconds,
    hourlyRateMinorSnapshot: logRow.hourlyRateMinor,
    currencySnapshot: logRow.currency || 'USD',
    invoiceId: null,
  };
}

// Upsert U1's sample rows from data/seed.json under the current user's ownerId
async function loadSampleDataForUser(ownerId) {
  const seed = readSeedFile();
  const sampleTenantId = 'U1';

  const sampleClients = (seed.clients || []).filter((c) => c.ownerId === sampleTenantId);
  const sampleProjects = (seed.projects || []).filter((p) => p.ownerId === sampleTenantId);
  const sampleTasks = (seed.tasks || []).filter((t) => t.ownerId === sampleTenantId);
  const sampleTimeLogs = (seed.timeLogs || []).filter((tl) => tl.ownerId === sampleTenantId);

  const clientIdMap = new Map(
    sampleClients.map((c) => [c.id, `sample-${ownerId}-${c.id.toLowerCase()}`])
  );
  const projectIdMap = new Map(
    sampleProjects.map((p) => [p.id, `sample-${ownerId}-${p.id.toLowerCase()}`])
  );

  return prisma.$transaction(async (tx) => {
    const owner = await tx.user.findUnique({
      where: { id: ownerId },
      select: { id: true, plan: true },
    });

    if (!owner) {
      throw new AppError(401, 'Authenticated user no longer exists', 'UNAUTHORIZED');
    }

    const sampleClientIds = Array.from(clientIdMap.values());
    const otherClientCount = await tx.client.count({
      where: {
        ownerId,
        id: { notIn: sampleClientIds },
      },
    });

    if (owner.plan === 'FREE' && otherClientCount + sampleClients.length > FREE_CLIENT_LIMIT) {
      throw new AppError(
        403,
        'Free plan is limited to 2 clients. Remove existing clients or upgrade to Pro before loading sample data.',
        'PLAN_LIMIT_EXCEEDED'
      );
    }

    for (const c of sampleClients) {
      const id = clientIdMap.get(c.id);
      const data = mapClientData(c, ownerId);
      await tx.client.upsert({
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

    for (const p of sampleProjects) {
      const id = projectIdMap.get(p.id);
      const mappedClientId = clientIdMap.get(p.clientId);
      const data = mapProjectData(p, ownerId, mappedClientId);
      await tx.project.upsert({
        where: { id },
        create: { id, ...data },
        update: {
          title: data.title,
          budgetMinor: data.budgetMinor,
        },
      });
    }

    for (const t of sampleTasks) {
      const id = `sample-${ownerId}-${t.id.toLowerCase()}`;
      const mappedProjectId = projectIdMap.get(t.projectId);
      const data = mapTaskData(t, ownerId, mappedProjectId);
      await tx.task.upsert({
        where: { id },
        create: { id, ...data },
        update: {
          title: data.title,
          dueDate: data.dueDate,
        },
      });
    }

    for (let i = 0; i < sampleTimeLogs.length; i += 1) {
      const tl = sampleTimeLogs[i];
      const id = `sample-${ownerId}-${tl.id.toLowerCase()}`;
      const mappedProjectId = projectIdMap.get(tl.projectId);
      const data = mapTimeLogData(tl, ownerId, mappedProjectId, i);
      await tx.timeLog.upsert({
        where: { id },
        create: { id, ...data },
        update: {
          durationSeconds: data.durationSeconds,
          hourlyRateMinorSnapshot: data.hourlyRateMinorSnapshot,
          currencySnapshot: data.currencySnapshot,
        },
      });
    }

    return {
      clients: sampleClients.length,
      projects: sampleProjects.length,
      tasks: sampleTasks.length,
      timeLogs: sampleTimeLogs.length,
    };
  });
}

module.exports = {
  readSeedFile,
  mapClientData,
  mapProjectData,
  mapTaskData,
  mapTimeLogData,
  loadSampleDataForUser,
};
