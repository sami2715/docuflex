const express = require('express');
const bcrypt = require('bcryptjs');
const History = require('../models/History');
const { requireAuth, publicUser, escapeRegex } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.get('/me', async (req, res, next) => {
  try {
    const oneWeekAgo = new Date(Date.now() - 7 * 86400000);
    const [totalFiles, weekFiles, sizeAgg] = await Promise.all([
      History.countDocuments({ userId: req.user._id }),
      History.countDocuments({ userId: req.user._id, createdAt: { $gte: oneWeekAgo } }),
      History.aggregate([
        { $match: { userId: req.user._id } },
        { $group: { _id: null, totalBytes: { $sum: '$fileSize' } } }
      ])
    ]);

    res.json({
      user: publicUser(req.user),
      stats: {
        totalFiles,
        weekFiles,
        storageUsedBytes: sizeAgg[0]?.totalBytes || 0
      }
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/me', async (req, res, next) => {
  try {
    const { name, favourites, currentPassword, newPassword } = req.body;

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) return res.status(400).json({ error: 'Name is required.' });
      req.user.name = trimmed;
    }

    if (favourites !== undefined) {
      if (!Array.isArray(favourites)) {
        return res.status(400).json({ error: 'Favourites must be a list.' });
      }
      req.user.favourites = favourites.map((item) => String(item).trim()).filter(Boolean);
    }

    if (newPassword !== undefined && newPassword !== '') {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password.' });
      }
      if (String(newPassword).length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      }
      const fullUser = await req.user.constructor.findById(req.user._id).select('+password');
      const matches = await bcrypt.compare(String(currentPassword), fullUser.password);
      if (!matches) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      req.user.password = await bcrypt.hash(String(newPassword), 10);
    }

    await req.user.save();
    res.json({ user: publicUser(req.user) });
  } catch (err) {
    next(err);
  }
});

router.get('/history', async (req, res, next) => {
  try {
    const query = { userId: req.user._id };
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();

    if (status === 'Success' || status === 'Failed') {
      query.status = status;
    }
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ file: rx }, { operation: rx }];
    }

    const docs = await History.find(query).sort({ createdAt: -1 }).limit(100).lean();
    const history = docs.map((d) => ({
      id: d._id,
      file: d.file,
      operation: d.operation,
      status: d.status,
      downloadName: d.downloadName,
      fileSize: d.fileSize,
      date: new Date(d.createdAt).toISOString().split('T')[0],
      time: new Date(d.createdAt).toTimeString().slice(0, 5)
    }));

    res.json({ history });
  } catch (err) {
    next(err);
  }
});

router.post('/history', async (req, res, next) => {
  try {
    const file = String(req.body.file || '').trim();
    const operation = String(req.body.operation || '').trim();
    const status = req.body.status === 'Failed' ? 'Failed' : 'Success';
    const downloadName = String(req.body.downloadName || '').trim();
    const fileSize = Math.max(0, Number(req.body.fileSize) || 0);
    const errorMessage = String(req.body.errorMessage || '').trim();
    const errorCode = String(req.body.errorCode || (status === 'Failed' ? 'E-PROC' : '')).trim();

    if (!file || !operation) {
      return res.status(400).json({ error: 'File name and operation are required.' });
    }

    const record = await History.create({
      userId: req.user._id,
      file,
      operation,
      status,
      downloadName,
      fileSize,
      errorMessage,
      errorCode
    });

    res.status(201).json({
      record: {
        id: record._id,
        file: record.file,
        operation: record.operation,
        status: record.status,
        downloadName: record.downloadName,
        fileSize: record.fileSize,
        date: record.createdAt.toISOString().split('T')[0]
      }
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/history', async (req, res, next) => {
  try {
    await History.deleteMany({ userId: req.user._id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
