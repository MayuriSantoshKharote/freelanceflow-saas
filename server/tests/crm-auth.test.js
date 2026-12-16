const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

// Isolate test runs in a dedicated test database inside prisma/
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';
process.env.JWT_SECRET = 'test-jwt-secret-must-be-at-least-16-chars';
process.env.AUTH_RATE_LIMIT = '1000';

const { prisma } = require('../src/lib/prisma');
const { createApp } = require('../src/app');
const { seedDatabase } = require('../prisma/seed');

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

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json, cookie: extractCookie(res) };
}

describe('FreelanceFlow Sprint 1 API: Auth, Tenant Isolation, Free Limit & Seed', () => {
  let server;
  let baseUrl;

  before(async () => {
    const fs = require('node:fs');
    const testDbPath = path.join(SERVER_DIR, 'prisma', 'test.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }

    const prismaCli = path.join(SERVER_DIR, 'node_modules', 'prisma', 'build', 'index.js');
    execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DATABASE_URL: 'file:./test.db' },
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

  it('rejects unauthenticated access to protected routes', async () => {
    const health = await api(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);

    for (const route of [
      '/api/auth/me',
      '/api/clients',
      '/api/projects',
      '/api/tasks',
      '/api/dashboard/summary',
    ]) {
      const res = await api(baseUrl, route);
      assert.equal(res.status, 401, `Expected 401 on ${route}`);
    }
  });

  it('registers, logs in, ignores spoofed headers/body, and toggles plan', async () => {
    const reg = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Freelancer',
        email: 'alice@example.invalid',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.plan, 'FREE');
    assert.ok(reg.cookie, 'Expected httpOnly cookie');

    const setCookieHeader = reg.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /SameSite=Lax/i);

    const dup = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Clone',
        email: 'alice@example.invalid',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(dup.status, 409);

    const badLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.invalid', password: 'WrongPassword!' },
    });
    assert.equal(badLogin.status, 401);

    const login = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.invalid', password: 'StrongPassword123!' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.headers.get('ratelimit'), 'Expected RateLimit header on auth route');
    const aliceCookie = login.cookie;

    // Attempt to spoof another user or plan via headers
    const me = await api(baseUrl, '/api/auth/me', {
      cookie: aliceCookie,
      headers: { 'x-user-id': 'someone-else', 'x-user-plan': 'PRO' },
    });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'alice@example.invalid');
    assert.equal(me.body.user.plan, 'FREE');

    // Logout invalidates cookie
    const logout = await api(baseUrl, '/api/auth/logout', { method: 'POST', cookie: aliceCookie });
    assert.equal(logout.status, 200);
    const afterLogout = await api(baseUrl, '/api/auth/me', { cookie: logout.cookie || '' });
    assert.equal(afterLogout.status, 401);
  });

  it('enforces 2-client FREE plan limit transactionally and unlocks on PRO upgrade', async () => {
    const reg = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Bob Free',
        email: 'bob@example.invalid',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(reg.status, 201);
    let bobCookie = reg.cookie;

    const c1 = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Acme Corp', email: 'acme@example.invalid', defaultRateMinor: 10000 },
    });
    assert.equal(c1.status, 201);

    const c2 = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Beta LLC', email: 'beta@example.invalid', defaultRateMinor: 12000 },
    });
    assert.equal(c2.status, 201);

    const c3 = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Gamma Inc', email: 'gamma@example.invalid', defaultRateMinor: 15000 },
    });
    assert.equal(c3.status, 403);
    assert.equal(
      c3.body.error,
      'Free plan is limited to 2 clients. Upgrade to Pro for unlimited clients.'
    );

    // Upgrade via /api/auth/upgrade-demo
    const upgrade = await api(baseUrl, '/api/auth/upgrade-demo', {
      method: 'POST',
      cookie: bobCookie,
    });
    assert.equal(upgrade.status, 200);
    assert.equal(upgrade.body.user.plan, 'PRO');
    bobCookie = upgrade.cookie || bobCookie;

    const c3AfterUpgrade = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Gamma Inc', email: 'gamma@example.invalid', defaultRateMinor: 15000 },
    });
    assert.equal(c3AfterUpgrade.status, 201);
  });

  it('prevents race-condition bypass of the 2-client FREE limit under concurrent requests', async () => {
    const reg = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Race Tester',
        email: 'race@example.invalid',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(reg.status, 201);
    const cookie = reg.cookie;

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        api(baseUrl, '/api/clients', {
          method: 'POST',
          cookie,
          body: {
            name: `Concurrent Client ${i}`,
            email: `c${i}@example.invalid`,
            defaultRateMinor: 5000,
          },
        })
      )
    );

    const createdCount = results.filter((r) => r.status === 201).length;
    assert.ok(createdCount <= 2, `Expected at most 2 clients created, got ${createdCount}`);

    const list = await api(baseUrl, '/api/clients', { cookie });
    assert.equal(list.status, 200);
    assert.ok(list.body.clients.length <= 2, 'Stored clients must never exceed 2 on FREE plan');
  });

  it('enforces strict tenant isolation across clients, projects, tasks, and dashboard', async () => {
    const tenant1 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Tenant 1', email: 't1@example.invalid', password: 'Password123!' },
    });
    const tenant2 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Tenant 2', email: 't2@example.invalid', password: 'Password123!' },
    });

    const t1Client = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: tenant1.cookie,
      body: {
        name: 'Secret Client',
        email: 'secret@example.invalid',
        defaultRateMinor: 8000,
        ownerId: tenant2.body.user.id, // attempt body ownerId injection
      },
    });
    assert.equal(t1Client.status, 201);
    assert.equal(t1Client.body.client.ownerId, tenant1.body.user.id);

    const t1Project = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: tenant1.cookie,
      body: {
        clientId: t1Client.body.client.id,
        title: 'Secret Project',
        budgetMinor: 100000,
      },
    });
    assert.equal(t1Project.status, 201);

    const t1Task = await api(baseUrl, '/api/tasks', {
      method: 'POST',
      cookie: tenant1.cookie,
      body: {
        projectId: t1Project.body.project.id,
        title: 'Secret Task',
        dueDate: '2026-12-31',
      },
    });
    assert.equal(t1Task.status, 201);

    // Tenant 2 must see empty lists and 404 on every Tenant 1 resource ID
    const t2Clients = await api(baseUrl, '/api/clients', { cookie: tenant2.cookie });
    assert.equal(t2Clients.body.clients.length, 0);

    const crossClientGet = await api(baseUrl, `/api/clients/${t1Client.body.client.id}`, {
      cookie: tenant2.cookie,
    });
    assert.equal(crossClientGet.status, 404);

    const crossClientPatch = await api(baseUrl, `/api/clients/${t1Client.body.client.id}`, {
      method: 'PATCH',
      cookie: tenant2.cookie,
      body: { name: 'Hijacked' },
    });
    assert.equal(crossClientPatch.status, 404);

    const crossProjectCreate = await api(baseUrl, '/api/projects', {
      method: 'POST',
      cookie: tenant2.cookie,
      body: {
        clientId: t1Client.body.client.id,
        title: 'Cross-tenant Project',
        budgetMinor: 5000,
      },
    });
    assert.equal(crossProjectCreate.status, 404);

    const crossTaskCreate = await api(baseUrl, '/api/tasks', {
      method: 'POST',
      cookie: tenant2.cookie,
      body: {
        projectId: t1Project.body.project.id,
        title: 'Cross-tenant Task',
      },
    });
    assert.equal(crossTaskCreate.status, 404);

    const crossTaskDelete = await api(baseUrl, `/api/tasks/${t1Task.body.task.id}`, {
      method: 'DELETE',
      cookie: tenant2.cookie,
    });
    assert.equal(crossTaskDelete.status, 404);

    // Tenant 1 dashboard reflects its project and upcoming deadline
    const t1Dash = await api(baseUrl, '/api/dashboard/summary', { cookie: tenant1.cookie });
    assert.equal(t1Dash.status, 200);
    assert.equal(t1Dash.body.activeProjectsCount, 1);
    assert.equal(t1Dash.body.upcomingDeadlines.length, 1);

    // Tenant 2 dashboard must be completely empty
    const t2Dash = await api(baseUrl, '/api/dashboard/summary', { cookie: tenant2.cookie });
    assert.equal(t2Dash.status, 200);
    assert.equal(t2Dash.body.activeProjectsCount, 0);
    assert.equal(t2Dash.body.upcomingDeadlines.length, 0);

    // Completing task removes it from upcomingDeadlines; client with project cannot be deleted (409)
    const completeTask = await api(baseUrl, `/api/tasks/${t1Task.body.task.id}`, {
      method: 'PATCH',
      cookie: tenant1.cookie,
      body: { isCompleted: true },
    });
    assert.equal(completeTask.status, 200);
    assert.equal(completeTask.body.task.isCompleted, true);

    const t1DashAfterComplete = await api(baseUrl, '/api/dashboard/summary', {
      cookie: tenant1.cookie,
    });
    assert.equal(t1DashAfterComplete.body.upcomingDeadlines.length, 0);

    const delClientWithProject = await api(
      baseUrl,
      `/api/clients/${t1Client.body.client.id}`,
      { method: 'DELETE', cookie: tenant1.cookie }
    );
    assert.equal(delClientWithProject.status, 409);
  });

  it('blocks /api/demo/load-sample on FREE plan if custom clients would exceed 2-client limit', async () => {
    const user = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Custom User', email: 'custom@example.invalid', password: 'Password123!' },
    });
    assert.equal(user.status, 201);

    const c = await api(baseUrl, '/api/clients', {
      method: 'POST',
      cookie: user.cookie,
      body: { name: 'Existing Client', email: 'existing@example.invalid', defaultRateMinor: 5000 },
    });
    assert.equal(c.status, 201);

    const blockedLoad = await api(baseUrl, '/api/demo/load-sample', {
      method: 'POST',
      cookie: user.cookie,
    });
    assert.equal(blockedLoad.status, 403);
  });

  it('loads sample data idempotently per user and runs seedDatabase without duplicating or wiping data', async () => {
    const evaluator = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Evaluator', email: 'eval@example.invalid', password: 'Password123!' },
    });
    assert.equal(evaluator.status, 201);

    // Load sample data twice
    const load1 = await api(baseUrl, '/api/demo/load-sample', {
      method: 'POST',
      cookie: evaluator.cookie,
    });
    assert.equal(load1.status, 200);
    assert.deepEqual(load1.body.loaded, { clients: 2, projects: 2, tasks: 1, timeLogs: 1 });

    const load2 = await api(baseUrl, '/api/demo/load-sample', {
      method: 'POST',
      cookie: evaluator.cookie,
    });
    assert.equal(load2.status, 200);

    const clients = await api(baseUrl, '/api/clients', { cookie: evaluator.cookie });
    assert.equal(clients.body.clients.length, 2);

    const projects = await api(baseUrl, '/api/projects', { cookie: evaluator.cookie });
    assert.equal(projects.body.projects.length, 2);

    // Dashboard should show burn rate: 5400s * 5000 / 3600 = 7500 minor out of 50000 = 15%
    const dash = await api(baseUrl, '/api/dashboard/summary?asOf=2025-04-01T00:00:00Z', {
      cookie: evaluator.cookie,
    });
    assert.equal(dash.status, 200);
    assert.equal(dash.body.activeProjectsCount, 2);
    const burnProject = dash.body.activeProjects.find((p) => p.burnRate.loggedAmountMinor > 0);
    assert.ok(burnProject);
    assert.equal(burnProject.burnRate.loggedAmountMinor, 7500);
    assert.equal(burnProject.burnRate.burnRatePercent, 15);
    assert.equal(dash.body.upcomingDeadlines.length, 1);
    assert.equal(dash.body.upcomingDeadlines[0].isOverdue, false);

    // Run seedDatabase twice; ensure evaluator's data is untouched and seed rows are not duplicated
    await seedDatabase();
    await seedDatabase();

    const seedUsers = await prisma.user.findMany({ where: { id: { startsWith: 'seed-' } } });
    assert.equal(seedUsers.length, 2);

    const evalClientsAfterSeed = await api(baseUrl, '/api/clients', { cookie: evaluator.cookie });
    assert.equal(evalClientsAfterSeed.body.clients.length, 2);
  });
});
