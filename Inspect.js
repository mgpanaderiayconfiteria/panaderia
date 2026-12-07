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

const runInspect = async () => {
  try {
    console.log('⏳ Conectando a MongoDB...');
    await mongoose.connect(MONGO_URI);
    console.log('🟢 Conectado.');

    const total = await Order.countDocuments({});
    console.log(`📦 Total de documentos en Order: ${total}`);

    const latest = await Order.find({}).sort({ createdAt: -1 }).limit(3).lean();
    console.log('\n--- ÚLTIMAS 3 ÓRDENES (ESTRUCTURA REAL) ---');
    console.log(JSON.stringify(latest, null, 2));

    const statuses = await Order.distinct('status');
    const paymentMethods = await Order.distinct('paymentMethod');
    console.log('\n--- VALORES DISTINTOS ---');
    console.log('status:', statuses);
    console.log('paymentMethod:', paymentMethods);

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ Error al inspeccionar órdenes:', err);
    process.exit(1);
  }
};

runInspect();