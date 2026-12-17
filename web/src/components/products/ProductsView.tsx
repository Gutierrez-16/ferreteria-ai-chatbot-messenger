import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Modal,
  Select,
  Table,
  TextField,
  toast,
} from '@heroui/react';
import { Eye, Pencil, RotateCcw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiClient } from '@/services/api.client';
import type { ProductItem } from '@/types/api';

interface ProductsViewProps {
  products: ProductItem[];
  onRefresh: () => Promise<void>;
}

export function ProductsView({ products, onRefresh }: ProductsViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [detailProduct, setDetailProduct] = useState<ProductItem | null>(null);
  const [editProduct, setEditProduct] = useState<ProductItem | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category)));
    return ['all', ...unique];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = category === 'all' || p.category === category;
      const textOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return catOk && textOk;
    });
  }, [products, search, category]);

  const openEditModal = (product: ProductItem) => {
    setEditProduct(product);
    setEditPrice(String(product.price));
    setEditStock(String(product.stock));
  };

  const handleSaveEdit = async () => {
    if (!editProduct) return;
    setSaving(true);
    try {
      await apiClient.updateProduct(editProduct.id, {
        price: Number(editPrice),
        stock: Number(editStock),
      });
      await onRefresh();
      setEditProduct(null);
      toast.success('Producto actualizado en MySQL');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'Error actualizando producto');
    } finally {
      setSaving(false);
    }
  };

  const handleResetStock = async () => {
    setResetting(true);
    try {
      await apiClient.resetDemoStock();
      await onRefresh();
      toast.success('Stock inicial del documento restaurado');
    } catch (err) {
      toast.danger(err instanceof Error ? err.message : 'No se pudo restaurar el stock');
    } finally {
      setResetting(false);
    }
  };

  const stockColor = (stock: number): 'success' | 'warning' | 'danger' => {
    if (stock <= 0) return 'danger';
    if (stock <= 2) return 'warning';
    return 'success';
  };

  return (
    <div className="space-y-4">
      <Card className="border border-border">
        <Card.Header className="flex-row flex-wrap items-end justify-between gap-3 border-b border-border p-4">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input
                aria-label="Buscar producto"
                placeholder="Buscar por nombre o SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9"
              />
            </div>

            <div className="w-full sm:w-56">
              <Select
                aria-label="Filtrar por categoría"
                selectedKey={category}
                onSelectionChange={(k) => k && setCategory(String(k))}
                fullWidth
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {categories.map((cat) => (
                      <ListBox.Item
                        key={cat}
                        id={cat}
                        textValue={cat === 'all' ? 'Todas las categorías' : cat}
                      >
                        {cat === 'all' ? 'Todas las categorías' : cat}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
          </div>

          <Button
            size="sm"
            variant="secondary"
            isDisabled={resetting}
            onPress={() => void handleResetStock()}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar stock
          </Button>
        </Card.Header>

        <Card.Content className="p-0">
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Catálogo oficial de productos en MySQL">
                <Table.Header>
                  <Table.Column isRowHeader>Producto</Table.Column>
                  <Table.Column>Categoría</Table.Column>
                  <Table.Column>Precio</Table.Column>
                  <Table.Column>Stock</Table.Column>
                  <Table.Column className="text-right">Acciones</Table.Column>
                </Table.Header>
                <Table.Body>
                  {filtered.map((item) => (
                    <Table.Row key={item.id} id={String(item.id)}>
                      <Table.Cell>
                        <div className="min-w-[200px]">
                          <p className="font-medium text-foreground">{item.name}</p>
                          <p className="font-mono text-xs text-muted">{item.sku}</p>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <Chip size="sm" variant="soft" color="default">
                          <Chip.Label>{item.category}</Chip.Label>
                        </Chip>
                      </Table.Cell>
                      <Table.Cell className="font-semibold whitespace-nowrap">
                        {item.formattedPrice}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap">
                        <Chip size="sm" variant="soft" color={stockColor(item.stock)}>
                          <Chip.Label>
                            {item.stock} {item.unit}
                          </Chip.Label>
                        </Chip>
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex justify-end gap-1">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label={`Ver ${item.name}`}
                            onPress={() => setDetailProduct(item)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label={`Editar ${item.name}`}
                            onPress={() => openEditModal(item)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </Card.Content>
      </Card>

      {/* Modal: Detalle de producto */}
      <Modal.Backdrop
        isOpen={Boolean(detailProduct)}
        onOpenChange={(open) => !open && setDetailProduct(null)}
        variant="blur"
      >
        <Modal.Container size="sm" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{detailProduct?.name}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-3 py-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <Chip size="sm" variant="soft" color="default">
                  <Chip.Label className="font-mono">{detailProduct?.sku}</Chip.Label>
                </Chip>
                <Chip size="sm" variant="soft" color="accent">
                  <Chip.Label>{detailProduct?.category}</Chip.Label>
                </Chip>
              </div>
              <p className="text-muted">{detailProduct?.description}</p>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-secondary p-3">
                <div>
                  <p className="text-xs text-muted">Precio unitario</p>
                  <p className="text-base font-semibold">{detailProduct?.formattedPrice}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Stock disponible</p>
                  <p className="text-base font-semibold">
                    {detailProduct?.stock} {detailProduct?.unit}
                  </p>
                </div>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setDetailProduct(null)}>
                Cerrar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Modal: Editar stock y precio */}
      <Modal.Backdrop
        isOpen={Boolean(editProduct)}
        onOpenChange={(open) => !open && setEditProduct(null)}
        variant="blur"
      >
        <Modal.Container size="sm" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Editar producto</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 py-2">
              <p className="text-sm font-medium">{editProduct?.name}</p>
              <TextField value={editPrice} onChange={setEditPrice}>
                <Label>Precio (S/)</Label>
                <Input type="number" step="0.10" min="0" />
              </TextField>
              <TextField value={editStock} onChange={setEditStock}>
                <Label>Stock disponible ({editProduct?.unit})</Label>
                <Input type="number" step="1" min="0" />
              </TextField>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setEditProduct(null)}>
                Cancelar
              </Button>
              <Button variant="primary" isDisabled={saving} onPress={() => void handleSaveEdit()}>
                {saving ? 'Guardando...' : 'Guardar'}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
