const express = require('express');
const { prisma } = require('../lib/prisma');
const { asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { lineAmountMinor } = require('../lib/money');

const router = express.Router();
router.use(requireAuth);

function toMonthKey(date) {
  return date.toISOString().slice(0, 7);
}

function getOrInitMonth(monthMap, month) {
  if (!monthMap.has(month)) {
    monthMap.set(month, {
      month,
      invoicedMinor: 0,
      paidMinor: 0,
      outstandingMinor: 0,
    });
  }
  return monthMap.get(month);
}

router.get(
  '/financials',
  asyncHandler(async (req, res) => {
    const ownerId = req.user.id;

    const [invoices, unbilledLogs] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          ownerId,
          status: { in: ['ISSUED', 'PAID'] },
        },
        select: {
          id: true,
          status: true,
          totalMinor: true,
          currency: true,
          issuedAt: true,
          paidAt: true,
        },
      }),
      prisma.timeLog.findMany({
        where: {
          ownerId,
          endedAt: { not: null },
          invoiceId: null,
        },
        select: {
          durationSeconds: true,
          hourlyRateMinorSnapshot: true,
        },
      }),
    ]);

    const monthMap = new Map();
    let totalInvoicedMinor = 0;
    let totalPaidMinor = 0;
    let totalOutstandingMinor = 0;

    for (const inv of invoices) {
      const issuedMonth = toMonthKey(inv.issuedAt);
      const issuedBucket = getOrInitMonth(monthMap, issuedMonth);

      issuedBucket.invoicedMinor += inv.totalMinor;
      totalInvoicedMinor += inv.totalMinor;

      if (inv.status === 'PAID') {
        const paidMonth = toMonthKey(inv.paidAt || inv.issuedAt);
        const paidBucket = getOrInitMonth(monthMap, paidMonth);
        paidBucket.paidMinor += inv.totalMinor;
        totalPaidMinor += inv.totalMinor;
      } else if (inv.status === 'ISSUED') {
        issuedBucket.outstandingMinor += inv.totalMinor;
        totalOutstandingMinor += inv.totalMinor;
      }
    }

    let totalUnbilledMinor = 0;
    for (const log of unbilledLogs) {
      if (Number.isSafeInteger(log.durationSeconds) && log.durationSeconds > 0) {
        totalUnbilledMinor += lineAmountMinor(log.durationSeconds, log.hourlyRateMinorSnapshot);
      }
    }

    const monthly = Array.from(monthMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    return res.status(200).json({
      monthly,
      summary: {
        totalInvoicedMinor,
        totalPaidMinor,
        totalOutstandingMinor,
        totalUnbilledMinor,
      },
    });
  })
);

module.exports = router;
