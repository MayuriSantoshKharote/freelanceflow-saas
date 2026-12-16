const { lineAmountMinor } = require('./money');

// Use core.cjs half-up rounding so burn rate stays consistent with invoice totals
function computeProjectBurnRate(budgetMinor, timeLogs) {
  let totalSeconds = 0;
  let billedAmountMinor = 0;
  let unbilledAmountMinor = 0;

  for (const log of timeLogs) {
    if (log.endedAt === null) {
      continue;
    }
    if (!Number.isSafeInteger(log.durationSeconds) || log.durationSeconds < 0) {
      continue;
    }

    totalSeconds += log.durationSeconds;
    const lineAmount = lineAmountMinor(log.durationSeconds, log.hourlyRateMinorSnapshot);
    if (log.invoiceId !== null && log.invoiceId !== undefined) {
      billedAmountMinor += lineAmount;
    } else {
      unbilledAmountMinor += lineAmount;
    }
  }

  const totalLoggedAmountMinor = billedAmountMinor + unbilledAmountMinor;
  const burnRatePercent =
    budgetMinor > 0
      ? Math.round((totalLoggedAmountMinor / budgetMinor) * 10000) / 100
      : 0;
  const isOverBudget = totalLoggedAmountMinor > budgetMinor;

  return {
    totalSeconds,
    billedAmountMinor,
    unbilledAmountMinor,
    totalLoggedAmountMinor,
    budgetMinor,
    burnRatePercent,
    isOverBudget,
    // Backward-compatible aliases from Sprint 1
    loggedSeconds: totalSeconds,
    loggedAmountMinor: totalLoggedAmountMinor,
  };
}

function attachProjectBurnRate(project, timeLogs) {
  const burnRate = computeProjectBurnRate(project.budgetMinor, timeLogs);
  return {
    ...project,
    totalSeconds: burnRate.totalSeconds,
    billedAmountMinor: burnRate.billedAmountMinor,
    unbilledAmountMinor: burnRate.unbilledAmountMinor,
    totalLoggedAmountMinor: burnRate.totalLoggedAmountMinor,
    burnRatePercent: burnRate.burnRatePercent,
    isOverBudget: burnRate.isOverBudget,
    burnRate,
  };
}

module.exports = { computeProjectBurnRate, attachProjectBurnRate };
