const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { idParamSchema, optionalDueDateSchema } = require('../lib/validation');

const router = express.Router();
router.use(requireAuth);

const createTaskSchema = z.object({
  projectId: z.string().trim().min(1, 'projectId is required').max(128),
  title: z.string().trim().min(1, 'Task title is required').max(240),
  dueDate: optionalDueDateSchema,
  isCompleted: z.boolean().optional().default(false),
});

const updateTaskSchema = z
  .object({
    projectId: z.string().trim().min(1).max(128).optional(),
    title: z.string().trim().min(1).max(240).optional(),
    dueDate: optionalDueDateSchema,
    isCompleted: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const listTasksQuerySchema = z.object({
  projectId: z.string().trim().min(1).max(128).optional(),
  isCompleted: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listTasksQuerySchema.parse(req.query);

    const tasks = await prisma.task.findMany({
      where: {
        ownerId: req.user.id,
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.isCompleted !== undefined ? { isCompleted: query.isCompleted } : {}),
      },
      orderBy: [{ isCompleted: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
      include: {
        project: {
          select: { id: true, title: true, clientId: true, status: true },
        },
      },
    });

    return res.status(200).json({ tasks });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const task = await prisma.task.findFirst({
      where: { id, ownerId: req.user.id },
      include: {
        project: {
          select: { id: true, title: true, clientId: true, status: true },
        },
      },
    });

    if (!task) {
      throw new AppError(404, 'Task not found', 'NOT_FOUND');
    }

    return res.status(200).json({ task });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createTaskSchema.parse(req.body);

    const project = await prisma.project.findFirst({
      where: { id: input.projectId, ownerId: req.user.id },
      select: { id: true },
    });

    if (!project) {
      throw new AppError(404, 'Project not found', 'NOT_FOUND');
    }

    const task = await prisma.task.create({
      data: {
        ownerId: req.user.id,
        projectId: project.id,
        title: input.title,
        dueDate: input.dueDate ?? null,
        isCompleted: input.isCompleted,
      },
      include: {
        project: {
          select: { id: true, title: true, clientId: true, status: true },
        },
      },
    });

    return res.status(201).json({ task });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const input = updateTaskSchema.parse(req.body);

    const existing = await prisma.task.findFirst({
      where: { id, ownerId: req.user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError(404, 'Task not found', 'NOT_FOUND');
    }

    if (input.projectId) {
      const targetProject = await prisma.project.findFirst({
        where: { id: input.projectId, ownerId: req.user.id },
        select: { id: true },
      });
      if (!targetProject) {
        throw new AppError(404, 'Target project not found', 'NOT_FOUND');
      }
    }

    const task = await prisma.task.update({
      where: { id: existing.id },
      data: input,
      include: {
        project: {
          select: { id: true, title: true, clientId: true, status: true },
        },
      },
    });

    return res.status(200).json({ task });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const existing = await prisma.task.findFirst({
      where: { id, ownerId: req.user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError(404, 'Task not found', 'NOT_FOUND');
    }

    await prisma.task.delete({ where: { id: existing.id } });
    return res.status(200).json({ ok: true });
  })
);

module.exports = router;
