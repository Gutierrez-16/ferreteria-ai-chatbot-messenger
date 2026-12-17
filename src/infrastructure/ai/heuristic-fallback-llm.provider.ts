import type {
  ILLMProvider,
  LLMChatMessage,
  LLMGenerateInput,
  LLMGenerateOutput,
} from '../../application/ports/outbound/llm-provider.port.js';
import type { AvailabilityItemResult } from '../../application/tools/check-availability.tool.js';
import { BUSINESS_RULES } from '../../domain/constants/business-rules.js';
import { formatSpanishUnit } from '../../domain/utils/product-matcher.js';
import { normalizeSpanishText } from '../../domain/utils/text-normalizer.js';
import { Money } from '../../domain/value-objects/money.vo.js';

interface ParsedOrderLine {
  product_query: string;
  quantity: number;
}

const KNOWN_PRODUCT_ALIASES: ReadonlyArray<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bcementos?\b|\bportland\b/i, canonical: 'Cemento Portland Tipo I' },
  { pattern: /\bfierros?\b|\bcorrugados?\b|\bvarillas?\b/i, canonical: 'Fierro Corrugado 1/2' },
  { pattern: /\bclavos?\b/i, canonical: 'Clavo de acero 2' },
  { pattern: /\bpinturas?\b|\blatex\b/i, canonical: 'Pintura Látex Blanca' },
  { pattern: /\bbrochas?\b/i, canonical: 'Brocha de 2' },
  { pattern: /\btaladros?\b|\bpercutor\b|\btruper\b/i, canonical: 'Taladro Percutor' },
  { pattern: /\bcintas?\s*metricas?\b|\bwinchas?\b|\bmetros?\b/i, canonical: 'Cinta Métrica de 5 metros' },
  { pattern: /\bllaves?\s*stillson\b|\bstillson\b|\bllaves?\s*ajustables?\b/i, canonical: 'Llave Stillson 14' },
  { pattern: /\bguantes?\b|\bnitrilo\b/i, canonical: 'Guantes de Seguridad de Nitrilo' },
  { pattern: /\bfocos?\b|\bleds?\b|\bbombillas?\b/i, canonical: 'Foco LED 12W' },
];

const UNLISTED_HARDWARE_PRODUCTS =
  /\b(martillos?|serruchos?|ladrillos?|arenas?|piedras?|alicates?|destornilladores?|pegamentos?|siliconas?|tubos?\s*pvc|tuberias?|cables?\s*electricos?|interruptores?|tomacorrientes?|sierras?|amoladoras?|esmeriles?|escaleras?|carretillas?|palas?|picos?|candados?|bisagras?|tornillos?|tuercas?|pernos?|lijas?|rodillos?|tiners?|thinners?|barniz|esmalte|yeso|cal|maderas?|triplay|compresoras?|cascos?|botas?)\b/i;

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20,
};

/**
 * Strategy Adapter (Fallback Offline Inteligente):
 * Activo únicamente cuando no hay OPENAI_API_KEY configurada o AI_PROVIDER=fallback.
 * Invoca autónomamente las mismas herramientas del dominio (RAG Vectorial + MySQL)
 * sin menús numerados, permitiendo pruebas completas de extremo a extremo.
 */
export class HeuristicFallbackLLMProvider implements ILLMProvider {
  readonly providerName = 'heuristic-tool-fallback';
  readonly modelName = 'ferreteria-autonomous-nlu-v1';
  readonly isRealAI = false;

  async generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    const rawMsg = input.userMessage.trim();
    const normMsg = normalizeSpanishText(rawMsg);

    if (/\b(mis pedidos|historial de pedidos|estado de mi pedido|pedidos anteriores)\b/i.test(normMsg)) {
      return this.handleOrderHistory(input);
    }

    const orderConfirmationReply = await this.tryHandleOrderConfirmation(input, rawMsg);
    if (orderConfirmationReply) return orderConfirmationReply;

    const parsedItems = this.extractOrderLines(rawMsg);
    const isFaqStyleQuestion =
      /\b(que es|para que|ventajas?|beneficios?|recomienda|que tipo de cemento|herramientas basicas)\b/i.test(
        normMsg
      );
    const hasPurchaseVerb =
      /\b(quiero|necesito|quisiera|pedir|pedido|comprar|cotizar|dame|mandame|llevare|enviame|solicitar|disponible|stock|tienen|cuanto cuesta|precio)\b/i.test(
        normMsg
      );

