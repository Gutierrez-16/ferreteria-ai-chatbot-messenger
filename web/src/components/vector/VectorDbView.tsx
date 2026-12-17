import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Modal,
  ProgressBar,
  Select,
  Spinner,
  Table,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import { Database, Plus, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { FaqItem, SemanticSearchResponse, VectorStats } from '@/types/api';

interface VectorDbViewProps {
  faqs: FaqItem[];
  stats: VectorStats | null;
  onRefresh: () => Promise<void>;
}

const CATEGORY_COLOR: Record<FaqItem['category'], 'accent' | 'success' | 'warning'> = {
  productos: 'accent',
  servicios: 'success',
  horarios: 'warning',
};

const CORE_FAQ_CODES = new Set([
  'FAQ-01',
  'FAQ-02',
  'FAQ-03',
  'FAQ-04',
  'FAQ-05',
  'FAQ-06',
  'FAQ-07',
  'FAQ-08',
  'FAQ-09',
  'FAQ-10',
  'FAQ-11',
]);

export function VectorDbView({ faqs, stats, onRefresh }: VectorDbViewProps) {
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [query, setQuery] = useState('¿Hacen entrega a domicilio?');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SemanticSearchResponse | null>(null);
  const [reindexing, setReindexing] = useState(false);

  // Modal: Agregar nuevo conocimiento al RAG
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newCategory, setNewCategory] = useState<'productos' | 'servicios' | 'horarios'>('servicios');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [creating, setCreating] = useState(false);

  const handleReindex = async () => {
    setReindexing(true);
    try {
      const res = await apiClient.reindexFaqs();
      await onRefresh();
      toast.success(`Vector DB reindexada (${res.indexedCount} FAQs · ${res.dimensions}d)`);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error reindexando base vectorial');
    } finally {
      setReindexing(false);
    }
  };

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const res = await apiClient.searchFaqs(q, 4);
      setSearchResult(res);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error ejecutando búsqueda semántica');
    } finally {
      setSearching(false);
    }
  };

  const handleCreateFaq = async () => {
    if (newQuestion.trim().length < 5 || newAnswer.trim().length < 2) {
      toast.warning('Completa la pregunta y la respuesta');
      return;
    }
    setCreating(true);
    try {
      const res = await apiClient.createFaq({
        category: newCategory,
        question: newQuestion.trim(),
        answer: newAnswer.trim(),
      });
      await onRefresh();
      setAddModalOpen(false);
      setNewQuestion('');
      setNewAnswer('');
      toast.success(`Conocimiento agregado e indexado (${res.vectorIndex.indexedCount} docs en RAG)`);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error guardando nuevo conocimiento');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteFaq = async (faq: FaqItem) => {
    try {
      await apiClient.deleteFaq(faq.id);
      await onRefresh();
      toast.info(`${faq.faqCode} eliminado y reindexado`);
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo eliminar el documento');
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border border-border p-4">
          <p className="text-xs text-muted">Motor Vectorial</p>
          <p className="mt-1 text-lg font-bold uppercase">{stats?.driver ?? 'LanceDB'}</p>
        </Card>
        <Card className="border border-border p-4">
          <p className="text-xs text-muted">FAQs Indexadas</p>
          <p className="mt-1 text-lg font-bold">{stats?.documentCount ?? faqs.length}</p>
        </Card>
        <Card className="border border-border p-4">
          <p className="text-xs text-muted">Dimensiones</p>
          <p className="mt-1 text-lg font-bold">{stats?.dimensions ? `${stats.dimensions}d` : '—'}</p>
        </Card>
        <Card className="border border-border p-4">
          <p className="text-xs text-muted">Embeddings</p>
          <p className="mt-1 truncate font-mono text-xs font-semibold">
            {stats?.embeddingModel ?? '—'}
          </p>
        </Card>
      </div>

      <Card className="border border-border">
        <Card.Header className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            <Card.Title className="text-sm font-semibold">Base de Conocimiento (RAG)</Card.Title>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onPress={() => setAddModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Agregar conocimiento
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setSearchModalOpen(true);
                void handleSearch();
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Probar RAG
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={reindexing}
              onPress={() => void handleReindex()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reindexing ? 'animate-spin' : ''}`} />
              {reindexing ? 'Reindexando...' : 'Reindexar'}
            </Button>
          </div>
        </Card.Header>

        <Card.Content className="p-0">
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Base de conocimiento vectorial de preguntas frecuentes">
                <Table.Header>
                  <Table.Column isRowHeader>Código</Table.Column>
                  <Table.Column>Categoría</Table.Column>
                  <Table.Column>Pregunta</Table.Column>
                  <Table.Column>Respuesta oficial</Table.Column>
                  <Table.Column className="text-right">Acción</Table.Column>
                </Table.Header>
                <Table.Body>
                  {faqs.map((faq) => {
                    const isCore = CORE_FAQ_CODES.has(faq.faqCode);
                    return (
                      <Table.Row key={faq.id} id={faq.faqCode}>
                        <Table.Cell className="font-mono text-xs font-semibold whitespace-nowrap">
                          {faq.faqCode}
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <Chip size="sm" variant="soft" color={CATEGORY_COLOR[faq.category]}>
                            <Chip.Label className="capitalize">{faq.category}</Chip.Label>
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="min-w-[220px] font-medium">{faq.question}</Table.Cell>
                        <Table.Cell className="min-w-[260px] text-sm text-muted">
                          {faq.answer}
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          {isCore ? (
                            <span className="text-xs text-muted">Base</span>
                          ) : (
                            <Button
                              isIconOnly
                              size="sm"
                              variant="danger-soft"
                              aria-label={`Eliminar ${faq.faqCode}`}
                              onPress={() => void handleDeleteFaq(faq)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </Card.Content>
      </Card>

      {/* Modal: Agregar nuevo conocimiento al RAG */}
      <Modal.Backdrop isOpen={addModalOpen} onOpenChange={setAddModalOpen} variant="blur">
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Agregar conocimiento a la Base Vectorial</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2">
              <Select
                selectedKey={newCategory}
                onSelectionChange={(k) =>
                  k && setNewCategory(String(k) as 'productos' | 'servicios' | 'horarios')
                }
                fullWidth
              >
                <Label>Categoría</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="productos" textValue="Productos">
                      Productos
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    <ListBox.Item id="servicios" textValue="Servicios">
                      Servicios
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    <ListBox.Item id="horarios" textValue="Horarios">
                      Horarios
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>

              <TextField value={newQuestion} onChange={setNewQuestion}>
                <Label>Pregunta frecuente / tema</Label>
                <Input placeholder="Ej. ¿Emiten boleta o factura electrónica?" />
              </TextField>

              <div className="space-y-1.5">
                <Label htmlFor="new-faq-answer">Respuesta oficial</Label>
                <TextArea
                  id="new-faq-answer"
                  rows={3}
                  placeholder="Escribe la información exacta que el chatbot debe responder..."
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  className="w-full"
                />
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setAddModalOpen(false)}>
                Cancelar
              </Button>
              <Button variant="primary" isDisabled={creating} onPress={() => void handleCreateFaq()}>
                <Plus className="h-4 w-4" />
                {creating ? 'Indexando...' : 'Guardar e indexar'}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Modal: Prueba interactiva de búsqueda semántica vectorial */}
      <Modal.Backdrop isOpen={searchModalOpen} onOpenChange={setSearchModalOpen} variant="blur">
        <Modal.Container size="lg" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Búsqueda semántica vectorial (Coseno)</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSearch();
                }}
              >
                <Input
                  aria-label="Consulta semántica"
                  placeholder="Ej. ¿Atienden feriados? o ¿Aceptan Yape?"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="flex-1"
                />
                <Button type="submit" variant="primary" isDisabled={searching}>
                  <Search className="h-4 w-4" />
                  Buscar
                </Button>
              </form>

              {searching ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted">
                  <Spinner size="sm" />
                  <span>Calculando similitud vectorial...</span>
                </div>
              ) : searchResult ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>
                      Motor: <strong className="uppercase">{searchResult.vectorDriver}</strong> ·{' '}
                      <code>{searchResult.embeddingProvider}</code>
                    </span>
                    <span>{searchResult.matches.length} resultados</span>
                  </div>

                  {searchResult.matches.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted">
                      Sin coincidencias sobre el umbral mínimo.
                    </p>
                  ) : (
                    searchResult.matches.map((m) => {
                      const scoreVal = Number.isFinite(Number(m.score)) ? Number(m.score) : 0;
                      const pct = Math.max(0, Math.min(100, Math.round(scoreVal * 100)));
                      return (
                        <div
                          key={m.faqCode}
                          className="space-y-2 rounded-xl border border-border bg-surface-secondary p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Chip size="sm" variant="soft" color="accent">
                                <Chip.Label className="font-mono">{m.faqCode}</Chip.Label>
                              </Chip>
                              <span className="text-xs capitalize text-muted">{m.category}</span>
                            </div>
                            <span className="font-mono text-xs font-semibold">
                              {scoreVal.toFixed(3)} ({pct}%)
                            </span>
                          </div>
                          <ProgressBar
                            aria-label={`Similitud ${m.faqCode}`}
                            value={pct}
                            color="accent"
                            size="sm"
                          >
                            <ProgressBar.Track>
                              <ProgressBar.Fill />
                            </ProgressBar.Track>
                          </ProgressBar>
                          <p className="text-sm font-medium">{m.question}</p>
                          <p className="text-xs text-muted">{m.answer}</p>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setSearchModalOpen(false)}>
                Cerrar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
