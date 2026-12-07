import React, { createContext, useState, useEffect, useCallback, useContext, useRef } from 'react';
import { AuthContext } from './AuthContext';

export const SaleContext = createContext();

const OFFLINE_QUEUE_KEY = 'mg_offline_orders_queue';
const OFFLINE_SHIFTS_KEY = 'mg_offline_shifts_queue';
const SALES_CACHE_KEY = 'mg_cached_sales';
const DELETED_IDS_KEY = 'mg_deleted_sale_ids';
const SESSIONS_KEY = 'mg_cash_sessions';
const CURRENT_SESSION_KEY = 'mg_current_session_id';
const SENT_REQUEST_IDS_KEY = 'mg_sent_request_ids';

const BACKEND_URL = 'https://panaderia-2syo.onrender.com';
const BASE_URL =
  import.meta.env.VITE_API_URL ||
  (window.location.hostname === 'localhost' ? 'http://localhost:5000' : BACKEND_URL);
const API_URL = BASE_URL.replace(/\/+$/, '');

const getUserKey = (u) => {
  if (!u) return 'anon';
  return String(u._id || u.id || u.email || u.username || u.name || 'anon').trim().toLowerCase();
};

const extractSellerIdentifiers = (sale) => {
  if (!sale) return [];
  const candidates = [
    sale.sellerId,
    typeof sale.seller === 'object' && sale.seller !== null ? sale.seller._id : sale.seller,
    typeof sale.seller === 'object' && sale.seller !== null ? sale.seller.email : null,
    typeof sale.seller === 'object' && sale.seller !== null ? sale.seller.name : null,
    sale.employee,
    sale.sellerName,
    sale.cashier
  ];
  return candidates
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
};