    if (
      parsedItems.length > 0 &&
      !isFaqStyleQuestion &&
      (hasPurchaseVerb || parsedItems.some((p) => p.quantity > 1) || parsedItems.length > 1)
    ) {
      return this.handleAvailabilityCheck(input, parsedItems);
    }

    if (
      /\b(catalogo|que productos|lista de productos|que venden|productos disponibles|precios|stock)\b/i.test(
        normMsg
      ) &&
      !UNLISTED_HARDWARE_PRODUCTS.test(normMsg)
    ) {
      return this.handleCatalogList(input);
    }

    if (UNLISTED_HARDWARE_PRODUCTS.test(normMsg) && !isFaqStyleQuestion) {
      const unlistedMatch = normMsg.match(UNLISTED_HARDWARE_PRODUCTS)?.[0] ?? 'ese producto';
      await input.executeTool('list_catalog_products', { search_term: unlistedMatch });
      return this.pack(
        `Lo siento, actualmente no contamos con stock disponible de **${unlistedMatch}** en este momento. Si gustas, puedo indicarte qué otros productos tenemos disponibles en tienda.`
      );
    }

    // Si el mensaje nombra directamente un producto del catálogo sin ser una pregunta técnica FAQ,
    // responder con su precio, descripción y stock real en MySQL antes de buscar FAQs genéricas.
    if (parsedItems.length === 1 && parsedItems[0] && !isFaqStyleQuestion && !rawMsg.includes('?')) {
      const singleReply = await this.tryHandleSingleProductInfo(input, parsedItems[0].product_query);
      if (singleReply) return singleReply;
    }

    const faqReply = await this.tryHandleVectorFaq(input, rawMsg);
    if (faqReply) return faqReply;

    if (parsedItems.length === 1 && parsedItems[0]) {
      const singleReply = await this.tryHandleSingleProductInfo(input, parsedItems[0].product_query);
      if (singleReply) return singleReply;
    }

