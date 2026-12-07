const fs = require('fs');
const path = require('path');

const loadEnvFile = (envPath) => {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
};

loadEnvFile(path.join(__dirname, 'backend', '.env'));
loadEnvFile(path.join(__dirname, '.env'));

const mongoose = require(path.join(__dirname, 'backend', 'node_modules', 'mongoose'));
const Order = require(path.join(__dirname, 'backend', 'models', 'Order'));

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/mg_panaderia';

const normalizeOrder = (order) => {
  const updates = {};

  if (!order.status) {
    updates.status = 'completed';
  }

  if (order.paymentMethod !== 'efectivo' && order.paymentMethod !== 'digital') {
    updates.paymentMethod = 'efectivo';
  }

  let itemsSubtotal = 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    const fixedItems = order.items.map((item) => {
      const qty = parseFloat(item.quantity) || 1;
      const price = parseFloat(item.price) || 0;
      const sub =
        item.subtotal !== undefined &&
        item.subtotal !== null &&
        !Number.isNaN(parseFloat(item.subtotal))
          ? parseFloat(item.subtotal)
          : price * qty;
      itemsSubtotal += sub;
      return {
        ...(item.toObject ? item.toObject() : item),
        price,
        quantity: qty,
        subtotal: sub,
        mode: item.mode || 'unit',
        detailLabel: item.detailLabel || ''
      };
    });
    updates.items = fixedItems;
  }

  const discount = parseFloat(order.discountAmount) || 0;
  const currentSubtotal =
    order.subtotal !== undefined &&
    order.subtotal !== null &&
    !Number.isNaN(parseFloat(order.subtotal))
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
    order.paidAmount !== undefined &&
    order.paidAmount !== null &&
    !Number.isNaN(parseFloat(order.paidAmount))
      ? parseFloat(order.paidAmount)
      : currentTotal;
  updates.changeAmount = parseFloat(order.changeAmount) || 0;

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
    console.log('⏳ Conectando a MongoDB...');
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
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error al normalizar órdenes:', error);
    process.exit(1);
  }
};

runMigration();