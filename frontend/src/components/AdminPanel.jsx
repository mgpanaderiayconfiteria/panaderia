import React, { useState, useContext, useMemo, useEffect } from 'react';
import { ProductContext } from '../context/ProductContext';
import { SaleContext } from '../context/SaleContext';
import UsersManager from '../components/UsersManager';
import ProductsManager from '../components/ProductsManager';
import SuppliersManager from '../components/SuppliersManager';
import AnalyticsModal from '../components/AnalyticsModal';

const BACKEND_URL = 'https://panaderia-2syo.onrender.com';
const BASE_URL =
  import.meta.env.VITE_API_URL ||
  (window.location.hostname === 'localhost' ? 'http://localhost:5000' : BACKEND_URL);
const API_URL = BASE_URL.replace(/\/+$/, '');

// Función auxiliar para obtener la fecha YYYY-MM-DD ajustada a la hora local argentina con fallback seguro
const getLocalDateString = (dateInput = new Date()) => {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/BuenosAires' });
  } catch {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
};

const AdminPanel = () => {
  const { products, fetchProducts } = useContext(ProductContext);
  const { allSales: sales, fetchSales, deleteSale } = useContext(SaleContext);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [wasteLogs, setWasteLogs] = useState([]);
  const [showAnalyticsModal, setShowAnalyticsModal] = useState(false);

  // Estado para controlar qué renglón individual de venta está desplegado
  const [expandedSaleId, setExpandedSaleId] = useState(null);

  // Estado para controlar la apertura general del contenedor de ventas
  const [isAllSalesExpanded, setIsAllSalesExpanded] = useState(false);

  // Estado para filtrado por fecha específica (por defecto se inicia en hoy, pero permite vaciarlo para ver el histórico total)
  const [selectedDate, setSelectedDate] = useState(getLocalDateString());

  useEffect(() => {
    if (fetchSales) {
      fetchSales();
    }
  }, [fetchSales]);

  useEffect(() => {
    fetch(`${API_URL}/api/shifts/waste`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setWasteLogs(Array.isArray(data) ? data : []))
      .catch((err) => console.error('Error al cargar mermas:', err));
  }, []);

  const toggleExpandSale = (id) => {
    setExpandedSaleId((prev) => (prev === id ? null : id));
  };

  const handleDeleteSale = async (saleId, e) => {
    e.stopPropagation();
    const confirmDelete = window.confirm(
      '¿Estás seguro de eliminar esta venta? El dinero se descontará de la caja y el stock de los productos será restaurado automáticamente.'
    );

    if (!confirmDelete) return;

    const result = await deleteSale(saleId);
    if (result?.success) {
      if (expandedSaleId === saleId) setExpandedSaleId(null);
      if (fetchProducts) fetchProducts();
      alert('Venta anulada y stock devuelto exitosamente.');
    } else {
      alert(`Error al eliminar la venta: ${result?.message || 'Intente nuevamente'}`);
    }
  };

  const filteredSales = useMemo(() => {
    const activeSales = (Array.isArray(sales) ? sales : []).filter(
      (sale) => sale && sale.status !== 'cancelled'
    );
    if (!selectedDate) return activeSales;
    return activeSales.filter((sale) => {
      const saleDateStr = getLocalDateString(sale.createdAt || sale.timestamp || Date.now());
      return saleDateStr === selectedDate;
    });
  }, [sales, selectedDate]);

  // Cálculos consolidados de facturación, descuentos e ingreso neto de caja
  const totalsSummary = useMemo(() => {
    let grossTotal = 0;
    let totalDiscounts = 0;
    let netTotal = 0;

    filteredSales.forEach((sale) => {
      const saleSubtotal = parseFloat(sale.subtotal) || parseFloat(sale.total) || 0;
      const discount = parseFloat(sale.discountAmount) || 0;
      const finalTotal = parseFloat(sale.total) || 0;

      grossTotal += saleSubtotal;
      totalDiscounts += discount;
      netTotal += finalTotal;
    });

    return { grossTotal, totalDiscounts, netTotal };
  }, [filteredSales]);

  // Nombramientos y límites de turnos ajustados a 08:00 - 13:30 hs y 13:30 - 20:00 hs
  const shiftTotals = useMemo(() => {
    let morning = 0;
    let afternoon = 0;
    filteredSales.forEach((sale) => {
      const saleDate = new Date(sale.createdAt || sale.timestamp || Date.now());
      const minutesOfDay = saleDate.getHours() * 60 + saleDate.getMinutes();
      const amount = parseFloat(sale.total) || 0;

      if (minutesOfDay >= 480 && minutesOfDay < 810) {
        morning += amount;
      } else if (minutesOfDay >= 810 && minutesOfDay < 1200) {
        afternoon += amount;
      }
    });
    return { morning, afternoon };
  }, [filteredSales]);

  const salesBySeller = useMemo(() => {
    const map = {};
    filteredSales.forEach((sale) => {
      const sellerName = sale.employee || sale.sellerName || sale.cashier || 'Caja General';
      const amount = parseFloat(sale.total) || 0;
      const discount = parseFloat(sale.discountAmount) || 0;

      if (!map[sellerName]) {
        map[sellerName] = { total: 0, count: 0, cash: 0, digital: 0, discounts: 0 };
      }
      map[sellerName].total += amount;
      map[sellerName].count += 1;
      map[sellerName].discounts += discount;

      if (sale.paymentMethod === 'efectivo') {
        map[sellerName].cash += amount;
      } else {
        map[sellerName].digital += amount;
      }
    });
    return map;
  }, [filteredSales]);

  // Mapeo detallado de ventas por ítem individual
  const productSalesMap = useMemo(() => {
    const map = {};
    filteredSales.forEach((sale) => {
      if (Array.isArray(sale.items)) {
        sale.items.forEach((item) => {
          const rawProdId = item.product || item.productId || item.id || item.name;
          const prodId = typeof rawProdId === 'object' && rawProdId !== null
            ? String(rawProdId._id || rawProdId.id || item.name)
            : String(rawProdId);

          const qty = parseFloat(item.quantityVal ?? item.quantity) || 0;

          let subtotal = 0;
          if (item.subtotal !== undefined && item.subtotal !== null) {
            subtotal = parseFloat(item.subtotal);
          } else if (item.mode === 'weight' || item.mode === 'kg') {
            subtotal = ((parseFloat(item.priceKg || item.price || 0)) / 1000) * qty;
          } else if (item.mode === 'unit_dozen') {
            if (qty === 12 && item.priceDozen) subtotal = parseFloat(item.priceDozen);
            else if (qty === 6 && item.priceHalfDozen) subtotal = parseFloat(item.priceHalfDozen);
            else subtotal = (parseFloat(item.priceUnit || item.price || 0)) * qty;
          } else {
            subtotal = (parseFloat(item.priceUnit || item.price || 0)) * qty;
          }

          if (!map[prodId]) {
            map[prodId] = { qty: 0, revenue: 0, name: item.name, mode: item.mode, itemsList: [] };
          }

          map[prodId].qty += qty;
          map[prodId].revenue += subtotal;
          map[prodId].itemsList.push(item);
        });
      }
    });
    return map;
  }, [filteredSales]);

  // CÁLCULO DE RENTABILIDAD CON COSTOS ADAPTATIVOS
  const productsProfitability = useMemo(() => {
    return (Array.isArray(products) ? products : []).map((p) => {
      const prodId = String(p._id || p.id || p.name);
      const realSales = productSalesMap[prodId] ||
        productSalesMap[String(p.name || '')] || { qty: 0, revenue: 0, itemsList: [] };
      const unitsSold = realSales.qty;
      const revenue = realSales.revenue;

      const cogsUnit = parseFloat(p.cogsUnit || p.cogs || 0);
      const cogsHalfDozen = parseFloat(p.cogsHalfDozen || 0);
      const cogsDozen = parseFloat(p.cogsDozen || 0);
      const cogsKg = parseFloat(p.cogsKg || p.cogs || 0);

      let totalCogs = 0;

      if (realSales.itemsList && realSales.itemsList.length > 0) {
        realSales.itemsList.forEach((item) => {
          const q = parseFloat(item.quantityVal ?? item.quantity) || 0;
          const mode = item.mode;

          if (mode === 'weight' || p.allowByWeight) {
            const costPerGram = cogsKg > 0 ? cogsKg / 1000 : cogsUnit / 1000;
            totalCogs += q * costPerGram;
          } else if (mode === 'unit_dozen' || p.allowByUnit) {
            if (q === 12 && cogsDozen > 0) {
              totalCogs += cogsDozen;
            } else if (q === 6 && cogsHalfDozen > 0) {
              totalCogs += cogsHalfDozen;
            } else {
              totalCogs += q * cogsUnit;
            }
          } else {
            totalCogs += q * cogsUnit;
          }
        });
      } else {
        if (p.allowByWeight) {
          totalCogs = (unitsSold / 1000) * (cogsKg || cogsUnit);
        } else {
          totalCogs = unitsSold * cogsUnit;
        }
      }

      const netProfit = revenue - totalCogs;
      const priceUnit = parseFloat(p.priceUnit || p.priceKg || p.pricePorcion || p.price || 0);
      const marginPct = priceUnit > 0 && cogsUnit > 0 ? (((priceUnit - cogsUnit) / priceUnit) * 100).toFixed(1) : 0;

      return {
        ...p,
        unitsSold,
        revenue,
        totalCogs,
        netProfit,
        marginPct
      };
    }).sort((a, b) => b.netProfit - a.netProfit);
  }, [products, productSalesMap]);

  const totalNetProfit = useMemo(() => {
    return productsProfitability.reduce((acc, p) => acc + p.netProfit, 0);
  }, [productsProfitability]);

  const topProductsList = useMemo(() => {
    return Object.values(productSalesMap)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
  }, [productSalesMap]);

  const totalWasteLoss = useMemo(() => {
    return wasteLogs.reduce((acc, log) => acc + (parseFloat(log.totalLoss) || 0), 0);
  }, [wasteLogs]);

  return (
    <div style={styles.dashboardContainer}>
      <AnalyticsModal 
        isOpen={showAnalyticsModal}
        onClose={() => setShowAnalyticsModal(false)}
        sales={sales}
        products={products}
      />

      <nav style={styles.topNav}>
        <div style={styles.navLeft}>
          <div style={styles.logoBadge}>MG</div>
          <span
            style={{ ...styles.navLink, ...(activeTab === 'dashboard' ? styles.navLinkActive : {}) }}
            onClick={() => setActiveTab('dashboard')}
          >
            Panel de Control
          </span>
          <span
            style={{ ...styles.navLink, ...(activeTab === 'suppliers' ? styles.navLinkActive : {}) }}
            onClick={() => setActiveTab('suppliers')}
          >
            Proveedores y Gastos
          </span>
          <span
            style={{ ...styles.navLink, ...(activeTab === 'waste' ? styles.navLinkActive : {}) }}
            onClick={() => setActiveTab('waste')}
          >
            Sobrantes / Mermas
          </span>
          <span
            style={{ ...styles.navLink, ...(activeTab === 'products' ? styles.navLinkActive : {}) }}
            onClick={() => setActiveTab('products')}
          >
            Gestión de Productos
          </span>
          <span
            style={{ ...styles.navLink, ...(activeTab === 'users' ? styles.navLinkActive : {}) }}
            onClick={() => setActiveTab('users')}
          >
            Gestión de Usuarios
          </span>
        </div>
        <div style={styles.navRight}>
          <button onClick={() => setShowAnalyticsModal(true)} style={styles.btnAnalytics}>
            📈 Gráficos & Analytics
          </button>
          <div style={styles.userProfile}>
            <div style={styles.avatar}>MG</div>
            <span>Administrador ▾</span>
          </div>
        </div>
      </nav>

      {activeTab === 'suppliers' && (
        <main style={styles.mainContent}>
          <SuppliersManager />
        </main>
      )}

      {activeTab === 'products' && (
        <main style={styles.mainContent}>
          <ProductsManager />
        </main>
      )}

      {activeTab === 'users' && (
        <main style={styles.mainContent}>
          <UsersManager />
        </main>
      )}

      {activeTab === 'waste' && (
        <main style={styles.mainContent}>
          <div style={styles.headerRow}>
            <h1 style={styles.pageTitle}>LOG DE SOBRANTES Y DESPERDICIOS (FIN DE TURNO)</h1>
            <div style={styles.dateSelector}>
              <span style={styles.dateButton}>Pérdida Total Acumulada:</span>
              <strong style={{ color: '#dc2626' }}>${totalWasteLoss.toFixed(2)}</strong>
            </div>
          </div>

          <div style={styles.card}>
            <h2 style={styles.cardTitle}>REGISTRO DE PRODUCTOS RETIRADOS DEL STOCK</h2>
            {wasteLogs.length === 0 ? (
              <p style={styles.emptyText}>No hay registros de desperdicio ingresados por las cajeras.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.trHead}>
                    <th style={styles.th}>Fecha y Hora</th>
                    <th style={styles.th}>Cajera / Empleado</th>
                    <th style={styles.th}>Producto</th>
                    <th style={styles.th}>Cantidad Retirada</th>
                    <th style={styles.th}>Pérdida Estimada ($)</th>
                    <th style={styles.th}>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {wasteLogs.map((log) => (
                    <tr key={log._id || log.id} style={styles.trBody}>
                      <td style={styles.td}>{new Date(log.createdAt || Date.now()).toLocaleString('es-AR')}</td>
                      <td style={styles.td}><strong>{log.employee || 'Cajera'}</strong></td>
                      <td style={styles.td}>{log.productName}</td>
                      <td style={{ ...styles.td, color: '#dc2626', fontWeight: 'bold' }}>
                        {log.quantity} {log.mode === 'weight' ? 'g' : 'un'}
                      </td>
                      <td style={{ ...styles.td, color: '#dc2626', fontWeight: 'bold' }}>
                        ${parseFloat(log.totalLoss || 0).toFixed(2)}
                      </td>
                      <td style={styles.td}>{log.reason || 'Sobrante del día'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </main>
      )}

      {activeTab === 'dashboard' && (
        <main style={styles.mainContent}>
          <div style={styles.headerRow}>
            <h1 style={styles.pageTitle}>PANEL DE CONTROL MG PANADERÍA</h1>
            <div style={styles.dateSelector}>
              <span style={styles.dateButton}>📅 Filtrar Día:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                style={styles.dateInput}
              />
              <button 
                onClick={() => setSelectedDate(getLocalDateString())} 
                style={styles.btnResetDate}
              >
                Hoy
              </button>
              <button 
                onClick={() => setSelectedDate('')} 
                style={{ ...styles.btnResetDate, backgroundColor: '#475569' }}
                title="Ver ventas e historial acumulado de todos los días"
              >
                Ver Todo (Histórico)
              </button>
            </div>
          </div>

          <div style={styles.topGrid}>
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h2 style={styles.cardTitle}>RESUMEN DE CAJA Y GANANCIA NETAS</h2>
              </div>
              <div style={styles.kpiRow}>
                <div style={styles.kpiBox}>
                  <div style={styles.kpiLabel}>Total Cobrado Real</div>
                  <div style={styles.kpiValueBlue}>${totalsSummary.netTotal.toFixed(2)}</div>
                </div>
                <div style={{ ...styles.kpiBox, backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }}>
                  <div style={{ ...styles.kpiLabel, color: '#166534' }}>Descuentos Oto. (10%)</div>
                  <div style={{ ...styles.kpiValueGreen, color: '#15803d' }}>-${totalsSummary.totalDiscounts.toFixed(2)}</div>
                </div>
                <div style={styles.kpiBox}>
                  <div style={styles.kpiLabel}>Ganancia Neta Real</div>
                  <div style={styles.kpiValueGreen}>${totalNetProfit.toFixed(2)}</div>
                </div>
              </div>
              <div style={styles.subChartSection}>
                <div style={styles.subChartTitle}>Ventas por Turno Horario</div>
                <div style={styles.subChartRow}>
                  <div>
                    <div style={styles.shiftValue}>${shiftTotals.morning.toFixed(2)}</div>
                    <div style={styles.shiftLabel}>Turno Mañana (08:00 - 13:30 hs)</div>
                  </div>
                  <div>
                    <div style={styles.shiftValue}>${shiftTotals.afternoon.toFixed(2)}</div>
                    <div style={styles.shiftLabel}>Turno Tarde (13:30 - 20:00 hs)</div>
                  </div>
                </div>
              </div>
            </div>

            <div style={styles.card}>
              <h2 style={styles.cardTitle}>PRODUCTOS MÁS VENDIDOS (CANTIDAD)</h2>
              <div style={styles.donutGrid}>
                <div style={styles.topProductsTable}>
                  <div style={styles.topProdHeader}>
                    <span>Producto</span>
                    <span>Vendidos</span>
                  </div>
                  {topProductsList.length === 0 ? (
                    <div style={styles.emptyRow}>Sin ventas registradas en la fecha</div>
                  ) : (
                    topProductsList.map((p, idx) => (
                      <div key={idx} style={styles.topProdRow}>
                        <span>{idx + 1}. {p.name}</span>
                        <strong>
                          {p.mode === 'weight' ? `${(p.qty / 1000).toFixed(2)} kg` : `${p.qty.toFixed(0)} un`}
                        </strong>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div style={styles.card}>
              <h2 style={styles.cardTitle}>ALERTAS DE STOCK Y DESPERDICIO</h2>
              <div style={styles.sidebarSection}>
                {(() => {
                  const lowStockProducts = (Array.isArray(products) ? products : []).filter((p) => {
                    if (p.isCombo) return false;
                    if (p.allowByWeight) return (p.stockGrams || p.stock || 0) <= 2000;
                    return (p.stockUnits || p.stock || 0) <= 5;
                  });

                  if (lowStockProducts.length === 0 && wasteLogs.length === 0) {
                    return <div style={styles.badgeGray}>Stock normal y sin mermas activas</div>;
                  }

                  return (
                    <>
                      {lowStockProducts.length > 0 && (
                        <div style={{ ...styles.badgeGray, backgroundColor: '#fff7ed', border: '1px solid #ffedd5' }}>
                          ⚠️ <strong style={{ color: '#c2410c' }}>{lowStockProducts.length} productos con stock bajo:</strong>
                          <div style={styles.groupedList}>
                            {lowStockProducts.map((p) => {
                              const currStock = p.allowByWeight
                                ? `${((p.stockGrams || p.stock || 0) / 1000).toFixed(1)} kg`
                                : `${p.stockUnits || p.stock || 0} un`;
                              return (
                                <span key={p.id || p._id} style={styles.groupedItem}>
                                  • {p.name} (<strong>{currStock}</strong>)
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {wasteLogs.length > 0 && (
                        <div style={{ ...styles.badgeGray, backgroundColor: '#fef2f2', border: '1px solid #fecaca', marginTop: '10px' }}>
                          🗑️ <strong style={{ color: '#991b1b' }}>{wasteLogs.length} mermas registradas</strong>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          <div style={{ ...styles.card, marginBottom: '20px' }}>
            <h2 style={styles.cardTitle}>VENTAS AUDITADAS POR VENDEDOR / CAJERA ({selectedDate || 'Histórico Total'})</h2>
            {Object.keys(salesBySeller).length === 0 ? (
              <p style={styles.emptyText}>No hay ventas registradas para esta fecha.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.trHead}>
                    <th style={styles.th}>Vendedor / Cajera</th>
                    <th style={styles.th}>Cant. Órdenes</th>
                    <th style={styles.th}>Efectivo Recaudado</th>
                    <th style={styles.th}>Cobros Digitales</th>
                    <th style={styles.th}>Descuentos Otorgados</th>
                    <th style={styles.th}>Total Vendido</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(salesBySeller).map(([seller, data]) => (
                    <tr key={seller} style={styles.trBody}>
                      <td style={styles.td}><strong>👤 {seller}</strong></td>
                      <td style={styles.td}>{data.count} vtas</td>
                      <td style={styles.td}>${data.cash.toFixed(2)}</td>
                      <td style={styles.td}>${data.digital.toFixed(2)}</td>
                      <td style={{ ...styles.td, color: '#166534', fontWeight: 'bold' }}>
                        -${data.discounts.toFixed(2)}
                      </td>
                      <td style={{ ...styles.td, color: '#166534', fontWeight: 'bold' }}>${data.total.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div style={{ ...styles.card, marginBottom: '20px' }}>
            <div
              onClick={() => setIsAllSalesExpanded(!isAllSalesExpanded)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
                padding: '4px 0'
              }}
            >
              <div>
                <h2 style={{ ...styles.cardTitle, margin: 0 }}>
                  DETALLE DE VENTAS DE LA JORNADA ({selectedDate || 'Histórico Total'})
                </h2>
                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                  Total de transacciones: <strong>{filteredSales.length}</strong>
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#0284c7' }}>
                  {isAllSalesExpanded ? 'Ocultar listado ▲' : 'Ver todas las ventas ▼'}
                </span>
              </div>
            </div>

            {isAllSalesExpanded && (
              <div style={{ marginTop: '15px', borderTop: '1px solid #e2e8f0', paddingTop: '15px' }}>
                <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0 0 12px 0' }}>
                  Haz clic en cada venta individual para ver sus artículos o anularla.
                </p>

                {filteredSales.length === 0 ? (
                  <p style={styles.emptyText}>No hay ventas registradas para esta fecha.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {filteredSales.map((sale) => {
                      const saleId = sale._id || sale.id;
                      const isExpanded = expandedSaleId === saleId;
                      const saleTime = new Date(sale.createdAt || sale.timestamp || Date.now()).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      });
                      const hasDiscount = (sale.discountAmount || 0) > 0;

                      return (
                        <div
                          key={saleId}
                          style={{
                            border: '1px solid #e2e8f0',
                            borderRadius: '6px',
                            backgroundColor: isExpanded ? '#f8fafc' : '#ffffff',
                            overflow: 'hidden',
                            transition: 'background-color 0.15s ease'
                          }}
                        >
                          <div
                            onClick={() => toggleExpandSale(saleId)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '10px 14px',
                              cursor: 'pointer',
                              userSelect: 'none'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                              <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 'bold', minWidth: '55px' }}>
                                {saleTime} hs
                              </span>
                              <span style={{ fontSize: '0.85rem', color: '#1e293b', fontWeight: '600' }}>
                                👤 {sale.employee || sale.sellerName || sale.cashier || 'Caja General'}
                              </span>
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  fontSize: '0.68rem',
                                  fontWeight: 'bold',
                                  backgroundColor: sale.paymentMethod === 'efectivo' ? '#dcfce7' : '#e0f2fe',
                                  color: sale.paymentMethod === 'efectivo' ? '#15803d' : '#0369a1'
                                }}
                              >
                                {(sale.paymentMethod || 'EFECTIVO').toUpperCase()}
                              </span>

                              {hasDiscount && (
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.68rem',
                                    fontWeight: 'bold',
                                    backgroundColor: '#f0fdf4',
                                    color: '#166534',
                                    border: '1px solid #bbf7d0'
                                  }}
                                >
                                  🏷️ 10% OFF (-${sale.discountAmount.toFixed(2)})
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                              <strong style={{ fontSize: '0.9rem', color: '#166534' }}>
                                ${parseFloat(sale.total || 0).toFixed(2)}
                              </strong>
                              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                                {isExpanded ? '▲' : '▼'}
                              </span>
                            </div>
                          </div>

                          {isExpanded && (
                            <div
                              style={{
                                padding: '12px 14px',
                                borderTop: '1px solid #f1f5f9',
                                backgroundColor: '#ffffff'
                              }}
                            >
                              <div style={{ fontSize: '0.75rem', color: '#475569', marginBottom: '8px', fontWeight: 'bold' }}>
                                Productos cobrados:
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '12px' }}>
                                {Array.isArray(sale.items) && sale.items.length > 0 ? (
                                  sale.items.map((i, idx) => (
                                    <div
                                      key={idx}
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        fontSize: '0.78rem',
                                        color: '#334155',
                                        padding: '3px 0',
                                        borderBottom: '1px dashed #f1f5f9'
                                      }}
                                    >
                                      <span>
                                        • {i.name} ({i.mode === 'weight' ? `${i.quantityVal ?? i.quantity}g` : `x${i.quantityVal ?? i.quantity}`})
                                      </span>
                                      <strong>
                                        ${(() => {
                                          if (i.subtotal !== undefined && i.subtotal !== null) {
                                            return parseFloat(i.subtotal).toFixed(2);
                                          }

                                          const qty = parseFloat(i.quantityVal ?? i.quantity ?? 0);

                                          if (i.mode === 'weight' || i.mode === 'kg') {
                                            const pricePerKg = parseFloat(i.priceKg || i.price || 0);
                                            return ((pricePerKg / 1000) * qty).toFixed(2);
                                          }

                                          if (i.mode === 'unit_dozen') {
                                            if (qty === 12 && i.priceDozen) return parseFloat(i.priceDozen).toFixed(2);
                                            if (qty === 6 && i.priceHalfDozen) return parseFloat(i.priceHalfDozen).toFixed(2);
                                          }

                                          const unitPrice = parseFloat(i.priceUnit || i.price || 0);
                                          return (unitPrice * qty).toFixed(2);
                                        })()}
                                      </strong>
                                    </div>
                                  ))
                                ) : (
                                  <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Sin detalle de ítems (Venta rápida)</span>
                                )}
                              </div>

                              {hasDiscount && (
                                <div
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    fontSize: '0.78rem',
                                    color: '#166534',
                                    backgroundColor: '#f0fdf4',
                                    padding: '6px 10px',
                                    borderRadius: '4px',
                                    marginBottom: '12px',
                                    fontWeight: '600'
                                  }}
                                >
                                  <span>Subtotal: ${sale.subtotal?.toFixed(2)}</span>
                                  <span>Descuento Aplicado (10%): -${sale.discountAmount?.toFixed(2)}</span>
                                </div>
                              )}

                              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                <button
                                  onClick={(e) => handleDeleteSale(saleId, e)}
                                  style={{
                                    backgroundColor: '#fee2e2',
                                    color: '#dc2626',
                                    border: '1px solid #fca5a5',
                                    padding: '5px 12px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    fontSize: '0.75rem',
                                    fontWeight: 'bold'
                                  }}
                                  title="Anular venta y devolver stock al catálogo"
                                >
                                  🗑️ Anular Orden y Restaurar Stock
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={styles.card}>
            <h2 style={styles.cardTitle}>RANKING DE PRODUCTOS QUE MÁS GANANCIA NETA DEJARON ($)</h2>
            <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '4px 0 10px 0' }}>
              Ordenado automáticamente por el dinero líquido final generado tras restar el costo real derivado de la cantidad y modalidad vendida.
            </p>
            {productsProfitability.length === 0 ? (
              <p style={styles.emptyText}>No hay productos registrados en el catálogo.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.trHead}>
                    <th style={styles.th}>Producto</th>
                    <th style={styles.th}>Categoría</th>
                    <th style={styles.th}>Cant. Vendida</th>
                    <th style={styles.th}>Ingresos Reales</th>
                    <th style={styles.th}>Costo Estimado (COGS)</th>
                    <th style={styles.th}>Margen (%)</th>
                    <th style={styles.th}>Ganancia Neta Total ($)</th>
                  </tr>
                </thead>
                <tbody>
                  {productsProfitability.map((p) => {
                    const formattedQty = p.allowByWeight
                      ? `${(p.unitsSold / 1000).toFixed(2)} kg`
                      : `${p.unitsSold.toFixed(0)} un`;

                    return (
                      <tr key={p._id || p.id} style={styles.trBody}>
                        <td style={styles.td}><strong>{p.name}</strong></td>
                        <td style={styles.td}>
                          <span style={styles.badgeCat}>{p.category || 'General'}</span>
                          {p.subcategory && <span style={styles.badgeSubCat}>{p.subcategory}</span>}
                        </td>
                        <td style={styles.td}>{formattedQty}</td>
                        <td style={styles.td}>${p.revenue.toFixed(2)}</td>
                        <td style={styles.td}>${p.totalCogs.toFixed(2)}</td>
                        <td style={{ ...styles.td, color: p.marginPct > 30 ? '#166534' : '#b45309', fontWeight: 'bold' }}>
                          {p.marginPct}%
                        </td>
                        <td style={{ ...styles.td, color: p.netProfit >= 0 ? '#166534' : '#dc2626', fontWeight: 'bold', fontSize: '0.85rem' }}>
                          ${p.netProfit.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </main>
      )}
    </div>
  );
};

const styles = {
  dashboardContainer: { backgroundColor: '#eef2f5', minHeight: '100vh', fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', color: '#1e293b' },
  topNav: { backgroundColor: '#0f2337', height: '50px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', color: '#ffffff' },
  navLeft: { display: 'flex', alignItems: 'center', gap: '20px' },
  logoBadge: { backgroundColor: '#1b4332', width: '28px', height: '28px', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '0.8rem' },
  navLink: { fontSize: '0.85rem', color: '#94a3b8', cursor: 'pointer' },
  navLinkActive: { color: '#ffffff', backgroundColor: '#1e3a5f', padding: '6px 12px', borderRadius: '4px' },
  navRight: { display: 'flex', alignItems: 'center', gap: '15px' },
  btnAnalytics: { backgroundColor: '#9333ea', color: '#ffffff', border: 'none', padding: '6px 14px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'background-color 0.2s' },
  userProfile: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' },
  avatar: { width: '28px', height: '28px', borderRadius: '50%', backgroundColor: '#cbd5e1', color: '#0f2337', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 'bold' },
  mainContent: { padding: '20px' },
  headerRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' },
  pageTitle: { fontSize: '1.25rem', fontWeight: 'bold', margin: 0, letterSpacing: '0.5px' },
  dateSelector: { display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: '#ffffff', padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' },
  dateButton: { fontWeight: '600', color: '#334155' },
  dateInput: { padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem' },
  btnResetDate: { backgroundColor: '#0284c7', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.75rem' },
  topGrid: { display: 'grid', gridTemplateColumns: '1.3fr 1fr 0.7fr', gap: '15px', marginBottom: '20px' },
  card: { backgroundColor: '#ffffff', borderRadius: '8px', padding: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', border: '1px solid #e2e8f0' },
  cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' },
  cardTitle: { fontSize: '0.85rem', fontWeight: 'bold', margin: 0, color: '#0f172a', letterSpacing: '0.5px' },
  kpiRow: { display: 'flex', gap: '15px', marginBottom: '15px' },
  kpiBox: { flex: 1, backgroundColor: '#f8fafc', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' },
  kpiLabel: { fontSize: '0.75rem', color: '#64748b', fontWeight: 'bold' },
  kpiValueBlue: { fontSize: '1.1rem', fontWeight: 'bold', color: '#0284c7', marginTop: '2px' },
  kpiValueGreen: { fontSize: '1.1rem', fontWeight: 'bold', color: '#166534', marginTop: '2px' },
  subChartSection: { borderTop: '1px solid #f1f5f9', paddingTop: '10px' },
  subChartTitle: { fontSize: '0.75rem', fontWeight: 'bold', color: '#475569', marginBottom: '6px' },
  subChartRow: { display: 'flex', justifyContent: 'space-around' },
  shiftValue: { fontSize: '0.85rem', fontWeight: 'bold' },
  shiftLabel: { fontSize: '0.7rem', color: '#64748b' },
  donutGrid: { marginTop: '10px' },
  topProductsTable: { fontSize: '0.75rem' },
  topProdHeader: { display: 'flex', justifyContent: 'space-between', backgroundColor: '#f1f5f9', padding: '6px 8px', fontWeight: 'bold', borderRadius: '4px' },
  topProdRow: { display: 'flex', justifyContent: 'space-between', padding: '6px 8px', borderBottom: '1px solid #f8fafc' },
  emptyRow: { padding: '12px 8px', color: '#94a3b8', fontSize: '0.8rem', textAlign: 'center' },
  sidebarSection: { marginTop: '10px', maxHeight: '180px', overflowY: 'auto' },
  groupedList: { marginTop: '6px', fontSize: '0.75rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '3px' },
  groupedItem: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  badgeGray: { backgroundColor: '#f1f5f9', padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem', marginBottom: '6px', color: '#334155' },
  table: { width: '100%', borderCollapse: 'collapse', marginTop: '10px', fontSize: '0.8rem' },
  trHead: { backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' },
  th: { padding: '8px', textAlign: 'left', color: '#475569', fontWeight: '600' },
  trBody: { borderBottom: '1px solid #f1f5f9' },
  td: { padding: '8px', color: '#334155' },
  emptyText: { color: '#94a3b8', fontSize: '0.85rem', marginTop: '10px' },
  badgeCat: { backgroundColor: '#e2e8f0', color: '#1e293b', padding: '2px 6px', borderRadius: '10px', fontSize: '0.65rem', fontWeight: 'bold', marginRight: '4px' },
  badgeSubCat: { backgroundColor: '#fecaca', color: '#991b1b', padding: '2px 6px', borderRadius: '10px', fontSize: '0.65rem', fontWeight: '500' }
};

export default AdminPanel;