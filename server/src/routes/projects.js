const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { idParamSchema, nonNegativeMinorSchema } = require('../lib/validation');
const { attachProjectBurnRate } = require('../lib/projectMetrics');

const router = express.Router();
router.use(requireAuth);

const projectStatusSchema = z.enum(['ACTIVE', 'COMPLETED']);

const createProjectSchema = z.object({
  clientId: z.string().trim().min(1, 'clientId is required').max(128),
  title: z.string().trim().min(1, 'Project title is required').max(200),
  description: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : v ?? null)),
  status: projectStatusSchema.optional().default('ACTIVE'),
  budgetMinor: nonNegativeMinorSchema,
});

const updateProjectSchema = z
  .object({
    clientId: z.string().trim().min(1).max(128).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    description: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
    status: projectStatusSchema.optional(),
    budgetMinor: nonNegativeMinorSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const listProjectsQuerySchema = z.object({
  clientId: z.string().trim().min(1).max(128).optional(),
  status: projectStatusSchema.optional(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listProjectsQuerySchema.parse(req.query);

    const projects = await prisma.project.findMany({
      where: {
        ownerId: req.user.id,
        ...(query.clientId ? { clientId: query.clientId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            defaultRateMinor: true,
            currency: true,
          },
        },
        timeLogs: {
          where: { ownerId: req.user.id, endedAt: { not: null } },
          select: {
            endedAt: true,
            invoiceId: true,
            durationSeconds: true,
            hourlyRateMinorSnapshot: true,
          },
        },
        _count: {
          select: { tasks: true },
        },
      },
    });

    const formatted = projects.map(({ timeLogs, ...project }) =>
      attachProjectBurnRate(project, timeLogs)
    );

    return res.status(200).json({ projects: formatted });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const projectRecord = await prisma.project.findFirst({
      where: { id, ownerId: req.user.id },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            defaultRateMinor: true,
            currency: true,
          },
        },
        tasks: {
          where: { ownerId: req.user.id },
          orderBy: [{ isCompleted: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
        },
        timeLogs: {
          where: { ownerId: req.user.id, endedAt: { not: null } },
          select: {
            endedAt: true,
            invoiceId: true,
            durationSeconds: true,
            hourlyRateMinorSnapshot: true,
          },
        },
      },
    });

    if (!projectRecord) {
      throw new AppError(404, 'Project not found', 'NOT_FOUND');
    }

    const { timeLogs, ...project } = projectRecord;

    return res.status(200).json({
      project: attachProjectBurnRate(project, timeLogs),
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createProjectSchema.parse(req.body);

    const client = await prisma.client.findFirst({
      where: { id: input.clientId, ownerId: req.user.id },
      select: { id: true },
    });

    if (!client) {
      throw new AppError(404, 'Client not found', 'NOT_FOUND');
    }

    const project = await prisma.project.create({
      data: {
        ownerId: req.user.id,
        clientId: client.id,
        title: input.title,
        description: input.description,
        status: input.status,
        budgetMinor: input.budgetMinor,
      },
      include: {
        client: {
          select: { id: true, name: true, defaultRateMinor: true, currency: true },
        },
      },
    });

    return res.status(201).json({ project });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const input = updateProjectSchema.parse(req.body);

    const existing = await prisma.project.findFirst({
      where: { id, ownerId: req.user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError(404, 'Project not found', 'NOT_FOUND');
    }

    if (input.clientId) {
      const targetClient = await prisma.client.findFirst({
        where: { id: input.clientId, ownerId: req.user.id },
        select: { id: true },
      });
      if (!targetClient) {
        throw new AppError(404, 'Target client not found', 'NOT_FOUND');
      }
    }

    const project = await prisma.project.update({
      where: { id: existing.id },
      data: input,
      include: {
        client: {
          select: { id: true, name: true, defaultRateMinor: true, currency: true },
        },
      },
    });

    return res.status(200).json({ project });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const existing = await prisma.project.findFirst({
      where: { id, ownerId: req.user.id },
      include: {
        _count: { select: { timeLogs: true } },
      },
    });

    if (!existing) {
      throw new AppError(404, 'Project not found', 'NOT_FOUND');
    }

    if (existing._count.timeLogs > 0) {
      throw new AppError(
        409,
        'Cannot delete a project with recorded time logs',
        'PROJECT_HAS_TIMELOGS'
      );
    }

    await prisma.project.delete({ where: { id: existing.id } });
    return res.status(200).json({ ok: true });
  })
);

module.exports = router;
