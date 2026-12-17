export const BUSINESS_RULES = {
  FIRST_GREETING: 'Hola, ¿en qué puedo ayudarte hoy?',
  OUT_OF_SCOPE_FALLBACK:
    'Por ahora no cuento con la información que solicitas, pero la consultaré y te responderé en cuanto disponga de los datos necesarios.',
  OUT_OF_STOCK_NOTICE:
    'No contamos con stock disponible de ese producto en este momento.',
  CURRENCY_SYMBOL: 'S/',
  STORE_HOURS: 'Lunes a sábado de 8:00 a.m. a 6:00 p.m. (no atendemos domingos ni feriados)',
  PAYMENT_METHODS: ['Transferencias', 'Yape', 'Plin'] as const,
  REQUIRED_ORDER_FIELDS: ['nombre completo', 'número de celular', 'dirección de entrega', 'lista final de productos'] as const,
} as const;
