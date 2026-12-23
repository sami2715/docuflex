require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('./models/User');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const adminRoutes = require('./routes/admin');
const convertRoutes = require('./routes/convert');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/docuflex';

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: false,
  hsts: process.env.NODE_ENV === 'production'
}));

// Allow local development servers (e.g., Live Server) to reach the API
if (process.env.NODE_ENV !== 'production') {
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    next();
  });
}

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, dbConnected: mongoose.connection.readyState === 1 });
});

app.use('/api/auth', authRoutes);
app.use('/api/convert', convertRoutes);
app.use('/api', userRoutes);
app.use('/api/admin', adminRoutes);

app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Serve the static frontend from ../docuflex
const frontendDir = path.join(__dirname, '..', 'docuflex');
app.use(express.static(frontendDir));

app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid record identifier.' });
  }
  res.status(err.status || 500).json({ error: err.message || 'Internal server error.' });
});

async function seedDefaultAccounts() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@docuflex.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

  const hasAdmin = await User.exists({ role: 'admin' });
  if (!hasAdmin) {
    await User.create({
      name: 'Admin User',
      email: adminEmail,
      password: await bcrypt.hash(adminPassword, 10),
      role: 'admin',
      status: 'Active'
    });
    console.log(`Seeded admin account: ${adminEmail}`);
  }

  if (process.env.NODE_ENV !== 'production') {
    const demoExists = await User.exists({ email: 'demo@example.com' });
    if (!demoExists) {
      await User.create({
        name: 'Demo Student',
        email: 'demo@example.com',
        password: await bcrypt.hash('password123', 10),
        role: 'user',
        status: 'Active'
      });
      console.log('Seeded demo account: demo@example.com / password123');
    }
  }
}

async function start() {
  if (!process.env.JWT_SECRET) {
    console.error('Missing JWT_SECRET in .env');
    process.exit(1);
  }
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');
  await seedDefaultAccounts();

  app.listen(PORT, () => {
    console.log(`DocuFlex running at http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
