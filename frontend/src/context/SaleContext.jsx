import React, { createContext, useState, useEffect, useCallback } from 'react';

export const SaleContext = createContext();

const OFFLINE_QUEUE_KEY = 'mg_offline_orders_queue';
const SALES_CACHE_KEY = 'mg_cached_sales';

const BACKEND_URL = 'https://panaderia-2syo.onrender.com';
const BASE_URL =
  import.meta.env.VITE_API_URL ||
  (window.location.hostname === 'localhost' ? 'http://localhost:5000' : BACKEND_URL);
const API_URL = BASE_URL.replace(/\/+$/, '');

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

  useEffect(() => {
    localStorage.setItem('mg_cash_discount_active', JSON.stringify(isCashDiscountActive));
  }, [isCashDiscountActive]);

  useEffect(() => {
    try {
      localStorage.setItem(SALES_CACHE_KEY, JSON.stringify(sales));
    } catch (e) {
      console.warn('No se pudo cachear ventas localmente:', e);
    }
  }, [sales]);

  const mergeSalesWithoutLosingLocal = useCallback((serverList = [], currentList = []) => {
    const pendingQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    const pendingDisplaySales = pendingQueue.map((item) => ({
      ...item.displaySale,
      isOfflinePending: true
    }));

    const serverIds = new Set(
      serverList.map((s) => String(s._id || s.id || '')).filter(Boolean)
    );

    // Conservar ventas locales que aún no estén en el servidor (por ej. offline o recién creadas)
    const localOnlySales = currentList.filter((s) => {
      const id = String(s._id || s.id || '');
      const isPendingInQueue = pendingDisplaySales.some((p) => String(p._id || p.id) === id);
      if (isPendingInQueue) return false;
      return id.startsWith('SALE-LOCAL-') || id.startsWith('SALE-') || !serverIds.has(id);
    });

    const mapById = new Map();
    [...pendingDisplaySales, ...localOnlySales, ...serverList].forEach((sale, idx) => {
      const key = String(sale._id || sale.id || `temp-${idx}`);
      if (!mapById.has(key)) {
        mapById.set(key, sale);
      }
    });

    return Array.from(mapById.values());
  }, []);

  const fetchSales = useCallback(async () => {
    if (!navigator.onLine) return;

    setLoading(true);
    try {
      const storedUser = JSON.parse(localStorage.getItem('mg_user') || 'null');
      const token = storedUser?.token || localStorage.getItem('mg_token');

      const response = await fetch(`${API_URL}/api/orders`, {
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });

      if (response.ok) {
        const rawData = await response.json();
        const serverData = Array.isArray(rawData)
          ? rawData
          : Array.isArray(rawData?.orders)
          ? rawData.orders
          : Array.isArray(rawData?.data)
          ? rawData.data
          : [];

        setSales((prev) => mergeSalesWithoutLosingLocal(serverData, prev));
      }
    } catch (error) {
      console.warn('Sin conexión o error al traer ventas del servidor, manteniendo copia local:', error);
    } finally {
      setLoading(false);
    }
  }, [mergeSalesWithoutLosingLocal]);

  const syncOfflineSales = useCallback(async () => {
    if (!navigator.onLine) return;

    const rawQueue = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!rawQueue) return;

    let queue = [];
    try {
      queue = JSON.parse(rawQueue);
    } catch {
      queue = [];
    }

    if (!Array.isArray(queue) || queue.length === 0) {
      setPendingOfflineCount(0);
      return;
    }

    setIsSyncing(true);
    const storedUser = JSON.parse(localStorage.getItem('mg_user') || 'null');
    const token = storedUser?.token || localStorage.getItem('mg_token');
    const remainingQueue = [];
    const syncedLocalIds = new Set();

    for (const entry of queue) {
      try {
        const response = await fetch(`${API_URL}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(entry.payload)
        });

        if (response.ok) {
          syncedLocalIds.add(entry.localId);
        } else {
          const errText = await response.text().catch(() => '');
          console.warn('No se pudo subir venta offline (status ' + response.status + '):', errText);
          remainingQueue.push(entry);
        }
      } catch (err) {
        console.warn('Error de red al sincronizar venta offline, se reintentará:', err);
        remainingQueue.push(entry);
      }
    }

    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingQueue));
    setPendingOfflineCount(remainingQueue.length);

    // Quitar marca isOfflinePending de las ventas que ya subieron correctamente
    if (syncedLocalIds.size > 0) {
      setSales((prev) =>
        prev.map((s) => {
          const id = s._id || s.id;
          return syncedLocalIds.has(id) ? { ...s, isOfflinePending: false } : s;
        })
      );
      await fetchSales();
    }

    setIsSyncing(false);
  }, [fetchSales]);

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

    const currentSales = sales.filter(
      (s) => s.cashSessionId === currentSession.id || s.status === 'completed'
    );
    const totalSalesAmount = currentSales.reduce(
      (acc, curr) => acc + (parseFloat(curr.total) || 0),
      0
    );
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

    const updatedSessions = cashSessions.map((s) =>
      s.id === currentSession.id ? closedSession : s
    );
    setCashSessions(updatedSessions);
    setCurrentSession(null);
    localStorage.setItem('mg_cash_sessions', JSON.stringify(updatedSessions));

    clearCurrentTurnSales();

    return closedSession;
  };

  const saveOfflineEntry = (payload, saleData, activeSessionId, paymentMethodClean) => {
    const subtotal = parseFloat(saleData.subtotal ?? saleData.total ?? 0) || 0;
    const discountAmount =
      isCashDiscountActive && paymentMethodClean === 'efectivo' ? subtotal * 0.1 : 0;
    const totalFinal =
      parseFloat(saleData.total) > 0 ? parseFloat(saleData.total) : subtotal - discountAmount;
    const nowIso = new Date().toISOString();

    const fallbackSale = {
      _id: `SALE-LOCAL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
      subtotal,
      discountAmount,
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
    const activeSessionId =
      currentSession?.id ||
      localStorage.getItem('mg_current_session_id') ||
      `SESS-TEMP-${Date.now()}`;

    const payload = {
      items: saleData.items || [],
      paymentMethod: paymentMethodClean,
      isCashDiscountActive,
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

    if (!navigator.onLine) {
      return saveOfflineEntry(payload, saleData, activeSessionId, paymentMethodClean);
    }

    try {
      const storedUser = JSON.parse(localStorage.getItem('mg_user') || 'null');
      const token = storedUser?.token || localStorage.getItem('mg_token');

      const response = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const createdOrder = await response.json();
        const formattedOrder = {
          ...createdOrder,
          cashSessionId: createdOrder.cashSessionId || activeSessionId,
          paymentMethod: createdOrder.paymentMethod || paymentMethodClean,
          total: parseFloat(createdOrder.total ?? payload.total) || 0
        };
        setSales((prev) => [formattedOrder, ...prev]);
        return formattedOrder;
      } else {
        throw new Error('Error al registrar orden en backend');
      }
    } catch (error) {
      console.warn('Registrando venta en cola offline local por corte de señal o error de red...');
      return saveOfflineEntry(payload, saleData, activeSessionId, paymentMethodClean);
    }
  };

  const deleteSale = async (saleId) => {
    setSales((prev) => prev.filter((s) => (s._id || s.id) !== saleId));
    const currentQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    const filteredQueue = currentQueue.filter((item) => item.localId !== saleId);
    if (filteredQueue.length !== currentQueue.length) {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(filteredQueue));
      setPendingOfflineCount(filteredQueue.length);
    }
    return { success: true };
  };

  // Mostrar las ventas de la sesión activa más las ventas locales/pendientes del turno
  const currentTurnSales = currentSession
    ? sales.filter(
        (s) =>
          !s.cashSessionId ||
          s.cashSessionId === currentSession.id ||
          s.isOfflinePending ||
          String(s._id || s.id || '').startsWith('SALE-LOCAL-')
      )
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