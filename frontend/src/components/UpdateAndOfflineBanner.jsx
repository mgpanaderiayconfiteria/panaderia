import React, { useEffect, useContext } from 'react';
import { SaleContext } from '../context/SaleContext';

const UpdateAndOfflineBanner = () => {
  const { pendingOfflineCount, isSyncing, syncOfflineSales } = useContext(SaleContext);

  useEffect(() => {
    // Mantiene la búsqueda de nuevas versiones en segundo plano sin mostrar cartel flotante
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        setInterval(() => {
          registration.update().catch(() => {});
        }, 15 * 60 * 1000);
      });
    }

    // Reintenta sincronizar automáticamente al recuperar señal
    const handleOnline = () => {
      if (pendingOfflineCount > 0 || isSyncing) {
        syncOfflineSales();
      }
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [pendingOfflineCount, isSyncing, syncOfflineSales]);

  // No renderiza carteles flotantes sobre la pantalla para no tapar los botones de compra
  return null;
};

export default UpdateAndOfflineBanner;