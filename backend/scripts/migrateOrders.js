const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Order = require('../models/Order');

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/mg_panaderia';

const normalizeOrder = (order) => {
  const updates = {};

  // 1. Estado
  if (!order.status) {
    updates.status = 'completed';
  }

  // 2. Método de pago
  if (order.paymentMethod !== 'efectivo' && order.paymentMethod !== 'digital') {
    updates.paymentMethod = 'efectivo';
  }

  // 3. Ítems y subtotales
  let itemsSubtotal = 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    const fixedItems = order.items.map((item) => {
      const qty = parseFloat(item.quantity) || 1;
      const price = parseFloat(item.price) || 0;
      const sub =
        item.subtotal !== undefined && item.subtotal !== null && !Number.isNaN(parseFloat(item.subtotal))
          ? parseFloat(item.subtotal)
          : price * qty;
      itemsSubtotal += sub;
      return {
        ...item.toObject?.() || item,
        price,
        quantity: qty,
        subtotal: sub,
        mode: item.mode || 'unit',
        detailLabel: item.detailLabel || ''
      };
    });
    updates.items = fixedItems;
  }

  // 4. Subtotal, descuento y total
  const discount = parseFloat(order.discountAmount) || 0;
  const currentSubtotal =
    order.subtotal !== undefined && order.subtotal !== null && !Number.isNaN(parseFloat(order.subtotal))
      ? parseFloat(order.subtotal)
      : itemsSubtotal || parseFloat(order.total) || 0;

  const currentTotal =
    order.total !== undefined && order.total !== null && !Number.isNaN(parseFloat(order.total))
      ? parseFloat(order.total)
      : Math.max(0, currentSubtotal - discount);

  updates.subtotal = currentSubtotal;
  updates.discountAmount = discount;
  updates.total = currentTotal;
  updates.paidAmount =
    order.paidAmount !== undefined && order.paidAmount !== null && !Number.isNaN(parseFloat(order.paidAmount))
      ? parseFloat(order.paidAmount)
      : currentTotal;
  updates.changeAmount = parseFloat(order.changeAmount) || 0;

  // 5. Empleado y sesión de caja
  if (!order.employee || String(order.employee).trim() === '') {
    updates.employee = 'Caja General';
  }

  if (order.cashSessionId === undefined) {
    updates.cashSessionId = null;
  }

  return updates;
};

const runMigration = async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('🟢 Conectado a MongoDB para normalizar órdenes...');

    const orders = await Order.find({});
    console.log(`📦 Órdenes encontradas: ${orders.length}`);

    let updatedCount = 0;

    for (const order of orders) {
      const updates = normalizeOrder(order);
      await Order.updateOne({ _id: order._id }, { $set: updates });
      updatedCount += 1;
    }

    console.log(`✅ Migración completada. Órdenes revisadas/normalizadas: ${updatedCount}`);
    process.exit(0);
  } catch (error) {
    console.error('❌ Error al normalizar órdenes:', error);
    process.exit(1);
  }
};

runMigration();