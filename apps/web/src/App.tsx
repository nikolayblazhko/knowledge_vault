import { useEffect, useState } from 'react';
import { api } from './api';
import { IconSpinner } from './icons';
import type { AuthSession, Session } from './types';
import { Login } from './components/Login';
import { Workspace } from './components/Workspace';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((next) => {
        if (!cancelled) setSession(next);
      })
      .catch(() => {
        if (!cancelled) setSession(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="splash">
        <IconSpinner className="spin" />
        <span>Загрузка…</span>
      </div>
    );
  }

  const authed: AuthSession | null = session?.user
    ? { user: session.user, workspaces: session.workspaces }
    : null;

  if (!authed) {
    return <Login onAuth={setSession} />;
  }

  return (
    <Workspace
      session={authed}
      onLogout={async () => {
        await api.logout().catch(() => undefined);
        setSession(null);
      }}
    />
  );
}