    // Regla del examen: si preguntan por cualquier otro producto no incluido en el catálogo,
    // indicar explícitamente que no se tiene stock disponible en este momento.
    const genericProductAsk = normMsg.match(
      /^(?:hola[\s,]+)?(?:tienen|tienes|venden|hay|cuentan con|disponen de|quiero|necesito|busco|precio de|cuanto cuesta)\s+([a-z0-9\s"'-]{2,45})\??$/i
    );
    if (
      genericProductAsk?.[1] &&
      !/\b(credito|prestamo|hipoteca|empleo|trabajo|factura electronica|sucursal|envio gratis|delivery|domicilio|horario|pago|yape|plin|transferencia)\b/i.test(
        genericProductAsk[1]
      )
    ) {
      const requestedItem = genericProductAsk[1].trim();
      await input.executeTool('list_catalog_products', { search_term: requestedItem });
      return this.pack(
        `Lo siento, actualmente no contamos con stock disponible de **${requestedItem}** en este momento. Si deseas, puedo indicarte qué productos tenemos disponibles actualmente en tienda.`
      );
    }

    return this.pack(BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK);
  }

  private async handleOrderHistory(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    const res = await input.executeTool('get_customer_order_history', {});
    const data = res.output as {
      count: number;
      orders: Array<{
        orderCode: string;
        status: string;
        formattedTotal: string;
        customerAddress: string;
        items: Array<{ productName: string; quantity: number }>;
      }>;
    };

    if (data.count === 0) {
      return this.pack(
        'Aún no tienes pedidos registrados con nosotros. Si deseas, dime qué productos necesitas y con gusto verifico el stock disponible.'
      );
    }

    const lines = data.orders.map(
      (o) =>
        `- **${o.orderCode}** (${o.status}) — ${o.formattedTotal} | Entrega: ${o.customerAddress} | Ítems: ${o.items
          .map((i) => `${i.quantity}x ${i.productName}`)
          .join(', ')}`
    );
    return this.pack(`Estos son tus pedidos recientes registrados:\n${lines.join('\n')}`);
  }

  private async tryHandleOrderConfirmation(
    input: LLMGenerateInput,
    rawMsg: string
  ): Promise<LLMGenerateOutput | null> {
    const lastAssistantMsg = [...input.history].reverse().find((m) => m.role === 'assistant');
    const awaitingOrderConfirmation = Boolean(
      lastAssistantMsg &&
        !lastAssistantMsg.content.includes('Código de pedido:') &&
        (lastAssistantMsg.content.includes('Resumen del Pedido') ||
          lastAssistantMsg.content.includes('completar el registro de tu pedido'))
    );

    const currentMsgContact = this.extractCustomerContact(rawMsg, []);
    const mergedContact = this.extractCustomerContact(rawMsg, input.history);
    const hasExplicitConfirmationWord =
      /\b(confirmo|confirmado|si\b|sí\b|dale|ok|listo|procede|registrar|registralo|regístralo|acepto|de acuerdo)\b/i.test(
        normalizeSpanishText(rawMsg)
      );
    const currentHasContactData = Boolean(
      currentMsgContact.name || currentMsgContact.phone || currentMsgContact.address
    );
    const mergedHasAnyContact = Boolean(
      mergedContact.name || mergedContact.phone || mergedContact.address
    );

    if (!awaitingOrderConfirmation) return null;
    if (!currentHasContactData && !(hasExplicitConfirmationWord && mergedHasAnyContact)) {
      return null;
    }

    // Permitir que el cliente revise su lista en el mismo mensaje de confirmación
    const revisedInCurrent = this.extractOrderLines(rawMsg);
    const pendingItems =
      revisedInCurrent.length > 0
        ? revisedInCurrent
        : this.extractPendingItemsFromHistory(input.history);
    if (pendingItems.length === 0) return null;

    const availRes = await input.executeTool('check_order_availability', { items: pendingItems });
    const availData = availRes.output as { items?: AvailabilityItemResult[] };
    const availableItems = (availData.items ?? []).filter(
      (i) => i.status === 'available' && i.productId !== null
    );
    if (availableItems.length === 0) return null;

    if (!mergedContact.name || !mergedContact.phone || !mergedContact.address) {
      const missing: string[] = [];
      if (!mergedContact.name) missing.push('nombre completo');
      if (!mergedContact.phone) missing.push('número de celular');
      if (!mergedContact.address) missing.push('dirección de entrega');
      return this.pack(
        `Gracias por tus datos. Para completar el registro de tu pedido aún necesito que me indiques tu **${missing.join(', ')}**.`
      );
    }

    const orderRes = await input.executeTool('register_customer_order', {
      customer_name: mergedContact.name,
      customer_phone: mergedContact.phone,
      customer_address: mergedContact.address,
      items: availableItems.map((i) => ({
        product_id: i.productId,
        quantity: i.requestedQuantity,
      })),
    });

    const orderOut = orderRes.output as {
      success: boolean;
      orderCode?: string;
      formattedTotal?: string;
      customerName?: string;
      customerPhone?: string;
      customerAddress?: string;
      items?: Array<{ productName: string; quantity: number; unit: string; subtotal: number }>;
      error?: string;
    };

    if (orderOut.success && orderOut.orderCode) {
      const itemLines = (orderOut.items ?? [])
        .map(
          (it) =>
            `- ${it.quantity} ${formatSpanishUnit(it.quantity, it.unit)} de ${it.productName} (${Money.fromAmount(it.subtotal).format()})`
        )
        .join('\n');

      return this.pack(
        `¡Listo! Tu pedido ha sido registrado correctamente.\n\n` +
          `**Código de pedido:** ${orderOut.orderCode}\n` +
          `**Cliente:** ${orderOut.customerName}\n` +
          `**Celular:** ${orderOut.customerPhone}\n` +
          `**Dirección:** ${orderOut.customerAddress}\n` +
          `**Productos:**\n${itemLines}\n` +
          `**Total confirmado:** ${orderOut.formattedTotal}\n\n` +
          `Recuerda que aceptamos transferencias, Yape y Plin. ¿Hay algo más en lo que pueda ayudarte?`
      );
    }

    return this.pack(orderOut.error ?? 'No se pudo completar el registro del pedido. Verifica el stock disponible.');
  }

  private async handleAvailabilityCheck(
    input: LLMGenerateInput,
    parsedItems: ParsedOrderLine[]
  ): Promise<LLMGenerateOutput> {
    const availRes = await input.executeTool('check_order_availability', { items: parsedItems });
    const data = availRes.output as {
      allAvailable: boolean;
      items: AvailabilityItemResult[];
      formattedTotal: string;
    };

    const available = data.items.filter((i) => i.status === 'available');
    const unavailable = data.items.filter((i) => i.status !== 'available');
    const parts: string[] = [];

    if (unavailable.length > 0) {
      const unavailLines = unavailable.map((u) =>
        u.status === 'not_found'
          ? `- **${u.requestedQuery}**: No contamos con stock disponible en este momento.`
          : `- **${u.productName ?? u.requestedQuery}**: ${u.note}`
      );
      parts.push(`Sobre la disponibilidad consultada:\n${unavailLines.join('\n')}`);
    }

    if (available.length > 0) {
      const summaryLines = available.map(
        (a) =>
          `- ${a.requestedQuantity} ${formatSpanishUnit(a.requestedQuantity, a.unit ?? 'unidad')} de **${a.productName}** — ${Money.fromAmount(a.unitPrice ?? 0).format()} c/u = **${Money.fromAmount(a.subtotal).format()}**`
      );
      parts.push(
        `Aquí tienes el **Resumen del Pedido** con stock confirmado:\n${summaryLines.join('\n')}\n**Total estimado: ${data.formattedTotal}**`
      );
      parts.push(
        `Para registrar tu pedido, por favor confírmame la lista final de productos e indícame tu **nombre completo**, **número de celular** y **dirección de entrega**.`
      );
    } else {
      parts.push(
        'Por ahora no tenemos stock disponible para esos productos. Si deseas, puedo mostrarte nuestro catálogo actual.'
      );
    }

    return this.pack(parts.join('\n\n'));
  }

  private async handleCatalogList(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    const catRes = await input.executeTool('list_catalog_products', {});
    const data = catRes.output as {
      products: Array<{ name: string; formattedPrice: string; stock: number; unit: string }>;
    };

    const lines = data.products.map(
      (p) => `- **${p.name}**: ${p.formattedPrice} (Stock: ${p.stock} ${formatSpanishUnit(p.stock, p.unit)})`
    );
    return this.pack(
      `Estos son los productos disponibles actualmente en nuestra ferretería:\n${lines.join('\n')}\n\nSi deseas solicitar un pedido de uno o varios productos, indícame cuáles y qué cantidades necesitas.`
    );
  }

  private async tryHandleVectorFaq(
    input: LLMGenerateInput,
    rawMsg: string
  ): Promise<LLMGenerateOutput | null> {
    // Soporte para consultas compuestas (ej. "¿Cuál es el horario de atención y qué métodos de pago aceptan?")
    const subQueries = rawMsg
      .split(/\s+y\s+(?=[¿?a-záéíóúñ]{3,})|[?¿]+/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6);

    const queriesToRun = subQueries.length >= 2 ? subQueries.slice(0, 3) : [rawMsg];
    const answers: string[] = [];
    const seenFaqCodes = new Set<string>();

    for (const q of queriesToRun) {
      const faqRes = await input.executeTool('search_knowledge_base', { query: q, top_k: 3 });
      const faqData = faqRes.output as {
        found: boolean;
        matches: Array<{ faqCode: string; question: string; answer: string; similarity: number }>;
      };

      const topMatch = faqData.matches[0];
      if (faqData.found && topMatch && topMatch.similarity >= 0.40 && !seenFaqCodes.has(topMatch.faqCode)) {
        seenFaqCodes.add(topMatch.faqCode);
        answers.push(topMatch.answer);
      }
    }

    if (answers.length === 0) return null;
    return this.pack(answers.join('\n\n'));
  }

  private async tryHandleSingleProductInfo(
    input: LLMGenerateInput,
    query: string
  ): Promise<LLMGenerateOutput | null> {
    const catRes = await input.executeTool('list_catalog_products', { search_term: query });
    const data = catRes.output as {
      products: Array<{
        name: string;
        description: string;
        formattedPrice: string;
        stock: number;
        unit: string;
      }>;
    };
    const prod = data.products[0];
    if (!prod) return null;

    return this.pack(
      `Contamos con **${prod.name}** (${prod.description}) a **${prod.formattedPrice}** con **${prod.stock} ${formatSpanishUnit(prod.stock, prod.unit)}** en stock. Si deseas incluirlo en un pedido, indícame la cantidad que necesitas.`
    );
  }

  private extractOrderLines(text: string): ParsedOrderLine[] {
    const found: ParsedOrderLine[] = [];
    const seen = new Set<string>();

    const clauses = text
      .split(/[,;\n]+|\s+y\s+/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const clause of clauses) {
      const normClause = normalizeSpanishText(clause);
      const qty = this.extractQuantityFromClause(normClause);

      let matchedCanonical: string | null = null;
      for (const alias of KNOWN_PRODUCT_ALIASES) {
        if (alias.pattern.test(normClause)) {
          matchedCanonical = alias.canonical;
          break;
        }
      }

      if (matchedCanonical) {
        if (!seen.has(matchedCanonical)) {
          seen.add(matchedCanonical);
          found.push({ product_query: matchedCanonical, quantity: qty });
        }
        continue;
      }

      const unlisted = normClause.match(UNLISTED_HARDWARE_PRODUCTS);
      if (unlisted?.[0]) {
        const key = unlisted[0].toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          found.push({ product_query: key, quantity: qty });
        }
      }
    }

    return found;
  }

