import React, { useState, useContext, useMemo } from 'react';
import { ProductContext } from '../context/ProductContext';

const INITIAL_FORM = {
  name: '',
  category: '',
  subcategory: '',
  isCombo: false,
  comboItems: [],
  allowByUnit: true,
  allowByWeight: false,
  allowByPorcion: false,
  allowByAmount: false,
  priceUnit: '',
  priceHalfDozen: '',
  priceDozen: '',
  priceKg: '',
  pricePorcion: '',
  cogsUnit: '',
  cogsHalfDozen: '',
  cogsDozen: '',
  cogsKg: '',
  cogsPorcion: '',
  cogs: '',
  desiredMargin: '',
  stockUnits: '',
  stockGrams: '',
  stockPorciones: '',
  minStockUnits: '',
  minStockGrams: '',
  minStockPorciones: '',
  image: ''
};

const ProductsManager = () => {
  const { products, addProduct, updateProduct, deleteProduct } = useContext(ProductContext);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [editingId, setEditingId] = useState(null);

  // Estados para agregar ingredientes al combo
  const [selectedCompId, setSelectedCompId] = useState('');
  const [compQty, setCompQty] = useState('1');
  const [compMode, setCompMode] = useState('unit');

  // === ESTADOS PARA FILTROS ===
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSubcategory, setSelectedSubcategory] = useState('');

  // Productos simples disponibles para armar combos (excluye otros combos)
  const simpleProducts = useMemo(() => {
    return products.filter((p) => !p.isCombo);
  }, [products]);

  // Calcular costo total dinámico del combo en el formulario
  const calculatedComboCost = useMemo(() => {
    if (!formData.isCombo || !Array.isArray(formData.comboItems)) return 0;
    return formData.comboItems.reduce((total, item) => {
      const prod = products.find((p) => (p._id || p.id) === (item.product?._id || item.product));
      if (!prod) return total;
      const qty = parseFloat(item.quantity) || 0;
      if (item.mode === 'weight') {
        const costKg = parseFloat(prod.cogsKg) || (parseFloat(prod.cogs) * 1000) || 0;
        return total + (costKg / 1000) * qty;
      } else if (item.mode === 'porcion') {
        const costPorc = parseFloat(prod.cogsPorcion) || parseFloat(prod.cogs) || 0;
        return total + costPorc * qty;
      } else {
        const costUn = parseFloat(prod.cogsUnit) || parseFloat(prod.cogs) || 0;
        return total + costUn * qty;
      }
    }, 0);
  }, [formData.isCombo, formData.comboItems, products]);

  const handleToggleComboMode = (isComboVal) => {
    setFormData((prev) => ({
      ...prev,
      isCombo: isComboVal,
      category: isComboVal ? 'Combos' : '',
      allowByUnit: true,
      allowByWeight: false,
      allowByPorcion: false,
      allowByAmount: false,
      comboItems: isComboVal ? prev.comboItems : []
    }));
  };

  const handleAddComboIngredient = () => {
    const qtyNum = parseFloat(compQty);
    if (!selectedCompId || isNaN(qtyNum) || qtyNum <= 0) return;

    const prodObj = simpleProducts.find((p) => (p._id || p.id) === selectedCompId);
    if (!prodObj) return;

    setFormData((prev) => {
      const existingIndex = prev.comboItems.findIndex(
        (i) => (i.product?._id || i.product) === selectedCompId && i.mode === compMode
      );

      let updatedItems = [...prev.comboItems];
      if (existingIndex >= 0) {
        updatedItems[existingIndex].quantity += qtyNum;
      } else {
        updatedItems.push({
          product: selectedCompId,
          name: prodObj.name,
          quantity: qtyNum,
          mode: compMode
        });
      }

      // Recalcular costo y precio si hay margen deseado
      const newCost = updatedItems.reduce((acc, item) => {
        const p = simpleProducts.find((sp) => (sp._id || sp.id) === item.product);
        if (!p) return acc;
        if (item.mode === 'weight') return acc + ((parseFloat(p.cogsKg) || parseFloat(p.cogs) * 1000 || 0) / 1000) * item.quantity;
        if (item.mode === 'porcion') return acc + (parseFloat(p.cogsPorcion) || parseFloat(p.cogs) || 0) * item.quantity;
        return acc + (parseFloat(p.cogsUnit) || parseFloat(p.cogs) || 0) * item.quantity;
      }, 0);

      const margin = parseFloat(prev.desiredMargin) || 0;
      const newPrice = margin > 0 && newCost > 0 ? (newCost * (1 + margin / 100)).toFixed(2) : prev.priceUnit;

      return {
        ...prev,
        comboItems: updatedItems,
        cogsUnit: newCost.toFixed(2),
        cogs: newCost.toFixed(2),
        priceUnit: newPrice
      };
    });

    setSelectedCompId('');
    setCompQty('1');
  };

  const handleRemoveComboIngredient = (index) => {
    setFormData((prev) => {
      const updatedItems = prev.comboItems.filter((_, idx) => idx !== index);
      return { ...prev, comboItems: updatedItems };
    });
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleCostOrMarginChange = (e) => {
    const { name, value } = e.target;
    const numVal = parseFloat(value) || 0;

    setFormData((prev) => {
      const updated = { ...prev, [name]: value };

      if (prev.isCombo) {
        const comboCost = calculatedComboCost;
        if (name === 'desiredMargin' && numVal > 0 && comboCost > 0) {
          updated.priceUnit = (comboCost * (1 + numVal / 100)).toFixed(2);
        }
        return updated;
      }

      if (name === 'cogsDozen' && numVal > 0) {
        updated.cogsUnit = (numVal / 12).toFixed(2);
        updated.cogsHalfDozen = (numVal / 2).toFixed(2);
        updated.cogs = updated.cogsUnit;
      } else if (name === 'cogsUnit' && numVal > 0) {
        updated.cogsHalfDozen = (numVal * 6).toFixed(2);
        updated.cogsDozen = (numVal * 12).toFixed(2);
        updated.cogs = value;
      } else if (name === 'cogs') {
        updated.cogsUnit = value;
      }

      const costUnit = parseFloat(updated.cogsUnit || updated.cogs) || 0;
      const margin = name === 'desiredMargin' ? numVal : parseFloat(prev.desiredMargin) || 0;

      if (costUnit > 0 && margin > 0) {
        const calculatedPriceUnit = (costUnit * (1 + margin / 100)).toFixed(2);

        if (prev.allowByUnit) {
          updated.priceUnit = calculatedPriceUnit;
          updated.priceHalfDozen = (calculatedPriceUnit * 6).toFixed(2);
          updated.priceDozen = (calculatedPriceUnit * 12).toFixed(2);
        }
        if (prev.allowByWeight || prev.allowByAmount) {
          const costKg = parseFloat(updated.cogsKg) || 0;
          if (costKg > 0) updated.priceKg = (costKg * (1 + margin / 100)).toFixed(2);
        }
      }
      return updated;
    });
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setFormData((prev) => ({ ...prev, image: reader.result }));
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name || !formData.category) return;
    if (formData.isCombo && formData.comboItems.length === 0) {
      alert('Agregá al menos un producto dentro del combo.');
      return;
    }

    const finalCogs = formData.isCombo ? calculatedComboCost : parseFloat(formData.cogsUnit || formData.cogs || 0);

    const payload = {
      ...formData,
      category: formData.category.trim(),
      subcategory: formData.subcategory.trim(),
      isCombo: Boolean(formData.isCombo),
      comboItems: formData.isCombo
        ? formData.comboItems.map((i) => ({
            product: i.product?._id || i.product,
            name: i.name,
            quantity: parseFloat(i.quantity),
            mode: i.mode
          }))
        : [],
      priceUnit: parseFloat(formData.priceUnit || 0),
      priceHalfDozen: formData.isCombo ? 0 : parseFloat(formData.priceHalfDozen || 0),
      priceDozen: formData.isCombo ? 0 : parseFloat(formData.priceDozen || 0),
      priceKg: formData.isCombo ? 0 : parseFloat(formData.priceKg || 0),
      pricePorcion: formData.isCombo ? 0 : parseFloat(formData.pricePorcion || 0),
      cogsUnit: finalCogs,
      cogsHalfDozen: formData.isCombo ? 0 : parseFloat(formData.cogsHalfDozen || 0),
      cogsDozen: formData.isCombo ? 0 : parseFloat(formData.cogsDozen || 0),
      cogsKg: formData.isCombo ? 0 : parseFloat(formData.cogsKg || 0),
      cogsPorcion: formData.isCombo ? 0 : parseFloat(formData.cogsPorcion || 0),
      cogs: finalCogs,
      desiredMargin: parseFloat(formData.desiredMargin || 0),
      stockUnits: formData.isCombo ? 9999 : parseFloat(formData.stockUnits || 0),
      stockGrams: formData.isCombo ? 0 : parseFloat(formData.stockGrams || 0),
      stockPorciones: formData.isCombo ? 0 : parseFloat(formData.stockPorciones || 0),
      minStockUnits: formData.isCombo ? 0 : parseFloat(formData.minStockUnits || 0),
      minStockGrams: formData.isCombo ? 0 : parseFloat(formData.minStockGrams || 0),
      minStockPorciones: formData.isCombo ? 0 : parseFloat(formData.minStockPorciones || 0)
    };

    editingId ? await updateProduct(editingId, payload) : await addProduct(payload);
    handleCancelEdit();
  };

  const handleEdit = (p) => {
    setEditingId(p._id || p.id);
    const costUnit = parseFloat(p.cogsUnit || p.cogs || 0);
    const priceUnit = parseFloat(p.priceUnit || p.priceKg || p.pricePorcion || 0);
    let calculatedMargin = p.desiredMargin || '';

    if (!calculatedMargin && costUnit > 0 && priceUnit > 0) {
      calculatedMargin = (((priceUnit - costUnit) / costUnit) * 100).toFixed(1);
    }

    setFormData({
      name: p.name || '',
      category: p.category || '',
      subcategory: p.subcategory || '',
      isCombo: Boolean(p.isCombo),
      comboItems: Array.isArray(p.comboItems) ? p.comboItems : [],
      allowByUnit: p.allowByUnit ?? true,
      allowByWeight: p.allowByWeight ?? false,
      allowByPorcion: p.allowByPorcion ?? false,
      allowByAmount: p.allowByAmount ?? false,
      priceUnit: p.priceUnit || '',
      priceHalfDozen: p.priceHalfDozen || '',
      priceDozen: p.priceDozen || '',
      priceKg: p.priceKg || '',
      pricePorcion: p.pricePorcion || '',
      cogsUnit: p.cogsUnit || p.cogs || '',
      cogsHalfDozen: p.cogsHalfDozen || '',
      cogsDozen: p.cogsDozen || '',
      cogsKg: p.cogsKg || '',
      cogsPorcion: p.cogsPorcion || '',
      cogs: p.cogs || '',
      desiredMargin: calculatedMargin,
      stockUnits: p.stockUnits || '',
      stockGrams: p.stockGrams || '',
      stockPorciones: p.stockPorciones || '',
      minStockUnits: p.minStockUnits || '',
      minStockGrams: p.minStockGrams || '',
      minStockPorciones: p.minStockPorciones || '',
      image: p.image || ''
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id) => {
    if (window.confirm('¿Estás seguro de que deseas eliminar este producto?')) {
      await deleteProduct(id);
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setFormData(INITIAL_FORM);
    setSelectedCompId('');
    setCompQty('1');
  };

  const categoriesList = useMemo(() => {
    const cats = products.map((p) => p.category?.trim()).filter(Boolean);
    return Array.from(new Set(cats)).sort();
  }, [products]);

  const subcategoriesList = useMemo(() => {
    const filteredByCat = selectedCategory
      ? products.filter((p) => p.category?.trim().toLowerCase() === selectedCategory.toLowerCase())
      : products;
    const subs = filteredByCat.map((p) => p.subcategory?.trim()).filter(Boolean);
    return Array.from(new Set(subs)).sort();
  }, [products, selectedCategory]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchSearch = (p.name || '').toLowerCase().includes(searchQuery.toLowerCase());
      const matchCat = !selectedCategory || (p.category || '').toLowerCase() === selectedCategory.toLowerCase();
      const matchSub = !selectedSubcategory || (p.subcategory || '').toLowerCase() === selectedSubcategory.toLowerCase();
      return matchSearch && matchCat && matchSub;
    });
  }, [products, searchQuery, selectedCategory, selectedSubcategory]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
    setSelectedSubcategory('');
  };

  return (
    <div style={{ width: '100%' }}>
      {/* FORMULARIO DE PRODUCTO / COMBO */}
      <div style={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', flexWrap: 'wrap', gap: '10px' }}>
          <h2 style={{ ...styles.title, margin: 0 }}>
            {editingId ? (formData.isCombo ? 'EDITAR COMBO PROMOCIONAL' : 'EDITAR PRODUCTO Y COSTOS') : 'ALTA DE PRODUCTO O COMBO'}
          </h2>

          {/* SELECTOR TIPO: INDIVIDUAL VS COMBO */}
          <div style={{ display: 'flex', gap: '6px', backgroundColor: '#f1f5f9', padding: '4px', borderRadius: '6px' }}>
            <button
              type="button"
              onClick={() => handleToggleComboMode(false)}
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: 'none',
                fontWeight: 'bold',
                fontSize: '0.8rem',
                cursor: 'pointer',
                backgroundColor: !formData.isCombo ? '#1b4332' : 'transparent',
                color: !formData.isCombo ? '#fff' : '#475569'
              }}
            >
              🥐 Producto Individual
            </button>
            <button
              type="button"
              onClick={() => handleToggleComboMode(true)}
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: 'none',
                fontWeight: 'bold',
                fontSize: '0.8rem',
                cursor: 'pointer',
                backgroundColor: formData.isCombo ? '#9333ea' : 'transparent',
                color: formData.isCombo ? '#fff' : '#475569'
              }}
            >
              🎁 Armar Combo / Kit
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={styles.formContainer}>
          <div style={styles.formRow}>
            <div style={{ ...styles.group, flex: '2' }}>
              <label style={styles.label}>{formData.isCombo ? 'Nombre del Combo' : 'Nombre del Producto'}</label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder={formData.isCombo ? 'Ej. Combo Desayuno (Café + 2 Medialunas)' : 'Ej. Facturas de Manteca'}
                style={styles.input}
                required
              />
            </div>

            <div style={styles.group}>
              <label style={styles.label}>Categoría</label>
              <input
                type="text"
                name="category"
                value={formData.category}
                onChange={handleChange}
                placeholder={formData.isCombo ? 'Combos' : 'Ej. Panadería'}
                style={styles.input}
                required
              />
            </div>

            <div style={styles.group}>
              <label style={styles.label}>Subcategoría (Opcional)</label>
              <input
                type="text"
                name="subcategory"
                value={formData.subcategory}
                onChange={handleChange}
                placeholder={formData.isCombo ? 'Ej. Desayunos / Meriendas' : 'Ej. Dulce'}
                style={styles.input}
              />
            </div>

            <div style={{ ...styles.group, backgroundColor: '#f0fdf4', padding: '6px', borderRadius: '4px', border: '1px solid #bbf7d0' }}>
              <label style={{ ...styles.label, color: '#166534' }}>Margen Deseado (%)</label>
              <input
                type="number"
                step="0.1"
                name="desiredMargin"
                value={formData.desiredMargin}
                onChange={handleCostOrMarginChange}
                placeholder="Ej. 80"
                style={{ ...styles.input, fontWeight: 'bold' }}
              />
            </div>
          </div>

          {/* CONSTRUCTOR DE COMBO */}
          {formData.isCombo ? (
            <div style={{ ...styles.optionsBox, backgroundColor: '#faf5ff', borderColor: '#d8b4fe' }}>
              <span style={{ ...styles.optionsTitle, color: '#6b21a8' }}>
                🎁 Componentes del Combo (Descontarán stock individual automáticamente al venderse):
              </span>

              <div style={{ ...styles.formRow, marginTop: '10px' }}>
                <div style={{ ...styles.group, flex: '2' }}>
                  <label style={styles.label}>Seleccionar Producto</label>
                  <select
                    value={selectedCompId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedCompId(id);
                      const found = simpleProducts.find((sp) => (sp._id || sp.id) === id);
                      if (found) {
                        if (found.allowByUnit) setCompMode('unit');
                        else if (found.allowByWeight) setCompMode('weight');
                        else if (found.allowByPorcion) setCompMode('porcion');
                      }
                    }}
                    style={styles.select}
                  >
                    <option value="">-- Elegir producto del catálogo --</option>
                    {simpleProducts.map((sp) => (
                      <option key={sp._id || sp.id} value={sp._id || sp.id}>
                        {sp.name} ({sp.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div style={styles.group}>
                  <label style={styles.label}>Modalidad</label>
                  <select value={compMode} onChange={(e) => setCompMode(e.target.value)} style={styles.select}>
                    <option value="unit">Unidades</option>
                    <option value="weight">Gramos (Peso)</option>
                    <option value="porcion">Porciones</option>
                  </select>
                </div>

                <div style={styles.group}>
                  <label style={styles.label}>Cantidad ({compMode === 'weight' ? 'gr' : compMode === 'porcion' ? 'porc' : 'un'})</label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={compQty}
                    onChange={(e) => setCompQty(e.target.value)}
                    style={styles.input}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleAddComboIngredient}
                    style={{ ...styles.btnSubmit, backgroundColor: '#7e22ce' }}
                  >
                    + Agregar al Combo
                  </button>
                </div>
              </div>

              {/* LISTADO DE INGREDIENTES AGREGADOS */}
              {formData.comboItems.length > 0 && (
                <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {formData.comboItems.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        backgroundColor: '#fff',
                        padding: '6px 12px',
                        borderRadius: '4px',
                        border: '1px solid #e9d5ff',
                        fontSize: '0.85rem'
                      }}
                    >
                      <span>
                        <strong>{item.quantity} {item.mode === 'weight' ? 'gr' : item.mode === 'porcion' ? 'porc' : 'un'}</strong> de {item.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveComboIngredient(idx)}
                        style={{ backgroundColor: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer', fontWeight: 'bold' }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* RESUMEN DE COSTO Y PRECIO FINAL DEL COMBO */}
              <div style={{ ...styles.formRow, marginTop: '14px', paddingTop: '12px', borderTop: '1px dashed #d8b4fe' }}>
                <div style={styles.group}>
                  <label style={{ ...styles.label, color: '#6b21a8' }}>Costo Total Calculado (COGS)</label>
                  <input
                    type="text"
                    readOnly
                    value={`$${calculatedComboCost.toFixed(2)}`}
                    style={{ ...styles.input, backgroundColor: '#f3e8ff', fontWeight: 'bold', color: '#581c87' }}
                  />
                </div>

                <div style={styles.group}>
                  <label style={{ ...styles.label, color: '#166534' }}>Precio de Venta del Combo ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="priceUnit"
                    value={formData.priceUnit}
                    onChange={handleChange}
                    placeholder="Ej. 3500"
                    style={{ ...styles.input, borderColor: '#22c55e', fontWeight: 'bold', fontSize: '1rem' }}
                    required
                  />
                </div>

                <div style={styles.group}>
                  <label style={styles.label}>Ganancia Neta por Combo</label>
                  <input
                    type="text"
                    readOnly
                    value={`$${Math.max(0, (parseFloat(formData.priceUnit) || 0) - calculatedComboCost).toFixed(2)}`}
                    style={{ ...styles.input, backgroundColor: '#f0fdf4', fontWeight: 'bold', color: '#166534' }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* FLUJO NORMAL PARA PRODUCTOS INDIVIDUALES */}
              <div style={styles.optionsBox}>
                <span style={styles.optionsTitle}>Modalidades de Venta y Cobro Habilitadas:</span>
                <div style={{ display: 'flex', gap: '16px', marginTop: '8px', flexWrap: 'wrap' }}>
                  <label style={styles.checkboxLabel}>
                    <input type="checkbox" name="allowByUnit" checked={formData.allowByUnit} onChange={handleChange} />
                    Por Unidad / Docenas
                  </label>
                  <label style={styles.checkboxLabel}>
                    <input type="checkbox" name="allowByWeight" checked={formData.allowByWeight} onChange={handleChange} />
                    Por Peso (Gr/Kg)
                  </label>
                  <label style={styles.checkboxLabel}>
                    <input type="checkbox" name="allowByPorcion" checked={formData.allowByPorcion} onChange={handleChange} />
                    Por Porción / Fracción
                  </label>
                  <label style={styles.checkboxLabel}>
                    <input type="checkbox" name="allowByAmount" checked={formData.allowByAmount} onChange={handleChange} />
                    Por Monto Fijo en $
                  </label>
                </div>
              </div>

              <div style={{ ...styles.optionsBox, backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }}>
                <span style={styles.optionsTitle}>Estructura de Costos / Insumos ($):</span>
                <div style={{ ...styles.formRow, marginTop: '8px' }}>
                  {formData.allowByUnit && (
                    <>
                      <div style={styles.group}>
                        <label style={styles.label}>Costo 1 Unidad ($)</label>
                        <input type="number" step="0.01" name="cogsUnit" value={formData.cogsUnit} onChange={handleCostOrMarginChange} placeholder="Ej. 45" style={styles.input} />
                      </div>
                      <div style={styles.group}>
                        <label style={styles.label}>Costo 1/2 Docena ($)</label>
                        <input type="number" step="0.01" name="cogsHalfDozen" value={formData.cogsHalfDozen} onChange={handleCostOrMarginChange} placeholder="Ej. 270" style={styles.input} />
                      </div>
                      <div style={styles.group}>
                        <label style={styles.label}>Costo Docena ($)</label>
                        <input type="number" step="0.01" name="cogsDozen" value={formData.cogsDozen} onChange={handleCostOrMarginChange} placeholder="Ej. 540" style={styles.input} />
                      </div>
                    </>
                  )}

                  {(formData.allowByWeight || formData.allowByAmount) && (
                    <div style={styles.group}>
                      <label style={styles.label}>Costo por Kilo ($)</label>
                      <input type="number" step="0.01" name="cogsKg" value={formData.cogsKg} onChange={handleCostOrMarginChange} placeholder="Ej. 1200" style={styles.input} />
                    </div>
                  )}

                  {formData.allowByPorcion && (
                    <div style={styles.group}>
                      <label style={styles.label}>Costo por Porción ($)</label>
                      <input type="number" step="0.01" name="cogsPorcion" value={formData.cogsPorcion} onChange={handleCostOrMarginChange} placeholder="Ej. 350" style={styles.input} />
                    </div>
                  )}
                </div>
              </div>

              <div style={styles.formRow}>
                {formData.allowByUnit && (
                  <>
                    <div style={styles.group}>
                      <label style={styles.label}>Precio Venta Unidad ($)</label>
                      <input type="number" step="0.01" name="priceUnit" value={formData.priceUnit} onChange={handleChange} placeholder="Ej. 500" style={styles.input} required={formData.allowByUnit} />
                    </div>
                    <div style={styles.group}>
                      <label style={styles.label}>Precio 1/2 Docena ($)</label>
                      <input type="number" step="0.01" name="priceHalfDozen" value={formData.priceHalfDozen} onChange={handleChange} placeholder="Ej. 2700" style={styles.input} />
                    </div>
                    <div style={styles.group}>
                      <label style={styles.label}>Precio Docena ($)</label>
                      <input type="number" step="0.01" name="priceDozen" value={formData.priceDozen} onChange={handleChange} placeholder="Ej. 5000" style={styles.input} />
                    </div>
                  </>
                )}

                {(formData.allowByWeight || formData.allowByAmount) && (
                  <div style={styles.group}>
                    <label style={styles.label}>Precio por Kilo ($)</label>
                    <input type="number" step="0.01" name="priceKg" value={formData.priceKg} onChange={handleChange} placeholder="Ej. 3200" style={styles.input} required={formData.allowByWeight || formData.allowByAmount} />
                  </div>
                )}

                {formData.allowByPorcion && (
                  <div style={styles.group}>
                    <label style={styles.label}>Precio por Porción ($)</label>
                    <input type="number" step="0.01" name="pricePorcion" value={formData.pricePorcion} onChange={handleChange} placeholder="Ej. 1200" style={styles.input} required={formData.allowByPorcion} />
                  </div>
                )}
              </div>

              <div style={{ ...styles.optionsBox, backgroundColor: '#fffba115', borderColor: '#fef08a' }}>
                <span style={{ ...styles.optionsTitle, color: '#854d0e' }}>Control de Stock y Alertas de WhatsApp:</span>
                <div style={{ ...styles.formRow, marginTop: '8px' }}>
                  {formData.allowByUnit && (
                    <>
                      <div style={styles.group}>
                        <label style={styles.label}>Stock Actual (Un)</label>
                        <input type="number" step="1" name="stockUnits" value={formData.stockUnits} onChange={handleChange} placeholder="Ej. 120" style={styles.input} />
                      </div>
                      <div style={styles.group}>
                        <label style={{ ...styles.label, color: '#dc2626' }}>⚠️ Stock Mínimo (Un)</label>
                        <input type="number" step="1" name="minStockUnits" value={formData.minStockUnits} onChange={handleChange} placeholder="Ej. 20" style={{ ...styles.input, borderColor: '#fca5a5' }} />
                      </div>
                    </>
                  )}

                  {formData.allowByWeight && (
                    <>
                      <div style={styles.group}>
                        <label style={styles.label}>Stock Actual (Gramos)</label>
                        <input type="number" step="1" name="stockGrams" value={formData.stockGrams} onChange={handleChange} placeholder="Ej. 15000" style={styles.input} />
                      </div>
                      <div style={styles.group}>
                        <label style={{ ...styles.label, color: '#dc2626' }}>⚠️ Stock Mínimo (Gramos)</label>
                        <input type="number" step="1" name="minStockGrams" value={formData.minStockGrams} onChange={handleChange} placeholder="Ej. 5000" style={{ ...styles.input, borderColor: '#fca5a5' }} />
                      </div>
                    </>
                  )}

                  {formData.allowByPorcion && (
                    <>
                      <div style={styles.group}>
                        <label style={styles.label}>Stock Actual (Porciones)</label>
                        <input type="number" step="1" name="stockPorciones" value={formData.stockPorciones} onChange={handleChange} placeholder="Ej. 8" style={styles.input} />
                      </div>
                      <div style={styles.group}>
                        <label style={{ ...styles.label, color: '#dc2626' }}>⚠️ Stock Mínimo (Porciones)</label>
                        <input type="number" step="1" name="minStockPorciones" value={formData.minStockPorciones} onChange={handleChange} placeholder="Ej. 2" style={{ ...styles.input, borderColor: '#fca5a5' }} />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          <div style={styles.formRow}>
            <div style={{ ...styles.group, flex: '2' }}>
              <label style={styles.label}>Imagen {formData.isCombo ? 'del Combo' : 'del Producto'}</label>
              <input type="file" accept="image/*" onChange={handleImageChange} style={{ fontSize: '0.8rem' }} />
            </div>
            {formData.image && <div style={styles.preview}><img src={formData.image} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></div>}

            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flex: '1', justifyContent: 'flex-end' }}>
              <button type="submit" style={styles.btnSubmit}>
                {editingId ? 'Guardar Cambios' : (formData.isCombo ? 'Crear Combo' : 'Agregar Producto')}
              </button>
              {editingId && <button type="button" onClick={handleCancelEdit} style={styles.btnCancel}>Cancelar</button>}
            </div>
          </div>
        </form>
      </div>

      {/* SECCIÓN DEL CATÁLOGO CON FILTROS */}
      <div style={{ ...styles.card, marginTop: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '15px' }}>
          <h2 style={{ ...styles.title, margin: 0 }}>
            CATÁLOGO COMPLETO ({filteredProducts.length} de {products.length})
          </h2>
          
          {(searchQuery || selectedCategory || selectedSubcategory) && (
            <button onClick={handleResetFilters} style={styles.btnResetFilters}>
              🧹 Limpiar Filtros
            </button>
          )}
        </div>

        <div style={styles.filterBox}>
          <div style={{ ...styles.group, flex: '2', minWidth: '200px' }}>
            <label style={styles.label}>🔍 Buscar por nombre</label>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Escribí para buscar..."
              style={styles.input}
            />
          </div>

          <div style={{ ...styles.group, flex: '1', minWidth: '160px' }}>
            <label style={styles.label}>📁 Categoría</label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedSubcategory('');
              }}
              style={styles.select}
            >
              <option value="">Todas las categorías</option>
              {categoriesList.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div style={{ ...styles.group, flex: '1', minWidth: '160px' }}>
            <label style={styles.label}>🏷️ Subcategoría</label>
            <select
              value={selectedSubcategory}
              onChange={(e) => setSelectedSubcategory(e.target.value)}
              style={styles.select}
              disabled={subcategoriesList.length === 0}
            >
              <option value="">Todas las subcategorías</option>
              {subcategoriesList.map((sub) => (
                <option key={sub} value={sub}>{sub}</option>
              ))}
            </select>
          </div>
        </div>

        {products.length === 0 ? (
          <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>No hay productos cargados en el sistema.</p>
        ) : filteredProducts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px', color: '#64748b', fontSize: '0.9rem' }}>
            🔍 No se encontraron productos que coincidan con la búsqueda o categoría seleccionada.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={styles.table}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <th style={styles.th}>Imagen</th>
                  <th style={styles.th}>Nombre / Composición</th>
                  <th style={styles.th}>Categoría</th>
                  <th style={styles.th}>Costos (COGS)</th>
                  <th style={styles.th}>Modalidades</th>
                  <th style={styles.th}>Precios</th>
                  <th style={styles.th}>Stock / Alerta</th>
                  <th style={{ ...styles.th, textAlign: 'center' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const prodId = p._id || p.id;
                  const costUnit = parseFloat(p.cogsUnit || p.cogs || 0);
                  const priceUnit = parseFloat(p.priceUnit || p.priceKg || p.pricePorcion || 0);
                  const margin = costUnit > 0 && priceUnit > 0 ? (((priceUnit - costUnit) / priceUnit) * 100).toFixed(1) : 0;

                  const isLowUnits = !p.isCombo && p.allowByUnit && p.minStockUnits > 0 && (p.stockUnits || 0) <= p.minStockUnits;
                  const isLowWeight = !p.isCombo && p.allowByWeight && p.minStockGrams > 0 && (p.stockGrams || 0) <= p.minStockGrams;
                  const isLowPorcion = !p.isCombo && p.allowByPorcion && p.minStockPorciones > 0 && (p.stockPorciones || 0) <= p.minStockPorciones;
                  const isLow = isLowUnits || isLowWeight || isLowPorcion;

                  return (
                    <tr key={prodId} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: isLow ? '#fef2f2' : 'transparent' }}>
                      <td style={styles.td}>
                        {p.image ? <img src={p.image} alt={p.name} style={styles.tableImg} /> : <div style={styles.noImg}>{p.isCombo ? '🎁' : 'Sin foto'}</div>}
                      </td>
                      <td style={styles.td}>
                        <strong>{p.name}</strong>
                        {p.isCombo && Array.isArray(p.comboItems) && (
                          <div style={{ fontSize: '0.72rem', color: '#6b21a8', marginTop: '3px' }}>
                            Incluye: {p.comboItems.map((c) => `${c.quantity}${c.mode === 'weight' ? 'g' : 'un'} ${c.name}`).join(' + ')}
                          </div>
                        )}
                        {isLow && <div style={{ fontSize: '0.68rem', color: '#dc2626', fontWeight: 'bold' }}>⚠️ ¡Stock Crítico!</div>}
                      </td>
                      <td style={styles.td}>
                        <span style={{ ...styles.badgeCat, backgroundColor: p.isCombo ? '#f3e8ff' : '#e2e8f0', color: p.isCombo ? '#6b21a8' : '#1e293b' }}>
                          {p.category || 'General'}
                        </span>
                        {p.subcategory && <span style={styles.badgeSubCat}>{p.subcategory}</span>}
                      </td>
                      <td style={styles.td}>
                        <div style={{ fontSize: '0.78rem' }}>
                          {p.isCombo ? (
                            <div>• Kit: <strong>${costUnit.toFixed(2)}</strong></div>
                          ) : (
                            <>
                              {p.allowByUnit && <div>• Un: <strong>${costUnit.toFixed(2)}</strong></div>}
                              {p.cogsDozen > 0 && <div>• Doc: <strong>${parseFloat(p.cogsDozen).toFixed(2)}</strong></div>}
                              {p.cogsKg > 0 && <div>• Kg: <strong>${parseFloat(p.cogsKg).toFixed(2)}</strong></div>}
                            </>
                          )}
                          <div style={{ color: margin > 30 ? '#166534' : '#b45309', fontWeight: 'bold', marginTop: '2px' }}>Margen: {margin}%</div>
                        </div>
                      </td>
                      <td style={styles.td}>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {p.isCombo ? (
                            <span style={{ ...styles.badgeType, backgroundColor: '#faf5ff', borderColor: '#d8b4fe', color: '#6b21a8' }}>COMBO KIT</span>
                          ) : (
                            <>
                              {p.allowByUnit && <span style={styles.badgeType}>UNIDAD</span>}
                              {p.allowByWeight && <span style={styles.badgeType}>PESO</span>}
                              {p.allowByPorcion && <span style={styles.badgeType}>PORCIÓN</span>}
                              {p.allowByAmount && <span style={styles.badgeType}>MONTO $</span>}
                            </>
                          )}
                        </div>
                      </td>
                      <td style={styles.td}>
                        <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          {p.isCombo ? (
                            <div>• Combo: <strong>${parseFloat(p.priceUnit || p.price || 0).toFixed(2)}</strong></div>
                          ) : (
                            <>
                              {p.allowByUnit && <div>• Un: <strong>${parseFloat(p.priceUnit || 0).toFixed(2)}</strong></div>}
                              {p.priceHalfDozen > 0 && <div>• 1/2 Doc: <strong>${parseFloat(p.priceHalfDozen).toFixed(2)}</strong></div>}
                              {p.priceDozen > 0 && <div>• Docena: <strong>${parseFloat(p.priceDozen).toFixed(2)}</strong></div>}
                              {p.allowByWeight && <div>• Kg: <strong>${parseFloat(p.priceKg || 0).toFixed(2)}</strong></div>}
                              {p.allowByPorcion && <div>• Porción: <strong>${parseFloat(p.pricePorcion || 0).toFixed(2)}</strong></div>}
                            </>
                          )}
                        </div>
                      </td>
                      <td style={styles.td}>
                        {p.isCombo ? (
                          <span style={{ fontSize: '0.75rem', color: '#64748b', fontStyle: 'italic' }}>Según ingredientes</span>
                        ) : (
                          <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            {p.allowByUnit && (
                              <div style={{ color: isLowUnits ? '#dc2626' : '#334155', fontWeight: isLowUnits ? 'bold' : 'normal' }}>
                                • {p.stockUnits || 0} un (Mín: {p.minStockUnits || 0})
                              </div>
                            )}
                            {p.allowByWeight && (
                              <div style={{ color: isLowWeight ? '#dc2626' : '#334155', fontWeight: isLowWeight ? 'bold' : 'normal' }}>
                                • {p.stockGrams || 0} gr (Mín: {p.minStockGrams || 0})
                              </div>
                            )}
                            {p.allowByPorcion && (
                              <div style={{ color: isLowPorcion ? '#dc2626' : '#334155', fontWeight: isLowPorcion ? 'bold' : 'normal' }}>
                                • {p.stockPorciones || 0} porc (Mín: {p.minStockPorciones || 0})
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ ...styles.td, textAlign: 'center' }}>
                        <button onClick={() => handleEdit(p)} style={styles.btnEdit}>Editar</button>
                        <button onClick={() => handleDelete(prodId)} style={styles.btnDel}>Eliminar</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const styles = {
  card: { backgroundColor: '#fff', borderRadius: '8px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', border: '1px solid #e2e8f0' },
  title: { fontSize: '0.9rem', fontWeight: 'bold', margin: '0 0 15px 0', color: '#0f172a' },
  formContainer: { display: 'flex', flexDirection: 'column', gap: '14px' },
  formRow: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' },
  group: { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1', minWidth: '130px' },
  label: { fontSize: '0.75rem', fontWeight: '600', color: '#475569' },
  input: { padding: '8px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none' },
  select: { padding: '8px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', backgroundColor: '#fff', cursor: 'pointer' },
  filterBox: { display: 'flex', gap: '12px', backgroundColor: '#f8fafc', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '15px', flexWrap: 'wrap' },
  btnResetFilters: { backgroundColor: '#e2e8f0', color: '#334155', border: 'none', padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' },
  optionsBox: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '6px' },
  optionsTitle: { fontSize: '0.75rem', fontWeight: 'bold', color: '#334155' },
  checkboxLabel: { fontSize: '0.8rem', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', backgroundColor: '#fff', padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' },
  preview: { width: '42px', height: '42px', borderRadius: '4px', overflow: 'hidden', border: '1px solid #cbd5e1' },
  btnSubmit: { backgroundColor: '#1b4332', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '4px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer' },
  btnCancel: { backgroundColor: '#64748b', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '4px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer' },
  table: { width: '100%', borderCollapse: 'collapse', marginTop: '10px', fontSize: '0.85rem' },
  th: { padding: '10px 8px', textAlign: 'left', color: '#475569', fontWeight: '600' },
  td: { padding: '10px 8px', color: '#334155', verticalAlign: 'middle' },
  tableImg: { width: '36px', height: '36px', borderRadius: '4px', objectFit: 'cover' },
  noImg: { width: '36px', height: '36px', borderRadius: '4px', backgroundColor: '#f1f5f9', color: '#94a3b8', fontSize: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  badgeCat: { backgroundColor: '#e2e8f0', color: '#1e293b', padding: '2px 8px', borderRadius: '12px', fontSize: '0.70rem', fontWeight: 'bold', marginRight: '4px' },
  badgeSubCat: { backgroundColor: '#fecaca', color: '#991b1b', padding: '2px 8px', borderRadius: '12px', fontSize: '0.70rem', fontWeight: '500' },
  badgeType: { backgroundColor: '#f1f5f9', color: '#0f172a', border: '1px solid #cbd5e1', padding: '2px 6px', borderRadius: '4px', fontSize: '0.65rem', fontWeight: '600' },
  btnEdit: { backgroundColor: '#2563eb', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold', marginRight: '6px', cursor: 'pointer' },
  btnDel: { backgroundColor: '#dc2626', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }
};

export default ProductsManager;