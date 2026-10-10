import { useEffect, useState } from 'react';

/** Tells the user they are viewing cached data and that changes need a connection. */
export function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  if (online) return null;
  return (
    <div role="status" className="offline-banner">
      You’re offline. Showing the balances and expenses you last viewed; adding or changing anything needs a connection.
    </div>
  );
}
