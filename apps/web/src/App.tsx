import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { IconSpinner } from './icons';
import type { AuthSession, InstanceInfo, Session } from './types';
import { Login } from './components/Login';
import { PublicBaseEditor } from './components/PublicBaseEditor';
import { PublicBaseView } from './components/PublicBaseView';
import { Workspace } from './components/Workspace';
import { HOME, parseRoute, routeKey, urlFor, type Route } from './router';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [instanceInfo, setInstanceInfo] = useState<InstanceInfo>({
    registration: { enabled: true, domainHint: null },
    passwordMinLength: 8,
  });
  const [loading, setLoading] = useState(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [route, setRoute] = useState<Route>(() => parseRoute());

  const inviteToken = (() => {
    const match = /^\/invite\/([^/]+)\/?$/.exec(window.location.pathname);
    return match ? decodeURIComponent(match[1]) : null;
  })();

  const navigate = useCallback((next: Route, options?: { replace?: boolean }) => {
    const url = urlFor(next);
    const current = window.location.pathname + window.location.search;
    if (options?.replace) {
      if (url !== current) window.history.replaceState({}, '', url);
    } else if (url !== current) {
      window.history.pushState({}, '', url);
    }
    setRoute((previous) => (routeKey(previous) === routeKey(next) ? previous : next));
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route.kind === 'unknown' && !inviteToken) {
      navigate(HOME, { replace: true });
    }
  }, [route, inviteToken, navigate]);

  useEffect(() => {
    let cancelled = false;
    api
      .instance()
      .then((next) => {
        if (!cancelled) setInstanceInfo(next);
      })
      .catch(() => {
        // Keep conservative defaults when instance info is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  useEffect(() => {
    if (!inviteToken || !session?.user || inviteError) return;
    let cancelled = false;
    setAcceptingInvite(true);
    api
      .acceptInvitation(inviteToken)
      .then((result) => {
        if (cancelled) return;
        if (result.workspace) {
          localStorage.setItem('vault.lastWorkspace', result.workspace.id);
        }
        window.history.replaceState({}, '', '/');
        setRoute(HOME);
        setSession({
          user: session.user,
          workspaces: result.workspaces,
          capabilities: session.capabilities,
        });
      })
      .catch((err) => {
        if (!cancelled) setInviteError(err instanceof Error ? err.message : 'Не удалось принять приглашение');
      })
      .finally(() => {
        if (!cancelled) setAcceptingInvite(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken, session?.user, inviteError]);

  if (route.kind === 'pub-contents' || route.kind === 'pub-note') {
    return (
      <PublicBaseView
        slug={route.slug}
        notePath={route.kind === 'pub-note' ? route.path : null}
        navigate={navigate}
      />
    );
  }

  if (loading || acceptingInvite) {
    return (
      <div className="splash">
        <IconSpinner className="spin" />
        <span>{acceptingInvite ? 'Принимаю приглашение…' : 'Загрузка…'}</span>
      </div>
    );
  }

  const authed: AuthSession | null = session?.user
    ? {
        user: session.user,
        workspaces: session.workspaces,
        capabilities: session.capabilities,
      }
    : null;

  if (inviteError) {
    return (
      <div className="splash">
        <strong>Приглашение не принято</strong>
        <span>{inviteError}</span>
        <button
          className="btn"
          onClick={() => {
            window.history.replaceState({}, '', '/');
            setRoute(HOME);
            setInviteError(null);
          }}
        >
          Продолжить
        </button>
      </div>
    );
  }

  if (!authed) {
    return (
      <Login
        onAuth={setSession}
        passwordMinLength={instanceInfo.passwordMinLength}
        domainHint={instanceInfo.registration.domainHint}
      />
    );
  }

  if (route.kind === 'publish') {
    return (
      <PublicBaseEditor
        workspaceSlug={route.workspaceSlug}
        vaultId={route.vaultId}
        navigate={navigate}
      />
    );
  }

  return (
    <Workspace
      session={authed}
      route={route}
      navigate={navigate}
      onLogout={async () => {
        await api.logout().catch(() => undefined);
        window.history.replaceState({}, '', '/');
        setRoute(HOME);
        setSession(null);
      }}
      onUserChange={(user) =>
        setSession((current) => (current ? { ...current, user } : current))
      }
    />
  );
}
