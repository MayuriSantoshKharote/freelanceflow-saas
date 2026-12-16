const express = require('express');
const { asyncHandler } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { loadSampleDataForUser } = require('../lib/sampleLoader');

const router = express.Router();
router.use(requireAuth);

router.post(
  '/load-sample',
  asyncHandler(async (req, res) => {
    const loaded = await loadSampleDataForUser(req.user.id);
    return res.status(200).json({ ok: true, loaded });
  })
);

module.exports = router;
