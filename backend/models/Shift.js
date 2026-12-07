const mongoose = require('mongoose');

const shiftSchema = new mongoose.Schema({
  sessionId: { type: String, default: null, index: true },
  employee: { type: String, required: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  shiftType: { type: String, enum: ['Mañana', 'Tarde', 'Noche'], default: 'Mañana' },
  initialCash: { type: Number, required: true, default: 0 },
  cashSales: { type: Number, default: 0 },
  digitalSales: { type: Number, default: 0 },
  expectedCash: { type: Number, default: 0 },
  actualCash: { type: Number, default: 0 },
  difference: { type: Number, default: 0 },
  totalRevenue: { type: Number, default: 0 },
  finalCashCalculated: { type: Number, default: 0 },
  ordersCount: { type: Number, default: 0 },
  openedAt: { type: Date },
  startTime: { type: Date, default: Date.now },
  endTime: { type: Date, default: Date.now },
  status: { type: String, enum: ['open', 'closed'], default: 'closed' }
}, { timestamps: true });

module.exports = mongoose.model('Shift', shiftSchema);