const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { idParamSchema } = require('../lib/validation');
const { lineAmountMinor } = require('../lib/money');
const {
  renderInvoiceHtml,
  renderInvoicePdfBuffer,
} = require('../lib/invoiceRenderer');

const router = express.Router();
router.use(requireAuth);

const filterDateSchema = (endOfDayIfDateOnly) =>
  z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === '') return undefined;
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(val);
      const parsed = isDateOnly
        ? new Date(endOfDayIfDateOnly ? `${val}T23:59:59.999Z` : `${val}T00:00:00.000Z`)
        : new Date(val);
      if (Number.isNaN(parsed.getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date filter' });
        return z.NEVER;
      }
      return parsed;
    });

const previewQuerySchema = z.object({
  clientId: z.string().trim().min(1, 'clientId is required').max(128),
  from: filterDateSchema(false),
  to: filterDateSchema(true),
});

const listInvoicesQuerySchema = z.object({
  clientId: z.string().trim().min(1).max(128).optional(),
  status: z.enum(['ISSUED', 'PAID', 'VOID']).optional(),
});

const createInvoiceBodySchema = z.object({
  clientId: z.string().trim().min(1, 'clientId is required').max(128),
  from: filterDateSchema(false),
  to: filterDateSchema(true),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : v ?? null)),
});

const voidBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .optional(),
  })
  .optional();

const invoiceInclude = {
  client: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      currency: true,
    },
  },
  lines: {
    orderBy: { id: 'asc' },
  },
};

function buildLineDescription(log) {
  const parts = [log.project?.title];
  if (log.task?.title) parts.push(log.task.title);
  if (log.description) parts.push(log.description);
  return parts.filter(Boolean).join(' - ') || 'Billable time entry';
}

async function selectUnbilledClientLogs(tx, ownerId, clientId, from, to) {
  const client = await tx.client.findFirst({
    where: { id: clientId, ownerId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      currency: true,
    },
  });

  if (!client) {
    throw new AppError(404, 'Client not found', 'NOT_FOUND');
  }

  const logs = await tx.timeLog.findMany({
    where: {
      ownerId,
      endedAt: { not: null },
      invoiceId: null,
      project: {
        clientId: client.id,
        ownerId,
      },
      ...((from || to)
        ? {
            startedAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            },
          }
        : {}),
    },
    orderBy: { startedAt: 'asc' },
    include: {
      project: { select: { id: true, title: true } },
      task: { select: { id: true, title: true } },
    },
  });

  const currencies = new Set(logs.map((l) => l.currencySnapshot));
  if (currencies.size > 1) {
    throw new AppError(
      400,
      'Cannot combine time logs with multiple currencies into one invoice',
      'MIXED_CURRENCIES'
    );
  }

  const currency = logs[0]?.currencySnapshot || client.currency;
  let subtotalMinor = 0;

  const lines = logs.map((log) => {
    const amountMinor = lineAmountMinor(log.durationSeconds, log.hourlyRateMinorSnapshot);
    subtotalMinor += amountMinor;
    return {
      timeLogId: log.id,
      projectId: log.projectId,
      startedAt: log.startedAt,
      endedAt: log.endedAt,
      description: buildLineDescription(log),
      seconds: log.durationSeconds,
      rateMinor: log.hourlyRateMinorSnapshot,
      amountMinor,
    };
  });

  return {
    client,
    logs,
    lines,
    subtotalMinor,
    taxMinor: 0,
    totalMinor: subtotalMinor,
    currency,
  };
}

