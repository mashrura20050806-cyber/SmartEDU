import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Reads the one-time token from a recovery link (?token=...), keeps it in memory and
 * removes it from the address bar so it does not linger in history or screenshots.
 * Returns '' when the link has no usable token.
 */
export function useRecoveryToken() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token] = useState(() => {
    const value = (params.get('token') || '').trim();
    return TOKEN_PATTERN.test(value) ? value : '';
  });

  useEffect(() => {
    navigate({ search: '' }, { replace: true });
  }, [navigate]);

  return token;
}
