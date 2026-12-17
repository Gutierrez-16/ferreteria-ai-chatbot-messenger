import { Alert, Button, Card, Input, Label, toast } from '@heroui/react';
import { Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { AdminAuthStatus } from '@/types/api';

interface AdminGateCardProps {
  authStatus: AdminAuthStatus;
  sectionLabel: string;
  onUnlocked: () => Promise<void>;
}

export function AdminGateCard({ authStatus, sectionLabel, onUnlocked }: AdminGateCardProps) {
  const [adminKey, setAdminKey] = useState('');
  const [checking, setChecking] = useState(false);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = adminKey.trim();
    if (!cleaned) return;
    setChecking(true);
    try {
      apiClient.setAdminKey(cleaned);
      const next = await apiClient.getAdminAuthStatus();
      if (!next.unlocked) {
        apiClient.clearAdminKey();
        toast.danger('Clave administrativa incorrecta.');
        return;
      }
      setAdminKey('');
      toast.success('Panel administrativo desbloqueado.');
      await onUnlocked();
    } catch {
      apiClient.clearAdminKey();
      toast.danger('No se pudo validar la clave administrativa.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card className="mx-auto max-w-lg border border-border">
      <Card.Header className="flex-row items-center gap-2.5 border-b border-border p-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
          <Lock className="h-4 w-4" />
        </div>
        <div>
          <Card.Title className="text-sm font-semibold">Acceso protegido — {sectionLabel}</Card.Title>
          <p className="text-xs text-muted">
            Protección activa para credenciales (.env), tokens de Meta y datos de clientes.
          </p>
        </div>
      </Card.Header>
      <Card.Content className="space-y-4 p-4">
        {authStatus.reason === 'unconfigured_remote' ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Acceso externo bloqueado por seguridad</Alert.Title>
              <Alert.Description className="text-xs">
                Para acceder a <strong>{sectionLabel}</strong> desde Internet (ngrok o servidor público), define una clave segura en <code>ADMIN_ACCESS_KEY</code> dentro de tu archivo <code>.env</code> y reinicia el servidor.
              </Alert.Description>
            </Alert.Content>
          </Alert>
        ) : (
          <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-access-key">Clave administrativa (ADMIN_ACCESS_KEY)</Label>
              <Input
                id="admin-access-key"
                type="password"
                autoComplete="current-password"
                placeholder="Ingresa tu clave administrativa..."
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                className="w-full font-mono text-xs"
              />
            </div>
            <Button type="submit" variant="primary" isDisabled={checking || !adminKey.trim()} className="w-full">
              <ShieldCheck className="h-4 w-4" />
              {checking ? 'Verificando...' : 'Desbloquear panel'}
            </Button>
          </form>
        )}
      </Card.Content>
    </Card>
  );
}
