const mongoose = require('mongoose');

const historySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    file: { type: String, required: true, trim: true },
    operation: { type: String, required: true, trim: true },
    status: { type: String, enum: ['Success', 'Failed'], required: true },
    downloadName: { type: String, default: '' },
    fileSize: { type: Number, default: 0, min: 0 },
    errorMessage: { type: String, default: '' },
    errorCode: { type: String, default: '' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('History', historySchema);
