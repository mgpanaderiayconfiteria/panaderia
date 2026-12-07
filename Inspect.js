import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

function loadEnvIfExists() {
  const candidates = ['.env', './backend/.env', './server/.env'];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

loadEnvIfExists();

const MONGO_URI = process.env.MONGO_URI || process.env.DATABASE_URL;

if (!MONGO_URI) {
  console.error('❌ Falta MONGO_URI o DATABASE_URL. Podés correrlo así:');
  console.error('   $env:MONGO_URI="tu_uri_de_mongodb"; node Inspect.js');
  process.exit(1);
}

async function runInspect() {
  console.log('⏳ Conectando a MongoDB...');
  await mongoose.connect(MONGO_URI);
  console.log('🟢 Conectado.\n');

  const ordersCollection = mongoose.connection.db.collection('orders');
  const orders = await ordersCollection.find({}).sort({ createdAt: -1 }).toArray();
  console.log(`📦 Total de documentos en orders: ${orders.length}\n`);

  const WINDOW_MS = 30000;
  const sortedAsc = [...orders].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  const groups = [];
  for (const ord of sortedAsc) {
    const t = new Date(ord.createdAt || 0).getTime();
    const total = Number(ord.total || 0);
    const method = ord.paymentMethod || 'efectivo';
    const session = String(ord.cashSessionId || 'sin-sesion');

    const matchGroup = groups.find((g) => {
      const dt = Math.abs(t - g.baseTime);
      return (
        g.total === total &&
        g.method === method &&
        g.session === session &&
        dt <= WINDOW_MS
      );
    });

    if (matchGroup) {
      matchGroup.docs.push(ord);
    } else {
      groups.push({
        baseTime: t,
        total,
        method,
        session,
        docs: [ord]
      });
    }
  }

  const duplicatedGroups = groups.filter((g) => g.docs.length > 1);
  console.log(`🚨 Grupos con posible duplicación (mismo monto, método, sesión y <=30s): ${duplicatedGroups.length}`);

  duplicatedGroups.slice(-10).forEach((g, idx) => {
    console.log(`\n--- Grupo duplicado #${idx + 1} (${g.docs.length} docs) | Total: $${g.total} | Método: ${g.method} | Sesión: ${g.session} ---`);
    g.docs.forEach((d) => {
      const itemsSummary = Array.isArray(d.items)
        ? d.items.map((i) => `${i.name} (${i.quantityVal ?? i.quantity ?? 1})`).join(', ')
        : 'sin items';
      console.log(`  • _id: ${d._id} | createdAt: ${d.createdAt} | status: ${d.status} | items: [${itemsSummary}]`);
    });
  });

  console.log('\n🔎 Buscando referencias a "orders" o creación de órdenes en archivos .js...');
  const ignoreDirs = new Set(['node_modules', '.git', 'dist', 'build']);

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignoreDirs.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDir(fullPath);
      } else if (entry.name.endsWith('.js') && entry.name !== 'Inspect.js') {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (content.includes('/orders') || content.includes('Order.create') || content.includes('new Order')) {
          console.log(`  📄 ${fullPath}`);
        }
      }
    }
  }

  scanDir('.');

  await mongoose.disconnect();
  console.log('\n🔴 Desconectado.');
}

runInspect().catch((err) => {
  console.error('❌ Error en Inspect:', err);
  process.exit(1);
});