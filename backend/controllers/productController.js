const Product = require('../models/Product');

// Función auxiliar para calcular el costo real de un combo según sus componentes
const calculateComboCogs = async (comboItems) => {
  if (!Array.isArray(comboItems) || comboItems.length === 0) return { totalCogs: 0, populatedItems: [] };

  let totalCogs = 0;
  const populatedItems = [];

  for (const item of comboItems) {
    const prodId = item.product || item.productId || item._id;
    const qty = parseFloat(item.quantity) || 0;
    const mode = item.mode || 'unit';

    if (!prodId || qty <= 0) continue;

    const compProd = await Product.findById(prodId);
    if (!compProd) continue;

    let itemCost = 0;
    if (mode === 'weight') {
      const costPerKg = parseFloat(compProd.cogsKg) || (parseFloat(compProd.cogs) * 1000) || 0;
      itemCost = (costPerKg / 1000) * qty; // qty en gramos
    } else if (mode === 'porcion') {
      const costPorcion = parseFloat(compProd.cogsPorcion) || parseFloat(compProd.cogs) || 0;
      itemCost = costPorcion * qty;
    } else {
      const costUnit = parseFloat(compProd.cogsUnit) || parseFloat(compProd.cogs) || 0;
      itemCost = costUnit * qty;
    }

    totalCogs += itemCost;
    populatedItems.push({
      product: compProd._id,
      name: compProd.name,
      quantity: qty,
      mode
    });
  }

  return { totalCogs: Number(totalCogs.toFixed(2)), populatedItems };
};

exports.getProducts = async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    res.status(200).json(products);
  } catch (error) {
    console.error('❌ [PRODUCTOS ERROR] Error en getProducts:', error.message);
    res.status(500).json({ message: 'Error al obtener los productos', error: error.message });
  }
};

exports.createProduct = async (req, res) => {
  try {
    const {
      name,
      category,
      subcategory,
      isCombo,
      comboItems,
      allowByUnit,
      allowByWeight,
      allowByPorcion,
      allowByAmount,
      priceUnit,
      priceHalfDozen,
      priceDozen,
      priceKg,
      pricePorcion,
      cogsUnit,
      cogsHalfDozen,
      cogsDozen,
      cogsKg,
      cogsPorcion,
      cogs,
      stockUnits,
      stockGrams,
      stockPorciones,
      minStockUnits,
      minStockGrams,
      minStockPorciones,
      image
    } = req.body;

    const parsedPriceUnit = parseFloat(priceUnit || 0);
    const parsedPriceHalfDozen = parseFloat(priceHalfDozen || 0);
    const parsedPriceDozen = parseFloat(priceDozen || 0);
    const parsedPriceKg = parseFloat(priceKg || 0);
    const parsedPricePorcion = parseFloat(pricePorcion || 0);

    let parsedCogsUnit = parseFloat(cogsUnit || 0);
    let parsedCogsHalfDozen = parseFloat(cogsHalfDozen || 0);
    let parsedCogsDozen = parseFloat(cogsDozen || 0);
    let parsedCogsKg = parseFloat(cogsKg || 0);
    let parsedCogsPorcion = parseFloat(cogsPorcion || 0);

    let finalComboItems = [];
    let mainCogs = 0;

    if (isCombo) {
      const { totalCogs, populatedItems } = await calculateComboCogs(comboItems);
      finalComboItems = populatedItems;
      parsedCogsUnit = totalCogs;
      mainCogs = totalCogs;
    } else {
      if (!parsedCogsUnit) {
        if (parsedCogsDozen > 0) parsedCogsUnit = parsedCogsDozen / 12;
        else if (parsedCogsHalfDozen > 0) parsedCogsUnit = parsedCogsHalfDozen / 6;
        else if (cogs) parsedCogsUnit = parseFloat(cogs);
      }
      mainCogs = parsedCogsUnit || (parsedCogsKg ? parsedCogsKg / 1000 : 0) || parsedCogsPorcion || parseFloat(cogs || 0);
    }

    const mainPrice = parsedPriceUnit || parsedPriceHalfDozen || parsedPriceDozen || parsedPriceKg || parsedPricePorcion || 0;

    let primaryStock = 0;
    let primaryStockUnit = 'un';

    if (!isCombo) {
      if (allowByUnit) {
        primaryStock = parseFloat(stockUnits || 0);
        primaryStockUnit = 'un';
      } else if (allowByWeight) {
        primaryStock = parseFloat(stockGrams || 0);
        primaryStockUnit = 'gr';
      } else if (allowByPorcion) {
        primaryStock = parseFloat(stockPorciones || 0);
        primaryStockUnit = 'porcion';
      }
    }

    const newProduct = new Product({
      name,
      category: isCombo ? (category?.trim() || 'Combos') : (category?.trim() || 'General'),
      subcategory: subcategory?.trim() || '',
      isCombo: Boolean(isCombo),
      comboItems: finalComboItems,
      allowByUnit: isCombo ? true : Boolean(allowByUnit),
      allowByWeight: isCombo ? false : Boolean(allowByWeight),
      allowByPorcion: isCombo ? false : Boolean(allowByPorcion),
      allowByAmount: isCombo ? false : Boolean(allowByAmount),
      priceUnit: parsedPriceUnit,
      priceHalfDozen: isCombo ? 0 : parsedPriceHalfDozen,
      priceDozen: isCombo ? 0 : parsedPriceDozen,
      priceKg: isCombo ? 0 : parsedPriceKg,
      pricePorcion: isCombo ? 0 : parsedPricePorcion,
      price: mainPrice,
      cogsUnit: parsedCogsUnit,
      cogsHalfDozen: isCombo ? 0 : parsedCogsHalfDozen,
      cogsDozen: isCombo ? 0 : parsedCogsDozen,
      cogsKg: isCombo ? 0 : parsedCogsKg,
      cogsPorcion: isCombo ? 0 : parsedCogsPorcion,
      cogs: mainCogs,
      stockUnits: isCombo ? 9999 : parseFloat(stockUnits || 0),
      stockGrams: isCombo ? 0 : parseFloat(stockGrams || 0),
      stockPorciones: isCombo ? 0 : parseFloat(stockPorciones || 0),
      minStockUnits: isCombo ? 0 : parseFloat(minStockUnits || 0),
      minStockGrams: isCombo ? 0 : parseFloat(minStockGrams || 0),
      minStockPorciones: isCombo ? 0 : parseFloat(minStockPorciones || 0),
      stock: isCombo ? 9999 : primaryStock,
      stockUnit: primaryStockUnit,
      sellType: isCombo ? 'unidad' : (allowByWeight ? 'peso' : allowByPorcion ? 'porcion' : 'unidad'),
      unit: primaryStockUnit,
      image: image || ''
    });

    const savedProduct = await newProduct.save();
    res.status(201).json(savedProduct);
  } catch (error) {
    console.error('❌ [PRODUCTOS ERROR] Error en createProduct:', error.message);
    res.status(400).json({ message: 'Error al crear el producto', error: error.message });
  }
};

