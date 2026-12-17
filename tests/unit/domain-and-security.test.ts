import { describe, expect, it } from 'vitest';
import { SystemPromptBuilder } from '../../src/application/prompts/system-prompt.builder.js';
import { BUSINESS_RULES } from '../../src/domain/constants/business-rules.js';
import { CATALOG_SEED } from '../../src/domain/constants/catalog-seed.js';
import { FAQ_SEED } from '../../src/domain/constants/faq-seed.js';
import { Product } from '../../src/domain/entities/product.entity.js';
import { scoreTextMatch } from '../../src/domain/utils/text-normalizer.js';
import { Money } from '../../src/domain/value-objects/money.vo.js';
import {
  isLikelyInvalidKeyFormat,
  resolveAIProviderProfile,
} from '../../src/infrastructure/ai/ai-provider-resolver.js';
import { ResilientLLMProvider } from '../../src/infrastructure/ai/resilient-llm.provider.js';
import { MetaMessengerAdapter } from '../../src/infrastructure/messenger/meta-messenger.adapter.js';
import { MetaSignatureVerifier } from '../../src/infrastructure/messenger/meta-signature.verifier.js';

describe('Domain Rules, Value Objects & Security Units', () => {
  it('calculates exact currency amounts in Soles without floating point drift', () => {
    const cemento = Money.fromAmount(28.5).multiply(2); // 57.00
    const clavos = Money.fromAmount(9.9).multiply(3); // 29.70
    const focos = Money.fromAmount(7.9).multiply(2); // 15.80
    const total = cemento.add(clavos).add(focos);

    expect(total.amount).toBe(102.5);
    expect(total.format()).toBe('S/ 102.50');
  });

  it('contains the exact 10 hardware products and 11 official FAQs from the technical exam', () => {
    expect(CATALOG_SEED).toHaveLength(10);
    expect(FAQ_SEED).toHaveLength(11);
    expect(CATALOG_SEED[0]?.name).toContain('Cemento Portland Tipo I');
    expect(CATALOG_SEED[0]?.price).toBe(28.5);
    expect(CATALOG_SEED[0]?.stock).toBe(10);
    expect(CATALOG_SEED[9]?.name).toContain('Foco LED 12W');
    expect(CATALOG_SEED[9]?.price).toBe(7.9);
    expect(CATALOG_SEED[9]?.stock).toBe(4);
  });

  it('validates Product stock invariants properly', () => {
    const prod = new Product({
      id: 1,
      sku: 'FER-LLA-008',
      name: 'Llave Stillson 14" (ajustable)',
      description: 'Llave ajustable',
      category: 'Herramientas Manuales',
      unit: 'unidad',
      price: 46,
      stock: 1,
      isActive: true,
    });

    expect(prod.hasSufficientStock(1)).toBe(true);
    expect(prod.hasSufficientStock(2)).toBe(false);
    expect(prod.hasSufficientStock(0)).toBe(false);
    expect(prod.formattedPrice).toBe('S/ 46.00');
  });

  it('matches Spanish product names accurately ignoring accents and pluralization', () => {
    expect(scoreTextMatch('focos led', 'Foco LED 12W rosca E27 (luz fría)')).toBeGreaterThan(0.7);
    expect(scoreTextMatch('pintura latex', 'Pintura Látex Blanca 1 galón')).toBeGreaterThan(0.7);
    expect(scoreTextMatch('martillo carpintero', 'Cemento Portland Tipo I')).toBeLessThan(0.2);
  });

  it('builds SystemPrompt enforcing first greeting, no numbered menus, and fallback policy', () => {
    const prompt = SystemPromptBuilder.build({
      appName: 'Ferretería Test',
      isFirstInteraction: true,
      userProfile: {
        id: 1,
        externalId: 'u-1',
        channel: 'web',
        fullName: null,
        phone: null,
        address: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    expect(prompt).toContain(BUSINESS_RULES.FIRST_GREETING);
    expect(prompt).toContain(BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK);
    expect(prompt).toContain('PROHIBIDO USAR MENÚS NUMÉRICOS');
    expect(prompt).toContain('check_order_availability');
    expect(prompt).toContain('register_customer_order');
  });

  it('verifies Meta X-Hub-Signature-256 HMAC signatures safely in constant time', () => {
    const raw = Buffer.from(JSON.stringify({ object: 'page', entry: [] }), 'utf8');
    const secret = 'test_meta_app_secret_123';
    const validSig = MetaSignatureVerifier.sign(raw, secret);

    expect(MetaSignatureVerifier.verify(raw, validSig, secret)).toBe(true);
    expect(MetaSignatureVerifier.verify(raw, `${validSig.slice(0, -1)}0`, secret)).toBe(false);
    expect(MetaSignatureVerifier.verify(raw, validSig, 'wrong_secret')).toBe(false);
    expect(MetaSignatureVerifier.verify(raw, 'invalid-header', secret)).toBe(false);
    expect(MetaSignatureVerifier.verify(undefined, validSig, secret)).toBe(false);
  });

  it('chunks long Meta Messenger replies safely below 2000-character limit', () => {
    const longParagraph = 'Detalle de producto ferretero disponible en stock. '.repeat(60);
    const chunks = MetaMessengerAdapter.chunkMessage(longParagraph, 500);

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect([...chunk].length).toBeLessThanOrEqual(500);
    }
  });

  it('auto-detects OpenAI, Google Gemini (AQ. & AIza), Groq, OpenRouter, and Custom APIs', () => {
    expect(resolveAIProviderProfile({ apiKey: 'sk-proj-1234567890abcdef' }).kind).toBe('openai');
    expect(resolveAIProviderProfile({ apiKey: 'AQ.Ab8RN6Lexample123456' }).kind).toBe('google-gemini');
    expect(resolveAIProviderProfile({ apiKey: 'AIzaSyExampleKey12345678' }).kind).toBe('google-gemini');
    expect(resolveAIProviderProfile({ apiKey: 'gsk_exampleGroqKey123456' }).kind).toBe('groq');
    expect(resolveAIProviderProfile({ apiKey: 'sk-or-v1-example12345678' }).kind).toBe('openrouter');
    expect(
      resolveAIProviderProfile({
        apiKey: 'custom-secret-123456',
        customBaseUrl: 'https://api.deepseek.com/v1',
        customModel: 'deepseek-chat',
      }).kind
    ).toBe('custom');
    expect(isLikelyInvalidKeyFormat('key_nQfjExampleYEMD')).toContain('no coincide');
    expect(isLikelyInvalidKeyFormat('AQ.Ab8RN6Lexample123456')).toBeNull();
  });

  it('ResilientLLMProvider automatically falls back to local provider on HTTP 429 quota error without failing', async () => {
    const failingPrimary = {
      providerName: 'openai',
      modelName: 'gpt-4o-mini',
      isRealAI: true,
      async generateReply() {
        throw new Error('HTTP 429 insufficient_quota');
      },
    };
    const healthyFallback = {
      providerName: 'heuristic-tool-fallback',
      modelName: 'ferreteria-autonomous-nlu-v1',
      isRealAI: false,
      async generateReply() {
        return {
          reply: 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.',
          provider: 'heuristic-tool-fallback',
          model: 'ferreteria-autonomous-nlu-v1',
          tokensUsed: 0,
          toolTraces: [],
        };
      },
    };
    const silentLogger = {
      debug() {},
      info() {},
      warn() {},
      error() {},
    };

    const resilient = new ResilientLLMProvider(failingPrimary, healthyFallback, silentLogger);
    const out = await resilient.generateReply({
      systemPrompt: '',
      history: [],
      userMessage: '¿Cuál es el horario?',
      tools: [],
      maxToolIterations: 3,
      isFirstInteraction: false,
      executeTool: async () => ({ output: {}, summary: '' }),
    });

    expect(out.reply).toContain('lunes a sábado');
    expect(out.provider).toBe('heuristic-tool-fallback');
  });
});
