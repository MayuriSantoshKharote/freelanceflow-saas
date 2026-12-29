const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test-sprint2.db';
process.env.JWT_SECRET = 'test-jwt-secret-must-be-at-least-16-chars';
process.env.AUTH_RATE_LIMIT = '1000';

const { prisma } = require('./src/lib/prisma');
const { createApp } = require('./src/app');

const SERVER_DIR = __dirname;

function extractCookie(res) {
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of setCookie) {
    if (raw.startsWith('ff_token=')) {
      return raw.split(';')[0];
    }
  }
  return null;
}

async function api(baseUrl, pathname, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, cookie: extractCookie(res) };
}

describe('FreelanceFlow Sprint 2: Timer, Manual Time Logs, Rate Snapshots & Burn Rate', () => {
  let server;
  let baseUrl;

  before(async () => {
    const testDbPath = path.join(SERVER_DIR, 'prisma', 'test-sprint2.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }

    const prismaCli = path.join(SERVER_DIR, 'node_modules', 'prisma', 'build', 'index.js');
    execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DATABASE_URL: 'file:./test-sprint2.db' },
      stdio: 'pipe',
    });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.$disconnect();
  });

  it('requires authentication on /api/timer and /api/time-logs', async () => {
    for (const [method, route] of [
      ['GET', '/api/timer/active'],
      ['POST', '/api/timer/start'],
      ['POST', '/api/timer/stop'],
      ['DELETE', '/api/timer/active'],
      ['GET', '/api/time-logs'],
      ['POST', '/api/time-logs'],
    ]) {
      const res = await api(baseUrl, route, { method, body: method === 'POST' ? {} : undefined });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${route}`);
    }
  });

  it('enforces single active timer per owner, server-computed stop duration, and discard', async () => {
    const u1 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Timer User', email: 'timer@example.invalid', password: 'Password123!' },
    });
    const u2 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Other User', email: 'other@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: u1.cookie,
      body: { name: 'Timer Client', email: 'tc@example.invalid', defaultRateMinor: 6000 },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: u1.cookie,
      body: { clientId: client.body.client.id, title: 'Timer Project', budgetMinor: 50000 },
    });
    const task = await api(baseUrl, '/api/tasks', {
      method: 'POST',
      cookie: u1.cookie,
      body: { projectId: project.body.project.id, title: 'Build stopwatch' },
    });

    const initial = await api(baseUrl, '/api/timer/active', { cookie: u1.cookie });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.activeTimer, null);
    assert.ok(initial.body.now);

    // Cross-tenant user cannot start timer on u1's project
    const crossStart = await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: u2.cookie,
      body: { projectId: project.body.project.id },
    });
    assert.equal(crossStart.status, 404);

    // Start active timer :)
    const start1 = await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: u1.cookie,
      body: {
        projectId: project.body.project.id,
        taskId: task.body.task.id,
        description: 'Initial timer work',
      },
    });
    assert.equal(start1.status, 201);
    assert.equal(start1.body.activeTimer.endedAt, null);
    assert.equal(start1.body.activeTimer.hourlyRateMinorSnapshot, 6000);
    assert.equal(start1.body.activeTimer.currencySnapshot, 'USD');

    // Second timer start must be rejected with 409 Conflict..
    const start2 = await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: u1.cookie,
      body: { projectId: project.body.project.id },
    });
    assert.equal(start2.status, 409);

    // Active timer is invisible to u2 and cannot be stopped/discarded by u2
    const u2Active = await api(baseUrl, '/api/timer/active', { cookie: u2.cookie });
    assert.equal(u2Active.body.activeTimer, null);
    const u2Discard = await api(baseUrl, '/api/timer/active', {
      method: 'DELETE',
      cookie: u2.cookie,
    });
    assert.equal(u2Discard.status, 404);

    // Discard active timer without logging billable hours
    const discard = await api(baseUrl, '/api/timer/active', {
      method: 'DELETE',
      cookie: u1.cookie,
    });
    assert.equal(discard.status, 200);
    assert.equal(discard.body.ok, true);

    const afterDiscardLogs = await api(baseUrl, '/api/time-logs', { cookie: u1.cookie });
    assert.equal(afterDiscardLogs.body.timeLogs.length, 0);

    // Stopping when none active returns 404
    const stopNone = await api(baseUrl, '/api/timer/stop', { method: 'POST', cookie: u1.cookie });
    assert.equal(stopNone.status, 404);

    // Start again, sleep briefly, then stop with forged client durationSeconds (must be ignored)
    const start3 = await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: u1.cookie,
      body: { projectId: project.body.project.id, description: 'Real session' },
    });
    assert.equal(start3.status, 201);

    await new Promise((resolve) => setTimeout(resolve, 1100));

    const stop = await api(baseUrl, '/api/timer/stop', {
      method: 'POST',
      cookie: u1.cookie,
      body: { description: 'Completed session', durationSeconds: 999999 },
    });
    assert.equal(stop.status, 200);
    assert.ok(stop.body.timeLog.endedAt);
    assert.equal(stop.body.timeLog.description, 'Completed session');
    assert.ok(
      stop.body.timeLog.durationSeconds >= 1 && stop.body.timeLog.durationSeconds < 10,
      `Expected server-computed durationSeconds ~1s, got ${stop.body.timeLog.durationSeconds}`
    );
  });

  it('preserves hourlyRateMinorSnapshot when client defaultRateMinor changes later', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Rate User', email: 'rate@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Rate Client', email: 'rc@example.invalid', defaultRateMinor: 10000 },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: { clientId: client.body.client.id, title: 'Rate Project', budgetMinor: 100000 },
    });

    const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
    const log1 = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        date: yesterday,
        durationMinutes: 60,
        description: 'Logged at old rate',
      },
    });
    assert.equal(log1.status, 201);
    assert.equal(log1.body.timeLog.hourlyRateMinorSnapshot, 10000);
    assert.equal(log1.body.timeLog.amountMinor, 10000);

    // Update client rate to 25000 minor/hr
    const patchClient = await api(baseUrl, `/api/clients/${client.body.client.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { defaultRateMinor: 25000 },
    });
    assert.equal(patchClient.status, 200);

    // Log another hour 2 days ago at the new rate
    const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 10);
    const log2 = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        date: twoDaysAgo,
        durationMinutes: 60,
        description: 'Logged at new rate',
      },
    });
    assert.equal(log2.status, 201);
    assert.equal(log2.body.timeLog.hourlyRateMinorSnapshot, 25000);
    assert.equal(log2.body.timeLog.amountMinor, 25000);

    // Original log must retain its 10000 snapshot
    const list = await api(baseUrl, '/api/time-logs', { cookie: user.cookie });
    const oldLog = list.body.timeLogs.find((l) => l.id === log1.body.timeLog.id);
    assert.equal(oldLog.hourlyRateMinorSnapshot, 10000);
    assert.equal(oldLog.amountMinor, 10000);
  });

  it('validates manual entries, detects overlaps, and blocks edits/deletes on billed or active logs', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Manual User', email: 'manual@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Manual Client', email: 'mc@example.invalid', defaultRateMinor: 8000 },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: { clientId: client.body.client.id, title: 'Manual Project', budgetMinor: 100000 },
    });

    // "I worked 3 hours yesterday"
    const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
    const logYesterday = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        date: yesterday,
        durationMinutes: 180,
        description: '3 hours yesterday',
      },
    });
    assert.equal(logYesterday.status, 201);
    assert.equal(logYesterday.body.timeLog.durationSeconds, 10800);
    assert.equal(logYesterday.body.timeLog.amountMinor, 24000);

    // Reject overlapping manual entry (10:00 - 11:00 overlaps 09:00 - 12:00)
    const overlap = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: `${yesterday}T10:00:00.000Z`,
        endedAt: `${yesterday}T11:00:00.000Z`,
      },
    });
    assert.equal(overlap.status, 409);

    // Back-to-back touching interval (12:00 - 13:00) must succeed
    const adjacent = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: `${yesterday}T12:00:00.000Z`,
        endedAt: `${yesterday}T13:00:00.000Z`,
      },
    });
    assert.equal(adjacent.status, 201);

    // Reject future timestamps (> 5 mins in the future)
    const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const futureRes = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: futureStart,
        endedAt: futureEnd,
      },
    });
    assert.equal(futureRes.status, 400);

    // PATCH unbilled log with overlapping range -> 409; valid update -> 200
    const patchOverlap = await api(baseUrl, `/api/time-logs/${adjacent.body.timeLog.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { startedAt: `${yesterday}T11:30:00.000Z` },
    });
    assert.equal(patchOverlap.status, 409);

    const patchValid = await api(baseUrl, `/api/time-logs/${adjacent.body.timeLog.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { durationMinutes: 30, description: 'Half hour follow-up' },
    });
    assert.equal(patchValid.status, 200);
    assert.equal(patchValid.body.timeLog.durationSeconds, 1800);
    assert.equal(patchValid.body.timeLog.amountMinor, 4000);

    // Active running timer cannot be modified/deleted via /api/time-logs/:id
    const running = await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: user.cookie,
      body: { projectId: project.body.project.id },
    });
    const activeId = running.body.activeTimer.id;

    const patchActive = await api(baseUrl, `/api/time-logs/${activeId}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { description: 'Tamper active' },
    });
    assert.equal(patchActive.status, 409);

    const deleteActive = await api(baseUrl, `/api/time-logs/${activeId}`, {
      method: 'DELETE',
      cookie: user.cookie,
    });
    assert.equal(deleteActive.status, 409);

    await api(baseUrl, '/api/timer/active', { method: 'DELETE', cookie: user.cookie });

    // Mark logYesterday as billed via DB Invoice and verify immutability (409)
    const invoice = await prisma.invoice.create({
      data: {
        ownerId: user.body.user.id,
        clientId: client.body.client.id,
        invoiceNumber: 'INV-0001',
        idempotencyKey: 'test-idem-1',
        status: 'ISSUED',
        totalMinor: 24000,
        currency: 'USD',
      },
    });
    await prisma.timeLog.update({
      where: { id: logYesterday.body.timeLog.id },
      data: { invoiceId: invoice.id },
    });

    const patchBilled = await api(baseUrl, `/api/time-logs/${logYesterday.body.timeLog.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { description: 'Mutate billed' },
    });
    assert.equal(patchBilled.status, 409);

    const deleteBilled = await api(baseUrl, `/api/time-logs/${logYesterday.body.timeLog.id}`, {
      method: 'DELETE',
      cookie: user.cookie,
    });
    assert.equal(deleteBilled.status, 409);

    // Filter ?billed=true vs ?billed=false
    const billedOnly = await api(baseUrl, '/api/time-logs?billed=true', { cookie: user.cookie });
    assert.equal(billedOnly.body.timeLogs.length, 1);
    const unbilledOnly = await api(baseUrl, '/api/time-logs?billed=false', {
      cookie: user.cookie,
    });
    assert.equal(unbilledOnly.body.timeLogs.length, 1);

    // Deleting unbilled log succeeds
    const delUnbilled = await api(baseUrl, `/api/time-logs/${adjacent.body.timeLog.id}`, {
      method: 'DELETE',
      cookie: user.cookie,
    });
    assert.equal(delUnbilled.status, 200);
  });

  it('computes accurate project burn rate using core.cjs half-up arithmetic and handles over-budget / zero-budget', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Burn User', email: 'burn@example.invalid', password: 'Password123!' },
    });

    const clientHalfUp = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Penny Client', email: 'penny@example.invalid', defaultRateMinor: 1 },
    });
    const clientStd = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Std Client', email: 'std@example.invalid', defaultRateMinor: 5000 },
    });

    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: clientHalfUp.body.client.id,
        title: 'Burn Project',
        budgetMinor: 10000,
      },
    });
    const zeroBudgetProject = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: clientStd.body.client.id,
        title: 'Zero Budget Project',
        budgetMinor: 0,
      },
    });

    // Billed log: 1800s @ 1 minor/hr => lineAmountMinor(1800, 1) === 1
    const inv = await prisma.invoice.create({
      data: {
        ownerId: user.body.user.id,
        clientId: clientHalfUp.body.client.id,
        invoiceNumber: 'INV-BURN-1',
        idempotencyKey: 'burn-idem-1',
        status: 'ISSUED',
        totalMinor: 1,
        currency: 'USD',
      },
    });
    await prisma.timeLog.create({
      data: {
        ownerId: user.body.user.id,
        projectId: project.body.project.id,
        startedAt: new Date('2026-01-01T09:00:00.000Z'),
        endedAt: new Date('2026-01-01T09:30:00.000Z'),
        durationSeconds: 1800,
        hourlyRateMinorSnapshot: 1,
        currencySnapshot: 'USD',
        invoiceId: inv.id,
      },
    });

    // Unbilled log: 5400s @ 5000 minor/hr => lineAmountMinor(5400, 5000) === 7500
    await prisma.timeLog.create({
      data: {
        ownerId: user.body.user.id,
        projectId: project.body.project.id,
        startedAt: new Date('2026-01-02T09:00:00.000Z'),
        endedAt: new Date('2026-01-02T10:30:00.000Z'),
        durationSeconds: 5400,
        hourlyRateMinorSnapshot: 5000,
        currencySnapshot: 'USD',
        invoiceId: null,
      },
    });

    // Running timer (endedAt: null) must NOT inflate completed burn totals
    await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: user.cookie,
      body: { projectId: project.body.project.id },
    });

    const projectsRes = await api(baseUrl, '/api/projects', { cookie: user.cookie });
    assert.equal(projectsRes.status, 200);

    const burnProj = projectsRes.body.projects.find((p) => p.id === project.body.project.id);
    assert.equal(burnProj.totalSeconds, 7200);
    assert.equal(burnProj.billedAmountMinor, 1);
    assert.equal(burnProj.unbilledAmountMinor, 7500);
    assert.equal(burnProj.totalLoggedAmountMinor, 7501);
    assert.equal(burnProj.burnRatePercent, 75.01);
    assert.equal(burnProj.isOverBudget, false);

    const zeroProj = projectsRes.body.projects.find(
      (p) => p.id === zeroBudgetProject.body.project.id
    );
    assert.equal(zeroProj.burnRatePercent, 0);
    assert.equal(zeroProj.isOverBudget, false);

    // Add unbilled log on Burn Project pushing totalLoggedAmountMinor > 10000
    await prisma.timeLog.create({
      data: {
        ownerId: user.body.user.id,
        projectId: project.body.project.id,
        startedAt: new Date('2026-01-03T09:00:00.000Z'),
        endedAt: new Date('2026-01-03T10:00:00.000Z'),
        durationSeconds: 3600,
        hourlyRateMinorSnapshot: 5000,
        currencySnapshot: 'USD',
        invoiceId: null,
      },
    });

    const dashRes = await api(baseUrl, '/api/dashboard/summary', { cookie: user.cookie });
    assert.equal(dashRes.status, 200);
    const dashBurnProj = dashRes.body.activeProjects.find((p) => p.id === project.body.project.id);
    assert.equal(dashBurnProj.totalLoggedAmountMinor, 12501);
    assert.equal(dashBurnProj.burnRatePercent, 125.01);
    assert.equal(dashBurnProj.isOverBudget, true);
  });
});

// finally finished