const getDeletedSaleIds = () => {
  try {
    const raw = localStorage.getItem(DELETED_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
};

const addDeletedSaleId = (saleId) => {
  if (!saleId) return;
  const set = getDeletedSaleIds();
  set.add(String(saleId));
  try {
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {
    console.warn('No se pudo guardar ID de venta eliminada:', e);
  }
};

const getSentRequestIds = () => {
  try {
    const raw = localStorage.getItem(SENT_REQUEST_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
};

const addSentRequestId = (reqId) => {
  if (!reqId) return;
  const current = Array.from(getSentRequestIds());
  if (!current.includes(String(reqId))) {
    current.push(String(reqId));
    const trimmed = current.slice(-300);
    try {
      localStorage.setItem(SENT_REQUEST_IDS_KEY, JSON.stringify(trimmed));
    } catch {}
  }
};

const normalizeSaleItem = (sale) => {
  if (!sale) return null;
  const subtotal = parseFloat(sale.subtotal ?? sale.total ?? 0) || 0;
  const discountAmount = parseFloat(sale.discountAmount) || 0;
  const total =
    sale.total !== undefined && sale.total !== null && !Number.isNaN(parseFloat(sale.total))
      ? parseFloat(sale.total)
      : Math.max(0, subtotal - discountAmount);

  return {
    ...sale,
    clientRequestId: sale.clientRequestId || null,
    cashSessionId: sale.cashSessionId || null,
    employee: sale.employee || sale.sellerName || sale.cashier || 'Caja General',
    paymentMethod: sale.paymentMethod === 'digital' ? 'digital' : 'efectivo',
    subtotal,
    discountAmount,
    total,
    status: sale.status || 'completed'
  };
};

const isLocalTemporarySale = (sale) => {
  const id = String(sale?._id || sale?.id || '');
  return id.startsWith('SALE-LOCAL-') || id.startsWith('SALE-');
};

const matchesServerOrder = (localSale, serverList) => {
  if (!localSale || !Array.isArray(serverList) || serverList.length === 0) return false;

  if (localSale.clientRequestId) {
    const reqMatch = serverList.some(
      (srv) => srv.clientRequestId && String(srv.clientRequestId) === String(localSale.clientRequestId)
    );
    if (reqMatch) return true;
  }

  const localTotal = parseFloat(localSale.total) || 0;
  const localMethod = localSale.paymentMethod || 'efectivo';
  const localSession = String(localSale.cashSessionId || '');
  const localTime = new Date(localSale.createdAt || localSale.timestamp || 0).getTime();
  const localItemsLen = Array.isArray(localSale.items) ? localSale.items.length : null;

  return serverList.some((srv) => {
    const srvTotal = parseFloat(srv.total) || 0;
    const srvMethod = srv.paymentMethod || 'efectivo';
    const srvSession = String(srv.cashSessionId || '');
    const srvTime = new Date(srv.createdAt || srv.timestamp || 0).getTime();
    const srvItemsLen = Array.isArray(srv.items) ? srv.items.length : null;

    if (Math.abs(srvTotal - localTotal) > 0.01) return false;
    if (srvMethod !== localMethod) return false;
    if (localSession && srvSession && localSession !== srvSession) return false;
    if (localItemsLen !== null && srvItemsLen !== null && localItemsLen !== srvItemsLen) return false;
    if (localTime > 0 && srvTime > 0 && Math.abs(srvTime - localTime) > 15000) return false;
    return true;
  });
};

const saleBelongsToActiveTurn = (sale, session, activeUserKey) => {
  if (!session || session.status !== 'open' || !sale) return false;
  if (sale.status === 'cancelled') return false;

  const sameSession = sale.cashSessionId && String(sale.cashSessionId) === String(session.id);
  if (!sameSession) return false;

  const saleIds = extractSellerIdentifiers(sale);
  if (saleIds.length === 0) return true;

  const allowedIds = new Set(
    [session.userKey, session.openedBy, activeUserKey]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase())
  );

  if (allowedIds.size === 0) return true;
  return saleIds.some((id) => allowedIds.has(id));
};

export const SaleProvider = ({ children }) => {
  const { user } = useContext(AuthContext) || {};
  const activeUserKey = getUserKey(user);

  const syncLockRef = useRef(false);
  const inFlightSaleIdsRef = useRef(new Set());
  const onlineHandlerRef = useRef(null);

  const [sales, setSales] = useState(() => {
    try {
      const cached = localStorage.getItem(SALES_CACHE_KEY);
      const parsed = cached ? JSON.parse(cached) : [];
      const deletedSet = getDeletedSaleIds();
      return Array.isArray(parsed)
        ? parsed
            .filter((s) => !deletedSet.has(String(s._id || s.id || '')))
            .map(normalizeSaleItem)
            .filter(Boolean)
        : [];
    } catch {
      return [];
    }
  });

  const [cashSessions, setCashSessions] = useState(() => {
    try {
      const stored = localStorage.getItem(SESSIONS_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [currentSession, setCurrentSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(() => {
    try {
      const ordersQ = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      const shiftsQ = JSON.parse(localStorage.getItem(OFFLINE_SHIFTS_KEY) || '[]');
      return (Array.isArray(ordersQ) ? ordersQ.length : 0) + (Array.isArray(shiftsQ) ? shiftsQ.length : 0);
    } catch {
      return 0;
    }
  });

  const [isCashDiscountActive, setIsCashDiscountActive] = useState(() => {
    const savedState = localStorage.getItem('mg_cash_discount_active');
    return savedState ? JSON.parse(savedState) : false;
  });

  useEffect(() => {
    if (!user) {
      setCurrentSession(null);
      try {
        localStorage.removeItem(CURRENT_SESSION_KEY);
      } catch {}
      return;
    }

    const openForUser = cashSessions.find(
      (s) => s.status === 'open' && (!s.userKey || s.userKey === activeUserKey)
    );

    if (openForUser) {
      setCurrentSession(openForUser);
      try {
        localStorage.setItem(CURRENT_SESSION_KEY, openForUser.id);
      } catch {}
    } else {
      setCurrentSession(null);
      try {
        localStorage.removeItem(CURRENT_SESSION_KEY);
      } catch {}
    }
  }, [user, activeUserKey, cashSessions]);

  const refreshPendingCount = useCallback(() => {
    try {
      const ordersQ = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      const shiftsQ = JSON.parse(localStorage.getItem(OFFLINE_SHIFTS_KEY) || '[]');
      setPendingOfflineCount(
        (Array.isArray(ordersQ) ? ordersQ.length : 0) + (Array.isArray(shiftsQ) ? shiftsQ.length : 0)
      );
    } catch {
      setPendingOfflineCount(0);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('mg_cash_discount_active', JSON.stringify(isCashDiscountActive));
    } catch {}
  }, [isCashDiscountActive]);

  useEffect(() => {
    try {
      const deletedSet = getDeletedSaleIds();
      const sanitized = sales.filter((s) => !deletedSet.has(String(s._id || s.id || '')));
      localStorage.setItem(SALES_CACHE_KEY, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('No se pudo cachear ventas localmente:', e);
    }
  }, [sales]);

  const mergeSalesWithoutLosingLocal = useCallback((serverList = [], currentList = []) => {
    const deletedSet = getDeletedSaleIds();
    const cleanServerList = serverList
      .filter((s) => !deletedSet.has(String(s._id || s.id || '')) && s.status !== 'cancelled')
      .map(normalizeSaleItem)
      .filter(Boolean);

    let pendingQueue = [];
    try {
      pendingQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    } catch {
      pendingQueue = [];
    }

    const pendingDisplaySales = pendingQueue
      .filter((item) => {
        const lid = String(item.localId || '');
        const did = String(item.displaySale?._id || item.displaySale?.id || '');
        if (deletedSet.has(lid) || deletedSet.has(did)) return false;
        const normalizedPending = normalizeSaleItem(item.displaySale);
        return normalizedPending && !matchesServerOrder(normalizedPending, cleanServerList);
      })
      .map((item) =>
        normalizeSaleItem({
          ...item.displaySale,
          isOfflinePending: true
        })
      )
      .filter(Boolean);

    const serverIds = new Set(
      cleanServerList.map((s) => String(s._id || s.id || '')).filter(Boolean)
    );

    const localOnlySales = currentList
      .filter((s) => {
        const id = String(s._id || s.id || '');
        if (!id || deletedSet.has(id) || s.status === 'cancelled') return false;
        if (serverIds.has(id)) return false;
        const isPendingInQueue = pendingDisplaySales.some((p) => String(p._id || p.id) === id);
        if (isPendingInQueue) return false;
        const normalizedLocal = normalizeSaleItem(s);
        if (isLocalTemporarySale(normalizedLocal) && matchesServerOrder(normalizedLocal, cleanServerList)) {
          return false;
        }
        return isLocalTemporarySale(normalizedLocal);
      })
      .map(normalizeSaleItem)
      .filter(Boolean);

    const mapById = new Map();
    [...cleanServerList, ...pendingDisplaySales, ...localOnlySales].forEach((sale, idx) => {
      const key = String(sale._id || sale.id || `temp-${idx}`);
      if (!deletedSet.has(key) && !mapById.has(key)) {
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

  const queueOfflineShiftClosure = useCallback(
    (closurePayload) => {
      try {
        const raw = localStorage.getItem(OFFLINE_SHIFTS_KEY);
        const queue = raw ? JSON.parse(raw) : [];
        const list = Array.isArray(queue) ? queue : [];
        list.push({
          queuedAt: new Date().toISOString(),
          payload: closurePayload
        });
        localStorage.setItem(OFFLINE_SHIFTS_KEY, JSON.stringify(list));
        refreshPendingCount();
      } catch (e) {
        console.warn('No se pudo guardar cierre de turno offline:', e);
      }
    },
    [refreshPendingCount]
  );

  const syncOfflineSales = useCallback(async () => {
    if (!navigator.onLine || syncLockRef.current) return;

    syncLockRef.current = true;
    setIsSyncing(true);

    try {
      const storedUser = JSON.parse(localStorage.getItem('mg_user') || 'null');
      const token = storedUser?.token || localStorage.getItem('mg_token');
      const deletedSet = getDeletedSaleIds();
      const sentRequestSet = getSentRequestIds();

      let ordersQueue = [];
      try {
        ordersQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
      } catch {
        ordersQueue = [];
      }

      const seenQueueKeys = new Set();
      let remainingOrders = Array.isArray(ordersQueue) ? [...ordersQueue] : [];
      const syncedLocalIds = new Set();
      const createdOrders = [];

      if (Array.isArray(ordersQueue) && ordersQueue.length > 0) {
        for (const entry of ordersQueue) {
          const reqId = String(
            entry.clientRequestId ||
              entry.payload?.clientRequestId ||
              entry.localId ||
              entry.displaySale?._id ||
              ''
          );
          const lid = String(entry.localId || '');
          const did = String(entry.displaySale?._id || entry.displaySale?.id || '');
          const dedupKey = reqId || lid || did || JSON.stringify(entry.payload || {});

          if (seenQueueKeys.has(dedupKey) || (reqId && sentRequestSet.has(reqId))) {
            remainingOrders = remainingOrders.filter((item) => item !== entry);
            try {
              localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingOrders));
            } catch {}
            refreshPendingCount();
            continue;
          }
          seenQueueKeys.add(dedupKey);

          if (deletedSet.has(lid) || deletedSet.has(did)) {
            remainingOrders = remainingOrders.filter((item) => item !== entry);
            try {
              localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingOrders));
            } catch {}
            refreshPendingCount();
            continue;
          }

          if (inFlightSaleIdsRef.current.has(dedupKey)) {
            continue;
          }

          inFlightSaleIdsRef.current.add(dedupKey);
          const payloadToSend = {
            ...(entry.payload || {}),
            clientRequestId: reqId || `REQ-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
          };

          try {
            const response = await fetch(`${API_URL}/api/orders`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
              },
              body: JSON.stringify(payloadToSend)
            });

            if (response.ok) {
              addSentRequestId(payloadToSend.clientRequestId);
              sentRequestSet.add(payloadToSend.clientRequestId);

              remainingOrders = remainingOrders.filter((item) => item !== entry);
              try {
                localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingOrders));
              } catch {}
              refreshPendingCount();

              if (lid) syncedLocalIds.add(lid);
              if (did) syncedLocalIds.add(did);

              try {
                const savedDoc = await response.json();
                if (savedDoc && (savedDoc._id || savedDoc.id)) {
                  createdOrders.push(
                    normalizeSaleItem({
                      ...savedDoc,
                      clientRequestId: savedDoc.clientRequestId || payloadToSend.clientRequestId,
                      cashSessionId: savedDoc.cashSessionId || payloadToSend.cashSessionId || null,
                      isOfflinePending: false
                    })
                  );
                } else if (entry.displaySale) {
                  createdOrders.push(
                    normalizeSaleItem({
                      ...entry.displaySale,
                      clientRequestId: payloadToSend.clientRequestId,
                      isOfflinePending: false
                    })
                  );
                }
              } catch {}
            }
          } catch {
            // Se mantiene en remainingOrders para reintentar luego
          } finally {
            inFlightSaleIdsRef.current.delete(dedupKey);
          }
        }

        try {
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remainingOrders));
        } catch {}
      }

      let shiftsQueue = [];
      try {
        shiftsQueue = JSON.parse(localStorage.getItem(OFFLINE_SHIFTS_KEY) || '[]');
      } catch {
        shiftsQueue = [];
      }

      let remainingShifts = Array.isArray(shiftsQueue) ? [...shiftsQueue] : [];
      if (Array.isArray(shiftsQueue) && shiftsQueue.length > 0) {
        for (const shiftEntry of shiftsQueue) {
          try {
            const res = await fetch(`${API_URL}/api/shifts/close`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
              },
              body: JSON.stringify(shiftEntry.payload)
            });
            if (res.ok) {
              remainingShifts = remainingShifts.filter((item) => item !== shiftEntry);
              try {
                localStorage.setItem(OFFLINE_SHIFTS_KEY, JSON.stringify(remainingShifts));
              } catch {}
              refreshPendingCount();
            }
          } catch {
            // Se mantiene en remainingShifts
          }
        }

        try {
          localStorage.setItem(OFFLINE_SHIFTS_KEY, JSON.stringify(remainingShifts));
        } catch {}
      }

      refreshPendingCount();

      if (syncedLocalIds.size > 0 || createdOrders.length > 0) {
        setSales((prev) => {
          const withoutLocalCopies = prev.filter((s) => !syncedLocalIds.has(String(s._id || s.id || '')));
          return mergeSalesWithoutLosingLocal(createdOrders, withoutLocalCopies);
        });
      }

      await fetchSales();
    } finally {
      setIsSyncing(false);
      syncLockRef.current = false;
    }
  }, [fetchSales, mergeSalesWithoutLosingLocal, refreshPendingCount]);

  useEffect(() => {
    onlineHandlerRef.current = () => {
      if (navigator.onLine) {
        fetchSales();
        syncOfflineSales();
      }
    };
  }, [fetchSales, syncOfflineSales]);

  useEffect(() => {
    if (navigator.onLine) {
      fetchSales();
      syncOfflineSales();
    }

    const onOnline = () => {
      if (onlineHandlerRef.current) {
        onlineHandlerRef.current();
      }
    };

    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [fetchSales, syncOfflineSales]);

  const toggleCashDiscount = () => {
    setIsCashDiscountActive((prev) => !prev);
  };

  const openCashSession = (initialAmount, sessionUser = user) => {
    const uKey = getUserKey(sessionUser);
    const parsedInitial = parseFloat(initialAmount) || 0;
    const newSession = {
      id: `SESS-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      userKey: uKey,
      openedAt: new Date().toISOString(),
      closedAt: null,
      openedBy: sessionUser?.name || sessionUser?.email || sessionUser?.username || 'Cajero',
      closedBy: null,
      initialAmount: parsedInitial,
      expectedAmount: parsedInitial,
      actualAmount: 0,
      difference: 0,
      totalSalesCount: 0,
      totalSalesAmount: 0,
      status: 'open'
    };

    setCashSessions((prev) => {
      const updated = [newSession, ...prev];
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.warn('No se pudo guardar sesiones de caja:', e);
      }
      return updated;
    });

    setCurrentSession(newSession);
    try {
      localStorage.setItem(CURRENT_SESSION_KEY, newSession.id);
    } catch {}
    return newSession;
  };

  const updateSessionInitialCash = (sessionId, newInitialAmount) => {
    if (!sessionId) return;
    const parsedAmount = parseFloat(newInitialAmount) || 0;

    setCashSessions((prev) => {
      const updated = prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              initialAmount: parsedAmount,
              expectedAmount: parsedAmount
            }
          : s
      );
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.warn('No se pudo actualizar fondo en sesiones de caja:', e);
      }
      return updated;
    });

    setCurrentSession((prev) =>
      prev && prev.id === sessionId
        ? {
            ...prev,
            initialAmount: parsedAmount,
            expectedAmount: parsedAmount
          }
        : prev
    );
  };

  const closeCashSession = (actualAmount, sessionUser = user) => {
    if (!currentSession) return null;

    const deletedSet = getDeletedSaleIds();
    const sessionSales = sales.filter(
      (s) =>
        saleBelongsToActiveTurn(s, currentSession, activeUserKey) &&
        !deletedSet.has(String(s._id || s.id || ''))
    );

    const cashSalesAmount = sessionSales
      .filter((s) => (s.paymentMethod || 'efectivo') === 'efectivo')
      .reduce((acc, curr) => acc + (parseFloat(curr.total) || 0), 0);

    const digitalSalesAmount = sessionSales
      .filter((s) => s.paymentMethod === 'digital')
      .reduce((acc, curr) => acc + (parseFloat(curr.total) || 0), 0);

    const totalSalesAmount = cashSalesAmount + digitalSalesAmount;
    const expected = (parseFloat(currentSession.initialAmount) || 0) + cashSalesAmount;
    const actual = parseFloat(actualAmount) || 0;

    const closedSession = {
      ...currentSession,
      closedAt: new Date().toISOString(),
      closedBy: sessionUser?.name || sessionUser?.email || sessionUser?.username || 'Cajero',
      expectedAmount: expected,
      actualAmount: actual,
      difference: actual - expected,
      totalSalesCount: sessionSales.length,
      cashSalesAmount,
      digitalSalesAmount,
      totalSalesAmount,
      status: 'closed'
    };

    setCashSessions((prev) => {
      const updated = prev.map((s) => (s.id === currentSession.id ? closedSession : s));
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.warn('No se pudo guardar cierre en sesiones de caja:', e);
      }
      return updated;
    });

    setCurrentSession(null);
    try {
      localStorage.removeItem(CURRENT_SESSION_KEY);
    } catch {}

    return closedSession;
  };

  const saveOfflineEntry = (payload, saleData, activeSessionId, paymentMethodClean) => {
    const subtotal = parseFloat(saleData.subtotal ?? saleData.total ?? 0) || 0;
    const discountAmount =
      isCashDiscountActive && paymentMethodClean === 'efectivo' ? subtotal * 0.1 : 0;
    const totalFinal =
      parseFloat(saleData.total) > 0 ? parseFloat(saleData.total) : subtotal - discountAmount;
    const nowIso = new Date().toISOString();
    const clientRequestId = `REQ-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const fallbackSale = normalizeSaleItem({
      _id: `SALE-LOCAL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      id: `SALE-${Date.now()}`,
      clientRequestId,
      cashSessionId: activeSessionId,
      sellerId: payload.seller || null,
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
    });

    let currentQueue = [];
    try {
      currentQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    } catch {
      currentQueue = [];
    }

    const updatedQueue = [
      ...currentQueue,
      {
        localId: fallbackSale._id,
        clientRequestId,
        payload: { ...payload, clientRequestId, createdAt: nowIso },
        displaySale: fallbackSale
      }
    ];

    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(updatedQueue));
    } catch {}
    refreshPendingCount();
    setSales((prev) => [fallbackSale, ...prev]);

    return fallbackSale;
  };

  const addSale = async (saleData) => {
    const paymentMethodClean = saleData.paymentMethod || 'efectivo';
    let sessionToUse = currentSession;

    if (!sessionToUse || sessionToUse.status !== 'open') {
      sessionToUse = openCashSession(0, user);
    }

    const activeSessionId = sessionToUse.id;

    const payload = {
      items: saleData.items || [],
      paymentMethod: paymentMethodClean,
      isCashDiscountActive,
      paidAmount: saleData.paidAmount,
      changeAmount: saleData.changeAmount || 0,
      seller: saleData.sellerId && saleData.sellerId.length === 24 ? saleData.sellerId : undefined,
      employee: saleData.sellerName || saleData.cashier || user?.name || user?.email || 'Empleado Caja',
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
        const formattedOrder = normalizeSaleItem({
          ...createdOrder,
          cashSessionId: createdOrder.cashSessionId || activeSessionId,
          paymentMethod: createdOrder.paymentMethod || paymentMethodClean,
          total: parseFloat(createdOrder.total ?? payload.total) || 0
        });
        setSales((prev) => {
          const srvId = String(formattedOrder._id || formattedOrder.id || '');
          const filtered = prev.filter((s) => {
            const sid = String(s._id || s.id || '');
            return sid !== srvId && !matchesServerOrder(s, [formattedOrder]);
          });
          return [formattedOrder, ...filtered];
        });
        return formattedOrder;
      } else {
        throw new Error('Error al registrar orden en backend');
      }
    } catch {
      return saveOfflineEntry(payload, saleData, activeSessionId, paymentMethodClean);
    }
  };

  const deleteSale = async (saleId) => {
    const targetId = String(saleId);
    addDeletedSaleId(targetId);

    setSales((prev) => {
      const updated = prev.filter((s) => String(s._id || s.id) !== targetId);
      try {
        localStorage.setItem(SALES_CACHE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    let currentQueue = [];
    try {
      currentQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    } catch {
      currentQueue = [];
    }

    const filteredQueue = currentQueue.filter(
      (item) =>
        String(item.localId) !== targetId &&
        String(item.displaySale?._id || item.displaySale?.id) !== targetId
    );
    if (filteredQueue.length !== currentQueue.length) {
      try {
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(filteredQueue));
      } catch {}
      refreshPendingCount();
    }

    const isMongoId = /^[a-f\d]{24}$/i.test(targetId);
    if (navigator.onLine && isMongoId) {
      try {
        const storedUser = JSON.parse(localStorage.getItem('mg_user') || 'null');
        const token = storedUser?.token || localStorage.getItem('mg_token');

        const res = await fetch(`${API_URL}/api/orders/${targetId}`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          }
        });

        if (!res.ok) {
          console.warn('No se pudo eliminar la orden en el servidor (status ' + res.status + ')');
        }
      } catch (err) {
        console.warn('Sin conexión al eliminar en servidor, queda bloqueada localmente:', err);
      }
    }

    return { success: true };
  };

  const deletedSet = getDeletedSaleIds();
  const visibleSales = sales.filter(
    (s) => !deletedSet.has(String(s._id || s.id || '')) && s.status !== 'cancelled'
  );

  const currentTurnSales = currentSession
    ? visibleSales.filter((s) => saleBelongsToActiveTurn(s, currentSession, activeUserKey))
    : [];

  return (
    <SaleContext.Provider
      value={{
        sales: currentTurnSales,
        allSales: visibleSales,
        cashSessions,
        currentSession,
        openCashSession,
        updateSessionInitialCash,
        closeCashSession,
        queueOfflineShiftClosure,
        addSale,
        deleteSale,
        fetchSales,
        syncOfflineSales,
        pendingOfflineCount,
        isSyncing,
        loading,
        isCashDiscountActive,
        toggleCashDiscount
      }}
    >
      {children}
    </SaleContext.Provider>
  );
};