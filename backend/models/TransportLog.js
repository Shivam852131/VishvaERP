const mongoose = require('mongoose');

const transportLogSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  routeId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportRoute', required: true },
  type: {
    type: String,
    enum: ['trip', 'maintenance', 'fuel', 'inspection', 'delay'],
    default: 'trip',
  },
  title: { type: String, required: true, trim: true },
  details: { type: String, default: '', trim: true },
  odometerKm: { type: Number, default: 0 },
  fuelLiters: { type: Number, default: 0 },
  cost: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['logged', 'in-progress', 'completed'],
    default: 'completed',
  },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  date: { type: Date, default: Date.now },
}, { timestamps: true });

transportLogSchema.index({ collegeId: 1, routeId: 1, date: -1 });

module.exports = mongoose.model('TransportLog', transportLogSchema);
