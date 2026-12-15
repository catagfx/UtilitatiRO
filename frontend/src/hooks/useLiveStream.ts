import { useEffect, useState } from 'react';
import type { AlertEvent, PzuResponse, SenResponse } from '../types/api';
import { apiUrl } from '../utils/api';

interface UseLiveStreamOptions {
  onSenUpdate: (data: SenResponse) => void;
  onPzuUpdate: (data: PzuResponse) => void;
  onAlert: (event: AlertEvent) => void;
}

export function useLiveStream({ onSenUpdate, onPzuUpdate, onAlert }: UseLiveStreamOptions) {
  const [connected, setConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  useEffect(() => {
    const es = new EventSource(apiUrl('/api/stream'));

    es.addEventListener('connected', () => {
      setConnected(true);
      setLastEventAt(new Date().toISOString());
    });

    es.addEventListener('sen_update', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as SenResponse;
        setConnected(true);
        setLastEventAt(new Date().toISOString());
        onSenUpdate(parsed);
      } catch {
        // ignore malformed frame
      }
    });

    es.addEventListener('pzu_update', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as PzuResponse;
        setLastEventAt(new Date().toISOString());
        onPzuUpdate(parsed);
      } catch {
        // ignore malformed frame
      }
    });

    es.addEventListener('alert_triggered', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as AlertEvent;
        onAlert(parsed);
      } catch {
        // ignore
      }
    });

    es.addEventListener('heartbeat', () => {
      setConnected(true);
      setLastEventAt(new Date().toISOString());
    });

    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
    };
  }, [onSenUpdate, onPzuUpdate, onAlert]);

  return { connected, lastEventAt };
}
