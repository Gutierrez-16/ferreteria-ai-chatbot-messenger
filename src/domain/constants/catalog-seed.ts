export interface ProductSeedItem {
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly price: number;
  readonly stock: number;
  readonly category: string;
}

export const CATALOG_SEED: readonly ProductSeedItem[] = [
  {
    sku: 'FER-CEM-001',
    name: 'Cemento Portland Tipo I (Bolsa 42.5 kg)',
    description: 'Cemento de alta resistencia ideal para estructuras, muros y pisos.',
    unit: 'bolsas',
    price: 28.5,
    stock: 10,
    category: 'Construcción',
  },
  {
    sku: 'FER-FIE-002',
    name: 'Fierro Corrugado 1/2" x 9 m',
    description: 'Varilla de acero corrugado para refuerzo de concreto en obras de construcción.',
    unit: 'unidades',
    price: 32.0,
    stock: 10,
    category: 'Construcción',
  },
  {
    sku: 'FER-CLA-003',
    name: 'Clavo de acero 2" (caja x 1 kg)',
    description: 'Clavos galvanizados para carpintería y estructuras livianas.',
    unit: 'cajas',
    price: 9.9,
    stock: 10,
    category: 'Fijación',
  },
  {
    sku: 'FER-PIN-004',
    name: 'Pintura Látex Blanca 1 galón',
    description: 'Pintura de acabado mate para interiores, de fácil aplicación y secado rápido.',
    unit: 'galones',
    price: 45.0,
    stock: 5,
    category: 'Pintura',
  },
  {
    sku: 'FER-BRO-005',
    name: 'Brocha de 2" de cerda sintética',
    description: 'Brocha económica y duradera, ideal para pintura en muros y superficies lisas.',
    unit: 'unidades',
    price: 8.5,
    stock: 5,
    category: 'Pintura',
  },
  {
    sku: 'FER-TAL-006',
    name: 'Taladro Percutor 1/2" 710W (marca Truper)',
    description: 'Taladro eléctrico de doble función (perforar y percutir) con mango auxiliar.',
    unit: 'unidades',
    price: 189.0,
    stock: 3,
    category: 'Herramientas Eléctricas',
  },
  {
    sku: 'FER-CIN-007',
    name: 'Cinta Métrica de 5 metros',
    description: 'Cinta de acero retráctil con gancho imantado y carcasa ergonómica.',
    unit: 'unidades',
    price: 17.0,
    stock: 8,
    category: 'Herramientas Manuales',
  },
  {
    sku: 'FER-LLA-008',
    name: 'Llave Stillson 14" (ajustable)',
    description: 'Llave ajustable para tuberías metálicas, de cuerpo robusto y dientes templados.',
    unit: 'unidad',
    price: 46.0,
    stock: 1,
    category: 'Herramientas Manuales',
  },
  {
    sku: 'FER-GUA-009',
    name: 'Guantes de Seguridad de Nitrilo (par)',
    description: 'Guantes resistentes a cortes y productos químicos, ideales para trabajos industriales.',
    unit: 'unidad',
    price: 11.5,
    stock: 1,
    category: 'Seguridad Industrial',
  },
  {
    sku: 'FER-FOC-010',
    name: 'Foco LED 12W rosca E27 (luz fría)',
    description: 'Foco LED de bajo consumo y larga duración, equivalente a 100W incandescente.',
    unit: 'unidades',
    price: 7.9,
    stock: 4,
    category: 'Iluminación',
  },
] as const;
