const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { AppError, asyncHandler } = require('../lib/errors');
const {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
} = require('../middleware/auth');

const router = express.Router();

const BCRYPT_ROUNDS = 12;

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT || 100),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Too many authentication requests, please try again later.',
    code: 'RATE_LIMITED',
  },
});

router.use(authRateLimiter);

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});

const upgradeDemoSchema = z
  .object({
    plan: z.enum(['FREE', 'PRO']).optional(),
  })
  .optional();

const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  plan: true,
  createdAt: true,
};

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);

    const existing = await prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_IN_USE');
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        plan: 'FREE',
      },
      select: publicUserSelect,
    });

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    return res.status(201).json({ user });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);

    const userRecord = await prisma.user.findUnique({
      where: { email: input.email },
      select: {
        ...publicUserSelect,
        passwordHash: true,
      },
    });

    if (!userRecord) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const passwordMatches = await bcrypt.compare(input.password, userRecord.passwordHash);
    if (!passwordMatches) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      plan: userRecord.plan,
      createdAt: userRecord.createdAt,
    };

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    return res.status(200).json({ user });
  })
);

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  return res.status(200).json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({ user: req.user });
});

router.post(
  '/upgrade-demo',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = upgradeDemoSchema.parse(req.body);
    const nextPlan = parsed?.plan ?? (req.user.plan === 'FREE' ? 'PRO' : 'FREE');

    const updatedUser = await prisma.user.update({
      where: { id: req.user.id },
      data: { plan: nextPlan },
      select: publicUserSelect,
    });

    const token = signAuthToken(updatedUser);
    setAuthCookie(res, token);

    return res.status(200).json({ user: updatedUser });
  })
);

module.exports = router;
