import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Modal,
  Switch,
  Table,
  Tabs,
  TextField,
  toast,
} from '@heroui/react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { HealthData, SettingsData, SimulateWebhookData } from '@/types/api';

interface SettingsViewProps {
  health: HealthData | null;
  onConfigUpdated: () => Promise<void>;
}

const META_LINKS = [
  { label: 'Meta for Developers (Crear App)', url: 'https://developers.facebook.com/apps/' },
  {
    label: 'Documentación Webhooks Messenger',
    url: 'https://developers.facebook.com/docs/messenger-platform/webhooks',
  },
  {
    label: 'Documentación Send API (v22.0)',
    url: 'https://developers.facebook.com/docs/messenger-platform/send-api',
  },
];

function detectKeyBadge(rawKey: string, baseUrl: string): string | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (baseUrl.trim()) return 'API Compatible OpenAI';
  if (key.startsWith('AQ.') || key.startsWith('AIza')) return 'Google Gemini (gemini-flash-lite-latest)';
  if (key.startsWith('sk-or-')) return 'OpenRouter';
  if (key.startsWith('gsk_')) return 'Groq';
  if (key.startsWith('sk-')) return 'OpenAI';
  return 'Formato no reconocido (usa URL Base si es otra API)';
}

export function SettingsView({ health, onConfigUpdated }: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState('openai');
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [loading, setLoading] = useState(true);

  // API de IA universal (auto-detecta OpenAI, Google Gemini/Vertex, Groq, OpenRouter o Custom)
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showCustomEndpoint, setShowCustomEndpoint] = useState(false);
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiChatModel, setAiChatModel] = useState('');
  const [savingAI, setSavingAI] = useState(false);
  const [testingAI, setTestingAI] = useState(false);

  // Meta Messenger
  const [metaVerifyToken, setMetaVerifyToken] = useState('');
  const [showVerifyToken, setShowVerifyToken] = useState(false);
  const [metaAppSecret, setMetaAppSecret] = useState('');
  const [showMetaSecret, setShowMetaSecret] = useState(false);
  const [metaPageToken, setMetaPageToken] = useState('');
  const [showPageToken, setShowPageToken] = useState(false);
  const [metaWebhookEnabled, setMetaWebhookEnabled] = useState(false);
  const [togglingWebhook, setTogglingWebhook] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [handshakeResult, setHandshakeResult] = useState<{ status: number; body: string } | null>(
    null
  );

  // Modales
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [simPsid, setSimPsid] = useState('psid-demo-ferreteria-01');
  const [simText, setSimText] = useState('Hola, ¿atienden los domingos?');
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<SimulateWebhookData | null>(null);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const data = await apiClient.getSettings();
      setSettings(data);
      setAiBaseUrl(data.aiBaseUrl || '');
      setAiChatModel(data.aiChatModel || '');
      if (data.aiBaseUrl) setShowCustomEndpoint(true);
      setMetaVerifyToken(data.metaVerifyToken || '');
      setMetaWebhookEnabled(Boolean(data.metaWebhookEnabled));
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo cargar la configuración');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado`);
    } catch {
      toast.warning('No se pudo copiar automáticamente');
    }
  };

  const handleSaveAI = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !settings?.hasOpenAIKey) {
      toast.warning('Pega tu API Key antes de guardar');
      return;
    }

    setSavingAI(true);
    try {
      const res = await apiClient.updateSettings({
        aiProvider: 'auto',
        ...(trimmedKey ? { openAIApiKey: trimmedKey } : {}),
        aiBaseUrl: aiBaseUrl.trim(),
        aiChatModel: aiChatModel.trim(),
      });
      setSettings(res.settings);
      setApiKey('');
      await onConfigUpdated();
      toast.success(
        res.activeLLM.isRealAI
          ? `${res.settings.detectedProviderName} activo (${res.activeLLM.model})`
          : 'Guardado en .env'
      );
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error guardando API Key');
    } finally {
      setSavingAI(false);
    }
  };

  const handleClearAIKey = async () => {
    setSavingAI(true);
    try {
      const res = await apiClient.updateSettings({ clearOpenAIApiKey: true });
      setSettings(res.settings);
      setApiKey('');
      setAiBaseUrl('');
      setAiChatModel('');
      await onConfigUpdated();
      toast.info('API Key eliminada · Motor local activo');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo eliminar la clave');
    } finally {
      setSavingAI(false);
    }
  };

  const handleTestAI = async () => {
    setTestingAI(true);
    try {
      const res = await apiClient.testOpenAI({
        apiKey: apiKey.trim() || undefined,
        baseUrl: aiBaseUrl.trim(),
        model: aiChatModel.trim(),
      });
      toast.success(`${res.provider} conectado (${res.model} · ${res.latencyMs} ms)`);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Fallo de conexión con la API de IA');
    } finally {
      setTestingAI(false);
    }
  };

  const handleToggleWebhook = async (checked: boolean) => {
    setTogglingWebhook(true);
    setMetaWebhookEnabled(checked);
    try {
      const res = await apiClient.updateSettings({ metaWebhookEnabled: checked });
      setSettings(res.settings);
      setMetaWebhookEnabled(Boolean(res.settings.metaWebhookEnabled));
      await onConfigUpdated();
      toast.success(
        checked
          ? 'Webhook habilitado · URL dinámica generada'
          : 'Webhook de Meta deshabilitado'
      );
    } catch (err) {
      setMetaWebhookEnabled(!checked);
      toast.danger(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado del webhook'
      );
    } finally {
      setTogglingWebhook(false);
    }
  };

  const handleRegenerateWebhookUrl = async () => {
    setTogglingWebhook(true);
    try {
      const res = await apiClient.updateSettings({
        metaWebhookEnabled: true,
        regenerateWebhookId: true,
      });
      setSettings(res.settings);
      setMetaWebhookEnabled(Boolean(res.settings.metaWebhookEnabled));
      setHandshakeResult(null);
      await onConfigUpdated();
      toast.success('Nueva URL dinámica de Webhook generada');
    } catch (err) {
      toast.danger(
        err instanceof Error ? err.message : 'No se pudo regenerar la URL del webhook'
      );
    } finally {
      setTogglingWebhook(false);
    }
  };

  const handleSaveMeta = async () => {
    setSavingMeta(true);
    try {
      const res = await apiClient.updateSettings({
        metaVerifyToken: metaVerifyToken.trim() || undefined,
        ...(metaAppSecret.trim() ? { metaAppSecret: metaAppSecret.trim() } : {}),
        ...(metaPageToken.trim() ? { metaPageAccessToken: metaPageToken.trim() } : {}),
        metaWebhookEnabled: true,
      });
      setSettings(res.settings);
      setMetaWebhookEnabled(Boolean(res.settings.metaWebhookEnabled));
      setMetaAppSecret('');
      setMetaPageToken('');
      await onConfigUpdated();
      toast.success('Meta Messenger guardado y Webhook habilitado');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error guardando Meta Messenger');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleTestHandshake = async () => {
    const token = metaVerifyToken.trim();
    if (!token) {
      toast.warning('Ingresa primero el Verify Token');
      return;
    }
    try {
      const res = await apiClient.testMetaHandshake(token, settings?.metaWebhookId);
      setHandshakeResult(res);
      if (res.status === 200) {
        toast.success(`GET Handshake 200 OK (${res.body})`);
      } else {
        toast.danger(`Handshake rechazado (HTTP ${res.status})`);
      }
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error probando handshake GET');
    }
  };

  const handleSimulatePost = async () => {
    setSimRunning(true);
    try {
      const res = await apiClient.simulateMetaWebhook({
        senderPsid: simPsid.trim() || 'psid-demo-01',
        text: simText.trim() || 'Hola',
      });
      setSimResult(res);
      await onConfigUpdated();
      toast.success('Webhook POST simulado correctamente');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error simulando webhook');
    } finally {
      setSimRunning(false);
    }
  };

  const generateVerifyToken = () => {
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(10)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    setMetaVerifyToken(`ferreteria_meta_${rand}`);
  };

  const liveDetected = detectKeyBadge(apiKey, aiBaseUrl);

  if (loading && !settings) {
    return (
      <Card className="border border-border p-8 text-center text-sm text-muted">
        Cargando configuración...
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Tabs selectedKey={activeTab} onSelectionChange={(k) => setActiveTab(String(k))}>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Secciones de configuración">
            <Tabs.Tab id="openai">
              API de IA
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="meta">
              Meta Messenger
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="system">
              Sistema
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>

        {/* TAB 1: API de IA Universal (OpenAI + Google Gemini/Vertex + Groq + OpenRouter + Custom) */}
        <Tabs.Panel id="openai" className="pt-4">
          <Card className="border border-border">
            <Card.Header className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-accent" />
                <Card.Title className="text-sm font-semibold">API Key de IA</Card.Title>
              </div>
              <Chip
                size="sm"
                variant="soft"
                color={settings?.usingLiveOpenAI ? 'success' : 'accent'}
              >
                <Chip.Label>
                  {settings?.usingLiveOpenAI
                    ? `${settings.detectedProviderName} · ${settings.activeLLMModel}`
                    : 'Motor local activo (Vector DB + MySQL)'}
                </Chip.Label>
              </Chip>
            </Card.Header>

            <Card.Content className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="ai-api-key-input">
                  Pega tu API Key (OpenAI, Google Gemini/Vertex, Groq u OpenRouter)
                </Label>
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href="https://platform.openai.com/api-keys"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    OpenAI
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    Google Gemini
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div className="flex gap-2">
                <Input
                  id="ai-api-key-input"
                  type={showApiKey ? 'text' : 'password'}
                  placeholder={
                    settings?.hasOpenAIKey
                      ? `Guardada: ${settings.openAIKeyPreview} (pega otra para cambiar)`
                      : 'sk-proj-... | AIza... | AQ.... | gsk_...'
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="flex-1 font-mono text-xs"
                />
                <Button
                  isIconOnly
                  variant="secondary"
                  aria-label="Ver API Key"
                  onPress={() => setShowApiKey((v) => !v)}
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                {settings?.hasOpenAIKey && (
                  <Button
                    isIconOnly
                    variant="danger-soft"
                    aria-label="Eliminar API Key"
                    onPress={() => void handleClearAIKey()}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>

              {liveDetected && (
                <div className="flex items-center gap-2">
                  <Chip
                    size="sm"
                    variant="soft"
                    color={liveDetected.startsWith('Formato') ? 'warning' : 'success'}
                  >
                    <Chip.Label>Detectado: {liveDetected}</Chip.Label>
                  </Chip>
                </div>
              )}

              <p className="text-xs text-muted">
                Si la API externa alcanza límite de cuota o falla, el bot responde automáticamente
                con el motor local + Base Vectorial LanceDB + MySQL sin mostrar errores.
              </p>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomEndpoint((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${showCustomEndpoint ? 'rotate-180' : ''}`}
                  />
                  Otra API compatible con OpenAI (URL Base / Modelo opcional)
                </button>

                {showCustomEndpoint && (
                  <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-secondary p-3 sm:grid-cols-2">
                    <TextField value={aiBaseUrl} onChange={setAiBaseUrl}>
                      <Label>URL Base (opcional)</Label>
                      <Input
                        placeholder="https://api.deepseek.com/v1"
                        className="font-mono text-xs"
                      />
                    </TextField>
                    <TextField value={aiChatModel} onChange={setAiChatModel}>
                      <Label>Modelo (opcional)</Label>
                      <Input placeholder="gemini-2.5-flash / gpt-4o-mini" className="font-mono text-xs" />
                    </TextField>
                  </div>
                )}
              </div>
            </Card.Content>

            <Card.Footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-4">
              <Button
                variant="secondary"
                isDisabled={testingAI}
                onPress={() => void handleTestAI()}
              >
                <PlugZap className="h-4 w-4" />
                {testingAI ? 'Probando...' : 'Probar'}
              </Button>
              <Button
                variant="primary"
                isDisabled={savingAI}
                onPress={() => void handleSaveAI()}
              >
                <Save className="h-4 w-4" />
                {savingAI ? 'Guardando...' : 'Guardar'}
              </Button>
            </Card.Footer>
          </Card>
        </Tabs.Panel>

        {/* TAB 2: Meta Messenger — Directo con enlace visible a Meta Developers */}
        <Tabs.Panel id="meta" className="pt-4">
          <Card className="border border-border">
            <Card.Header className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent" />
                <Card.Title className="text-sm font-semibold">Meta Messenger</Card.Title>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="https://developers.facebook.com/apps/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-accent/12 px-3 py-1 text-xs font-medium text-accent hover:bg-accent/20"
                >
                  Abrir Meta Developers
                  <ExternalLink className="h-3 w-3" />
                </a>
                <Button size="sm" variant="secondary" onPress={() => setGuideModalOpen(true)}>
                  <BookOpen className="h-3.5 w-3.5" />
                  Guía
                </Button>
              </div>
            </Card.Header>

            <Card.Content className="space-y-4 p-4">
              {/* Interruptor principal que habilita / deshabilita el Webhook de Meta */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary px-4 py-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold">
                      Habilitar Webhook de Meta Messenger
                    </span>
                    <Chip size="sm" variant="soft" color={metaWebhookEnabled ? 'success' : 'default'}>
                      <Chip.Label>{metaWebhookEnabled ? 'Activo' : 'Inactivo'}</Chip.Label>
                    </Chip>
                  </div>
                  <span className="block text-[11px] text-muted">
                    {metaWebhookEnabled
                      ? 'URL dinámica activa y lista para recibir eventos de Meta Messenger.'
                      : 'Activa este interruptor para generar tu URL dinámica de webhook.'}
                  </span>
                </div>
                <Switch
                  aria-label="Habilitar Webhook de Meta Messenger"
                  isDisabled={togglingWebhook}
                  isSelected={metaWebhookEnabled}
                  onChange={(checked) => void handleToggleWebhook(checked)}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>

              {metaWebhookEnabled && settings?.webhookUrl ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Webhook Callback URL (dinámica activa)</Label>
                    <a
                      href="https://developers.facebook.com/docs/messenger-platform/webhooks"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      Docs Webhooks Meta
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-border bg-surface-secondary px-3 py-2 font-mono text-xs">
                      {settings.webhookUrl}
                    </code>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => void copyToClipboard(settings.webhookUrl, 'Webhook URL')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copiar
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={togglingWebhook}
                      onPress={() => void handleRegenerateWebhookUrl()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Nueva URL
                    </Button>
                  </div>
                  {/(localhost|127\.0\.0\.1|:\d+\/)/.test(settings.webhookUrl) && (
                    <p className="text-[11px] text-muted">
                      Nota: Meta valida webhooks únicamente en dominio público HTTPS puerto estándar 443 (por ejemplo dominio HTTPS o túnel <code className="font-mono">ngrok http 1003</code>).
                    </p>
                  )}
                </div>
              ) : (
                <Alert status="default">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title className="text-xs font-semibold">Webhook inactivo</Alert.Title>
                    <Alert.Description className="text-xs">
                      Activa el interruptor superior para generar dinámicamente tu URL de webhook de Meta Messenger.
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="meta-verify-token">Verify Token</Label>
                  <div className="flex gap-1.5">
                    <Input
                      id="meta-verify-token"
                      type={showVerifyToken ? 'text' : 'password'}
                      placeholder={
                        settings?.hasMetaVerifyToken
                          ? `Guardado: ${settings.metaVerifyTokenPreview || '••••••••'}`
                          : 'Define un token seguro'
                      }
                      value={metaVerifyToken}
                      onChange={(e) => setMetaVerifyToken(e.target.value)}
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      aria-label="Ver Verify Token"
                      onPress={() => setShowVerifyToken((v) => !v)}
                    >
                      {showVerifyToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                    <Button size="sm" variant="secondary" onPress={generateVerifyToken}>
                      Nuevo
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="meta-app-secret">App Secret</Label>
                  <div className="flex gap-1.5">
                    <Input
                      id="meta-app-secret"
                      type={showMetaSecret ? 'text' : 'password'}
                      placeholder={
                        settings?.hasMetaAppSecret
                          ? `Guardado: ${settings.metaAppSecretPreview}`
                          : 'Clave secreta de la app'
                      }
                      value={metaAppSecret}
                      onChange={(e) => setMetaAppSecret(e.target.value)}
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      aria-label="Ver App Secret"
                      onPress={() => setShowMetaSecret((v) => !v)}
                    >
                      {showMetaSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="meta-page-token">Page Access Token</Label>
                  <div className="flex gap-1.5">
                    <Input
                      id="meta-page-token"
                      type={showPageToken ? 'text' : 'password'}
                      placeholder={
                        settings?.hasMetaPageAccessToken
                          ? `Guardado: ${settings.metaPageAccessTokenPreview}`
                          : 'EAAG...'
                      }
                      value={metaPageToken}
                      onChange={(e) => setMetaPageToken(e.target.value)}
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      aria-label="Ver Page Access Token"
                      onPress={() => setShowPageToken((v) => !v)}
                    >
                      {showPageToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>
              </div>

              {handshakeResult && (
                <Alert status={handshakeResult.status === 200 ? 'success' : 'danger'}>
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>GET /webhook/messenger → HTTP {handshakeResult.status}</Alert.Title>
                    <Alert.Description className="font-mono text-xs">
                      {handshakeResult.body}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}
            </Card.Content>

            <Card.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={!metaWebhookEnabled}
                  onPress={() => void handleTestHandshake()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Probar GET
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={!metaWebhookEnabled}
                  onPress={() => setSimModalOpen(true)}
                >
                  <Send className="h-4 w-4" />
                  Simular POST
                </Button>
              </div>
              <Button
                variant="primary"
                isDisabled={savingMeta}
                onPress={() => void handleSaveMeta()}
              >
                <Save className="h-4 w-4" />
                {savingMeta ? 'Guardando...' : 'Guardar'}
              </Button>
            </Card.Footer>
          </Card>
        </Tabs.Panel>

        {/* TAB 3: Estado del Sistema */}
        <Tabs.Panel id="system" className="pt-4">
          <Card className="border border-border">
            <Card.Header className="flex-row items-center justify-between border-b border-border p-4">
              <Card.Title className="text-sm font-semibold">Estado en vivo</Card.Title>
              <Button size="sm" variant="secondary" onPress={() => void onConfigUpdated()}>
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </Button>
            </Card.Header>
            <Card.Content className="p-0">
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label="Estado de servicios del sistema">
                    <Table.Header>
                      <Table.Column isRowHeader>Componente</Table.Column>
                      <Table.Column>Detalle</Table.Column>
                      <Table.Column>Estado</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      <Table.Row id="mysql">
                        <Table.Cell className="font-medium">MySQL</Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">
                          {health?.mysql.database ?? 'Base relacional configurada'}
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={health?.mysql.connected ? 'success' : 'danger'}
                          >
                            <Chip.Label>{health?.mysql.connected ? 'Conectado' : 'Error'}</Chip.Label>
                          </Chip>
                        </Table.Cell>
                      </Table.Row>
                      <Table.Row id="vector">
                        <Table.Cell className="font-medium">Base Vectorial</Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">
                          {health?.vectorDatabase.driver} · {health?.vectorDatabase.documentCount} FAQs ·{' '}
                          {health?.vectorDatabase.dimensions}d
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={health?.vectorDatabase.ready ? 'success' : 'danger'}
                          >
                            <Chip.Label>{health?.vectorDatabase.ready ? 'Listo' : 'Pendiente'}</Chip.Label>
                          </Chip>
                        </Table.Cell>
                      </Table.Row>
                      <Table.Row id="llm">
                        <Table.Cell className="font-medium">Motor IA</Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">
                          {health?.ai?.llmProvider ?? 'N/D'} · {health?.ai?.llmModel ?? 'N/D'}
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={health?.ai?.usingLiveOpenAI ? 'success' : 'accent'}
                          >
                            <Chip.Label>
                              {health?.ai?.usingLiveOpenAI ? 'API Externa + Respaldo' : 'Local Fallback'}
                            </Chip.Label>
                          </Chip>
                        </Table.Cell>
                      </Table.Row>
                      <Table.Row id="meta">
                        <Table.Cell className="font-medium">Meta Messenger</Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">
                          Graph {health?.metaMessenger?.graphApiVersion ?? 'v22.0'} ·{' '}
                          {health?.metaMessenger?.webhookPath ?? '/webhook/messenger'}
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={
                              health?.metaMessenger?.appSecretConfigured &&
                              health?.metaMessenger?.pageAccessTokenConfigured
                                ? 'success'
                                : 'warning'
                            }
                          >
                            <Chip.Label>
                              {health?.metaMessenger?.appSecretConfigured &&
                              health?.metaMessenger?.pageAccessTokenConfigured
                                ? 'Listo'
                                : 'Faltan tokens'}
                            </Chip.Label>
                          </Chip>
                        </Table.Cell>
                      </Table.Row>
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </Card.Content>
          </Card>
        </Tabs.Panel>
      </Tabs>

      {/* Modal: Guía paso a paso Meta Messenger */}
      <Modal.Backdrop isOpen={guideModalOpen} onOpenChange={setGuideModalOpen} variant="blur">
        <Modal.Container size="lg" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Conectar con Meta Messenger (5 pasos)</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2 text-sm">
              <ol className="list-decimal space-y-2 pl-5">
                <li>
                  Abre <strong>Meta for Developers</strong>, pulsa <strong>Crear app</strong> →
                  Caso de uso <strong>Otros</strong> (o <em>Interactuar en Messenger</em>) → Tipo{' '}
                  <strong>Empresa (Business)</strong>.
                </li>
                <li>
                  Agrega el producto <strong>Messenger</strong> y en{' '}
                  <strong>Configuración de la app → Básica</strong> copia la{' '}
                  <strong>Clave secreta (App Secret)</strong> y pégala aquí.
                </li>
                <li>
                  En <strong>Messenger → Configuración de la API → Tokens de acceso</strong>{' '}
                  vincula tu Página de Facebook y pega el <strong>Page Access Token</strong>.
                </li>
                <li>
                  En <strong>Messenger → Webhooks</strong> pega tu URL HTTPS{' '}
                  <code>https://TU-DOMINIO/webhook/messenger</code> y tu{' '}
                  <strong>Verify Token</strong>.
                </li>
                <li>
                  Pulsa <strong>Verificar y guardar</strong> y suscribe la Página a{' '}
                  <code>messages</code> y <code>messaging_postbacks</code>.
                </li>
              </ol>

              <div className="space-y-2 rounded-xl border border-border bg-surface-secondary p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Enlaces oficiales
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {META_LINKS.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>{link.label}</span>
                    </a>
                  ))}
                </div>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="primary" onPress={() => setGuideModalOpen(false)}>
                Listo
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Modal: Simulador POST HMAC-SHA256 */}
      <Modal.Backdrop isOpen={simModalOpen} onOpenChange={setSimModalOpen} variant="blur">
        <Modal.Container size="lg" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Simulador Webhook POST (HMAC-SHA256)</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextField value={simPsid} onChange={setSimPsid}>
                  <Label>Sender PSID</Label>
                  <Input className="font-mono text-xs" />
                </TextField>
                <TextField value={simText} onChange={setSimText}>
                  <Label>Mensaje entrante</Label>
                  <Input />
                </TextField>
              </div>

              {simResult && (
                <div className="space-y-2 rounded-xl border border-border bg-surface-secondary p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Chip
                      size="sm"
                      variant="soft"
                      color={simResult.signatureVerified ? 'success' : 'danger'}
                    >
                      <Chip.Label>
                        HMAC-SHA256: {simResult.signatureVerified ? 'Válida' : 'Inválida'}
                      </Chip.Label>
                    </Chip>
                    <span className="font-mono text-[11px] text-muted">
                      {simResult.outcomes[0]?.messageId}
                    </span>
                  </div>
                  <p className="text-sm font-medium">
                    {simResult.outcomes[0]?.reply || '(Mensaje duplicado omitido)'}
                  </p>
                </div>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setSimModalOpen(false)}>
                Cerrar
              </Button>
              <Button
                variant="primary"
                isDisabled={simRunning}
                onPress={() => void handleSimulatePost()}
              >
                <Send className="h-4 w-4" />
                {simRunning ? 'Enviando...' : 'Enviar evento firmado'}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
