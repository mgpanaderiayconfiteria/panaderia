const PurchaseTransaction = require('../models/PurchaseTransaction');
const Product = require('../models/Product');

// Obtener todas las compras / facturas
exports.getPurchaseTransactions = async (req, res) => {
  try {
    const transactions = await PurchaseTransaction.find().sort({ createdAt: -1 });
    res.json(transactions);
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener compras', error: error.message });
  }
};

// Crear ingreso / compra y sumar stock
exports.createPurchaseTransaction = async (req, res) => {
  try {
    const {
      supplierId,
      supplierName,
      items,
      totalAmount,
      invoiceNumber,
      paymentMethod,
      isPaid,
      notes
    } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ message: 'Debes incluir al menos un producto' });
    }

    const transaction = new PurchaseTransaction({
      supplier: supplierId || undefined,
      supplierName,
      items,
      totalAmount: Number(totalAmount) || 0,
      invoiceNumber: invoiceNumber || '',
      paymentMethod: paymentMethod || 'Efectivo',
      isPaid: isPaid !== undefined ? Boolean(isPaid) : paymentMethod !== 'Pendiente',
      notes: notes || ''
    });

    await transaction.save();

    // Aumentar stock de cada producto según su modalidad
    for (const item of items) {
      const productId = item.product || item.productId;
      const product = productId ? await Product.findById(productId) : null;
      if (product) {
        const qtyNum = Number(item.quantity) || 0;
        if (item.sellType === 'peso' || product.allowByWeight) {
          // Si viene en kg (ej. 5), convertir a gramos (5000) si es < 100 o mantener gramos si ya viene en gramos
          const gramsToAdd = qtyNum < 100 && !item.isGrams ? qtyNum * 1000 : qtyNum;
          product.stockGrams = (Number(product.stockGrams) || 0) + gramsToAdd;
        } else if (item.sellType === 'porcion' || product.allowByPorcion) {
          product.stockPorciones = (Number(product.stockPorciones) || 0) + qtyNum;
        } else {
          product.stockUnits = (Number(product.stockUnits) || 0) + qtyNum;
        }
        await product.save();
      }
    }

    res.status(201).json({
      message: 'Ingreso múltiple y pago registrado con éxito',
      transaction
    });
  } catch (error) {
    res.status(500).json({ message: 'Error al procesar la compra', error: error.message });
  }
};

// Editar una compra / factura existente y ajustar diferencia de stock
exports.updatePurchaseTransaction = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await PurchaseTransaction.findById(id);

    if (!existing) {
      return res.status(404).json({ message: 'Compra o factura no encontrada' });
    }

    const {
      supplierId,
      supplierName,
      items,
      totalAmount,
      invoiceNumber,
      paymentMethod,
      isPaid,
      notes
    } = req.body;

    // 1. Revertir stock anterior
    if (Array.isArray(existing.items)) {
      for (const oldItem of existing.items) {
        const prodId = oldItem.product || oldItem.productId;
        const product = prodId ? await Product.findById(prodId) : null;
        if (product) {
          const oldQty = Number(oldItem.quantity) || 0;
          if (oldItem.sellType === 'peso' || product.allowByWeight) {
            const oldGrams = oldQty < 100 && !oldItem.isGrams ? oldQty * 1000 : oldQty;
            product.stockGrams = Math.max(0, (Number(product.stockGrams) || 0) - oldGrams);
          } else if (oldItem.sellType === 'porcion' || product.allowByPorcion) {
            product.stockPorciones = Math.max(0, (Number(product.stockPorciones) || 0) - oldQty);
          } else {
            product.stockUnits = Math.max(0, (Number(product.stockUnits) || 0) - oldQty);
          }
          await product.save();
        }
      }
    }

    // 2. Actualizar datos de la transacción
    if (supplierId !== undefined) existing.supplier = supplierId || undefined;
    if (supplierName !== undefined) existing.supplierName = supplierName;
    if (Array.isArray(items)) existing.items = items;
    if (totalAmount !== undefined) existing.totalAmount = Number(totalAmount) || 0;
    if (invoiceNumber !== undefined) existing.invoiceNumber = invoiceNumber;
    if (paymentMethod !== undefined) {
      existing.paymentMethod = paymentMethod;
      existing.isPaid = isPaid !== undefined ? Boolean(isPaid) : paymentMethod !== 'Pendiente';
    } else if (isPaid !== undefined) {
      existing.isPaid = Boolean(isPaid);
    }
    if (notes !== undefined) existing.notes = notes;

    await existing.save();

    // 3. Aplicar nuevo stock
    const targetItems = Array.isArray(items) ? items : existing.items || [];
    for (const newItem of targetItems) {
      const prodId = newItem.product || newItem.productId;
      const product = prodId ? await Product.findById(prodId) : null;
      if (product) {
        const newQty = Number(newItem.quantity) || 0;
        if (newItem.sellType === 'peso' || product.allowByWeight) {
          const newGrams = newQty < 100 && !newItem.isGrams ? newQty * 1000 : newQty;
          product.stockGrams = (Number(product.stockGrams) || 0) + newGrams;
        } else if (newItem.sellType === 'porcion' || product.allowByPorcion) {
          product.stockPorciones = (Number(product.stockPorciones) || 0) + newQty;
        } else {
          product.stockUnits = (Number(product.stockUnits) || 0) + newQty;
        }
        await product.save();
      }
    }

    res.json({
      message: 'Compra / factura actualizada con éxito',
      transaction: existing
    });
  } catch (error) {
    res.status(500).json({ message: 'Error al actualizar la compra', error: error.message });
  }
};

// Marcar compra / remito como pagado
exports.markPurchaseAsPaid = async (req, res) => {
  try {
    const { id } = req.params;
    const transaction = await PurchaseTransaction.findById(id);

    if (!transaction) {
      return res.status(404).json({ message: 'Compra o remito no encontrado' });
    }

    transaction.isPaid = true;
    if (transaction.paymentMethod === 'Pendiente' || !transaction.paymentMethod) {
      transaction.paymentMethod = 'Efectivo';
    }

    await transaction.save();

    res.json({
      message: 'Compra marcada como pagada',
      transaction
    });
  } catch (error) {
    res.status(500).json({ message: 'Error al marcar como pagado', error: error.message });
  }
};