const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const {
  assertProjectAndTaskOwnership,
  assertNoTimeLogOverlap,
  formatTimeLog,
} = require('../lib/timeLogHelpers');

const router = express.Router();
router.use(requireAuth);

const startTimerSchema = z.object({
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
});

const stopTimerSchema = z
  .object({
    description: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
  })
  .optional();

const timerInclude = {
  project: {
    select: {
      id: true,
      title: true,
      clientId: true,
      client: {
        select: { id: true, name: true, defaultRateMinor: true, currency: true },
      },
    },
  },
  task: {
    select: { id: true, title: true },
  },
};

router.get(
  '/active',
  asyncHandler(async (req, res) => {
    const activeTimer = await prisma.timeLog.findFirst({
      where: { ownerId: req.user.id, endedAt: null },
      include: timerInclude,
    });

    return res.status(200).json({
      activeTimer: activeTimer ? formatTimeLog(activeTimer) : null,
      now: new Date().toISOString(),
    });
  })
);

router.post(
  '/start',
  asyncHandler(async (req, res) => {
    const input = startTimerSchema.parse(req.body);

    const activeTimer = await prisma.$transaction(async (tx) => {
      const existingActive = await tx.timeLog.findFirst({
        where: { ownerId: req.user.id, endedAt: null },
        select: { id: true },
      });

      if (existingActive) {
        throw new AppError(
          409,
          'An active timer is already running. Stop or discard it before starting another.',
          'ACTIVE_TIMER_EXISTS'
        );
      }

      const { project } = await assertProjectAndTaskOwnership(
        tx,
        req.user.id,
        input.projectId,
        input.taskId
      );

      const startedAt = new Date();
      await assertNoTimeLogOverlap(tx, req.user.id, startedAt, null);

      // Snapshot hourly rate so future client rate edits don't alter past logs
      return tx.timeLog.create({
        data: {
          ownerId: req.user.id,
          projectId: project.id,
          taskId: input.taskId,
          description: input.description,
          startedAt,
          endedAt: null,
          durationSeconds: 0,
          hourlyRateMinorSnapshot: project.client.defaultRateMinor,
          currencySnapshot: project.client.currency,
          invoiceId: null,
        },
        include: timerInclude,
      });
    });

    return res.status(201).json({
      activeTimer: formatTimeLog(activeTimer),
      now: new Date().toISOString(),
    });
  })
);

router.post(
  '/stop',
  asyncHandler(async (req, res) => {
    const input = stopTimerSchema.parse(req.body);

    const stopped = await prisma.$transaction(async (tx) => {
      const active = await tx.timeLog.findFirst({
        where: { ownerId: req.user.id, endedAt: null },
      });

      if (!active) {
        throw new AppError(404, 'No active timer is currently running', 'NO_ACTIVE_TIMER');
      }

      const endedAt = new Date();
      const durationSeconds = Math.max(
        1,
        Math.round((endedAt.getTime() - active.startedAt.getTime()) / 1000)
      );

      return tx.timeLog.update({
        where: { id: active.id },
        data: {
          endedAt,
          durationSeconds,
          ...(input && input.description !== undefined ? { description: input.description } : {}),
        },
        include: timerInclude,
      });
    });

    return res.status(200).json({ timeLog: formatTimeLog(stopped) });
  })
);

router.delete(
  '/active',
  asyncHandler(async (req, res) => {
    const discarded = await prisma.$transaction(async (tx) => {
      const active = await tx.timeLog.findFirst({
        where: { ownerId: req.user.id, endedAt: null },
        select: { id: true },
      });

      if (!active) {
        throw new AppError(404, 'No active timer is currently running', 'NO_ACTIVE_TIMER');
      }

      await tx.timeLog.delete({ where: { id: active.id } });
      return active;
    });

    return res.status(200).json({ ok: true, discardedId: discarded.id });
  })
);

module.exports = router;
