const express = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { attachProjectBurnRate } = require('../lib/projectMetrics');

const router = express.Router();
router.use(requireAuth);

const summaryQuerySchema = z.object({
  asOf: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return new Date();
      const parsed = new Date(val);
      if (Number.isNaN(parsed.getTime())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid asOf date parameter',
        });
        return z.NEVER;
      }
      return parsed;
    }),
});

function summarizeInvoices(invoices) {
  let totalMinor = 0;
  const byCurrency = {};

  for (const inv of invoices) {
    totalMinor += inv.totalMinor;
    byCurrency[inv.currency] = (byCurrency[inv.currency] || 0) + inv.totalMinor;
  }

  return {
    count: invoices.length,
    totalMinor,
    byCurrency,
  };
}

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const { asOf } = summaryQuerySchema.parse(req.query);
    const ownerId = req.user.id;

    const [activeProjectsRaw, issuedInvoices, paidInvoices, incompleteTasks] =
      await Promise.all([
        prisma.project.findMany({
          where: { ownerId, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
          include: {
            client: {
              select: { id: true, name: true, currency: true },
            },
            timeLogs: {
              where: { ownerId, endedAt: { not: null } },
              select: {
                endedAt: true,
                invoiceId: true,
                durationSeconds: true,
                hourlyRateMinorSnapshot: true,
              },
            },
          },
        }),
        prisma.invoice.findMany({
          where: { ownerId, status: 'ISSUED' },
          select: { id: true, totalMinor: true, currency: true },
        }),
        prisma.invoice.findMany({
          where: { ownerId, status: 'PAID' },
          select: { id: true, totalMinor: true, currency: true },
        }),
        prisma.task.findMany({
          where: {
            ownerId,
            isCompleted: false,
            dueDate: { not: null },
          },
          orderBy: { dueDate: 'asc' },
          include: {
            project: {
              select: { id: true, title: true, clientId: true },
            },
          },
        }),
      ]);

    const activeProjects = activeProjectsRaw.map(({ timeLogs, ...project }) =>
      attachProjectBurnRate(project, timeLogs)
    );

    const upcomingDeadlines = incompleteTasks.map((task) => ({
      ...task,
      isOverdue: task.dueDate ? task.dueDate.getTime() < asOf.getTime() : false,
    }));

    return res.status(200).json({
      asOf: asOf.toISOString(),
      activeProjectsCount: activeProjects.length,
      activeProjects,
      pendingInvoices: summarizeInvoices(issuedInvoices),
      paidInvoices: summarizeInvoices(paidInvoices),
      upcomingDeadlines,
    });
  })
);

module.exports = router;
