const jwt = require('jsonwebtoken');
const { JWT_SECRET, COOKIE_NAME, IS_PROD } = require('../config/env');
const { prisma } = require('../lib/prisma');
const { AppError } = require('../lib/errors');

const TOKEN_TTL = '7d';
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      plan: user.plan,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: IS_PROD ? 'none' : 'lax',
    secure: IS_PROD,
    path: '/',
    maxAge: COOKIE_MAX_AGE_MS,
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: IS_PROD ? 'none' : 'lax',
    secure: IS_PROD,
    path: '/',
  });
}

// Read user from DB on each request so plan changes take effect right away
async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return next(new AppError(401, 'Invalid or expired session', 'INVALID_TOKEN'));
    }

    if (!payload || typeof payload.sub !== 'string') {
      return next(new AppError(401, 'Invalid session payload', 'INVALID_TOKEN'));
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        name: true,
        plan: true,
        createdAt: true,
      },
    });

    if (!user) {
      return next(new AppError(401, 'Authenticated user no longer exists', 'UNAUTHORIZED'));
    }

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      plan: user.plan,
      createdAt: user.createdAt,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
};
