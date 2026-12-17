import { Button, Chip } from '@heroui/react';
import {
  Bot,
  Database,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Settings,
  ShoppingBag,
  Sun,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { HealthData, NavSection } from '@/types/api';

interface AppShellProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  username?: string | null;
  onLogout?: () => void;
  health: HealthData | null;
  counts: {
    products: number;
    orders: number;
    faqs: number;
  };
  children: ReactNode;
}

const SECTION_META: Record<NavSection, { label: string; title: string }> = {
  chat: { label: 'Chat en Vivo', title: 'Chat en Vivo' },
  products: { label: 'Productos', title: 'Catálogo de Productos' },
  orders: { label: 'Pedidos', title: 'Pedidos Registrados' },
  vector: { label: 'Base Vectorial', title: 'Base Vectorial (FAQs)' },
  settings: { label: 'Configuración', title: 'Configuración e Integraciones' },
};

export function AppShell({
  activeSection,
  onSelectSection,
  theme,
  onToggleTheme,
  username,
  onLogout,
  health,
  counts,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const navItems: Array<{
    id: NavSection;
    href: string;
    label: string;
    icon: typeof MessageSquare;
    badge?: number;
  }> = [
    { id: 'chat', href: '/chat', label: 'Chat en Vivo', icon: MessageSquare },
    { id: 'products', href: '/productos', label: 'Productos', icon: Package, badge: counts.products },
    { id: 'orders', href: '/pedidos', label: 'Pedidos', icon: ShoppingBag, badge: counts.orders },
    { id: 'vector', href: '/base-vectorial', label: 'Base Vectorial', icon: Database, badge: counts.faqs },
    { id: 'settings', href: '/configuracion', label: 'Configuración', icon: Settings },
  ];

  const handleNavClick = (section: NavSection) => {
    onSelectSection(section);
    setSidebarOpen(false);
  };

  const usingExternalAI = Boolean(health?.ai?.usingLiveOpenAI);
  const systemHealthy = Boolean(health?.mysql?.connected && health?.vectorDatabase?.ready);

  const shortProviderLabel = (() => {
    const p = health?.ai?.llmProvider ?? '';
    if (p.startsWith('google')) return 'Google';
    if (p === 'groq') return 'Groq';
    if (p === 'openrouter') return 'OpenRouter';
    if (p === 'custom') return 'API IA';
    return 'OpenAI';
  })();

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[1px] lg:hidden"
        />
      )}

      <aside
        className={[
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-surface transition-all duration-200 lg:static',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
          desktopCollapsed ? 'w-64 lg:w-[76px]' : 'w-64',
        ].join(' ')}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-border px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground shadow-sm">
              <Bot className="h-5 w-5" />
            </div>
            {!desktopCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight">Ferretería AI</p>
                <p className="truncate text-xs text-muted">Messenger Bot</p>
              </div>
            )}
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Cerrar menú"
            className="lg:hidden"
            onPress={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Navegación principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavClick(item.id);
                  }
                }}
                aria-current={active ? 'page' : undefined}
                title={desktopCollapsed ? item.label : undefined}
                className={[
                  'flex w-full cursor-pointer items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-foreground shadow-xs'
                    : 'text-muted hover:bg-surface-secondary hover:text-foreground',
                  desktopCollapsed ? 'lg:justify-center lg:px-0' : '',
                ].join(' ')}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!desktopCollapsed && (
                  <>
                    <span className="flex-1 truncate text-left">{item.label}</span>
                    {typeof item.badge === 'number' && (
                      <span
                        className={[
                          'rounded-full px-2 py-0.5 text-xs font-semibold',
                          active
                            ? 'bg-white/20 text-accent-foreground'
                            : 'bg-surface-secondary text-muted',
                        ].join(' ')}
                      >
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </a>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Alternar menú"
              onPress={() => {
                if (window.innerWidth < 1024) {
                  setSidebarOpen((v) => !v);
                } else {
                  setDesktopCollapsed((v) => !v);
                }
              }}
            >
              <Menu className="h-4 w-4" />
            </Button>
            <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">
              {SECTION_META[activeSection].title}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectSection('settings')}
              className="cursor-pointer rounded-full focus:outline-none"
              title="Ver configuración de IA y estado"
            >
              <Chip
                size="sm"
                variant="soft"
                color={!health ? 'default' : !systemHealthy ? 'danger' : usingExternalAI ? 'success' : 'accent'}
              >
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
                <Chip.Label className="hidden sm:inline">
                  {!health
                    ? 'Conectando...'
                    : !systemHealthy
                      ? 'Revisar estado'
                      : usingExternalAI
                        ? `${shortProviderLabel} · ${health?.ai?.llmModel ?? ''}`
                        : health?.ai
                          ? 'Modo Local · Configura API Key'
                          : 'Sistema activo'}
                </Chip.Label>
                <Chip.Label className="sm:hidden">
                  {usingExternalAI ? shortProviderLabel : 'Local'}
                </Chip.Label>
              </Chip>
            </button>

            <Button
              isIconOnly
              size="sm"
              variant="secondary"
              aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              onPress={onToggleTheme}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {onLogout && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label={`Cerrar sesión (${username ?? 'admin'})`}
                onPress={onLogout}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="mx-auto h-full max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
