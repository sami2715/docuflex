const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    status: { type: String, enum: ['Active', 'Suspended'], default: 'Active' },
    favourites: {
      type: [String],
      default: []
    },
    resetCodeHash: { type: String, default: null, select: false },
    resetCodeExpires: { type: Date, default: null, select: false },
    resetAttempts: { type: Number, default: 0, select: false }
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
