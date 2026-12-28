const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { idParamSchema } = require('../lib/validation');
const {
  MAX_SINGLE_LOG_SECONDS,
  assertNotFutureTimestamp,
  assertProjectAndTaskOwnership,
  assertNoTimeLogOverlap,
  formatTimeLog,
} = require('../lib/timeLogHelpers');

const router = express.Router();
router.use(requireAuth);

function parseDateValue(val, { endOfDayIfDateOnly = false } = {}) {
  const trimmed = val.trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  let parsed;
  if (isDateOnly) {
    parsed = new Date(
      endOfDayIfDateOnly ? `${trimmed}T23:59:59.999Z` : `${trimmed}T09:00:00.000Z`
    );
  } else {
    parsed = new Date(trimmed);
  }
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const dateInputSchema = z.string().trim().min(1).max(64).transform((val, ctx) => {
  const parsed = parseDateValue(val, { endOfDayIfDateOnly: false });
  if (!parsed) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date/timestamp' });
    return z.NEVER;
  }
  return parsed;
});

const filterDateSchema = (endOfDayIfDateOnly) =>
  z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return undefined;
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(val);
      const parsed = isDateOnly
        ? new Date(endOfDayIfDateOnly ? `${val}T23:59:59.999Z` : `${val}T00:00:00.000Z`)
        : new Date(val);
      if (Number.isNaN(parsed.getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid filter date' });
        return z.NEVER;
      }
      return parsed;
    });

const listTimeLogsQuerySchema = z.object({
  projectId: z.string().trim().min(1).max(128).optional(),
  clientId: z.string().trim().min(1).max(128).optional(),
  billed: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  from: filterDateSchema(false),
  to: filterDateSchema(true),
});

const positiveMinutesSchema = z
  .number()
  .finite('Duration must be finite')
  .positive('Duration must be greater than 0')
  .max(MAX_SINGLE_LOG_SECONDS / 60, 'Duration exceeds maximum allowed range');

const createManualLogSchema = z.object({
  projectId: z.string().trim().min(1, 'projectId is required').max(128),
  taskId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .optional()
    .nullable()
    .transform((v) => v ?? null),
  description: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : v ?? null)),
  startedAt: dateInputSchema.optional(),
  date: dateInputSchema.optional(),
  endedAt: dateInputSchema.optional(),
  durationMinutes: positiveMinutesSchema.optional(),
});

