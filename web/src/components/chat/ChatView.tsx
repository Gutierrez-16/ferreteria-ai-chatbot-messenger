import {
  Alert,
  Button,
  Card,
  Chip,
  EmptyState,
  Modal,
  Spinner,
  TextArea,
  toast,
} from '@heroui/react';
import {
  Bot,
  Cpu,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  User,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FormattedText } from '@/components/common/FormattedText';
import { ApiClientError, apiClient } from '@/services/api.client';
import type { ConversationSummary, HealthData, ToolTrace } from '@/types/api';

interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTraces?: ToolTrace[];
  latencyMs?: number;
  createdAt?: string;
}

interface ChatViewProps {
  health: HealthData | null;
  adminUnlocked: boolean;
  onDataChanged: () => Promise<void>;
  onOpenSettings: () => void;
}

const QUICK_SCENARIOS: ReadonlyArray<{ label: string; prompt: string; tag: string }> = [
  { label: 'Saludo inicial', prompt: 'Hola', tag: 'Saludo' },
  {
    label: 'Horarios y métodos de pago',
    prompt: '¿Cuál es el horario de atención y qué métodos de pago aceptan?',
    tag: 'RAG Vector',
  },
  {
    label: 'Consulta técnica FAQ',
    prompt: '¿Qué es el fierro corrugado y qué ventajas tiene la pintura látex?',
    tag: 'RAG Vector',
  },
  {
    label: 'Pedido multi-producto',
    prompt: 'Quiero pedir 2 bolsas de cemento y 1 brocha',
    tag: 'Stock MySQL',
  },
  {
    label: 'Confirmar datos del pedido',
    prompt:
      'Mi nombre es Carlos Mendoza, celular 987654321, dirección Av. Arequipa 1250, Lima. Confirmo el pedido.',
    tag: 'Orden ACID',
  },
  {
    label: 'Producto sin stock',
    prompt: '¿Tienen martillos disponibles?',
    tag: 'Sin stock',
  },
  {
    label: 'Consulta fuera de alcance',
    prompt: '¿Ofrecen crédito hipotecario a 15 años?',
    tag: 'Fallback',
  },
];

function createSessionUserId(): string {
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `web-${hex}`;
}

