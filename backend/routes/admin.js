const express = require('express');
const User = require('../models/User');
const History = require('../models/History');
const { requireAuth, requireAdmin, publicUser, escapeRegex } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requireAdmin);

function buildChart(records, range) {
  const now = new Date();

  if (range === '30') {
    const labels = ['W1', 'W2', 'W3', 'W4'];
    const values = [0, 0, 0, 0];
    const start = Date.now() - 28 * 86400000;
    records.forEach((r) => {
      const idx = Math.floor((new Date(r.createdAt).getTime() - start) / (7 * 86400000));
      if (idx >= 0 && idx < 4) values[idx]++;
    });
    return { labels, values };
  }

  if (range === '90') {
    const labels = [];
    const values = [0, 0, 0];
    const keys = [];
    for (let i = 2; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      labels.push(d.toLocaleString('en-US', { month: 'short' }));
      keys.push(`${d.getFullYear()}-${d.getMonth()}`);
    }
    records.forEach((r) => {
      const d = new Date(r.createdAt);
      const idx = keys.indexOf(`${d.getFullYear()}-${d.getMonth()}`);
      if (idx !== -1) values[idx]++;
    });
    return { labels, values };
  }

  const labels = [];
  const values = [0, 0, 0, 0, 0, 0, 0];
  const dayKeys = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    labels.push(d.toLocaleString('en-US', { weekday: 'short' }));
    dayKeys.push(d.toISOString().split('T')[0]);
  }
  records.forEach((r) => {
    const idx = dayKeys.indexOf(new Date(r.createdAt).toISOString().split('T')[0]);
    if (idx !== -1) values[idx]++;
  });
  return { labels, values };
}

router.get('/overview', async (req, res, next) => {
  try {
    const range = ['7', '30', '90'].includes(req.query.range) ? req.query.range : '7';
    const since = new Date(Date.now() - Number(range) * 86400000);

    const [totalUsers, rangeRecords, recentDocs, failedDocs] = await Promise.all([
      User.countDocuments(),
      History.find({ createdAt: { $gte: since } }).select('status createdAt').lean(),
      History.find().sort({ createdAt: -1 }).limit(15).populate('userId', 'name email').lean(),
      History.find({ status: 'Failed' }).sort({ createdAt: -1 }).limit(15).lean()
    ]);

    const ok = rangeRecords.filter((r) => r.status === 'Success').length;
    const fail = rangeRecords.length - ok;

    res.json({
      totalUsers,
      stats: { total: rangeRecords.length, ok, fail },
      chart: buildChart(rangeRecords, range),
      recentActivity: recentDocs.map((d) => ({
        user: d.userId ? `${d.userId.name} (${d.file})` : d.file,
        operation: d.operation,
        time: new Date(d.createdAt).toISOString().replace('T', ' ').slice(0, 16),
        status: d.status
      })),
      errors: failedDocs.map((d) => ({
        time: new Date(d.createdAt).toISOString().replace('T', ' ').slice(0, 16),
        operation: d.operation,
        message: d.errorMessage || 'Document processing failed',
        code: d.errorCode || 'E-PROC'
      }))
    });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const query = {};
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ name: rx }, { email: rx }];
    }
    const users = await User.find(query).sort({ createdAt: -1 }).lean();
    res.json({ users: users.map(publicUser) });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/status', async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: 'You cannot suspend your own admin account.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const nextStatus = req.body.status;
    user.status = ['Active', 'Suspended'].includes(nextStatus)
      ? nextStatus
      : user.status === 'Suspended'
        ? 'Active'
        : 'Suspended';
    await user.save();

    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: 'You cannot delete your own admin account.' });
    }
    const deleted = await User.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'User not found.' });

    await History.deleteMany({ userId: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
