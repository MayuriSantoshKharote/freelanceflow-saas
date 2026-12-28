const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test-sprint3.db';
process.env.JWT_SECRET = 'test-jwt-secret-must-be-at-least-16-chars';
process.env.AUTH_RATE_LIMIT = '1000';

const { prisma } = require('../src/lib/prisma');
const { createApp } = require('../src/app');

const SERVER_DIR = path.resolve(__dirname, '..');

function extractCookie(res) {
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of setCookie) {
    if (raw.startsWith('ff_token=')) {
      return raw.split(';')[0];
    }
  }
  return null;
}

async function api(baseUrl, pathname, { method = 'GET', body, cookie, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const buf = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get('content-type') || '';
  let parsedBody = buf;

  if (contentType.includes('application/json')) {
    const text = buf.toString('utf8');
    parsedBody = text ? JSON.parse(text) : null;
  } else if (contentType.includes('text/')) {
    parsedBody = buf.toString('utf8');
  }

  return {
    status: res.status,
    headers: res.headers,
    body: parsedBody,
    cookie: extractCookie(res),
  };
}

describe('FreelanceFlow Sprint 3: Atomic Invoicing, Idempotency, PDF Gate & Financials', () => {
  let server;
  let baseUrl;

  before(async () => {
    const testDbPath = path.join(SERVER_DIR, 'prisma', 'test-sprint3.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }

    const prismaCli = path.join(SERVER_DIR, 'node_modules', 'prisma', 'build', 'index.js');
    execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DATABASE_URL: 'file:./test-sprint3.db' },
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

  it('requires authentication on /api/invoices and /api/analytics/financials', async () => {
    for (const [method, route] of [
      ['GET', '/api/invoices/preview?clientId=c1'],
      ['GET', '/api/invoices'],
      ['POST', '/api/invoices'],
      ['GET', '/api/analytics/financials'],
    ]) {
      const res = await api(baseUrl, route, { method, body: method === 'POST' ? {} : undefined });
      assert.equal(res.status, 401);
    }
  });

  it('previews unbilled logs, issues atomic invoices with idempotency, and preserves immutable lines', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Invoice Owner', email: 'inv@example.invalid', password: 'Password123!' },
    });
    const otherUser = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Other Tenant', email: 'otherinv@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        name: 'Acme <script>alert(1)</script>',
        email: 'billing@acme.invalid',
        defaultRateMinor: 5000,
      },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: client.body.client.id,
        title: 'Design Sprint',
        budgetMinor: 50000,
      },
    });

    // Empty preview fails to issue (400)
    const emptyIssue = await api(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: user.cookie,
      body: { clientId: client.body.client.id, idempotencyKey: 'empty-1' },
    });
    assert.equal(emptyIssue.status, 400);

    // Log 90 minutes (5400s @ 5000 = 7500 minor) on 2026-01-10 and 30 minutes (1800s @ 5000 = 2500 minor) on 2026-01-20
    const log1 = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: '2026-01-10T09:00:00.000Z',
        durationMinutes: 90,
        description: 'Wireframes',
      },
    });
    assert.equal(log1.status, 201);

    const log2 = await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: '2026-01-20T09:00:00.000Z',
        durationMinutes: 30,
        description: 'Review',
      },
    });
    assert.equal(log2.status, 201);

    // Active running timer must NOT be included in preview or issuance
    await api(baseUrl, '/api/timer/start', {
      method: 'POST',
      cookie: user.cookie,
      body: { projectId: project.body.project.id, description: 'Live work' },
    });

    // Cross-tenant preview must return 404
    const crossPreview = await api(
      baseUrl,
      `/api/invoices/preview?clientId=${client.body.client.id}`,
      { cookie: otherUser.cookie }
    );
    assert.equal(crossPreview.status, 404);

    // Date-filtered preview for 2026-01-01..2026-01-15 includes only log1
    const filteredPreview = await api(
      baseUrl,
      `/api/invoices/preview?clientId=${client.body.client.id}&from=2026-01-01&to=2026-01-15`,
      { cookie: user.cookie }
    );
    assert.equal(filteredPreview.status, 200);
    assert.equal(filteredPreview.body.lines.length, 1);
    assert.equal(filteredPreview.body.subtotalMinor, 7500);
    assert.equal(filteredPreview.body.taxMinor, 0);
    assert.equal(filteredPreview.body.totalMinor, 7500);

    // Issue invoice for 2026-01-01..2026-01-15
    const issue1 = await api(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: client.body.client.id,
        from: '2026-01-01',
        to: '2026-01-15',
        idempotencyKey: 'idem-inv-1',
        notes: 'Thanks! <img src=x onerror=alert(1)>',
      },
    });
    assert.equal(issue1.status, 201);
    assert.equal(issue1.body.invoice.invoiceNumber, 'INV-0001');
    assert.equal(issue1.body.invoice.status, 'ISSUED');
    assert.equal(issue1.body.invoice.totalMinor, 7500);
    assert.equal(issue1.body.invoice.lines.length, 1);

    // Verify log1 is now billed and cannot be billed again or edited
    const patchBilled = await api(baseUrl, `/api/time-logs/${log1.body.timeLog.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { description: 'Tamper' },
    });
    assert.equal(patchBilled.status, 409);

    // Replaying same idempotencyKey returns 200 with exact same invoice
    const replay = await api(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: user.cookie,
      headers: { 'Idempotency-Key': 'idem-inv-1' },
      body: { clientId: client.body.client.id },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);
    assert.equal(replay.body.invoice.id, issue1.body.invoice.id);
    assert.equal(replay.body.invoice.invoiceNumber, 'INV-0001');

    // Update client's rate to 20000 minor/hr and verify issued invoice remains immutable
    await api(baseUrl, `/api/clients/${client.body.client.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: { defaultRateMinor: 20000 },
    });

    const fetchedInv1 = await api(baseUrl, `/api/invoices/${issue1.body.invoice.id}`, {
      cookie: user.cookie,
    });
    assert.equal(fetchedInv1.status, 200);
    assert.equal(fetchedInv1.body.invoice.totalMinor, 7500);
    assert.equal(fetchedInv1.body.invoice.lines[0].rateMinor, 5000);
    assert.equal(fetchedInv1.body.invoice.lines[0].amountMinor, 7500);

    // Concurrent race test on log2 with DIFFERENT idempotency keys: strictly 1 invoice created
    const race = await Promise.all([
      api(baseUrl, '/api/invoices', {
        method: 'POST',
        cookie: user.cookie,
        body: { clientId: client.body.client.id, idempotencyKey: 'race-key-a' },
      }),
      api(baseUrl, '/api/invoices', {
        method: 'POST',
        cookie: user.cookie,
        body: { clientId: client.body.client.id, idempotencyKey: 'race-key-b' },
      }),
    ]);

    const successes = race.filter((r) => r.status === 201);
    const rejections = race.filter((r) => r.status === 400 || r.status === 409);
    assert.equal(successes.length, 1, 'Only one concurrent issuance must succeed');
    assert.equal(rejections.length, 1, 'Second concurrent issuance must fail cleanly');
    assert.equal(successes[0].body.invoice.invoiceNumber, 'INV-0002');
    assert.equal(successes[0].body.invoice.totalMinor, 2500);

    // Discard active timer cleanly
    await api(baseUrl, '/api/timer/active', { method: 'DELETE', cookie: user.cookie });
  });

  it('enforces FREE vs PRO PDF gate, escapes HTML, and guards PAID/VOID transitions', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'PDF Tester', email: 'pdf@example.invalid', password: 'Password123!' },
    });
    const otherUser = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Intruder', email: 'intruder@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        name: 'XSS <script>evil()</script> Client',
        email: 'xss@example.invalid',
        defaultRateMinor: 10000,
      },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: { clientId: client.body.client.id, title: 'Portal Build', budgetMinor: 50000 },
    });

    await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: '2026-02-01T10:00:00.000Z',
        durationMinutes: 60,
        description: '<b>API Work</b>',
      },
    });
    await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: '2026-02-02T10:00:00.000Z',
        durationMinutes: 30,
        description: 'Followup',
      },
    });

    const inv1 = await api(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: client.body.client.id,
        from: '2026-02-01',
        to: '2026-02-01',
        idempotencyKey: 'pdf-inv-1',
        notes: '<script>steal()</script>',
      },
    });
    assert.equal(inv1.status, 201);

    const inv2 = await api(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        clientId: client.body.client.id,
        from: '2026-02-02',
        to: '2026-02-02',
        idempotencyKey: 'pdf-inv-2',
      },
    });
    assert.equal(inv2.status, 201);

    // HTML endpoint escapes XSS payloads and includes non-statutory tax notice
    const htmlRes = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/html`, {
      cookie: user.cookie,
    });
    assert.equal(htmlRes.status, 200);
    assert.doesNotMatch(htmlRes.body, /<script>/i);
    assert.match(htmlRes.body, /&lt;script&gt;evil\(\)&lt;\/script&gt;/);
    assert.match(htmlRes.body, /&lt;script&gt;steal\(\)&lt;\/script&gt;/);
    assert.match(htmlRes.body, /Demo - Non-Statutory/i);

    // Cross-tenant HTML and PDF are blocked with 404
    const crossHtml = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/html`, {
      cookie: otherUser.cookie,
    });
    assert.equal(crossHtml.status, 404);

    // FREE plan blocked on PDF export (403)
    const freePdf = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/pdf`, {
      cookie: user.cookie,
    });
    assert.equal(freePdf.status, 403);
    assert.equal(freePdf.body.error, 'PDF invoice export requires a Pro plan.');

    // Upgrade to PRO -> PDF succeeds and returns valid %PDF- binary
    const upgraded = await api(baseUrl, '/api/auth/upgrade-demo', {
      method: 'POST',
      cookie: user.cookie,
      body: { plan: 'PRO' },
    });
    assert.equal(upgraded.status, 200);
    const proCookie = upgraded.cookie || user.cookie;

    const proPdf = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/pdf`, {
      cookie: proCookie,
    });
    assert.equal(proPdf.status, 200);
    assert.equal(proPdf.headers.get('content-type'), 'application/pdf');
    assert.match(
      proPdf.headers.get('content-disposition') || '',
      /INV-0001\.pdf/
    );
    assert.equal(proPdf.body.subarray(0, 5).toString('ascii'), '%PDF-');

    // Cross-tenant PRO user cannot export another tenant's invoice PDF (404)
    await api(baseUrl, '/api/auth/upgrade-demo', {
      method: 'POST',
      cookie: otherUser.cookie,
      body: { plan: 'PRO' },
    });
    const crossPdf = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/pdf`, {
      cookie: otherUser.cookie,
    });
    assert.equal(crossPdf.status, 404);

    // Mark inv1 PAID; cannot void a PAID invoice (409)
    const paidRes = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/mark-paid`, {
      method: 'POST',
      cookie: proCookie,
    });
    assert.equal(paidRes.status, 200);
    assert.equal(paidRes.body.invoice.status, 'PAID');
    assert.ok(paidRes.body.invoice.paidAt);

    const voidPaid = await api(baseUrl, `/api/invoices/${inv1.body.invoice.id}/void`, {
      method: 'POST',
      cookie: proCookie,
      body: { reason: 'Should fail' },
    });
    assert.equal(voidPaid.status, 409);

    // Void inv2; cannot mark a VOID invoice as PAID (409)
    const voidRes = await api(baseUrl, `/api/invoices/${inv2.body.invoice.id}/void`, {
      method: 'POST',
      cookie: proCookie,
      body: { reason: 'Client cancelled' },
    });
    assert.equal(voidRes.status, 200);
    assert.equal(voidRes.body.invoice.status, 'VOID');
    assert.equal(voidRes.body.invoice.voidReason, 'Client cancelled');
    assert.ok(voidRes.body.invoice.voidedAt);

    const payVoid = await api(baseUrl, `/api/invoices/${inv2.body.invoice.id}/mark-paid`, {
      method: 'POST',
      cookie: proCookie,
    });
    assert.equal(payVoid.status, 409);
  });

  it('separates PAID receipts from ISSUED outstanding totals and unbilled work in /api/analytics/financials', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Analytics User', email: 'fin@example.invalid', password: 'Password123!' },
    });

    const client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Analytics Client', email: 'ac@example.invalid', defaultRateMinor: 10000 },
    });
    const project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: user.cookie,
      body: { clientId: client.body.client.id, title: 'Analytics Project', budgetMinor: 100000 },
    });

    // Unbilled log ($50.00 = 5000 minor)
    await api(baseUrl, '/api/time-logs', {
      method: 'POST',
      cookie: user.cookie,
      body: {
        projectId: project.body.project.id,
        startedAt: '2026-03-05T10:00:00.000Z',
        durationMinutes: 30,
      },
    });

    // Invoice 1: $100.00 (10000 minor) -> PAID
    const invPaid = await prisma.invoice.create({
      data: {
        ownerId: user.body.user.id,
        clientId: client.body.client.id,
        invoiceNumber: 'INV-FIN-1',
        idempotencyKey: 'fin-1',
        status: 'PAID',
        totalMinor: 10000,
        currency: 'USD',
        issuedAt: new Date('2026-01-15T12:00:00.000Z'),
        paidAt: new Date('2026-02-02T12:00:00.000Z'),
      },
    });
    assert.ok(invPaid.id);

    // Invoice 2: $200.00 (20000 minor) -> ISSUED (outstanding)
    await prisma.invoice.create({
      data: {
        ownerId: user.body.user.id,
        clientId: client.body.client.id,
        invoiceNumber: 'INV-FIN-2',
        idempotencyKey: 'fin-2',
        status: 'ISSUED',
        totalMinor: 20000,
        currency: 'USD',
        issuedAt: new Date('2026-02-10T12:00:00.000Z'),
      },
    });

    // Invoice 3: $999.00 -> VOID (must be excluded from analytics)
    await prisma.invoice.create({
      data: {
        ownerId: user.body.user.id,
        clientId: client.body.client.id,
        invoiceNumber: 'INV-FIN-3',
        idempotencyKey: 'fin-3',
        status: 'VOID',
        totalMinor: 99900,
        currency: 'USD',
        issuedAt: new Date('2026-02-15T12:00:00.000Z'),
        voidedAt: new Date('2026-02-16T12:00:00.000Z'),
      },
    });

    const analytics = await api(baseUrl, '/api/analytics/financials', { cookie: user.cookie });
    assert.equal(analytics.status, 200);
    assert.deepEqual(analytics.body.summary, {
      totalInvoicedMinor: 30000,
      totalPaidMinor: 10000,
      totalOutstandingMinor: 20000,
      totalUnbilledMinor: 5000,
    });

    // Jan invoiced 10000 (paid later in Feb); Feb invoiced 20000 (outstanding) and paid 10000
    assert.deepEqual(analytics.body.monthly, [
      { month: '2026-01', invoicedMinor: 10000, paidMinor: 0, outstandingMinor: 0 },
      { month: '2026-02', invoicedMinor: 20000, paidMinor: 10000, outstandingMinor: 20000 },
    ]);

    const dash = await api(baseUrl, '/api/dashboard/summary', { cookie: user.cookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.body.pendingInvoices.count, 1);
    assert.equal(dash.body.pendingInvoices.totalMinor, 20000);
    assert.equal(dash.body.paidInvoices.count, 1);
    assert.equal(dash.body.paidInvoices.totalMinor, 10000);
  });
});