const updateManualLogSchema = z
  .object({
    projectId: z.string().trim().min(1).max(128).optional(),
    taskId: z.string().trim().min(1).max(128).nullable().optional(),
    description: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
    startedAt: dateInputSchema.optional(),
    endedAt: dateInputSchema.optional(),
    durationMinutes: positiveMinutesSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const logInclude = {
  project: {
    select: {
      id: true,
      title: true,
      clientId: true,
      client: {
        select: { id: true, name: true, currency: true },
      },
    },
  },
  task: {
    select: { id: true, title: true },
  },
};

function resolveManualTimeRange(input) {
  if (input.endedAt !== undefined && input.durationMinutes !== undefined) {
    throw new AppError(
      400,
      'Provide either endedAt or durationMinutes, not both',
      'AMBIGUOUS_TIME_RANGE'
    );
  }

  const startedAt = input.startedAt ?? input.date;
  if (!startedAt) {
    throw new AppError(
      400,
      'Either startedAt or date must be provided',
      'MISSING_START_TIME'
    );
  }

  let endedAt;
  let durationSeconds;

  if (input.endedAt !== undefined) {
    endedAt = input.endedAt;
    durationSeconds = Math.round((endedAt.getTime() - startedAt.getTime()) / 1000);
  } else if (input.durationMinutes !== undefined) {
    durationSeconds = Math.round(input.durationMinutes * 60);
    endedAt = new Date(startedAt.getTime() + durationSeconds * 1000);
  } else {
    throw new AppError(
      400,
      'Either endedAt or durationMinutes must be provided',
      'MISSING_END_OR_DURATION'
    );
  }

  if (
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds <= 0 ||
    durationSeconds > MAX_SINGLE_LOG_SECONDS ||
    endedAt.getTime() <= startedAt.getTime()
  ) {
    throw new AppError(
      400,
      'endedAt must be after startedAt with a positive finite duration',
      'INVALID_TIME_RANGE'
    );
  }

  assertNotFutureTimestamp(startedAt);
  assertNotFutureTimestamp(endedAt);

  return { startedAt, endedAt, durationSeconds };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listTimeLogsQuerySchema.parse(req.query);

    const timeLogs = await prisma.timeLog.findMany({
      where: {
        ownerId: req.user.id,
        endedAt: { not: null },
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.clientId ? { project: { clientId: query.clientId } } : {}),
        ...(query.billed !== undefined
          ? { invoiceId: query.billed ? { not: null } : null }
          : {}),
        ...((query.from || query.to)
          ? {
              startedAt: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lte: query.to } : {}),
              },
            }
          : {}),
      },
      orderBy: { startedAt: 'desc' },
      include: logInclude,
    });

    return res.status(200).json({
      timeLogs: timeLogs.map(formatTimeLog),
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createManualLogSchema.parse(req.body);
    const { startedAt, endedAt, durationSeconds } = resolveManualTimeRange(input);

    const created = await prisma.$transaction(async (tx) => {
      const { project } = await assertProjectAndTaskOwnership(
        tx,
        req.user.id,
        input.projectId,
        input.taskId
      );

      await assertNoTimeLogOverlap(tx, req.user.id, startedAt, endedAt);

      return tx.timeLog.create({
        data: {
          ownerId: req.user.id,
          projectId: project.id,
          taskId: input.taskId,
          description: input.description,
          startedAt,
          endedAt,
          durationSeconds,
          hourlyRateMinorSnapshot: project.client.defaultRateMinor,
          currencySnapshot: project.client.currency,
          invoiceId: null,
        },
        include: logInclude,
      });
    });

    return res.status(201).json({ timeLog: formatTimeLog(created) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const input = updateManualLogSchema.parse(req.body);

    if (input.endedAt !== undefined && input.durationMinutes !== undefined) {
      throw new AppError(
        400,
        'Provide either endedAt or durationMinutes, not both',
        'AMBIGUOUS_TIME_RANGE'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.timeLog.findFirst({
        where: { id, ownerId: req.user.id },
      });

      if (!existing) {
        throw new AppError(404, 'Time log not found', 'NOT_FOUND');
      }

      // Lock billed or active logs from manual edits
      if (existing.invoiceId !== null || existing.endedAt === null) {
        throw new AppError(
          409,
          'Cannot modify or delete a billed or active time log',
          'TIMELOG_IMMUTABLE'
        );
      }

      const targetProjectId = input.projectId ?? existing.projectId;
      const targetTaskId =
        input.taskId !== undefined
          ? input.taskId
          : input.projectId && input.projectId !== existing.projectId
          ? null
          : existing.taskId;

      let rateSnapshotUpdate = {};
      if (input.projectId !== undefined || input.taskId !== undefined) {
        const { project } = await assertProjectAndTaskOwnership(
          tx,
          req.user.id,
          targetProjectId,
          targetTaskId
        );
        if (input.projectId !== undefined && input.projectId !== existing.projectId) {
          rateSnapshotUpdate = {
            hourlyRateMinorSnapshot: project.client.defaultRateMinor,
            currencySnapshot: project.client.currency,
          };
        }
      }

      let timeUpdate = {};
      const timesChanged =
        input.startedAt !== undefined ||
        input.endedAt !== undefined ||
        input.durationMinutes !== undefined;

      if (timesChanged) {
        const newStartedAt = input.startedAt ?? existing.startedAt;
        let newEndedAt;
        let durationSeconds;

        if (input.durationMinutes !== undefined) {
          durationSeconds = Math.round(input.durationMinutes * 60);
          newEndedAt = new Date(newStartedAt.getTime() + durationSeconds * 1000);
        } else {
          newEndedAt = input.endedAt ?? existing.endedAt;
          durationSeconds = Math.round((newEndedAt.getTime() - newStartedAt.getTime()) / 1000);
        }

        if (
          !Number.isSafeInteger(durationSeconds) ||
          durationSeconds <= 0 ||
          durationSeconds > MAX_SINGLE_LOG_SECONDS ||
          newEndedAt.getTime() <= newStartedAt.getTime()
        ) {
          throw new AppError(
            400,
            'endedAt must be after startedAt with a positive finite duration',
            'INVALID_TIME_RANGE'
          );
        }

        assertNotFutureTimestamp(newStartedAt);
        assertNotFutureTimestamp(newEndedAt);

        await assertNoTimeLogOverlap(tx, req.user.id, newStartedAt, newEndedAt, existing.id);

        timeUpdate = {
          startedAt: newStartedAt,
          endedAt: newEndedAt,
          durationSeconds,
        };
      }

      return tx.timeLog.update({
        where: { id: existing.id },
        data: {
          projectId: targetProjectId,
          taskId: targetTaskId,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...rateSnapshotUpdate,
          ...timeUpdate,
        },
        include: logInclude,
      });
    });

    return res.status(200).json({ timeLog: formatTimeLog(updated) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.timeLog.findFirst({
        where: { id, ownerId: req.user.id },
        select: { id: true, invoiceId: true, endedAt: true },
      });

      if (!existing) {
        throw new AppError(404, 'Time log not found', 'NOT_FOUND');
      }

      // Lock billed or active logs from deletion
      if (existing.invoiceId !== null || existing.endedAt === null) {
        throw new AppError(
          409,
          'Cannot modify or delete a billed or active time log',
          'TIMELOG_IMMUTABLE'
        );
      }

      await tx.timeLog.delete({ where: { id: existing.id } });
    });

    return res.status(200).json({ ok: true });
  })
);

module.exports = router;
