import { Toast } from '@heroui/react';
import { useCallback, useEffect, useState } from 'react';
import { AuthPage } from '@/components/auth/AuthPage';
import { ChatView } from '@/components/chat/ChatView';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AppShell } from '@/components/layout/AppShell';
import { OrdersView } from '@/components/orders/OrdersView';
import { ProductsView } from '@/components/products/ProductsView';
import { SettingsView } from '@/components/settings/SettingsView';
import { VectorDbView } from '@/components/vector/VectorDbView';
import { apiClient } from '@/services/api.client';
import type {
  AdminAuthStatus,
  FaqItem,
  HealthData,
  NavSection,
  OrderRecord,
  ProductItem,
  VectorStats,
} from '@/types/api';

const SECTION_TO_PATH: Record<NavSection, string> = {
  chat: '/chat',
  products: '/productos',
  orders: '/pedidos',
  vector: '/base-vectorial',
  settings: '/configuracion',
};

function resolveSectionFromPathname(pathname: string): NavSection {
  const clean =
    decodeURIComponent(pathname || '/')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\/+$/, '') || '/';

  if (clean === '/productos' || clean === '/catalogo') return 'products';
  if (clean === '/pedidos' || clean === '/ordenes') return 'orders';
  if (clean === '/base-vectorial' || clean === '/basevectorial' || clean === '/vector' || clean === '/faqs') {
    return 'vector';
  }
  if (clean === '/configuracion' || clean === '/settings' || clean === '/meta') return 'settings';
  return 'chat';
}

export function App() {
  const [section, setSectionState] = useState<NavSection>(() =>
    resolveSectionFromPathname(window.location.pathname)
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = window.localStorage.getItem('ferreteria_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [authReady, setAuthReady] = useState(false);
  const [adminAuth, setAdminAuth] = useState<AdminAuthStatus>({
    hasAdmin: false,
    authenticated: false,
    username: null,
  });

  const [health, setHealth] = useState<HealthData | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [vectorStats, setVectorStats] = useState<VectorStats | null>(null);

  const navigateTo = useCallback((next: NavSection) => {
    setSectionState(next);
    const targetPath = SECTION_TO_PATH[next];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ section: next }, '', targetPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setSectionState(resolveSectionFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove('light', 'dark');
    html.classList.add(theme);
    html.setAttribute('data-theme', theme);
    window.localStorage.setItem('ferreteria_theme', theme);
  }, [theme]);

  const refreshAll = useCallback(async () => {
    let nextAuth: AdminAuthStatus = { hasAdmin: false, authenticated: false, username: null };
    try {
      nextAuth = await apiClient.getAuthStatus();
    } catch {
      nextAuth = { hasAdmin: true, authenticated: false, username: null };
    }
    setAdminAuth(nextAuth);
    setAuthReady(true);

    if (!nextAuth.authenticated) {
      const authPath = nextAuth.hasAdmin ? '/login' : '/registro';
      if (window.location.pathname !== authPath) {
        window.history.replaceState({ auth: true }, '', authPath);
      }
      return;
    }

    const resolvedSection = resolveSectionFromPathname(window.location.pathname);
    setSectionState(resolvedSection);
    const canonicalPath = SECTION_TO_PATH[resolvedSection];
    if (window.location.pathname !== canonicalPath) {
      window.history.replaceState({ section: resolvedSection }, '', canonicalPath);
    }

    const [h, p, f, o] = await Promise.allSettled([
      apiClient.getHealth(),
      apiClient.listProducts(),
      apiClient.getFaqsAndStats(),
      apiClient.listOrders(),
    ]);

    if (h.status === 'fulfilled') setHealth(h.value);
    if (p.status === 'fulfilled') setProducts(p.value);
    if (f.status === 'fulfilled') {
      setFaqs(f.value.faqs);
      setVectorStats(f.value.vectorStats);
    }
    if (o.status === 'fulfilled') setOrders(o.value);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleRegistered = (registeredUsername: string) => {
    setAdminAuth({
      hasAdmin: true,
      authenticated: false,
      username: registeredUsername,
    });
    window.history.replaceState({ auth: true }, '', '/login');
  };

  const handleAuthenticated = async () => {
    navigateTo('chat');
    await refreshAll();
  };

  const handleLogout = async () => {
    try {
      await apiClient.logoutAdmin();
    } catch {
      // noop
    }
    apiClient.clearAccessToken();
    setOrders([]);
    setProducts([]);
    setFaqs([]);
    setVectorStats(null);
    await refreshAll();
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <>
      <Toast.Provider placement="bottom end" />
      <ErrorBoundary>
        {!authReady ? (
          <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted">
            Cargando...
          </div>
        ) : !adminAuth.authenticated ? (
          <AuthPage
            authStatus={adminAuth}
            theme={theme}
            onToggleTheme={toggleTheme}
            onRegistered={handleRegistered}
            onAuthenticated={handleAuthenticated}
          />
        ) : (
          <AppShell
            activeSection={section}
            onSelectSection={navigateTo}
            theme={theme}
            onToggleTheme={toggleTheme}
            username={adminAuth.username}
            onLogout={() => void handleLogout()}
            health={health}
            counts={{
              products: products.length,
              orders: orders.length,
              faqs: faqs.length,
            }}
          >
            {section === 'chat' && (
              <ChatView
                health={health}
                adminUnlocked={adminAuth.authenticated}
                onDataChanged={refreshAll}
                onOpenSettings={() => navigateTo('settings')}
              />
            )}
            {section === 'products' && <ProductsView products={products} onRefresh={refreshAll} />}
            {section === 'orders' && (
              <OrdersView
                orders={orders}
                onRefresh={refreshAll}
                onGoToChat={() => navigateTo('chat')}
              />
            )}
            {section === 'vector' && (
              <VectorDbView faqs={faqs} stats={vectorStats} onRefresh={refreshAll} />
            )}
            {section === 'settings' && <SettingsView health={health} onConfigUpdated={refreshAll} />}
          </AppShell>
        )}
      </ErrorBoundary>
    </>
  );
}

export default App;