export function ChatView({ health, adminUnlocked, onDataChanged, onOpenSettings }: ChatViewProps) {
  const [userId, setUserId] = useState<string>(() => {
    const saved = window.localStorage.getItem('ferreteria_chat_uid');
    if (saved) return saved;
    const fresh = createSessionUserId();
    window.localStorage.setItem('ferreteria_chat_uid', fresh);
    return fresh;
  });

  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [activeTraces, setActiveTraces] = useState<ToolTrace[] | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const loadConversationHistory = useCallback(async (conversationId: number) => {
    const detail = await apiClient.getConversationMessages(conversationId);
    setActiveConversationId(conversationId);
    setMessages(
      detail.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          id: String(m.id),
          role: m.role as 'user' | 'assistant',
          content: m.content,
          toolTraces: m.toolPayload?.toolTraces ?? [],
          latencyMs: m.latencyMs,
          createdAt: m.createdAt,
        }))
    );
  }, []);

  const loadConversations = useCallback(async () => {
    if (!adminUnlocked) {
      setConversations([]);
      return [];
    }
    try {
      const list = await apiClient.listConversations(25);
      setConversations(list);
      return list;
    } catch {
      return [];
    }
  }, [adminUnlocked]);

  useEffect(() => {
    let active = true;
    void loadConversations().then((list) => {
      if (!active) return;
      const match = list.find(
        (c) => c.userExternalId === userId && c.conversation.status === 'active'
      );
      if (match) {
        void loadConversationHistory(match.conversation.id).catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, [loadConversations, loadConversationHistory, userId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const handleSelectConversation = async (item: ConversationSummary) => {
    try {
      setUserId(item.userExternalId);
      window.localStorage.setItem('ferreteria_chat_uid', item.userExternalId);
      await loadConversationHistory(item.conversation.id);
      setChatError(null);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo cargar la conversación');
    }
  };

  const handleNewSession = () => {
    const fresh = createSessionUserId();
    setUserId(fresh);
    setActiveConversationId(null);
    window.localStorage.setItem('ferreteria_chat_uid', fresh);
    setMessages([]);
    setChatError(null);
    toast.info(`Nueva sesión (${fresh})`);
  };

  const handleResetSession = async () => {
    try {
      const reset = await apiClient.resetConversation(userId);
      setActiveConversationId(reset.conversationId);
      setMessages([]);
      setChatError(null);
      await loadConversations();
      toast.success('Conversación reiniciada');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo reiniciar');
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isSending) return;

    setChatError(null);
    if (!overrideText) setInputText('');

    const optimisticUserMsg: UiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setIsSending(true);

    try {
      const res = await apiClient.sendMessage({ userId, message: text, channel: 'web' });
      setActiveConversationId(res.conversationId);
      const botMsg: UiChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        toolTraces: res.toolTraces,
        latencyMs: res.latencyMs,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);

      const orderCreated = res.toolTraces.some((t) => t.toolName === 'register_customer_order');
      if (orderCreated) {
        toast.success('Pedido registrado en MySQL y stock actualizado');
      }
      await Promise.all([loadConversations(), onDataChanged()]);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo obtener respuesta del servidor.';
      setChatError(msg);
      toast.danger(msg);
    } finally {
      setIsSending(false);
    }
  };

  const usingOpenAI = Boolean(health?.ai?.usingLiveOpenAI);

  return (
    <div className="grid h-full min-h-[540px] grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
      {/* Sesiones recientes */}
      <Card className="hidden flex-col overflow-hidden border border-border lg:flex">
        <Card.Header className="flex-row items-center justify-between gap-2 border-b border-border px-4 py-3">
          <Card.Title className="text-sm font-semibold">Sesiones</Card.Title>
          <Button size="sm" variant="primary" onPress={handleNewSession}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Nueva
          </Button>
        </Card.Header>
        <Card.Content className="chat-scroll flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {conversations.length === 0 ? (
            <EmptyState className="py-10 text-center">
              <p className="text-xs text-muted">Sin conversaciones aún</p>
            </EmptyState>
          ) : (
            conversations.map((item) => {
              const selected =
                item.conversation.id === activeConversationId || item.userExternalId === userId;
              const isMessenger = item.conversation.channel === 'messenger';
              return (
                <button
                  key={item.conversation.id}
                  type="button"
                  onClick={() => void handleSelectConversation(item)}
                  className={[
                    'w-full cursor-pointer rounded-xl border p-2.5 text-left transition-colors',
                    selected
                      ? 'border-accent bg-accent/10'
                      : 'border-transparent hover:bg-surface-secondary',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {item.userName || item.userExternalId}
                    </span>
                    <Chip size="sm" variant="soft" color={isMessenger ? 'accent' : 'default'}>
                      <Chip.Label className="text-[10px] uppercase">
                        {item.conversation.channel}
                      </Chip.Label>
                    </Chip>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted">
                    {item.lastMessagePreview || 'Sin mensajes'}
                  </p>
                </button>
              );
            })
          )}
        </Card.Content>
      </Card>

      {/* Panel principal de chat */}
      <Card className="flex min-h-0 flex-col overflow-hidden border border-border">
        <Card.Header className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Chip size="sm" variant="soft" color="default">
              <Chip.Label className="font-mono text-xs">{userId}</Chip.Label>
            </Chip>
            <Chip size="sm" variant="soft" color={usingOpenAI ? 'success' : 'accent'}>
              <Cpu className="h-3 w-3" />
              <Chip.Label>{usingOpenAI ? (health?.ai?.llmModel ?? 'IA Activa') : 'Local NLU'}</Chip.Label>
            </Chip>
          </div>

          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" onPress={() => setQuickModalOpen(true)}>
              <Sparkles className="h-3.5 w-3.5" />
              Pruebas
            </Button>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Nueva sesión"
              className="lg:hidden"
              onPress={handleNewSession}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Reiniciar conversación"
              onPress={() => void handleResetSession()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reiniciar</span>
            </Button>
          </div>
        </Card.Header>

        <Card.Content className="chat-scroll flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                <Bot className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">ChatBot Ferretero Inteligente</p>
                <p className="max-w-sm text-xs text-muted">
                  Escribe un saludo, consulta horarios o solicita un pedido multi-producto.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button size="sm" variant="secondary" onPress={() => void handleSend('Hola')}>
                  Hola
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    void handleSend('¿Cuál es el horario de atención y qué métodos de pago aceptan?')
                  }
                >
                  Horarios y pagos
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => void handleSend('Quiero pedir 2 bolsas de cemento y 1 brocha')}
                >
                  Pedido ejemplo
                </Button>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div className={`max-w-[85%] space-y-1.5 sm:max-w-[75%] ${isUser ? 'items-end' : ''}`}>
                    <div
                      className={[
                        'rounded-2xl px-4 py-2.5 shadow-xs',
                        isUser
                          ? 'rounded-br-sm bg-accent text-accent-foreground'
                          : 'rounded-bl-sm border border-border bg-surface-secondary text-foreground',
                      ].join(' ')}
                    >
                      <FormattedText text={msg.content} />
                    </div>

                    {!isUser && (
                      <div className="flex flex-wrap items-center gap-2 px-1">
                        {msg.toolTraces && msg.toolTraces.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTraces(msg.toolTraces ?? [])}
                            className="cursor-pointer"
                          >
                            <Chip size="sm" variant="soft" color="accent">
                              <Wrench className="h-3 w-3" />
                              <Chip.Label>
                                {msg.toolTraces.length}{' '}
                                {msg.toolTraces.length === 1 ? 'herramienta' : 'herramientas'}
                              </Chip.Label>
                            </Chip>
                          </button>
                        )}
                        {typeof msg.latencyMs === 'number' && msg.latencyMs > 0 && (
                          <span className="text-[11px] text-muted">{msg.latencyMs} ms</span>
                        )}
                      </div>
                    )}
                  </div>

                  {isUser && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-muted">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isSending && (
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent/15 text-accent">
                <Bot className="h-4 w-4" />
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface-secondary px-4 py-2.5 text-xs text-muted">
                <Spinner size="sm" />
                <span>Consultando herramientas...</span>
              </div>
            </div>
          )}

          {chatError && (
            <Alert status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Error al responder</Alert.Title>
                <Alert.Description className="flex flex-wrap items-center justify-between gap-2">
                  <span>{chatError}</span>
                  <Button size="sm" variant="secondary" onPress={onOpenSettings}>
                    <Settings className="h-3.5 w-3.5" />
                    Ir a Configuración
                  </Button>
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          <div ref={scrollEndRef} />
        </Card.Content>

        <Card.Footer className="border-t border-border p-3">
          <form
            className="flex w-full items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
          >
            <TextArea
              aria-label="Mensaje para el chatbot"
              placeholder="Escribe tu mensaje..."
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              className="max-h-28 min-h-[42px] flex-1 resize-none"
            />
            <Button
              type="submit"
              variant="primary"
              isDisabled={isSending || !inputText.trim()}
              aria-label="Enviar mensaje"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Enviar</span>
            </Button>
          </form>
        </Card.Footer>
      </Card>

      {/* Modal: Pruebas rápidas */}
      <Modal.Backdrop isOpen={quickModalOpen} onOpenChange={setQuickModalOpen} variant="blur">
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Pruebas rápidas del examen</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-2 py-2">
              {QUICK_SCENARIOS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setQuickModalOpen(false);
                    void handleSend(item.prompt);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3 text-left transition-colors hover:bg-surface-secondary"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="truncate text-xs text-muted">{item.prompt}</p>
                  </div>
                  <Chip size="sm" variant="soft" color="accent">
                    <Chip.Label>{item.tag}</Chip.Label>
                  </Chip>
                </button>
              ))}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setQuickModalOpen(false)}>
                Cerrar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Modal: Trazas de herramientas autónomas */}
      <Modal.Backdrop
        isOpen={Boolean(activeTraces)}
        onOpenChange={(open) => {
          if (!open) setActiveTraces(null);
        }}
        variant="blur"
      >
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Herramientas ejecutadas por la IA</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-3 py-2">
              {(activeTraces ?? []).map((trace, idx) => (
                <div
                  key={`${trace.toolName}-${idx}`}
                  className="space-y-2 rounded-xl border border-border bg-surface-secondary p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Chip size="sm" variant="soft" color="accent">
                      <Chip.Label className="font-mono">{trace.toolName}</Chip.Label>
                    </Chip>
                    <span className="text-xs text-muted">{trace.durationMs} ms</span>
                  </div>
                  <p className="text-xs text-foreground">{trace.resultSummary}</p>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-surface p-2 font-mono text-[11px] text-muted">
                    {JSON.stringify(trace.args, null, 2)}
                  </pre>
                </div>
              ))}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setActiveTraces(null)}>
                Cerrar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
