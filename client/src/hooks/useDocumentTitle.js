import { useEffect } from 'react';

/** Puts the page name in the browser tab, so several SmartEDU tabs are easy to tell apart. */
export function useDocumentTitle(title) {
  useEffect(() => {
    const previous = document.title;
    document.title = title ? `${title} · SmartEDU` : 'SmartEDU';
    return () => { document.title = previous; };
  }, [title]);
}
