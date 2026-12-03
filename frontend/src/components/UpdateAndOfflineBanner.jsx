import React, { useState, useEffect, useContext } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { SaleContext } from '../context/SaleContext';

const UpdateAndOfflineBanner = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const { pendingOfflineCount, isSyncing, syncOfflineSales } = useContext(SaleContext);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    onRegistered(r) {
      if (r) {
        // Verifica cada 10 minutos si hay una nueva versión subida
        setInterval(() => {
          r.update();
        }, 10 * 60 * 1000);
      }
    }
  });

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline && !needRefresh && pendingOfflineCount === 0 && !isSyncing) {
    return null;
  }

  return (
    <div style={styles.container}>
      {/* CARTEL SIN INTERNET */}
      {!isOnline && (
        <div style={styles.offlineCard}>
          <span>📡 <strong>Sin conexión a internet:</strong> Modo local activo. Podés seguir cobrando normalmente.</span>
        </div>
      )}

      {/* CARTEL DE VENTAS PENDIENTES / SINCRONIZANDO */}
      {(pendingOfflineCount > 0 || isSyncing) && (
        <div style={styles.pendingCard}>
          <span>
            {isSyncing
              ? '🔄 Sincronizando ventas con el servidor...'
              : `⏳ ${pendingOfflineCount} ${pendingOfflineCount === 1 ? 'venta guardada localmente' : 'ventas guardadas localmente'}`}
          </span>
          {isOnline && !isSyncing && (
            <button onClick={syncOfflineSales} style={styles.btnSyncNow}>
              Subir ahora
            </button>
          )}
        </div>
      )}

      {/* BOTÓN DE NUEVA VERSIÓN DISPONIBLE */}
      {needRefresh && (
        <div style={styles.updateCard}>
          <span>🚀 ¡Nueva versión disponible!</span>
          <button
            onClick={() => updateServiceWorker(true)}
            disabled={pendingOfflineCount > 0 || isSyncing}
            style={{
              ...styles.btnUpdate,
              opacity: pendingOfflineCount > 0 || isSyncing ? 0.6 : 1,
              cursor: pendingOfflineCount > 0 || isSyncing ? 'not-allowed' : 'pointer'
            }}
            title={
              pendingOfflineCount > 0
                ? 'Esperá a que terminen de subirse las ventas pendientes'
                : 'Descargar e instalar actualización'
            }
          >
            🔄 ACTUALIZAR AHORA
          </button>
          <button onClick={() => setNeedRefresh(false)} style={styles.btnClose} title="Cerrar aviso">
            ✕
          </button>
        </div>
      )}
    </div>
  );
};

const styles = {
  container: {
    position: 'fixed',
    bottom: '14px',
    right: '14px',
    zIndex: 9999,
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    maxWidth: '400px'
  },
  offlineCard: {
    backgroundColor: '#fef2f2',
    color: '#991b1b',
    border: '1px solid #f87171',
    padding: '10px 14px',
    borderRadius: '10px',
    fontSize: '0.82rem',
    boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
  },
  pendingCard: {
    backgroundColor: '#fffbeb',
    color: '#92400e',
    border: '1px solid #fbbf24',
    padding: '8px 14px',
    borderRadius: '10px',
    fontSize: '0.82rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
    boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
  },
  btnSyncNow: {
    backgroundColor: '#d97706',
    color: '#ffffff',
    border: 'none',
    padding: '4px 10px',
    borderRadius: '6px',
    fontSize: '0.75rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  updateCard: {
    backgroundColor: '#0f2337',
    color: '#ffffff',
    padding: '12px 14px',
    borderRadius: '10px',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    fontSize: '0.84rem',
    fontWeight: 'bold',
    boxShadow: '0 8px 20px rgba(0,0,0,0.28)',
    border: '1px solid #38bdf8'
  },
  btnUpdate: {
    backgroundColor: '#16a34a',
    color: '#ffffff',
    border: 'none',
    padding: '6px 12px',
    borderRadius: '6px',
    fontWeight: 'bold',
    fontSize: '0.78rem',
    whiteSpace: 'nowrap'
  },
  btnClose: {
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '0.9rem'
  }
};

export default UpdateAndOfflineBanner;