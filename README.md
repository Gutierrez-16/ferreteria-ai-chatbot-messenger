# ChatBot Inteligente para Atención al Cliente en Ferretería (Node.js + OpenAI + MySQL + Vector DB + Meta Messenger + HeroUI)

Solución integral del **Examen Técnico — Desarrollador de AI**, construida bajo **Arquitectura Hexagonal (Ports & Adapters)**, principios **SOLID / DRY** y patrones de diseño (**Singleton, Factory, Strategy, Proxy, Repository, Tool Registry e Inyección de Dependencias**), con interfaz web moderna construida en **React 19 + HeroUI v3 + Tailwind CSS v4**.

> **Entregable Documental Anexo:**
> - Informe Técnico en PDF (arquitectura, APIs, flujo paso a paso y capturas): [`docs/Arquitectura_y_Flujo_Chatbot_Ferreteria.pdf`](docs/Arquitectura_y_Flujo_Chatbot_Ferreteria.pdf)

---

## Tabla de Contenidos
1. [Alcance y Cumplimiento del Examen](#1-alcance-y-cumplimiento-del-examen)
2. [Diseño de Arquitectura](#2-diseño-de-arquitectura)
3. [Diseño de Base de Datos (MySQL + Base Vectorial)](#3-diseño-de-base-de-datos-mysql--base-vectorial)
4. [Diseño de API (Express 5), Errores y Contexto](#4-diseño-de-api-express-5-errores-y-contexto)
5. [Integración Paso a Paso con Meta Messenger (Etapa 2)](#5-integración-paso-a-paso-con-meta-messenger-etapa-2)
6. [Instalación y Ejecución Rápida (Comandos)](#6-instalación-y-ejecución-rápida-comandos)
7. [Pruebas Automatizadas](#7-pruebas-automatizadas)

---

## 1. Alcance y Cumplimiento del Examen

| Requisito del Examen | Implementación Verificada |
|---|---|
| **API Chatbot AI (Node.js + Express 5 + TypeScript)** | API REST modular en puerto `1003` + panel web con **HeroUI v3** (Chat en Vivo, Productos, Pedidos, Base Vectorial y Configuración dinámica). |
| **Decisión Autónoma (Factor Decisivo)** | **OpenAI Function Calling (`tool_choice: 'auto'`)** con 5 herramientas registradas (`search_knowledge_base`, `list_catalog_products`, `check_order_availability`, `register_customer_order`, `get_customer_order_history`). |
| **Cero menús numerados** | Conversación 100% en lenguaje natural sin opciones tipo *"Elige 1 para..."*. |
| **Saludo inicial obligatorio** | Toda primera interacción inicia con: *"Hola, ¿en qué puedo ayudarte hoy?"*. |
| **Prompting y Respaldo** | Prompt estructurado con control anti-alucinación y defensa contra prompt injection. Si falta información responde: *"Por ahora no cuento con la información que solicitas, pero la consultaré y te responderé en cuanto disponga de los datos necesarios."* |
| **Pedidos multi-producto en MySQL** | Valida stock real en MySQL para múltiples ítems, presenta resumen en `S/`, solicita **nombre completo, celular, dirección y lista final**, y persiste en transacción ACID con bloqueo `ORDER BY id ASC FOR UPDATE` + `CHECK (stock >= 0)`. |
| **Productos sin stock / no listados** | Informa explícitamente que no se tiene stock disponible en este momento. |
| **Base de Datos Vectorial (RAG)** | **LanceDB** (Apache Arrow embebido, con estrategia alternativa **Vectra**) + Embeddings OpenAI (`text-embedding-3-small`, 1536d) o fallback local semántico (384d). |
| **Configuración Dinámica (`.env`) y Multi-Proveedor IA** | Panel **Configuración** con recarga en caliente (`RuntimeLLMProviderProxy` / `RuntimeEmbeddingProviderProxy`) compatible con **OpenAI (`sk-...`)**, **Google Gemini (`AIza...`)**, **Google Vertex AI Express (`AQ....`)**, **Groq (`gsk_...`)**, **OpenRouter (`sk-or-...`)** y cualquier API compatible con OpenAI, envuelto en **`ResilientLLMProvider`** (respaldo automático local + Vector DB + MySQL ante cuota `429`/red). |
| **Meta Messenger Platform (Etapa 2)** | `GET /webhook/messenger` (`hub.challenge` con `timingSafeEqual`), `POST /webhook/messenger` (validación fail-closed `X-Hub-Signature-256` sobre `rawBody`, ACK inmediato `200 EVENT_RECEIVED`, deduplicación por `mid` con caché TTL + MySQL `UNIQUE`), y Send API Graph `v22.0`. |

---

## 2. Diseño de Arquitectura

### 2.1 Diagrama de Componentes (Arquitectura Hexagonal)

```mermaid
flowchart TB
    subgraph Canales["Canales de Entrada (Driving Actors)"]
        M["Usuario Meta Messenger"]
        W["Interfaz Web HeroUI v3 (React 19 + Vite)"]
        R["Cliente REST / Vitest E2E"]
    end

    subgraph Driving["Driving Adapters (src/infrastructure/http)"]
        EX["Express 5 + Helmet CSP + RateLimit + Zod v4"]
        MC["MessengerController (GET Verify / POST HMAC-SHA256)"]
        CC["Chat / Catalog / Knowledge / Settings / Health Controllers"]
    end

    subgraph App["Application Core (src/application)"]
        UC1["ProcessIncomingMessageUseCase"]
        UC2["HandleMessengerWebhookUseCase"]
        UC3["SearchKnowledgeBaseUseCase & IndexKnowledgeBaseUseCase"]
        PR["SystemPromptBuilder"]
        TR["ToolRegistry (5 Herramientas Autónomas)"]
    end

    subgraph Domain["Domain Core (src/domain — 0 Dependencias Externas)"]
        ENT["Product · User · Conversation · Message · Order · Faq"]
        VO["Money (S/) · Channel · ProductMatcher · TextNormalizer"]
    end

    subgraph Driven["Driven Adapters (src/infrastructure)"]
        AI["Runtime Proxies + Factories (OpenAI SDK v7 / Fallback NLU)"]
        VEC["VectorStoreFactory (LanceDB / Vectra)"]
        SQL["MySQLPoolSingleton + 5 Repositorios (TX FOR UPDATE)"]
        CACHE["InMemoryTTLCache (Idempotencia mid O(1))"]
        SEND["MetaMessengerAdapter (Graph API v22.0)"]
    end

    M --> MC
    W --> CC
    R --> CC
    EX --> MC & CC
    MC --> UC2 --> UC1
    CC --> UC1 & UC3
    UC1 --> PR & TR & CACHE
    UC1 & UC2 & UC3 --> Domain
    TR --> SQL & UC3
    UC1 --> AI
    UC3 --> AI & VEC
    UC2 --> SEND --> M
```

### 2.2 Flujo Completo de Comunicación

```mermaid
sequenceDiagram
    autonumber
    participant U as Cliente (Messenger / Web)
    participant API as Express 5 (HMAC / Zod)
    participant UC as ProcessIncomingMessageUseCase
    participant DB as MySQL 8 (Historial/Productos/Pedidos)
    participant AI as OpenAI LLM (Function Calling)
    participant VEC as Base Vectorial (LanceDB RAG)
    participant META as Meta Send API v22.0

    U->>API: Envía mensaje en lenguaje natural
    API->>API: Valida X-Hub-Signature-256 (rawBody) o esquema Zod
    API-->>U: (Meta Webhook) ACK inmediato 200 EVENT_RECEIVED
    API->>UC: Ejecuta caso de uso (userId, channel, message, mid)
    UC->>DB: Upsert usuario + conversación activa + deduplicación (TTL Cache + MySQL)
    UC->>DB: Persiste mensaje entrante y carga últimos 20 mensajes
    UC->>AI: Envía SystemPrompt + Historial + 5 Tools (tool_choice: auto)

    alt Consulta FAQs (horarios, pagos, usos técnicos)
        AI-->>UC: Invoca search_knowledge_base(query)
        UC->>VEC: Embedding + búsqueda coseno top-K
        VEC-->>UC: FAQs relevantes + scores
        UC-->>AI: Resultado JSON de herramienta
    else Solicitud de pedido multi-producto
        AI-->>UC: Invoca check_order_availability(items[])
        UC->>DB: Consulta stock y precios reales en MySQL
        DB-->>UC: Disponibilidad + subtotales + total S/
        UC-->>AI: Resumen estructurado
    else Confirmación con nombre, celular, dirección y lista
        AI-->>UC: Invoca register_customer_order(...)
        UC->>DB: TX ACID (ORDER BY id ASC FOR UPDATE -> descuento stock -> INSERT order + items)
        DB-->>UC: Código PED-YYYYMMDD-XXXXXX
        UC-->>AI: Comprobante confirmado
    end

    AI-->>UC: Respuesta natural coherente (sin menús numerados)
    UC->>DB: Guarda respuesta, toolTraces, tokens y latencia
    UC-->>META: Envía respuesta (mark_seen, typing_off, chunking <= 1950 chars)
    META-->>U: Entrega mensaje al cliente
```

### 2.3 Estructura de Carpetas y Patrones

```text
ferreteria-ai-chatbot-messenger/
├── src/
│   ├── domain/                        # Núcleo de negocio puro (0 dependencias externas)
│   │   ├── constants/                 # Reglas de negocio, catálogo exacto (10) y FAQs (11)
│   │   ├── entities/                  # Product, User, Conversation, Order, Faq
│   │   ├── value-objects/             # Money (S/ en céntimos), Channel
│   │   ├── utils/                     # ProductMatcher, pluralización y normalización léxica
│   │   └── errors/                    # AppError (400/403/404/409/502)
│   ├── application/                   # Casos de uso, prompts y puertos (solo depende de domain/)
│   │   ├── ports/inbound/             # IProcessIncomingMessageUseCase
│   │   ├── ports/outbound/            # Repositorios, LLM, Embeddings, VectorStore, Cache, Messenger
│   │   ├── prompts/                   # SystemPromptBuilder (anti-alucinación / anti-inyección)
│   │   ├── tools/                     # 5 herramientas autónomas + ToolRegistry
│   │   └── use-cases/                 # Conversación, RAG y Webhook Meta
│   ├── infrastructure/                # Adaptadores técnicos (ensamblados en di/container.ts)
│   │   ├── config/                    # ConfigSingleton (Zod v4 + persistencia segura en .env)
│   │   ├── logging/                   # LoggerSingleton (Pino con redacción de secretos)
│   │   ├── cache/                     # InMemoryTTLCache (acotada O(1) para deduplicación)
│   │   ├── database/mysql/            # MySQLPoolSingleton, 001_schema.sql, migrate, seed y 5 repos
│   │   ├── vector/                    # LanceDbVectorStore, VectraVectorStore y VectorStoreFactory
│   │   ├── ai/                        # OpenAI SDK v7, Fallback local, Factories y Runtime Proxies
│   │   ├── messenger/                 # MetaSignatureVerifier (HMAC-SHA256) y MetaMessengerAdapter
│   │   ├── http/                      # Express 5, controllers, middlewares y rutas
│   │   └── di/                        # Composition Root (container.ts)
│   └── main.ts                        # Arranque HTTP en puerto 1003 y shutdown ordenado
├── web/                               # Frontend SPA con React 19 + HeroUI v3 + Tailwind CSS v4 + Vite
│   └── src/                           # AppShell, ChatView, ProductsView, OrdersView, VectorDbView, SettingsView
├── tests/                             # Pruebas unitarias y E2E reales (Vitest + Supertest)
├── docs/                              # Informes técnicos entregables (.pdf y .docx)
├── AGENTS.md                          # Reglas obligatorias de calidad, arquitectura y QA visual
├── .env.example                       # Plantilla limpia de variables de entorno
└── README.md                          # Única documentación general del repositorio
```

**Patrones Aplicados:** `Singleton` (`ConfigSingleton`, `LoggerSingleton`, `MySQLPoolSingleton`), `Factory` (`LLMProviderFactory`, `EmbeddingProviderFactory`, `VectorStoreFactory`), `Strategy` (`ILLMProvider`, `IEmbeddingProvider`, `IVectorStore`, `IChatbotTool`), `Proxy` (`RuntimeLLMProviderProxy`, `RuntimeEmbeddingProviderProxy`), `Repository` (5 repositorios MySQL) e **Inyección de Dependencias**.

### 2.4 Escalabilidad y Seguridad
- **Escalabilidad**: Estado conversacional persistido en MySQL (servidor stateless listo para múltiples réplicas), pool MySQL configurable, procesamiento asíncrono de webhooks Meta y puerto `IVectorStore` desacoplado para migrar a Qdrant/Pinecone sin alterar el dominio.
- **Seguridad**: Consultas SQL parametrizadas, bloqueos pesimistas ordenados (`ORDER BY id ASC FOR UPDATE`) + `CHECK (stock >= 0)`, verificación HMAC-SHA256 fail-closed sobre `rawBody` con `crypto.timingSafeEqual`, validación estricta Zod v4, `Helmet` CSP sin scripts inline, `express-rate-limit` sobre `/api` y `/webhook`, enmascaramiento de secretos en API/logs y defensa contra prompt injection (`<customer_profile_data>`).

---

## 3. Diseño de Base de Datos (MySQL + Base Vectorial)

### 3.1 Esquema Relacional MySQL (`ferreteria_chatbot`)
Definido en [`src/infrastructure/database/mysql/sql/001_schema.sql`](src/infrastructure/database/mysql/sql/001_schema.sql) (`InnoDB`, `utf8mb4_unicode_ci`):

| Tabla | Propósito | Integridad |
|---|---|---|
| `users` | Perfiles por canal (`web`, `messenger`, `api`), `external_id` (PSID), nombre, celular y dirección. | `UNIQUE (channel, external_id)` |
| `products` | Exactamente los **10 productos oficiales** del examen con SKU, categoría, unidad, precio `DECIMAL(10,2)` y stock real. | `UNIQUE (sku)`, `CHECK (stock >= 0)`, `FULLTEXT` |
| `conversations` | Sesiones activas/cerradas y bandera `is_first_interaction` para garantizar el saludo inicial. | `FK user_id -> users.id` |
| `messages` | Historial completo (`user`/`assistant`/`tool`), trazas JSON, tokens, latencia e idempotencia. | `UNIQUE (external_message_id)` |
| `orders` | Pedidos confirmados por el chatbot (`PED-YYYYMMDD-XXXXXX`), datos de entrega y total en `S/`. Inicia vacía (0 pedidos ficticios). | `UNIQUE (order_code)`, `FK user_id` |
| `order_items` | Detalle multi-producto de cada pedido con snapshot de nombre, unidad, precio unitario y subtotal. | `FK order_id`, `FK product_id` |
| `faq_documents` | Fuente relacional de las **11 FAQs oficiales** (`FAQ-01`..`FAQ-11`) sincronizadas con la DB vectorial. | `UNIQUE (faq_code)` |

### 3.2 Base de Datos Vectorial (RAG) y Justificación
- **Qué almacena**: Las **11 Preguntas Frecuentes oficiales** (productos, servicios y horarios) convertidas en embeddings (`text-embedding-3-small` 1536d con OpenAI, o embeddings locales de 384d en modo offline) e indexadas en **LanceDB** (con alternativa **Vectra**).
- **Por qué separar Vector DB y MySQL**: La Base Vectorial recupera información semántica por similitud coseno incluso cuando el usuario usa sinónimos o frases compuestas, mientras MySQL mantiene datos transaccionales mutables (stock exacto, precios, pedidos atómicos ACID e historial).

---

## 4. Diseño de API (Express 5), Errores y Contexto

| Método | Endpoint | Función |
|---|---|---|
| `GET` | `/api/health` | Estado en vivo de MySQL, Base Vectorial, LLM, Embeddings y Meta Messenger. |
| `GET / PUT` | `/api/settings` | Lee (enmascarado) y actualiza dinámicamente `.env` (OpenAI + Meta) recargando en caliente. |
| `POST` | `/api/settings/test-openai` | Verifica conectividad real contra OpenAI API y reporta latencia/modelo. |
| `POST` | `/api/chat/message` | Procesa mensajes con contexto, Function Calling autónomo y persistencia en MySQL. |
| `POST` | `/api/chat/reset` | Reinicia la sesión activa del cliente. |
| `GET` | `/api/chat/conversations` | Lista sesiones activas/recientes por canal (`web` / `messenger`). |
| `GET` | `/api/chat/conversations/:id/messages` | Recupera mensajes y trazas de herramientas de una conversación. |
| `GET / PATCH` | `/api/products` · `/api/products/:id` | Consulta y actualiza el catálogo oficial en MySQL. |
| `GET / POST` | `/api/orders` | Lista pedidos registrados por el chatbot o crea orden transaccional ACID. |
| `GET / POST / DELETE` | `/api/faqs`, `/api/faqs/:id`, `/api/faqs/search`, `/api/faqs/reindex` | Consulta, agrega o elimina conocimiento RAG (auto-reindexando LanceDB) y ejecuta búsqueda vectorial coseno. |
| `GET / POST` | `/webhook/messenger` | Handshake `hub.challenge` y recepción firmada HMAC-SHA256 de Meta Messenger. |
| `POST` | `/api/messenger/simulate` | Simulador local firmado HMAC-SHA256 (deshabilitado con `403` en producción). |

- **Manejo de Errores**: Express 5 propaga rechazos async al middleware global `createErrorHandlerMiddleware`, devolviendo JSON uniforme (`400`, `403`, `404`, `409`, `502`) sin stack traces en producción.
- **Gestión de Contexto**: Identificación por `(channel, external_id)` y ventana configurable de los últimos `CONVERSATION_HISTORY_LIMIT` (`20`) mensajes en MySQL más perfil del cliente e idempotencia por `mid`.

---

## 5. Integración Paso a Paso con Meta Messenger y ngrok (Etapa 2)

### 5.1 Exponer el servidor local en HTTPS (con ngrok o dominio HTTPS)
Meta exige obligatoriamente una URL pública **HTTPS** para el webhook:

- **Opción A — Pruebas locales con `ngrok`:**
  1. Levanta el servidor en el puerto **`1003`** (`npm start`).
  2. En otra terminal, ejecuta:
     ```bash
     ngrok http 1003
     ```
  3. Copia la URL HTTPS generada por ngrok (ejemplo: `https://<tu-subdominio>.ngrok-free.dev`). Tu URL de callback completa será:
     ```text
     https://<tu-subdominio>.ngrok-free.dev/webhook/messenger
     ```
- **Opción B — Servidor HTTPS en producción:**
  Publica el puerto interno `1003` detrás de Nginx o Apache con certificado SSL/TLS (`https://tu-dominio.com/webhook/messenger`).

### 5.2 Configurar la App en Meta for Developers
1. Ingresa a [Meta for Developers — Mis Apps](https://developers.facebook.com/apps/), pulsa **Crear app** → Caso de uso **Otros** (o *Interactuar con clientes en Messenger*) → Tipo **Empresa (Business)**.
2. Agrega y configura el producto **Messenger**.
3. **Paso 1 en Meta — `Configurar webhooks`:**
   - **URL de devolución de llamada:** `https://<tu-dominio-o-ngrok>/webhook/messenger` *(siempre terminando en `/webhook/messenger`)*.
   - **Token de verificación:** el mismo valor de `META_VERIFY_TOKEN` configurado en `.env` (por defecto `ferreteria_verify_token_2026`).
   - Deja **desactivado** el switch *"Adjunta un certificado de cliente a las solicitudes de webhook"*.
   - Pulsa **Verificar y guardar** (el backend responderá `200` devolviendo `hub.challenge`).
4. **Paso 2 en Meta — `Generar tokens de acceso` y suscripciones:**
   - Haz clic en **Conectar** y selecciona tu Página de Facebook (puedes crear una Página de prueba en https://www.facebook.com/pages/create).
   - Pulsa **Generar** para obtener el **`Page Access Token`** (`EAA...`).
   - En la columna **Suscripción al webhook**, haz clic en **Agregar suscripciones**, marca **`messages`** y **`messaging_postbacks`** y pulsa **Confirmar**.
5. **Paso 3 en Meta — Obtener `App Secret`:**
   - Ve a **Configuración de la app → Básica**, pulsa **Mostrar** en **Clave secreta de la app (`App Secret`)** y cópiala.
6. **Paso 4 en el panel web (`http://localhost:1003`):**
   - Entra a **Configuración → Meta Messenger**, pega **App Secret** y **Page Access Token** y pulsa **Guardar** (se guarda en `.env` y aplica en caliente sin reiniciar).
   - *(Opcional)* En **Configuración → API de IA**, pega tu clave de **OpenAI (`sk-...`)**, **Google Gemini AI Studio (`AIza...`)**, **Google Vertex AI Express (`AQ....`)** o **Groq (`gsk_...`)** y pulsa **Probar** y **Guardar**.
7. **Probar en Messenger real:**
   - Abre Messenger con tu cuenta administradora de la app y escríbele a tu Página (por ejemplo `Hola` o `Quiero pedir 2 bolsas de cemento y 1 brocha`).
   - El bot verificará la firma criptográfica `X-Hub-Signature-256`, responderá en Messenger con negritas nativas (`*texto*`) y registrará la conversación (`MESSENGER`) y pedidos en MySQL en tiempo real.

**Enlaces oficiales de referencia:**
- Meta Apps: https://developers.facebook.com/apps/
- Webhooks Messenger: https://developers.facebook.com/docs/messenger-platform/webhooks
- Send API (Graph v22.0): https://developers.facebook.com/docs/messenger-platform/send-api
- OpenAI API Keys: https://platform.openai.com/api-keys
- Google Gemini AI Studio Keys (capa gratuita): https://aistudio.google.com/apikey
- ngrok (túnel HTTPS local): https://ngrok.com/download
- HeroUI React v3 Docs: https://heroui.com/en/docs/react/getting-started

---

## 6. Instalación y Ejecución Rápida (Comandos)

### Requisitos previos
- **Node.js v22+ LTS** (probado en `v24.19.0`)
- **MySQL 8.0+** en ejecución

### 1) Instalar dependencias (Backend + Frontend HeroUI v3)
```bash
npm run setup
```
*(Equivalente a `npm install && npm --prefix web install`. El frontend utiliza HeroUI v3 instalado con `npm install @heroui/react @heroui/styles tailwindcss @tailwindcss/vite`.)*

### 2) Configurar variables de entorno
```bash
cp .env.example .env
```
Edita las credenciales MySQL en `.env` (puedes ingresar `OPENAI_API_KEY` y los tokens de Meta en `.env` o directamente desde la pestaña **Configuración** de la interfaz web).

### 3) Compilar y levantar en puerto `1003` (precarga automática al primer inicio)
```bash
npm run build
npm start
```
> Al arrancar por primera vez, el servidor aplica automáticamente las migraciones MySQL (`001_schema.sql`), precarga los **10 productos** y **11 FAQs oficiales**, e indexa la **Base de Datos Vectorial LanceDB** para que el evaluador pueda probarlo de inmediato. *(También dispones de `npm run db:setup` si deseas ejecutarlo manualmente).*

Abre **`http://localhost:1003`** en tu navegador. Rutas directas disponibles:
- `/chat` — Chat en Vivo con Function Calling autónomo e historial de sesiones Web/Messenger
- `/productos` — Catálogo oficial de 10 productos en MySQL con control de stock
- `/pedidos` — Pedidos multi-producto registrados por el chatbot
- `/base-vectorial` — Base de conocimiento RAG en LanceDB (permite agregar nuevo conocimiento con auto-reindexación)
- `/configuracion` — Configuración dinámica (`.env`) de APIs de IA (OpenAI / Google Gemini / Groq / OpenRouter) y Meta Messenger

### Modo desarrollo (recarga en vivo)
```bash
# Terminal 1: API Express 5 (puerto 1003)
npm run dev

# Terminal 2: Frontend Vite + HeroUI v3 (proxy automático a :1003)
npm run dev:web
```

---

## 7. Pruebas Automatizadas

```bash
npm run typecheck   # Verificación estricta TypeScript (backend + frontend HeroUI)
npm run build       # Compilación completa (dist/ + public/)
npm test            # 18 pruebas unitarias y E2E reales (MySQL + LanceDB + Meta HMAC)
```

Las pruebas E2E limpian automáticamente sus registros sintéticos al finalizar (`afterAll`), manteniendo MySQL limpio con los 10 productos y 11 FAQs oficiales del examen.
