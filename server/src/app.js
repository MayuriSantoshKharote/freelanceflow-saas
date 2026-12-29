const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { CLIENT_ORIGIN } = require('./config/env');
const { errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth');
const clientRoutes = require('./routes/clients');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const dashboardRoutes = require('./routes/dashboard');
const demoRoutes = require('./routes/demo');
const timerRoutes = require('./routes/timer');
const timeLogRoutes = require('./routes/timeLogs');
const invoiceRoutes = require('./routes/invoices');
const analyticsRoutes = require('./routes/analytics');

function createApp() {
  const app = express();
  // Required on Render (and other reverse proxies) for express-rate-limit
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/clients', clientRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/demo', demoRoutes);
  app.use('/api/timer', timerRoutes);
  app.use('/api/time-logs', timeLogRoutes);
  app.use('/api/invoices', invoiceRoutes);
  app.use('/api/analytics', analyticsRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      error: 'Endpoint not found',
      code: 'NOT_FOUND',
    });
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
