import React, { createContext, useState, useEffect, useCallback } from 'react';

export const SaleContext = createContext();

const OFFLINE_QUEUE_KEY = 'mg_offline_orders_queue';
const SALES_CACHE_KEY = 'mg_cached_sales';

export const SaleProvider = ({ children }) => {
  const [sales, setSales] = useState(() => {
    try {
      const cached = localStorage.getItem(SALES_CACHE_KEY);
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const [cashSessions, setCashSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(() => {
    try {
      const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      return q.length;
    } catch {
      return 0;
    }
  });

  const [isCashDiscountActive, setIsCashDiscountActive] = useState(() => {
    const savedState = localStorage.getItem('mg_cash_discount_active');
    return savedState ? JSON.parse(savedState) : false;
  });

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  useEffect(() => {
    localStorage.setItem('mg_cash_discount_active', JSON.stringify(isCashDiscountActive));
  }, [isCashDiscountActive]);

  // Persistir ventas en caché local para que no se pierdan al refrescar sin señal
  useEffect(() => {
    try {
      localStorage.setItem(SALES_CACHE_KEY, JSON.stringify(sales));
    } catch (e) {
      console.warn('No se pudo cachear ventas localmente:', e);
    }
  }, [sales]);

  const fetchSales = useCallback(async () => {
    if (!navigator.onLine) return;

    setLoading(true);
    try {
      const storedUser = JSON.parse(localStorage.getItem('mg_user'));
      const token = storedUser?.token;

      const response = await fetch(`${API_URL}/api/orders`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        }
      });

      if (response.ok) {
        const serverData = await response.json();
        // Mantener visibles las ventas offline que todavía estén en cola pendiente
        const pendingQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
        const pendingDisplaySales = pendingQueue.map((item) => item.displaySale);
        setSales([...pendingDisplaySales, ...serverData]);
      }
    } catch (error) {
      console.warn('Sin conexión para traer ventas del servidor, usando copia local:', error);
    } finally {
      setLoading(false);
    }
  }, [API_URL]);

  // Sincronización automática de ventas acumuladas sin internet
  const syncOfflineSales = useCallback(async () => {
    if (!navigator.onLine) return;

    const rawQueue = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!rawQueue) return;

    const queue = JSON.parse(rawQueue);
    if (queue.length === 0) {
      setPendingOfflineCount(0);
      return;
    }

    setIsSyncing(true);
    const storedUser = JSON.parse(localStorage.getItem('mg_user'));
    const token = storedUser?.token;
    const remainingQueue = [];

    for (const entry of queue) {
      try {
        const response = await fetch(`${API_URL}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
          },
          body: JSON.stringify(entry.payload)
        });

        if (!response.ok) {
          remainingQueue.push(entry);
        }
      } catch (err) {
        // Sigue sin conexión estable, conservar en cola
        remainingQueue.push(entry);
      }
    }

    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingQueue));
    setPendingOfflineCount(remainingQueue.length);
    setIsSyncing(false);

    // Si se sincronizaron todas o algunas, refrescar datos reales del servidor
    if (remainingQueue.length < queue.length) {
      await fetchSales();
    }
  }, [API_URL, fetchSales]);

  // Carga inicial de sesiones de caja + escucha de reconexión a internet
  useEffect(() => {
    const storedSessions = localStorage.getItem('mg_cash_sessions');
    if (storedSessions) {
      try {
        const parsed = JSON.parse(storedSessions);
        setCashSessions(parsed);
        const active = parsed.find((s) => s.status === 'open');
        if (active) setCurrentSession(active);
      } catch (e) {
        console.error('Error al parsear sesiones de caja:', e);
      }
    }

    if (navigator.onLine) {
      syncOfflineSales().then(() => fetchSales());
    }

    const handleOnline = () => {
      syncOfflineSales();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [fetchSales, syncOfflineSales]);

  const toggleCashDiscount = () => {
    setIsCashDiscountActive((prev) => !prev);
  };

  const clearCurrentTurnSales = () => {
    setSales([]);
    localStorage.removeItem(SALES_CACHE_KEY);
  };

  // === MÉTODOS DE GESTIÓN DE SESIÓN DE CAJA (ARQUEOS) ===

  const openCashSession = (initialAmount, user) => {
    const newSession = {
      id: `SESS-${Date.now()}`,
      openedAt: new Date().toISOString(),
      closedAt: null,
      openedBy: user?.name || user?.email || user?.username || 'Cajero',
      closedBy: null,
      initialAmount: parseFloat(initialAmount) || 0,
      expectedAmount: parseFloat(initialAmount) || 0,
      actualAmount: 0,
      difference: 0,
      totalSalesCount: 0,
      totalSalesAmount: 0,
      status: 'open'
    };

    const updatedSessions = [newSession, ...cashSessions];
    setCashSessions(updatedSessions);
    setCurrentSession(newSession);
    localStorage.setItem('mg_cash_sessions', JSON.stringify(updatedSessions));
    return newSession;
  };

  const closeCashSession = (actualAmount, user) => {
    if (!currentSession) return null;

    const currentSales = sales.filter((s) => s.cashSessionId === currentSession.id || s.status === 'completed');
    const totalSalesAmount = currentSales.reduce((acc, curr) => acc + (parseFloat(curr.total) || 0), 0);
    const expected = currentSession.initialAmount + totalSalesAmount;
    const actual = parseFloat(actualAmount) || 0;

    const closedSession = {
      ...currentSession,
      closedAt: new Date().toISOString(),
      closedBy: user?.name || user?.email || user?.username || 'Cajero',
      expectedAmount: expected,
      actualAmount: actual,
      difference: actual - expected,
      totalSalesCount: currentSales.length,
      totalSalesAmount: totalSalesAmount,
      status: 'closed'
    };

    const updatedSessions = cashSessions.map((s) => (s.id === currentSession.id ? closedSession : s));
    setCashSessions(updatedSessions);
    setCurrentSession(null);
    localStorage.setItem('mg_cash_sessions', JSON.stringify(updatedSessions));

    clearCurrentTurnSales();

    return closedSession;
  };

  const saveOfflineEntry = (payload, saleData, activeSessionId, paymentMethodClean) => {
    const subtotal = saleData.subtotal || saleData.total || 0;
    const discountAmount = (isCashDiscountActive && paymentMethodClean === 'efectivo') ? subtotal * 0.10 : 0;
    const totalFinal = saleData.total || (subtotal - discountAmount);
    const nowIso = new Date().toISOString();

    const fallbackSale = {
      _id: `SALE-LOCAL-${Date.now()}`,
      id: `SALE-${Date.now()}`,
      cashSessionId: activeSessionId,
      createdAt: nowIso,
      timestamp: nowIso,
      dateStr: new Date().toLocaleDateString('es-AR'),
      timeStr: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      employee: payload.employee,
      sellerName: payload.employee,
      cashier: payload.employee,
      items: saleData.items || [],
      paymentMethod: paymentMethodClean,
      subtotal: subtotal,
      discountAmount: discountAmount,
      total: totalFinal,
      paidAmount: saleData.paidAmount || totalFinal,
      changeAmount: saleData.changeAmount || 0,
      status: 'completed',
      isOfflinePending: true
    };

    const currentQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    const updatedQueue = [
      ...currentQueue,
      {
        localId: fallbackSale._id,
        payload: { ...payload, createdAt: nowIso },
        displaySale: fallbackSale
      }
    ];

    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(updatedQueue));
    setPendingOfflineCount(updatedQueue.length);
    setSales((prev) => [fallbackSale, ...prev]);

    return fallbackSale;
  };

  const addSale = async (saleData) => {
    const paymentMethodClean = saleData.paymentMethod || 'efectivo';
    const activeSessionId = currentSession?.id || localStorage.getItem('mg_current_session_id') || `SESS-TEMP-${Date.now()}`;

    const payload = {
      items: saleData.items || [],
      paymentMethod: paymentMethodClean,
      isCashDiscountActive: isCashDiscountActive,
      paidAmount: saleData.paidAmount,
      changeAmount: saleData.changeAmount || 0,
      seller: saleData.sellerId && saleData.sellerId.length === 24 ? saleData.sellerId : undefined,
      employee: saleData.sellerName || saleData.cashier || 'Empleado Caja',
      status: saleData.status || 'completed',
      cashSessionId: activeSessionId,
      requiresInvoice: saleData.requiresInvoice || false,
      invoiceType: saleData.invoiceType || null,
      clientEmail: saleData.clientEmail || null,
      clientDocNum: saleData.clientDocNum || null,
      clientName: saleData.clientName || null,
      total: saleData.total || saleData.subtotal || 0
    };

    // Si no hay conexión, guardar directo en la cola local sin esperar timeout
    if (!navigator.onLine) {
      return saveOfflineEntry(payload, saleData, activeSessionId, paymentMethodClean);
    }

    try {
      const storedUser = JSON.parse(localStorage.getItem('mg_user'));
      const token = storedUser?.token;

      const response = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const createdOrder = await response.json();
        const formattedOrder = {
          ...createdOrder,
          cashSessionId: activeSessionId,
          paymentMethod: paymentMethodClean,
          total: parseFloat(createdOrder.total || payload.total) || 0
        };
        setSales((prev) => [formattedOrder, ...prev]);
        return formattedOrder;
      } else {
        throw new Error('Error al registrar orden en backend');
      }
    } catch (error) {
      console.warn('Registrando venta en cola offline local por corte de señal...');
      return saveOfflineEntry(payload, saleData, activeSessionId, paymentMethodClean);
    }
  };

  const deleteSale = async (saleId) => {
    setSales((prev) => prev.filter((s) => (s._id || s.id) !== saleId));
    // Si era una venta pendiente offline, quitarla también de la cola
    const currentQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    const filteredQueue = currentQueue.filter((item) => item.localId !== saleId);
    if (filteredQueue.length !== currentQueue.length) {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(filteredQueue));
      setPendingOfflineCount(filteredQueue.length);
    }
    return { success: true };
  };

  const currentTurnSales = currentSession
    ? sales.filter((s) => s.cashSessionId === currentSession.id)
    : sales;

  return (
    <SaleContext.Provider
      value={{
        sales: currentTurnSales,
        allSales: sales,
        cashSessions,
        currentSession,
        openCashSession,
        closeCashSession,
        addSale,
        deleteSale,
        fetchSales,
        syncOfflineSales,
        pendingOfflineCount,
        isSyncing,
        clearCurrentTurnSales,
        loading,
        isCashDiscountActive,
        toggleCashDiscount
      }}
    >
      {children}
    </SaleContext.Provider>
  );
};