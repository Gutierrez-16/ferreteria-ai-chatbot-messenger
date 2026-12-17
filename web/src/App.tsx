import { Toast } from '@heroui/react';
import { useCallback, useEffect, useState } from 'react';
import { ChatView } from '@/components/chat/ChatView';
import { AdminGateCard } from '@/components/common/AdminGateCard';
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
  const clean = decodeURIComponent(pathname || '/')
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

  const [health, setHealth] = useState<HealthData | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [vectorStats, setVectorStats] = useState<VectorStats | null>(null);
  const [adminAuth, setAdminAuth] = useState<AdminAuthStatus>({
    hasAdmin: false,
    authenticated: false,
    username: null,
  });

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
    if (window.location.pathname === '/' || window.location.pathname === '') {
      window.history.replaceState({ section: 'chat' }, '', SECTION_TO_PATH.chat);
    }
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

    const [h, p, f, o] = await Promise.allSettled([
      apiClient.getHealth(),
      apiClient.listProducts(),
      apiClient.getFaqsAndStats(),
      nextAuth.authenticated ? apiClient.listOrders() : Promise.resolve<OrderRecord[]>([]),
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

  return (
    <>
      <Toast.Provider placement="bottom end" />
      <AppShell
        activeSection={section}
        onSelectSection={navigateTo}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        health={health}
        counts={{
          products: products.length,
          orders: orders.length,
          faqs: faqs.length,
        }}
      >
        <ErrorBoundary>
          {section === 'chat' && (
            <ChatView
              health={health}
              adminUnlocked={adminAuth.authenticated}
              onDataChanged={refreshAll}
              onOpenSettings={() => navigateTo('settings')}
            />
          )}
          {section === 'products' && <ProductsView products={products} onRefresh={refreshAll} />}
          {section === 'orders' &&
            (adminAuth.authenticated ? (
              <OrdersView
                orders={orders}
                onRefresh={refreshAll}
                onGoToChat={() => navigateTo('chat')}
              />
            ) : (
              <AdminGateCard
                authStatus={adminAuth}
                sectionLabel="Pedidos"
                onAuthenticated={refreshAll}
              />
            ))}
          {section === 'vector' && (
            <VectorDbView faqs={faqs} stats={vectorStats} onRefresh={refreshAll} />
          )}
          {section === 'settings' &&
            (adminAuth.authenticated ? (
              <SettingsView health={health} onConfigUpdated={refreshAll} />
            ) : (
              <AdminGateCard
                authStatus={adminAuth}
                sectionLabel="Configuración"
                onAuthenticated={refreshAll}
              />
            ))}
        </ErrorBoundary>
      </AppShell>
    </>
  );
}

export default App;
