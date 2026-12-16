const { AppError } = require('./errors');
const { lineAmountMinor } = require('./money');

// Allow a 5 min buffer for minor clock drift
const CLOCK_SKEW_BUFFER_MS = 5 * 60 * 1000;
const MAX_SINGLE_LOG_SECONDS = 365 * 24 * 3600;

function assertNotFutureTimestamp(date, nowMs = Date.now()) {
  if (date.getTime() > nowMs + CLOCK_SKEW_BUFFER_MS) {
    throw new AppError(
      400,
      'Time log timestamps cannot be in the future',
      'FUTURE_TIMESTAMP_NOT_ALLOWED'
    );
  }
}

async function assertProjectAndTaskOwnership(tx, ownerId, projectId, taskId) {
  const project = await tx.project.findFirst({
    where: { id: projectId, ownerId },
    include: {
      client: {
        select: {
          id: true,
          name: true,
          defaultRateMinor: true,
          currency: true,
        },
      },
    },
  });

  if (!project) {
    throw new AppError(404, 'Project not found', 'NOT_FOUND');
  }

  let task = null;
  if (taskId !== undefined && taskId !== null) {
    task = await tx.task.findFirst({
      where: { id: taskId, projectId: project.id, ownerId },
      select: { id: true, title: true, projectId: true },
    });

    if (!task) {
      throw new AppError(404, 'Task not found for this project', 'NOT_FOUND');
    }
  }

  return { project, task };
}

// Half-open [start, end) check so back-to-back logs touching at a boundary don't clash
async function assertNoTimeLogOverlap(tx, ownerId, startedAt, endedAt, excludeId = null) {
  const existingLogs = await tx.timeLog.findMany({
    where: {
      ownerId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: {
      id: true,
      startedAt: true,
      endedAt: true,
    },
  });

  const newStartMs = startedAt.getTime();
  const newEndMs = endedAt ? endedAt.getTime() : Number.POSITIVE_INFINITY;

  for (const log of existingLogs) {
    const existingStartMs = log.startedAt.getTime();
    const existingEndMs = log.endedAt ? log.endedAt.getTime() : Number.POSITIVE_INFINITY;

    if (newStartMs < existingEndMs && newEndMs > existingStartMs) {
      throw new AppError(
        409,
        'Time log overlaps with an existing time entry',
        'TIMELOG_OVERLAP'
      );
    }
  }
}

function formatTimeLog(log) {
  const amountMinor =
    log.endedAt !== null && Number.isSafeInteger(log.durationSeconds) && log.durationSeconds >= 0
      ? lineAmountMinor(log.durationSeconds, log.hourlyRateMinorSnapshot)
      : 0;

  return {
    ...log,
    amountMinor,
  };
}

module.exports = {
  CLOCK_SKEW_BUFFER_MS,
  MAX_SINGLE_LOG_SECONDS,
  assertNotFutureTimestamp,
  assertProjectAndTaskOwnership,
  assertNoTimeLogOverlap,
  formatTimeLog,
};
