const mongoose = require('mongoose');

const comboItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  name: { type: String, default: '' },
  quantity: { type: Number, required: true, min: 0 }, // ej: 2 (unidades) o 250 (gramos)
  mode: {
    type: String,
    enum: ['unit', 'weight', 'porcion'],
    default: 'unit'
  }
}, { _id: false });

const productSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'El nombre del producto es obligatorio'],
    trim: true
  },
  category: {
    type: String,
    required: [true, 'La categoría es obligatoria'],
    trim: true,
    default: 'General'
  },
  subcategory: {
    type: String,
    trim: true,
    default: ''
  },

  // === NUEVO: CONFIGURACIÓN DE COMBOS ===
  isCombo: { type: Boolean, default: false },
  comboItems: [comboItemSchema],

  allowByUnit: { type: Boolean, default: true },
  allowByWeight: { type: Boolean, default: false },
  allowByPorcion: { type: Boolean, default: false },
  allowByAmount: { type: Boolean, default: false },

  // Precios de venta
  priceUnit: { type: Number, default: 0, min: 0 },
  priceHalfDozen: { type: Number, default: 0, min: 0 },
  priceDozen: { type: Number, default: 0, min: 0 },
  priceKg: { type: Number, default: 0, min: 0 },
  pricePorcion: { type: Number, default: 0, min: 0 },
  price: {
    type: Number,
    required: [true, 'El precio de venta es obligatorio'],
    default: 0,
    min: 0
  },

  // === COSTOS (COGS) POR MODALIDAD ===
  cogsUnit: { type: Number, default: 0, min: 0 },
  cogsHalfDozen: { type: Number, default: 0, min: 0 },
  cogsDozen: { type: Number, default: 0, min: 0 },
  cogsKg: { type: Number, default: 0, min: 0 },
  cogsPorcion: { type: Number, default: 0, min: 0 },
  cogs: {
    type: Number,
    default: 0,
    min: 0
  },

  // Stocks independientes por tipo de unidad
  stockUnits: { type: Number, default: 0, min: 0 },
  stockGrams: { type: Number, default: 0, min: 0 },
  stockPorciones: { type: Number, default: 0, min: 0 },

  // Umbrales de Stock Mínimo Personalizado
  minStockUnits: { type: Number, default: 0, min: 0 },
  minStockGrams: { type: Number, default: 0, min: 0 },
  minStockPorciones: { type: Number, default: 0, min: 0 },
  alertSent: { type: Boolean, default: false },

  // Campos retrocompatibles
  stock: { type: Number, default: 0, min: 0 },
  stockUnit: {
    type: String,
    enum: ['un', 'gr', 'kg', 'porcion'],
    default: 'un'
  },
  sellType: { type: String, default: 'unidad' },
  unit: { type: String, default: 'un' },
  image: { type: String, default: '' },
  salesCount: { type: Number, default: 0 }
}, {
  timestamps: true
});

module.exports = mongoose.model('Product', productSchema);