import { Button, Card, Input, Label, toast } from '@heroui/react';
import { Bot, Eye, EyeOff, Lock, LogIn, Moon, Sun, User, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { AdminAuthStatus } from '@/types/api';

interface AuthPageProps {
  authStatus: AdminAuthStatus;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRegistered: (username: string) => void;
  onAuthenticated: () => Promise<void>;
}

export function AuthPage({
  authStatus,
  theme,
  onToggleTheme,
  onRegistered,
  onAuthenticated,
}: AuthPageProps) {
  const isRegister = !authStatus.hasAdmin;
  const [username, setUsername] = useState(authStatus.username ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authStatus.username) {
      setUsername(authStatus.username);
    }
  }, [authStatus.username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (cleanUser.length < 3) {
      toast.warning('El usuario debe tener al menos 3 caracteres.');
      return;
    }
    if (password.length < 6) {
      toast.warning('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (isRegister && password !== confirmPassword) {
      toast.warning('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        const res = await apiClient.registerAdmin({ username: cleanUser, password });
        setPassword('');
        setConfirmPassword('');
        toast.success('Cuenta creada correctamente. Inicia sesión para continuar.');
        onRegistered(res.username ?? cleanUser);
        return;
      }

      const res = await apiClient.loginAdmin({ username: cleanUser, password });
      if (res.accessToken) apiClient.setAccessToken(res.accessToken);
      setPassword('');
      toast.success(`Bienvenido, ${res.username ?? cleanUser}.`);
      await onAuthenticated();
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Usuario o contraseña incorrectos.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="absolute right-4 top-4">
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          onPress={onToggleTheme}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-sm">
            <Bot className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Ferretería AI</h1>
          <p className="mt-1 text-sm text-muted">
            {isRegister
              ? 'Crea tu cuenta de administrador'
              : 'Ingresa a tu panel de administración'}
          </p>
        </div>

        <Card className="border border-border shadow-sm">
          <Card.Header className="flex-row items-center gap-2.5 border-b border-border px-5 py-4">
            {isRegister ? (
              <UserPlus className="h-4 w-4 text-accent" />
            ) : (
              <LogIn className="h-4 w-4 text-accent" />
            )}
            <Card.Title className="text-sm font-semibold">
              {isRegister ? 'Registro inicial' : 'Iniciar sesión'}
            </Card.Title>
          </Card.Header>

          <Card.Content className="p-5">
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="auth-username" className="flex items-center gap-1.5 text-xs font-medium">
                  <User className="h-3.5 w-3.5 text-muted" />
                  Usuario
                </Label>
                <Input
                  id="auth-username"
                  autoComplete="username"
                  placeholder="Ingresa tu usuario"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="auth-password" className="flex items-center gap-1.5 text-xs font-medium">
                  <Lock className="h-3.5 w-3.5 text-muted" />
                  Contraseña
                </Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    placeholder="Mínimo 6 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    isIconOnly
                    size="sm"
                    variant="secondary"
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    onPress={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {isRegister && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-confirm" className="flex items-center gap-1.5 text-xs font-medium">
                    <Lock className="h-3.5 w-3.5 text-muted" />
                    Confirmar contraseña
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="auth-confirm"
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Repite tu contraseña"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="min-w-0 flex-1"
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      aria-label={showConfirm ? 'Ocultar confirmación' : 'Ver confirmación'}
                      onPress={() => setShowConfirm((v) => !v)}
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                isDisabled={submitting || !username.trim() || !password}
                className="mt-1 w-full"
              >
                {isRegister ? <UserPlus className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
                {submitting
                  ? 'Procesando...'
                  : isRegister
                    ? 'Crear cuenta'
                    : 'Iniciar sesión'}
              </Button>
            </form>
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}
