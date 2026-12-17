import { Button, Card, Input, Label, toast } from '@heroui/react';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { AdminAuthStatus } from '@/types/api';

interface AdminGateCardProps {
  authStatus: AdminAuthStatus;
  sectionLabel: string;
  onAuthenticated: () => Promise<void>;
}

export function AdminGateCard({
  authStatus,
  sectionLabel,
  onAuthenticated,
}: AdminGateCardProps) {
  const isRegister = !authStatus.hasAdmin;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (cleanUser.length < 3 || password.length < 6) {
      toast.warning('Usuario mínimo 3 caracteres y contraseña mínimo 6.');
      return;
    }
    if (isRegister && password !== confirmPassword) {
      toast.warning('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        await apiClient.registerAdmin({ username: cleanUser, password });
        toast.success('Cuenta administradora creada e iniciada.');
      } else {
        await apiClient.loginAdmin({ username: cleanUser, password });
        toast.success('Sesión iniciada correctamente.');
      }
      setPassword('');
      setConfirmPassword('');
      await onAuthenticated();
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Credenciales inválidas.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="mx-auto mt-6 max-w-md border border-border">
      <Card.Header className="flex-row items-center gap-3 border-b border-border p-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
          {isRegister ? <UserPlus className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
        </div>
        <div>
          <Card.Title className="text-sm font-semibold">
            {isRegister ? 'Crear cuenta administradora' : `Iniciar sesión — ${sectionLabel}`}
          </Card.Title>
          <p className="text-xs text-muted">
            {isRegister
              ? 'Registro único inicial para proteger tu configuración y tokens de Meta.'
              : 'Ingresa tu usuario y contraseña para administrar el panel.'}
          </p>
        </div>
      </Card.Header>
      <Card.Content className="p-4">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="admin-username">Usuario</Label>
            <Input
              id="admin-username"
              autoComplete="username"
              placeholder="Ej. admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-password">Contraseña</Label>
            <Input
              id="admin-password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full"
            />
          </div>

          {isRegister && (
            <div className="space-y-1.5">
              <Label htmlFor="admin-password-confirm">Confirmar contraseña</Label>
              <Input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                placeholder="Repite la contraseña"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full"
              />
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            isDisabled={submitting || !username.trim() || !password}
            className="w-full"
          >
            {isRegister ? <UserPlus className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
            {submitting
              ? 'Procesando...'
              : isRegister
                ? 'Registrar y entrar'
                : 'Iniciar sesión'}
          </Button>
        </form>
      </Card.Content>
    </Card>
  );
}