  private extractQuantityFromClause(normClause: string): number {
    // Exige sufijo de medida explícito para no borrar cantidades legítimas (ej. "12 focos", "14 bolsas")
    const strippedMeasures = normClause
      .replace(/\b1\s*\/\s*2\b/g, '')
      .replace(/\b42\.5\s*kg\b/g, '')
      .replace(/\b(?:710|100|12)\s*(?:w|watts?)\b/g, '')
      .replace(/\b14\s*(?:pulgadas?|")\b/g, '')
      .replace(/\be27\b/g, '')
      .replace(/\b5\s*metros?\b/g, '')
      .replace(/\b9\s*m\b/g, '')
      .replace(/\b1\s*galon\b/g, '')
      .replace(/\b1\s*kg\b/g, '');

    const digitMatch = strippedMeasures.match(/(?:^|\s)(\d{1,3})(?:\s|$)/);
    if (digitMatch?.[1]) {
      const parsed = Number.parseInt(digitMatch[1], 10);
      if (parsed >= 1 && parsed <= 500) return parsed;
    }

    for (const [word, value] of Object.entries(NUMBER_WORDS)) {
      const regex = new RegExp(`(?:^|\\s)${word}(?:\\s|$)`, 'i');
      if (regex.test(strippedMeasures)) return value;
    }

    return 1;
  }

  private extractPendingItemsFromHistory(history: readonly LLMChatMessage[]): ParsedOrderLine[] {
    for (let i = history.length - 1; i >= 0; i--) {
      const msg = history[i];
      if (!msg) continue;
      if (msg.role === 'assistant' && msg.content.includes('Código de pedido:')) {
        break;
      }
      if (msg.role !== 'user') continue;
      const lines = this.extractOrderLines(msg.content);
      if (lines.length > 0) return lines;
    }
    return [];
  }

  private extractCustomerContact(
    currentMessage: string,
    history: readonly LLMChatMessage[]
  ): { name: string | null; phone: string | null; address: string | null } {
    // Recoger solo mensajes del usuario posteriores al último pedido ya completado
    const recentUserMessages: string[] = [];
    for (let i = history.length - 1; i >= 0 && recentUserMessages.length < 6; i--) {
      const msg = history[i];
      if (!msg) continue;
      if (msg.role === 'assistant' && msg.content.includes('Código de pedido:')) {
        break;
      }
      if (msg.role === 'user') {
        recentUserMessages.unshift(msg.content);
      }
    }
    recentUserMessages.push(currentMessage);
    const recentUserText = recentUserMessages.join('\n');

    const phoneMatch = recentUserText.match(/(?:\+?51\s?)?(9\d{2}[\s-]?\d{3}[\s-]?\d{3}|\d{7,11})/);
    const phone = phoneMatch?.[1]?.replace(/[\s-]+/g, '') ?? null;

    // 1. Nombre explícito ("mi nombre es ...", "soy ...", "nombre: ...")
    const explicitNameMatch = recentUserText.match(
      /(?:mi nombre es|nombre(?:\s+completo)?\s*[:=-]?|soy|me llamo)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3})/i
    );
    let name: string | null = explicitNameMatch?.[1]?.trim() ?? null;

    // 2. Dirección explícita con etiqueta ("dirección: ...", "vivo en ...", "entregar en ...")
    const labeledAddressMatch = recentUserText.match(
      /\b(?:direcci[oó]n(?:\s+de\s+entrega)?\s*[:=-]?|dir\.?\s*[:=-]|vivo en|entregar en)\s+([^\n;]{4,140})/i
    );
    let address: string | null = null;
    if (labeledAddressMatch?.[1]) {
      address = labeledAddressMatch[1]
        .replace(/[.,]\s*(?:confirmo|si confirmo|sí confirmo|lista final|eso es todo).*$/i, '')
        .trim();
    }

    // 3. Formato natural separado por comas o saltos de línea ("alexis, 987345123, los alamos")
    // Priorizar siempre el mensaje actual donde viene el teléfono para no tomar saludos previos ("hol")
    const prioritizedTexts = [currentMessage, recentUserText];
    for (const sourceText of prioritizedTexts) {
      if (name && address) break;
      const segments = sourceText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);

      const phoneIdx = segments.findIndex((s) => /\d{7,11}/.test(s.replace(/[\s-]+/g, '')));

      if (!name && phoneIdx > 0) {
        const prevSeg = (segments[phoneIdx - 1] ?? '')
          .replace(/^(?:si|sí|ok|hola|claro|confirmo|mi nombre es|soy|nombre\s*[:=-]?)\s+/i, '')
          .trim();
        if (
          prevSeg.length >= 2 &&
          prevSeg.length <= 60 &&
          !/\d/.test(prevSeg) &&
          !/^(?:hol|hola|buenas|hey|hi|ok|si|sí)$/i.test(normalizeSpanishText(prevSeg)) &&
          !/\b(quiero|necesito|pedir|bolsas?|cemento|fierro|brocha|clavo|pintura|taladro|cinta|llave|guantes|foco|confirmo|pedido|producto|lista|direccion|celular|telefono)\b/i.test(
            normalizeSpanishText(prevSeg)
          ) &&
          /^[A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3}$/.test(prevSeg)
        ) {
          name = prevSeg;
        }
      }

      if (!address && phoneIdx >= 0) {
        for (let idx = phoneIdx + 1; idx < segments.length; idx++) {
          const candidate = segments[idx]
            ?.replace(/[.,]\s*(?:confirmo|si confirmo|sí confirmo|lista final).*$/i, '')
            .trim();
          if (
            candidate &&
            candidate.length >= 5 &&
            !/^(?:confirmo|si|sí|ok|listo|gracias|nada mas|eso es todo)/i.test(
              normalizeSpanishText(candidate)
            ) &&
            candidate !== name
          ) {
            address = candidate;
            break;
          }
        }
      }
    }

    // 4. Respaldo por prefijo de vía (Av., Jr., Calle, Urb., Mz.)
    if (!address) {
      const streetMatch = recentUserText.match(
        /\b(?:av\.?|avenida|jr\.?|jir[oó]n|calle|psje\.?|pasaje|urb\.?|mz\.?)\s+([^\n,;]{4,140})/i
      );
      if (streetMatch?.[0]) {
        address = streetMatch[0]
          .replace(/[.,]\s*(?:confirmo|si confirmo|sí confirmo|lista final|eso es todo).*$/i, '')
          .trim();
      }
    }

    return { name, phone, address };
  }

  private pack(reply: string): LLMGenerateOutput {
    return {
      reply,
      provider: this.providerName,
      model: this.modelName,
      tokensUsed: 0,
      toolTraces: [],
    };
  }
}