exports.updateProduct = async (req, res) => {
  const { id } = req.params;
  try {
    const {
      category,
      subcategory,
      isCombo,
      comboItems,
      priceUnit,
      priceHalfDozen,
      priceDozen,
      priceKg,
      pricePorcion,
      cogsUnit,
      cogsHalfDozen,
      cogsDozen,
      cogsKg,
      cogsPorcion,
      cogs,
      allowByUnit,
      allowByWeight,
      allowByPorcion,
      stockUnits,
      stockGrams,
      stockPorciones,
      minStockUnits,
      minStockGrams,
      minStockPorciones
    } = req.body;

    const parsedPriceUnit = parseFloat(priceUnit || 0);
    const parsedPriceHalfDozen = parseFloat(priceHalfDozen || 0);
    const parsedPriceDozen = parseFloat(priceDozen || 0);
    const parsedPriceKg = parseFloat(priceKg || 0);
    const parsedPricePorcion = parseFloat(pricePorcion || 0);

    let parsedCogsUnit = parseFloat(cogsUnit || 0);
    let parsedCogsHalfDozen = parseFloat(cogsHalfDozen || 0);
    let parsedCogsDozen = parseFloat(cogsDozen || 0);
    let parsedCogsKg = parseFloat(cogsKg || 0);
    let parsedCogsPorcion = parseFloat(cogsPorcion || 0);

    const updateData = { ...req.body };
    if (category) updateData.category = category.trim();
    if (subcategory !== undefined) updateData.subcategory = subcategory.trim();

    if (isCombo) {
      const { totalCogs, populatedItems } = await calculateComboCogs(comboItems);
      updateData.isCombo = true;
      updateData.comboItems = populatedItems;
      updateData.cogsUnit = totalCogs;
      updateData.cogs = totalCogs;
      updateData.allowByUnit = true;
      updateData.allowByWeight = false;
      updateData.allowByPorcion = false;
      updateData.allowByAmount = false;
      updateData.stockUnits = 9999;
      updateData.stock = 9999;
    } else {
      updateData.isCombo = false;
      updateData.comboItems = [];
      if (!parsedCogsUnit) {
        if (parsedCogsDozen > 0) parsedCogsUnit = parsedCogsDozen / 12;
        else if (parsedCogsHalfDozen > 0) parsedCogsUnit = parsedCogsHalfDozen / 6;
        else if (cogs) parsedCogsUnit = parseFloat(cogs);
      }
      const mainCogs = parsedCogsUnit || (parsedCogsKg ? parsedCogsKg / 1000 : 0) || parsedCogsPorcion || parseFloat(cogs || 0);
      updateData.cogsUnit = parsedCogsUnit;
      updateData.cogsHalfDozen = parsedCogsHalfDozen;
      updateData.cogsDozen = parsedCogsDozen;
      updateData.cogsKg = parsedCogsKg;
      updateData.cogsPorcion = parsedCogsPorcion;
      updateData.cogs = mainCogs;
    }

    updateData.priceUnit = parsedPriceUnit;
    updateData.priceHalfDozen = parsedPriceHalfDozen;
    updateData.priceDozen = parsedPriceDozen;
    updateData.priceKg = parsedPriceKg;
    updateData.pricePorcion = parsedPricePorcion;
    updateData.price = parsedPriceUnit || parsedPriceHalfDozen || parsedPriceDozen || parsedPriceKg || parsedPricePorcion || req.body.price || 0;

    if (!isCombo) {
      if (minStockUnits !== undefined) updateData.minStockUnits = parseFloat(minStockUnits || 0);
      if (minStockGrams !== undefined) updateData.minStockGrams = parseFloat(minStockGrams || 0);
      if (minStockPorciones !== undefined) updateData.minStockPorciones = parseFloat(minStockPorciones || 0);

      const currentProd = await Product.findById(id);
      if (currentProd) {
        const nextStockUnits = stockUnits !== undefined ? parseFloat(stockUnits) : currentProd.stockUnits;
        const nextStockGrams = stockGrams !== undefined ? parseFloat(stockGrams) : currentProd.stockGrams;
        const nextStockPorciones = stockPorciones !== undefined ? parseFloat(stockPorciones) : currentProd.stockPorciones;

        const nextMinUnits = minStockUnits !== undefined ? parseFloat(minStockUnits) : currentProd.minStockUnits;
        const nextMinGrams = minStockGrams !== undefined ? parseFloat(minStockGrams) : currentProd.minStockGrams;
        const nextMinPorciones = minStockPorciones !== undefined ? parseFloat(minStockPorciones) : currentProd.minStockPorciones;

        if (
          (currentProd.allowByUnit && nextMinUnits > 0 && nextStockUnits > nextMinUnits) ||
          (currentProd.allowByWeight && nextMinGrams > 0 && nextStockGrams > nextMinGrams) ||
          (currentProd.allowByPorcion && nextMinPorciones > 0 && nextStockPorciones > nextMinPorciones)
        ) {
          updateData.alertSent = false;
        }
      }

      if (allowByUnit) {
        updateData.stock = parseFloat(stockUnits || 0);
        updateData.stockUnit = 'un';
      } else if (allowByWeight) {
        updateData.stock = parseFloat(stockGrams || 0);
        updateData.stockUnit = 'gr';
      } else if (allowByPorcion) {
        updateData.stock = parseFloat(stockPorciones || 0);
        updateData.stockUnit = 'porcion';
      }
    }

    const updatedProduct = await Product.findByIdAndUpdate(
      id,
      updateData,
      { new: true, runValidators: true }
    );

    if (!updatedProduct) {
      return res.status(404).json({ message: 'Producto no encontrado' });
    }

    res.status(200).json(updatedProduct);
  } catch (error) {
    console.error(`❌ [PRODUCTOS ERROR] Error al actualizar ID ${id}:`, error.message);
    res.status(400).json({ message: 'Error al actualizar el producto', error: error.message });
  }
};

exports.deleteProduct = async (req, res) => {
  const { id } = req.params;
  try {
    const deletedProduct = await Product.findByIdAndDelete(id);
    if (!deletedProduct) {
      return res.status(404).json({ message: 'Producto no encontrado' });
    }
    res.status(200).json({ message: 'Producto eliminado correctamente', id });
  } catch (error) {
    console.error(`❌ [PRODUCTOS ERROR] Error al eliminar ID ${id}:`, error.message);
    res.status(500).json({ message: 'Error al eliminar el producto', error: error.message });
  }
};