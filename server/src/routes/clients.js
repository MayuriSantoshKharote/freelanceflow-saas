const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const {
  idParamSchema,
  currencySchema,
  nonNegativeMinorSchema,
} = require('../lib/validation');

const router = express.Router();
router.use(requireAuth);

const FREE_CLIENT_LIMIT = 2;

const createClientSchema = z.object({
  name: z.string().trim().min(1, 'Client name is required').max(160),
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  phone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : v ?? null)),
  defaultRateMinor: nonNegativeMinorSchema,
  currency: currencySchema.optional().default('USD'),
});

const updateClientSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phone: z
      .string()
      .trim()
      .max(40)
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
    defaultRateMinor: nonNegativeMinorSchema.optional(),
    currency: currencySchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const clients = await prisma.client.findMany({
      where: { ownerId: req.user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { projects: true, invoices: true },
        },
      },
    });

    return res.status(200).json({ clients });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const client = await prisma.client.findFirst({
      where: { id, ownerId: req.user.id },
      include: {
        projects: {
          where: { ownerId: req.user.id },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!client) {
      throw new AppError(404, 'Client not found', 'NOT_FOUND');
    }

    return res.status(200).json({ client });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createClientSchema.parse(req.body);

    const client = await prisma.$transaction(async (tx) => {
      const owner = await tx.user.findUnique({
        where: { id: req.user.id },
        select: { plan: true },
      });

      if (!owner) {
        throw new AppError(401, 'Authenticated user no longer exists', 'UNAUTHORIZED');
      }

      const clientCount = await tx.client.count({
        where: { ownerId: req.user.id },
      });

      // Free tier max 2 clients
      if (owner.plan === 'FREE' && clientCount >= FREE_CLIENT_LIMIT) {
        throw new AppError(
          403,
          'Free plan is limited to 2 clients. Upgrade to Pro for unlimited clients.',
          'PLAN_LIMIT_EXCEEDED'
        );
      }

      return tx.client.create({
        data: {
          ownerId: req.user.id,
          name: input.name,
          email: input.email,
          phone: input.phone,
          defaultRateMinor: input.defaultRateMinor,
          currency: input.currency,
        },
      });
    });

    return res.status(201).json({ client });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const input = updateClientSchema.parse(req.body);

    const existing = await prisma.client.findFirst({
      where: { id, ownerId: req.user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError(404, 'Client not found', 'NOT_FOUND');
    }

    const client = await prisma.client.update({
      where: { id: existing.id },
      data: input,
    });

    return res.status(200).json({ client });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const existing = await prisma.client.findFirst({
      where: { id, ownerId: req.user.id },
      include: {
        _count: { select: { projects: true, invoices: true } },
      },
    });

    if (!existing) {
      throw new AppError(404, 'Client not found', 'NOT_FOUND');
    }

    if (existing._count.projects > 0 || existing._count.invoices > 0) {
      throw new AppError(
        409,
        'Cannot delete a client with existing projects or invoices',
        'CLIENT_HAS_DEPENDENCIES'
      );
    }

    await prisma.client.delete({ where: { id: existing.id } });
    return res.status(200).json({ ok: true });
  })
);

module.exports = router;
