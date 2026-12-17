import { Button, Card, Chip, Input, Label, toast } from '@heroui/react';
import { Bot, Eye, EyeOff, Lock, LogIn, Moon, ShieldCheck, Sun, User, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { AdminAuthStatus } from '@/types/api';

interface AuthPageProps {
  authStatus: AdminAuthStatus;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (isFirstRegister: boolean) => Promise<void>;
}

export function AuthPage({
  authStatus,
  theme,
  onToggleTheme,
  onAuthenticated,
}: AuthPageProps) {
  const isRegister = !authStatus.hasAdmin;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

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
        if (res.accessToken) apiClient.setAccessToken(res.accessToken);
        toast.success('Cuenta creada. Ya puedes configurar el bot y habilitar el webhook.');
      } else {
        const res = await apiClient.loginAdmin({ username: cleanUser, password });
        if (res.accessToken) apiClient.setAccessToken(res.accessToken);
        toast.success(`Bienvenido, ${res.username ?? cleanUser}.`);
      }
      setPassword('');
      setConfirmPassword('');
      await onAuthenticated(isRegister);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo autenticar.');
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

      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-sm">
            <Bot className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Ferretería AI</h1>
          <p className="mt-1 text-sm text-muted">
            {isRegister
              ? 'Configura tu cuenta administradora inicial para comenzar'
              : 'Inicia sesión para administrar tu ChatBot y Meta Messenger'}
          </p>
        </div>

        <Card className="border border-border shadow-sm">
          <Card.Header className="flex-row items-center justify-between border-b border-border px-5 py-4">
            <div className="flex items-center gap-2.5">
              {isRegister ? (
                <UserPlus className="h-4 w-4 text-accent" />
              ) : (
                <LogIn className="h-4 w-4 text-accent" />
              )}
              <Card.Title className="text-sm font-semibold">
                {isRegister ? 'Crear cuenta administradora' : 'Iniciar sesión'}
              </Card.Title>
            </div>
            <Chip size="sm" variant="soft" color="accent">
              <ShieldCheck className="h-3 w-3" />
              <Chip.Label>JWT HS256</Chip.Label>
            </Chip>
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
                  placeholder="Ej. admin"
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
                  ? 'Validando...'
                  : isRegister
                    ? 'Registrar y acceder al panel'
                    : 'Entrar al sistema'}
              </Button>
            </form>
          </Card.Content>
        </Card>

        <p className="text-center text-xs text-muted">
          Acceso protegido · El webhook de Meta Messenger se habilita desde Configuración tras iniciar sesión.
        </p>
      </div>
    </div>
  );
}
