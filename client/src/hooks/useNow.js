import { useEffect, useState } from 'react';

/** The current time, refreshed on an interval, so anything computed from "how long until" stays correct while the page stays open. */
export function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
