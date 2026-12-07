import React, { useEffect } from 'react';

const UpdateAndOfflineBanner = () => {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((registration) => {
          const intervalId = setInterval(() => {
            registration.update().catch(() => {});
          }, 15 * 60 * 1000);
          return () => clearInterval(intervalId);
        })
        .catch(() => {});
    }
  }, []);

  return null;
};

export default UpdateAndOfflineBanner;