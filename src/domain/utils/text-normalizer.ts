const SPANISH_STOPWORDS = new Set([
  'de', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'en', 'y', 'o',
  'por', 'para', 'con', 'sin', 'del', 'al', 'se', 'que', 'es', 'son', 'me',
  'te', 'su', 'sus', 'mi', 'mis', 'a', 'lo', 'le', 'les', 'como', 'mas', 'pero',
  'si', 'no', 'hay', 'tienen', 'tiene', 'quiero', 'necesito', 'quisiera',
  'comprar', 'pedir', 'pedido', 'productos', 'producto', 'hola', 'buenas',
  'buenos', 'dias', 'tardes', 'noches', 'favor', 'porfavor', 'gracias',
]);

export function normalizeSpanishText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/["""''`´¿?¡!.,;:()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stemSpanishToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ces')) return `${token.slice(0, -3)}z`;
  if (token.endsWith('es') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenizeSpanish(input: string, removeStopwords = true): string[] {
  const normalized = normalizeSpanishText(input);
  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter((token) => token.length > 1)
    .filter((token) => !removeStopwords || !SPANISH_STOPWORDS.has(token))
    .map(stemSpanishToken);
}

export function scoreTextMatch(query: string, target: string): number {
  const normQuery = normalizeSpanishText(query);
  const normTarget = normalizeSpanishText(target);
  if (!normQuery || !normTarget) return 0;

  if (normTarget === normQuery) return 1.0;
  if (normTarget.includes(normQuery)) return 0.92;

  const queryTokens = tokenizeSpanish(query, true);
  const targetTokens = new Set(tokenizeSpanish(target, true));
  if (queryTokens.length === 0 || targetTokens.size === 0) return 0;

  let matched = 0;
  for (const qt of queryTokens) {
    if (targetTokens.has(qt)) {
      matched += 1;
      continue;
    }
    for (const tt of targetTokens) {
      if (qt.length >= 4 && (tt.startsWith(qt) || qt.startsWith(tt))) {
        matched += 0.85;
        break;
      }
    }
  }

  return matched / queryTokens.length;
}
