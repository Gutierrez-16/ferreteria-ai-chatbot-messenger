import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_RULES } from '../../src/domain/constants/business-rules.js';
import { ConfigSingleton } from '../../src/infrastructure/config/env.config.js';
import { MySQLPoolSingleton } from '../../src/infrastructure/database/mysql/mysql-connection.singleton.js';
import { runSeed } from '../../src/infrastructure/database/mysql/seed.js';
import {
  buildApplicationContainer,
  type AppContainer,
} from '../../src/infrastructure/di/container.js';
import { MetaSignatureVerifier } from '../../src/infrastructure/messenger/meta-signature.verifier.js';

describe('Ferreteria AI ChatBot — End-to-End Integration (MySQL + Vector DB + Meta Messenger)', () => {
  let container: AppContainer;
  let adminToken = '';
  const testUser = `vitest-user-${crypto.randomBytes(4).toString('hex')}`;
  const messengerPsid = `vitest-psid-${crypto.randomBytes(4).toString('hex')}`;

  const authHeader = () => ({ Authorization: `Bearer ${adminToken}` });

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.AI_PROVIDER = 'fallback';
    ConfigSingleton.resetForTesting();
    container = await buildApplicationContainer({ autoBootstrapData: true });
    const pool = MySQLPoolSingleton.getPool();
    await pool.execute("DELETE FROM admin_users WHERE username LIKE 'vitest_%'");
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = `scrypt:${salt}:${crypto.scryptSync('VitestPass123!', salt, 64).toString('hex')}`;
    await pool.execute('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)', [
      'vitest_runner',
      hash,
    ]);
    const loginRes = await request(container.app)
      .post('/api/auth/login')
      .send({ username: 'vitest_runner', password: 'VitestPass123!' })
      .expect(200);
    adminToken = loginRes.body.data.accessToken as string;
    await runSeed({ resetStock: true });
  });

  afterAll(async () => {
    const pool = MySQLPoolSingleton.getPool();
    await pool.execute("DELETE FROM admin_users WHERE username LIKE 'vitest_%'");
    await pool.execute(
      `DELETE o FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE u.external_id LIKE 'vitest-%'`
    );
    await pool.execute(`DELETE FROM users WHERE external_id LIKE 'vitest-%'`);
    await runSeed({ resetStock: true });
    await container.shutdown();
  });

  it('GET /api/health reports MySQL connected and Vector DB ready with 11 FAQs', async () => {
    const res = await request(container.app).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.data.mysql.connected).toBe(true);
    expect(res.body.data.vectorDatabase.ready).toBe(true);
    expect(res.body.data.vectorDatabase.documentCount).toBe(11);
  });

  it('GET /api/products returns all 10 seeded hardware store products', async () => {
    const res = await request(container.app).get('/api/products').set(authHeader()).expect(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0].sku).toBe('FER-CEM-001');
  });

  it('POST /api/faqs/search retrieves relevant FAQs via vector cosine similarity', async () => {
    const res = await request(container.app)
      .post('/api/faqs/search')
      .set(authHeader())
      .send({ query: '¿Cuál es el horario de atención?', topK: 3 })
      .expect(200);

    expect(res.body.data.matches.length).toBeGreaterThan(0);
    expect(res.body.data.matches[0].answer).toContain('lunes a sábado');
  });

  it('enforces mandatory first-time greeting and avoids numbered menus', async () => {
    const res = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({ userId: testUser, message: 'Hola', channel: 'web' })
      .expect(200);

    expect(res.body.data.reply).toBe(BUSINESS_RULES.FIRST_GREETING);
    expect(res.body.data.reply).not.toMatch(/elige\s*1/i);
  });

  it('autonomously queries Vector DB for FAQ questions', async () => {
    const res = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: testUser,
        message: '¿Qué métodos de pago aceptan?',
        channel: 'web',
      })
      .expect(200);

    const toolNames = res.body.data.toolTraces.map((t: { toolName: string }) => t.toolName);
    expect(toolNames).toContain('search_knowledge_base');
    expect(res.body.data.reply.toLowerCase()).toContain('yape');
    expect(res.body.data.reply.toLowerCase()).toContain('plin');
  });

  it('completes a full multi-product order flow with MySQL stock verification, summary, persistence, and stock decrement', async () => {
    // 1. Solicitud multi-producto -> verifica disponibilidad y muestra resumen
    const quoteRes = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: testUser,
        message: 'Quiero pedir 2 bolsas de cemento, 2 fierros corrugados y 1 brocha',
        channel: 'web',
      })
      .expect(200);

    const quoteTools = quoteRes.body.data.toolTraces.map((t: { toolName: string }) => t.toolName);
    expect(quoteTools).toContain('check_order_availability');
    // 2*28.50 + 2*32.00 + 1*8.50 = 129.50
    expect(quoteRes.body.data.reply).toContain('S/ 129.50');
    expect(quoteRes.body.data.reply.toLowerCase()).toContain('nombre');
    expect(quoteRes.body.data.reply.toLowerCase()).toContain('celular');
    expect(quoteRes.body.data.reply.toLowerCase()).toContain('dirección');

    // 2. Cliente entrega datos y confirma -> registra pedido y descuenta stock
    const confirmRes = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: testUser,
        message:
          'Mi nombre es Ana Torres, celular 987654321, dirección Av. Arequipa 1230, Lima. Confirmo la lista final de productos.',
        channel: 'web',
      })
      .expect(200);

    const orderTools = confirmRes.body.data.toolTraces.map((t: { toolName: string }) => t.toolName);
    expect(orderTools).toContain('register_customer_order');
    expect(confirmRes.body.data.reply).toMatch(/PED-\d{8}-[A-F0-9]{4}/);

    // 3. Verificar que el stock en MySQL disminuyó realmente
    const productsRes = await request(container.app)
      .get('/api/products')
      .set(authHeader())
      .expect(200);
    const cemento = productsRes.body.data.find((p: { sku: string }) => p.sku === 'FER-CEM-001');
    const fierro = productsRes.body.data.find((p: { sku: string }) => p.sku === 'FER-FIE-002');
    const brocha = productsRes.body.data.find((p: { sku: string }) => p.sku === 'FER-BRO-005');

    expect(cemento.stock).toBe(8);
    expect(fierro.stock).toBe(8);
    expect(brocha.stock).toBe(4);
  });

  it('reports out-of-stock when asked for unlisted products and exact fallback for out-of-scope queries', async () => {
    const unlisted = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: testUser,
        message: '¿Tienen martillos disponibles?',
        channel: 'web',
      })
      .expect(200);
    expect(unlisted.body.data.reply.toLowerCase()).toContain('no contamos con stock disponible');

    const outOfScope = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: testUser,
        message: '¿Ofrecen crédito hipotecario a 15 años para edificios?',
        channel: 'web',
      })
      .expect(200);
    expect(outOfScope.body.data.reply).toBe(BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK);
  });

  it('verifies Meta Messenger GET handshake, POST HMAC signature security, and idempotency', async () => {
    const verifyToken = container.config.META_VERIFY_TOKEN;
    const appSecret = container.config.META_APP_SECRET;
    const webhookId = ConfigSingleton.getInstance().META_WEBHOOK_ID;
    const webhookPath = webhookId ? `/webhook/messenger/${webhookId}` : '/webhook/messenger';

    // 0. Visita directa de navegador SIN parámetros hub.* NO devuelve Forbidden (403)
    const browserCheck = await request(container.app)
      .get(webhookPath)
      .set('Accept', 'application/json')
      .expect(200);
    expect(browserCheck.body.status).toBe('ok');

    // 1. GET handshake válido
    const validGet = await request(container.app)
      .get(webhookPath)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': verifyToken,
        'hub.challenge': 'CHALLENGE_OK_99',
      })
      .expect(200);
    expect(validGet.text).toBe('CHALLENGE_OK_99');

    // 2. GET handshake inválido
    await request(container.app)
      .get(webhookPath)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'token_incorrecto',
        'hub.challenge': 'NO',
      })
      .expect(403);

    // 3. POST sin firma válida -> 403
    const rawPayload = JSON.stringify({
      object: 'page',
      entry: [{ id: 'PAGE_1', time: Date.now(), messaging: [] }],
    });
    await request(container.app)
      .post(webhookPath)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=invalid0000')
      .send(rawPayload)
      .expect(403);

    // 4. POST con firma HMAC-SHA256 válida -> 200 EVENT_RECEIVED
    const validSig = MetaSignatureVerifier.sign(rawPayload, appSecret);
    const validPost = await request(container.app)
      .post(webhookPath)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', validSig)
      .send(rawPayload)
      .expect(200);
    expect(validPost.text).toBe('EVENT_RECEIVED');

    // 5. Simulador firmado + deduplicación de mid
    const uniqueMid = `mid_test_${crypto.randomBytes(5).toString('hex')}`;
    const sim1 = await request(container.app)
      .post('/api/messenger/simulate')
      .set(authHeader())
      .send({
        senderPsid: messengerPsid,
        text: 'Hola, ¿atienden los domingos?',
        messageId: uniqueMid,
      })
      .expect(200);

    expect(sim1.body.data.signatureVerified).toBe(true);
    expect(sim1.body.data.outcomes[0].reply).toContain(BUSINESS_RULES.FIRST_GREETING);
    expect(sim1.body.data.outcomes[0].reply.toLowerCase()).toContain('no atendemos domingos');

    const simDuplicate = await request(container.app)
      .post('/api/messenger/simulate')
      .set(authHeader())
      .send({
        senderPsid: messengerPsid,
        text: 'Hola, ¿atienden los domingos?',
        messageId: uniqueMid,
      })
      .expect(200);
    expect(simDuplicate.body.data.outcomes[0].deduplicated).toBe(true);
  });

  it('returns structured 400 validation errors and 404 for unknown API routes', async () => {
    const badReq = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({ userId: '', message: '' })
      .expect(400);
    expect(badReq.body.error.code).toBe('VALIDATION_ERROR');

    const notFound = await request(container.app).get('/api/ruta-inexistente').expect(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('answers compound FAQ questions (schedule + payment methods) completely and preserves standalone quantities like 12', async () => {
    const compoundUser = `vitest-compound-${crypto.randomBytes(4).toString('hex')}`;
    await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({ userId: compoundUser, message: 'Hola', channel: 'web' })
      .expect(200);

    const compoundRes = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: compoundUser,
        message: '¿Cuál es el horario de atención y qué métodos de pago aceptan?',
        channel: 'web',
      })
      .expect(200);

    const lower = compoundRes.body.data.reply.toLowerCase();
    expect(lower).toContain('lunes a sábado');
    expect(lower).toContain('yape');

    // Quantity 12 focos LED (only 4 in stock -> must report insufficient stock, NOT coerce 12 to 1!)
    const qty12 = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: compoundUser,
        message: 'Quiero 12 focos LED',
        channel: 'web',
      })
      .expect(200);

    expect(qty12.body.data.reply.toLowerCase()).toContain('4 unidades');
  });

  it('supports runtime Settings GET and Product PATCH endpoints cleanly', async () => {
    const settingsRes = await request(container.app)
      .get('/api/settings')
      .set(authHeader())
      .expect(200);
    expect(settingsRes.body.data.metaGraphApiVersion).toBe('v22.0');
    expect(typeof settingsRes.body.data.webhookUrl).toBe('string');

    const prodList = await request(container.app)
      .get('/api/products')
      .set(authHeader())
      .expect(200);
    const firstId = prodList.body.data[0].id;

    const patchRes = await request(container.app)
      .patch(`/api/products/${firstId}`)
      .set(authHeader())
      .send({ stock: 9, price: 29.0 })
      .expect(200);

    expect(patchRes.body.data.stock).toBe(9);
    expect(patchRes.body.data.price).toBe(29);
  });

  it('registers a multi-product order even with concise comma-separated contact details and ignores prior greeting typos', async () => {
    const naturalUser = `vitest-natural-${crypto.randomBytes(4).toString('hex')}`;
    await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({ userId: naturalUser, message: 'hol', channel: 'web' })
      .expect(200);

    await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({ userId: naturalUser, message: 'Quiero 1 bolsa de cemento y 1 brocha', channel: 'web' })
      .expect(200);

    const confirmRes = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: naturalUser,
        message: 'alexis, 987654321, Los Olivos Mz B Lt 4',
        channel: 'web',
      })
      .expect(200);

    expect(confirmRes.body.data.reply).toMatch(/PED-\d{8}-[A-F0-9]{4}/);
    expect(confirmRes.body.data.reply).toContain('**Cliente:** alexis');
    expect(confirmRes.body.data.reply).toContain('Los Olivos Mz B Lt 4');
    const toolNames = confirmRes.body.data.toolTraces.map((t: { toolName: string }) => t.toolName);
    expect(toolNames).toContain('register_customer_order');

    const directProduct = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: naturalUser,
        message: 'Foco LED 12W rosca E27 (luz fría)',
        channel: 'web',
      })
      .expect(200);
    expect(directProduct.body.data.reply).toContain('S/ 7.90');
    expect(directProduct.body.data.reply).toContain('4 unidades');

    const unlistedGeneric = await request(container.app)
      .post('/api/chat/message')
      .set(authHeader())
      .send({
        userId: naturalUser,
        message: 'tienes polo azul',
        channel: 'web',
      })
      .expect(200);
    expect(unlistedGeneric.body.data.reply.toLowerCase()).toContain('no contamos con stock disponible');
  });

  it('creates a new knowledge FAQ dynamically, auto-reindexes LanceDB, retrieves it via RAG, and deletes cleanly', async () => {
    const createRes = await request(container.app)
      .post('/api/faqs')
      .set(authHeader())
      .send({
        category: 'servicios',
        question: '¿Emiten factura electrónica para empresas?',
        answer: 'Sí, emitimos boleta y factura electrónica SUNAT en todos los pedidos.',
      })
      .expect(201);

    const createdId = createRes.body.data.faq.id;
    expect(createRes.body.data.vectorIndex.indexedCount).toBeGreaterThanOrEqual(12);

    const searchRes = await request(container.app)
      .post('/api/faqs/search')
      .set(authHeader())
      .send({ query: 'factura electrónica SUNAT', topK: 3 })
      .expect(200);
    expect(searchRes.body.data.matches.some((m: { answer: string }) => m.answer.includes('SUNAT'))).toBe(true);

    await request(container.app).delete(`/api/faqs/${createdId}`).set(authHeader()).expect(200);
  });

  it('blocks SSRF URLs, API key exfiltration via custom baseUrl, core FAQ deletion, and unauthorized admin access', async () => {
    // 1. SSRF: internal/loopback URLs must be rejected with 400
    await request(container.app)
      .post('/api/settings/test-openai')
      .set(authHeader())
      .send({ apiKey: 'sk-test1234567890123456', baseUrl: 'http://127.0.0.1:3306/v1' })
      .expect(400);

    await request(container.app)
      .post('/api/settings/test-openai')
      .set(authHeader())
      .send({ apiKey: 'sk-test1234567890123456', baseUrl: 'https://169.254.169.254/latest/meta-data' })
      .expect(400);

    // 2. Anti-exfiltration: custom baseUrl without explicit apiKey must be rejected with 400
    const exfilRes = await request(container.app)
      .post('/api/settings/test-openai')
      .set(authHeader())
      .send({ baseUrl: 'https://api.openai.com/v1' })
      .expect(400);
    expect(exfilRes.body.error.code).toBe('API_KEY_REQUIRED_FOR_CUSTOM_BASE_URL');

    // 3. Core FAQs (FAQ-01..FAQ-11) cannot be deleted via API (403)
    const faqsRes = await request(container.app).get('/api/faqs').set(authHeader()).expect(200);
    const coreFaq = faqsRes.body.data.faqs.find((f: { faqCode: string }) => f.faqCode === 'FAQ-01');
    expect(coreFaq).toBeDefined();
    await request(container.app).delete(`/api/faqs/${coreFaq.id}`).set(authHeader()).expect(403);

    // 4. Settings never exposes raw verify token
    const settingsRes = await request(container.app).get('/api/settings').set(authHeader()).expect(200);
    expect(settingsRes.body.data.metaVerifyToken).toBe('');
    expect(settingsRes.body.data.hasMetaVerifyToken).toBe(true);

    // 5. Protected endpoints reject missing/tampered Bearer token, duplicate register -> 403, webhook toggle -> 200, logout revokes token
    await request(container.app).get('/api/settings').expect(401);
    await request(container.app)
      .get('/api/settings')
      .set('Authorization', `Bearer ${adminToken}tampered`)
      .expect(401);
    await request(container.app).get('/api/orders').expect(401);

    // Duplicate registration must always be rejected (single admin account)
    await request(container.app)
      .post('/api/auth/register')
      .send({ username: 'vitest_attacker', password: 'Password123!' })
      .expect(403);

    const toggleRes = await request(container.app)
      .put('/api/settings')
      .set(authHeader())
      .send({ metaWebhookEnabled: true })
      .expect(200);
    expect(toggleRes.body.data.settings.metaWebhookEnabled).toBe(true);
    expect(toggleRes.body.data.settings.metaWebhookId).toMatch(/^wh_[a-f0-9]{24}$/);
    expect(toggleRes.body.data.settings.webhookUrl).toContain(
      `/webhook/messenger/${toggleRes.body.data.settings.metaWebhookId}`
    );

    // Visitar la ruta estática sin slug desde un navegador HTML redirige a /configuracion (nunca "Forbidden")
    const staticHtml = await request(container.app)
      .get('/webhook/messenger')
      .set('Accept', 'text/html')
      .expect(302);
    expect(staticHtml.headers.location).toBe('/configuracion');

    // Handshake real de Meta contra la URL dinámica generada funciona 200 OK
    const dynamicChallenge = await request(container.app)
      .get(`/webhook/messenger/${toggleRes.body.data.settings.metaWebhookId}`)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': ConfigSingleton.getInstance().META_VERIFY_TOKEN,
        'hub.challenge': 'DYN_CHALLENGE_2026',
      })
      .expect(200);
    expect(dynamicChallenge.text).toBe('DYN_CHALLENGE_2026');

    // Logout revokes jti in admin_sessions
    await request(container.app).post('/api/auth/logout').set(authHeader()).expect(200);
    await request(container.app).get('/api/settings').set(authHeader()).expect(401);

    // If no other real admin exists, also verify first-time registration returns registered:true & authenticated:false
    const pool = MySQLPoolSingleton.getPool();
    await pool.execute("DELETE FROM admin_users WHERE username = 'vitest_runner'");
    const [remaining] = await pool.execute('SELECT COUNT(*) AS total FROM admin_users');
    if (Number((remaining as Array<{ total: number }>)[0]?.total ?? 0) === 0) {
      try {
        const regRes = await request(container.app)
          .post('/api/auth/register')
          .send({ username: 'vitest_admin', password: 'Password123!' })
          .expect(201);
        expect(regRes.body.data.registered).toBe(true);
        expect(regRes.body.data.authenticated).toBe(false);
      } finally {
        await pool.execute("DELETE FROM admin_users WHERE username = 'vitest_admin'");
      }
    }
  });
});
