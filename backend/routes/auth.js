const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { publicUser, signToken } = require('../middleware/auth');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pendingSignups = new Map();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait 15 minutes and try again.' }
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reset attempts. Please wait 15 minutes and try again.' }
});

async function sendOtpEmail(toEmail, code, subject = 'DocuFlex Verification Code', label = 'verification') {
  const { EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS, EMAIL_FROM, NODE_ENV } = process.env;

  if (!EMAIL_USER || !EMAIL_PASS) {
    if (NODE_ENV === 'production') {
      throw new Error('Email service is not configured on the server.');
    }
    console.log(`\n[DocuFlex Dev OTP] ${label} code for ${toEmail}: ${code} (expires in 10 min)\n`);
    return;
  }

  const port = Number(EMAIL_PORT) || 587;
  const transporter = nodemailer.createTransport({
    host: EMAIL_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user: EMAIL_USER, pass: EMAIL_PASS },
    connectionTimeout: 8000,
    greetingTimeout: 8000
  });

  await transporter.sendMail({
    from: EMAIL_FROM || EMAIL_USER,
    to: toEmail,
    subject,
    text: `Your DocuFlex ${label} code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`,
    html: `<p>Your DocuFlex ${label} code is:</p><h2 style="letter-spacing:4px;color:#4338CA">${code}</h2><p>This code expires in <strong>10 minutes</strong>.</p>`
  });
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name) return res.status(400).json({ error: 'Full name is required.' });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

    const exists = await User.exists({ email });
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    pendingSignups.set(email, {
      name,
      passwordHash: await bcrypt.hash(password, 10),
      codeHash: await bcrypt.hash(code, 10),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0
    });

    await sendOtpEmail(email, code, 'DocuFlex Email Verification Code', 'signup verification');
    res.json({ message: 'A 6-digit verification code has been sent to your email.' });
  } catch (err) {
    next(err);
  }
});

router.post('/verify-signup', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();

    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit verification code.' });

    const pending = pendingSignups.get(email);
    if (!pending) return res.status(400).json({ error: 'Invalid or expired verification code.' });

    if (pending.expiresAt <= Date.now()) {
      pendingSignups.delete(email);
      return res.status(400).json({ error: 'Verification code expired. Please register again.' });
    }

    if (pending.attempts >= 5) {
      pendingSignups.delete(email);
      return res.status(429).json({ error: 'Too many invalid attempts. Please register again.' });
    }

    const valid = await bcrypt.compare(code, pending.codeHash);
    if (!valid) {
      pending.attempts += 1;
      return res.status(400).json({ error: 'Invalid verification code.' });
    }

    if (await User.exists({ email })) {
      pendingSignups.delete(email);
      return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    }

    const user = await User.create({ name: pending.name, email, password: pending.passwordHash });
    pendingSignups.delete(email);

    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!EMAIL_RE.test(email) || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    if (user.status === 'Suspended') {
      return res.status(403).json({ error: 'This account has been suspended. Please contact admin.' });
    }

    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', resetLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const user = await User.findOne({ email });
    if (user) {
      if (user.status === 'Suspended') {
        return res.status(403).json({ error: 'This account has been suspended. Please contact admin.' });
      }
      const code = crypto.randomInt(100000, 1000000).toString();
      user.resetCodeHash = await bcrypt.hash(code, 10);
      user.resetCodeExpires = new Date(Date.now() + 10 * 60 * 1000);
      user.resetAttempts = 0;
      await user.save();
      await sendOtpEmail(email, code, 'DocuFlex Password Reset Verification Code', 'password reset');
    }

    res.json({
      message: 'If an account exists for that email, a 6-digit verification code has been sent.'
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', resetLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    if (newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });

    const user = await User.findOne({ email }).select('+resetCodeHash +resetCodeExpires +resetAttempts');
    if (!user || !user.resetCodeHash || !user.resetCodeExpires) {
      return res.status(400).json({ error: 'Invalid or expired verification code.' });
    }

    if (user.resetCodeExpires.getTime() <= Date.now()) {
      user.resetCodeHash = null;
      user.resetCodeExpires = null;
      user.resetAttempts = 0;
      await user.save();
      return res.status(400).json({ error: 'Verification code expired. Please request a new one.' });
    }

    if (user.resetAttempts >= 5) {
      user.resetCodeHash = null;
      user.resetCodeExpires = null;
      user.resetAttempts = 0;
      await user.save();
      return res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
    }

    const valid = await bcrypt.compare(code, user.resetCodeHash);
    if (!valid) {
      user.resetAttempts += 1;
      await user.save();
      return res.status(400).json({ error: 'Invalid verification code.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.resetCodeHash = null;
    user.resetCodeExpires = null;
    user.resetAttempts = 0;
    await user.save();

    res.json({ message: 'Password updated successfully! You can now log in.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
