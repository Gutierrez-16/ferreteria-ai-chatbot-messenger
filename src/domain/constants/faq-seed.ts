export interface FaqSeedItem {
  readonly faqCode: string;
  readonly category: 'productos' | 'servicios' | 'horarios';
  readonly question: string;
  readonly answer: string;
}

export const FAQ_SEED: readonly FaqSeedItem[] = [
  {
    faqCode: 'FAQ-01',
    category: 'productos',
    question: '¿Qué es el fierro corrugado y para qué se utiliza en construcción?',
    answer:
      'El fierro corrugado es una varilla de acero con relieves en su superficie que mejora la adherencia al concreto. Se usa como refuerzo estructural en columnas, vigas y losas.',
  },
  {
    faqCode: 'FAQ-02',
    category: 'productos',
    question: '¿Qué tipo de cemento se recomienda para estructuras resistentes?',
    answer:
      'Para estructuras que requieren alta resistencia, se recomienda el Cemento Portland Tipo I, por su durabilidad y desempeño en obras generales.',
  },
  {
    faqCode: 'FAQ-03',
    category: 'productos',
    question: '¿Qué ventajas tiene usar pintura látex en interiores?',
    answer:
      'La pintura látex es ideal para interiores por su bajo olor, fácil aplicación, rápido secado y posibilidad de limpieza sin dañar el acabado.',
  },
  {
    faqCode: 'FAQ-04',
    category: 'productos',
    question: '¿Qué herramientas básicas se necesitan para trabajos domésticos?',
    answer:
      'Las herramientas esenciales incluyen taladro, cinta métrica, brochas, llave ajustable, guantes de seguridad y destornilladores.',
  },
  {
    faqCode: 'FAQ-05',
    category: 'productos',
    question: '¿Qué beneficios ofrece un foco LED frente a uno tradicional?',
    answer:
      'Los focos LED consumen menos energía, duran más tiempo y generan menos calor, lo que los hace más eficientes y seguros.',
  },
  {
    faqCode: 'FAQ-06',
    category: 'servicios',
    question: '¿Qué información se necesita para registrar un pedido?',
    answer:
      'Para registrar un pedido se requiere nombre completo, número de celular, dirección de entrega y una descripción clara de los productos.',
  },
  {
    faqCode: 'FAQ-07',
    category: 'servicios',
    question: '¿La ferretería ofrece servicio de entrega a domicilio?',
    answer: 'Sí, la ferretería ofrece servicio de entrega a domicilio.',
  },
  {
    faqCode: 'FAQ-08',
    category: 'servicios',
    question: '¿Qué métodos de pago aceptan?',
    answer: 'Aceptamos transferencias, Yape y Plin.',
  },
  {
    faqCode: 'FAQ-09',
    category: 'horarios',
    question: '¿Cuál es el horario de atención?',
    answer: 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.',
  },
  {
    faqCode: 'FAQ-10',
    category: 'horarios',
    question: '¿Atienden los domingos o feriados?',
    answer: 'No atendemos domingos o feriados.',
  },
  {
    faqCode: 'FAQ-11',
    category: 'horarios',
    question: '¿Puedo dejar un pedido fuera del horario de atención?',
    answer: 'Sí, puedes dejar tu solicitud. Será atendida en el siguiente horario hábil.',
  },
] as const;
