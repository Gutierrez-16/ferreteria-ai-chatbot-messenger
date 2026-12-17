import { Button, Card, Chip, EmptyState, Modal, Table } from '@heroui/react';
import { Eye, MessageSquare, RefreshCw, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import type { OrderRecord } from '@/types/api';

interface OrdersViewProps {
  orders: OrderRecord[];
  onRefresh: () => Promise<void>;
  onGoToChat: () => void;
}

const STATUS_LABELS: Record<OrderRecord['status'], { label: string; color: 'success' | 'warning' | 'accent' | 'danger' | 'default' }> = {
  confirmed: { label: 'Confirmado', color: 'success' },
  pending: { label: 'Pendiente', color: 'warning' },
  processing: { label: 'En proceso', color: 'accent' },
  delivered: { label: 'Entregado', color: 'success' },
  cancelled: { label: 'Cancelado', color: 'danger' },
};

function formatMoney(amount: number): string {
  return `S/ ${Number(amount).toFixed(2)}`;
}

export function OrdersView({ orders, onRefresh, onGoToChat }: OrdersViewProps) {
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border border-border">
        <Card.Header className="flex-row items-center justify-between gap-2 border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Card.Title className="text-sm font-semibold">Pedidos del ChatBot</Card.Title>
            <Chip size="sm" variant="soft" color="default">
              <Chip.Label>{orders.length}</Chip.Label>
            </Chip>
          </div>
          <Button
            size="sm"
            variant="secondary"
            isDisabled={refreshing}
            onPress={() => void handleRefresh()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </Button>
        </Card.Header>

        <Card.Content className="p-0">
          {orders.length === 0 ? (
            <EmptyState className="flex flex-col items-center gap-3 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-secondary text-muted">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">No hay pedidos registrados</p>
                <p className="max-w-md text-xs text-muted">
                  Los pedidos confirmados por clientes desde el Chat en Vivo o Meta Messenger se
                  guardan aquí automáticamente descontando stock en MySQL.
                </p>
              </div>
              <Button size="sm" variant="primary" onPress={onGoToChat}>
                <MessageSquare className="h-3.5 w-3.5" />
                Probar pedido en el Chat
              </Button>
            </EmptyState>
          ) : (
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label="Tabla de pedidos registrados en MySQL">
                  <Table.Header>
                    <Table.Column isRowHeader>Código</Table.Column>
                    <Table.Column>Cliente</Table.Column>
                    <Table.Column>Celular</Table.Column>
                    <Table.Column>Ítems</Table.Column>
                    <Table.Column>Total</Table.Column>
                    <Table.Column>Estado</Table.Column>
                    <Table.Column className="text-right">Detalle</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {orders.map((order) => {
                      const statusMeta = STATUS_LABELS[order.status] ?? {
                        label: order.status,
                        color: 'default' as const,
                      };
                      return (
                        <Table.Row key={order.id} id={String(order.id)}>
                          <Table.Cell className="font-mono text-xs font-semibold whitespace-nowrap">
                            {order.orderCode}
                          </Table.Cell>
                          <Table.Cell className="font-medium whitespace-nowrap">
                            {order.customerName}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-muted">
                            {order.customerPhone}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap">
                            {order.items.length}{' '}
                            {order.items.length === 1 ? 'producto' : 'productos'}
                          </Table.Cell>
                          <Table.Cell className="font-semibold whitespace-nowrap">
                            {formatMoney(order.totalAmount)}
                          </Table.Cell>
                          <Table.Cell>
                            <Chip size="sm" variant="soft" color={statusMeta.color}>
                              <Chip.Label>{statusMeta.label}</Chip.Label>
                            </Chip>
                          </Table.Cell>
                          <Table.Cell className="text-right">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              aria-label={`Ver pedido ${order.orderCode}`}
                              onPress={() => setSelectedOrder(order)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          )}
        </Card.Content>
      </Card>

      {/* Modal: Detalle completo del pedido */}
      <Modal.Backdrop
        isOpen={Boolean(selectedOrder)}
        onOpenChange={(open) => !open && setSelectedOrder(null)}
        variant="blur"
      >
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Pedido {selectedOrder?.orderCode}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2 text-sm">
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-secondary p-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted">Cliente</p>
                  <p className="font-medium">{selectedOrder?.customerName}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Celular</p>
                  <p className="font-medium">{selectedOrder?.customerPhone}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted">Dirección de entrega</p>
                  <p className="font-medium">{selectedOrder?.customerAddress}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Productos solicitados
                </p>
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(selectedOrder?.items ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{item.productName}</p>
                        <p className="text-xs text-muted">
                          {item.quantity} {item.unit} × {formatMoney(item.unitPrice)}
                        </p>
                      </div>
                      <span className="font-semibold whitespace-nowrap">
                        {formatMoney(item.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-sm font-semibold">Total</span>
                <span className="text-base font-bold text-accent">
                  {selectedOrder ? formatMoney(selectedOrder.totalAmount) : ''}
                </span>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setSelectedOrder(null)}>
                Cerrar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