async function generateNextInvoiceNumber(tx, ownerId) {
  const existing = await tx.invoice.findMany({
    where: { ownerId },
    select: { invoiceNumber: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const match = /^INV-(\d+)$/.exec(row.invoiceNumber);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }

  return `INV-${String(maxNum + 1).padStart(4, '0')}`;
}

router.get(
  '/preview',
  asyncHandler(async (req, res) => {
    const query = previewQuerySchema.parse(req.query);
    const preview = await selectUnbilledClientLogs(
      prisma,
      req.user.id,
      query.clientId,
      query.from,
      query.to
    );

    return res.status(200).json({
      client: preview.client,
      lines: preview.lines,
      subtotalMinor: preview.subtotalMinor,
      taxMinor: preview.taxMinor,
      totalMinor: preview.totalMinor,
      currency: preview.currency,
      taxNotice: 'Tax: $0.00 (Demo - Non-Statutory)',
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = createInvoiceBodySchema.parse(req.body);
    const headerKey = req.get('Idempotency-Key')?.trim();
    const idempotencyKey = body.idempotencyKey || headerKey;

    if (!idempotencyKey || idempotencyKey.length > 128) {
      throw new AppError(
        400,
        'A valid non-empty idempotencyKey (or Idempotency-Key header) is required',
        'MISSING_IDEMPOTENCY_KEY'
      );
    }

    const existingReplay = await prisma.invoice.findUnique({
      where: {
        ownerId_idempotencyKey: {
          ownerId: req.user.id,
          idempotencyKey,
        },
      },
      include: invoiceInclude,
    });

    if (existingReplay) {
      return res.status(200).json({ invoice: existingReplay, idempotentReplay: true });
    }

    let result;
    try {
      result = await prisma.$transaction(async (tx) => {
        const replayInTx = await tx.invoice.findUnique({
          where: {
            ownerId_idempotencyKey: {
              ownerId: req.user.id,
              idempotencyKey,
            },
          },
          include: invoiceInclude,
        });
        if (replayInTx) {
          return { invoice: replayInTx, idempotentReplay: true };
        }

        const selection = await selectUnbilledClientLogs(
          tx,
          req.user.id,
          body.clientId,
          body.from,
          body.to
        );

        if (selection.logs.length === 0) {
          throw new AppError(
            400,
            'No unbilled completed time logs found for the selected client and date range',
            'NO_UNBILLED_LOGS'
          );
        }

        const invoiceNumber = await generateNextInvoiceNumber(tx, req.user.id);

        const created = await tx.invoice.create({
          data: {
            ownerId: req.user.id,
            clientId: selection.client.id,
            invoiceNumber,
            idempotencyKey,
            status: 'ISSUED',
            totalMinor: selection.totalMinor,
            currency: selection.currency,
            notes: body.notes,
            lines: {
              create: selection.lines.map((line) => ({
                timeLogId: line.timeLogId,
                description: line.description,
                seconds: line.seconds,
                rateMinor: line.rateMinor,
                amountMinor: line.amountMinor,
              })),
            },
          },
          include: invoiceInclude,
        });

        // Lock logs atomically so concurrent requests can't bill the same log twice
        const logIds = selection.logs.map((l) => l.id);
        const locked = await tx.timeLog.updateMany({
          where: {
            id: { in: logIds },
            ownerId: req.user.id,
            invoiceId: null,
          },
          data: { invoiceId: created.id },
        });

        if (locked.count !== logIds.length) {
          throw new AppError(
            409,
            'One or more time logs were already billed by a concurrent request',
            'CONCURRENT_BILLING_CONFLICT'
          );
        }

        return { invoice: created, idempotentReplay: false };
      });
    } catch (err) {
      if (err && err.code === 'P2002') {
        const winner = await prisma.invoice.findUnique({
          where: {
            ownerId_idempotencyKey: {
              ownerId: req.user.id,
              idempotencyKey,
            },
          },
          include: invoiceInclude,
        });
        if (winner) {
          return res.status(200).json({ invoice: winner, idempotentReplay: true });
        }
        throw new AppError(
          409,
          'Concurrent billing conflict: time logs or invoice number collided',
          'CONCURRENT_BILLING_CONFLICT'
        );
      }
      throw err;
    }

    return res
      .status(result.idempotentReplay ? 200 : 201)
      .json({ invoice: result.invoice, ...(result.idempotentReplay ? { idempotentReplay: true } : {}) });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listInvoicesQuerySchema.parse(req.query);

    const invoices = await prisma.invoice.findMany({
      where: {
        ownerId: req.user.id,
        ...(query.clientId ? { clientId: query.clientId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { issuedAt: 'desc' },
      include: invoiceInclude,
    });

    return res.status(200).json({ invoices });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const invoice = await prisma.invoice.findFirst({
      where: { id, ownerId: req.user.id },
      include: invoiceInclude,
    });

    if (!invoice) {
      throw new AppError(404, 'Invoice not found', 'NOT_FOUND');
    }

    return res.status(200).json({ invoice });
  })
);

router.post(
  '/:id/mark-paid',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findFirst({
        where: { id, ownerId: req.user.id },
        select: { id: true, status: true },
      });

      if (!existing) {
        throw new AppError(404, 'Invoice not found', 'NOT_FOUND');
      }

      if (existing.status !== 'ISSUED') {
        throw new AppError(
          409,
          `Cannot mark an invoice with status ${existing.status} as PAID`,
          'INVALID_INVOICE_TRANSITION'
        );
      }

      return tx.invoice.update({
        where: { id: existing.id },
        data: {
          status: 'PAID',
          paidAt: new Date(),
        },
        include: invoiceInclude,
      });
    });

    return res.status(200).json({ invoice: updated });
  })
);

// Keep InvoiceLine and TimeLog.invoiceId intact on void so audit history isn't lost
router.post(
  '/:id/void',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const body = voidBodySchema.parse(req.body);
    const reason = body?.reason || 'Voided by owner';

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findFirst({
        where: { id, ownerId: req.user.id },
        select: { id: true, status: true },
      });

      if (!existing) {
        throw new AppError(404, 'Invoice not found', 'NOT_FOUND');
      }

      if (existing.status !== 'ISSUED') {
        throw new AppError(
          409,
          `Cannot void an invoice with status ${existing.status}`,
          'INVALID_INVOICE_TRANSITION'
        );
      }

      return tx.invoice.update({
        where: { id: existing.id },
        data: {
          status: 'VOID',
          voidedAt: new Date(),
          voidReason: reason,
        },
        include: invoiceInclude,
      });
    });

    return res.status(200).json({ invoice: updated });
  })
);

router.get(
  '/:id/html',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    const invoice = await prisma.invoice.findFirst({
      where: { id, ownerId: req.user.id },
      include: invoiceInclude,
    });

    if (!invoice) {
      throw new AppError(404, 'Invoice not found', 'NOT_FOUND');
    }

    const html = renderInvoiceHtml(invoice, req.user);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  })
);

router.get(
  '/:id/pdf',
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);

    // Re-check user plan in DB rather than trusting stale JWT claims
    const owner = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, name: true, email: true, plan: true },
    });

    if (!owner) {
      throw new AppError(401, 'Authenticated user no longer exists', 'UNAUTHORIZED');
    }

    if (owner.plan !== 'PRO') {
      throw new AppError(403, 'PDF invoice export requires a Pro plan.', 'PRO_REQUIRED');
    }

    const invoice = await prisma.invoice.findFirst({
      where: { id, ownerId: req.user.id },
      include: invoiceInclude,
    });

    if (!invoice) {
      throw new AppError(404, 'Invoice not found', 'NOT_FOUND');
    }

    const pdfBuffer = await renderInvoicePdfBuffer(invoice, owner);
    const safeFilename = invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.pdf"`);
    return res.status(200).send(pdfBuffer);
  })
);

module.exports = router;
