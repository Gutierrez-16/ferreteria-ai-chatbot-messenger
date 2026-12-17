# ChatBot Inteligente para Atención al Cliente en Ferretería

API conversacional inteligente con **Node.js, Express 5, TypeScript, MySQL 8, Base Vectorial LanceDB (RAG), OpenAI / Google Gemini** e integración bidireccional con **Meta Messenger** y panel web en **React 19 + HeroUI v3**.

---

## Instalación y Ejecución Rápida

### Requisitos
- **Node.js 22+** (probado en Node 24 LTS)
- **MySQL 8+** en ejecución

### 1) Clonar e instalar dependencias
```bash
git clone https://github.com/Gutierrez-16/ferreteria-ai-chatbot-messenger.git
cd ferreteria-ai-chatbot-messenger
npm install
npm --prefix web install
```

### 2) Crear el archivo `.env` (copiar y pegar)
- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```
- **Linux / macOS / Git Bash:**
  ```bash
  cp .env.example .env
  ```
Abre `.env` y configura únicamente los datos de tu base de datos **MySQL** (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`). Todo lo demás funciona con valores listos para arrancar y las claves de IA / Meta también se pueden configurar desde `/configuracion`.

### 3) Compilar y levantar el proyecto (puerto `1003`)
```bash
npm run build
npm start
```

> **Precarga automática al primer inicio:** al arrancar por primera vez, el sistema crea automáticamente las 10 tablas en MySQL (incluyendo autenticación JWT), inserta los **10 productos oficiales** del catálogo, carga las **11 preguntas frecuentes (FAQs)** e indexa la base de datos vectorial **LanceDB**.

Abre **`http://localhost:1003`** en tu navegador:
1. **Registro inicial (`/registro`) e Inicio de sesión (`/login`, layout independiente):** al primer ingreso creas tu cuenta administradora y el sistema te redirige automáticamente a `/login` para autenticarte con tu usuario y contraseña.
2. **Panel Principal (tras iniciar sesión):**
   - `/chat` — Chat en vivo con sesiones `WEB` y `MESSENGER` y trazas de herramientas autónomas
   - `/productos` — Catálogo de 10 productos en soles (`S/`) con stock en tiempo real
   - `/pedidos` — Pedidos multi-producto registrados con transacción ACID
   - `/base-vectorial` — 11 FAQs indexadas en LanceDB, prueba semántica RAG y botón **+ Agregar conocimiento**
   - `/configuracion` — Configuración en caliente de API Key de IA, credenciales de Meta Messenger y generación dinámica de la URL de **Webhook de Meta** (`/webhook/messenger/<id-dinamico>`)

### Modo desarrollo (recarga automática)
```bash
# Terminal 1 — Backend API (puerto 1003)
npm run dev

# Terminal 2 — Frontend Vite + HeroUI v3 (proxy automático a :1003)
npm run dev:web
```

---

## Integración con Meta Messenger (con `ngrok`)

1. Con el servidor levantado en el puerto `1003`, expón una URL HTTPS pública en puerto estándar `443` (Meta exige HTTPS puerto `443` con dominio público; p. ej. `ngrok`):
   ```bash
   ngrok http 1003
   ```
2. Inicia sesión en `/login`, abre `/configuracion` → **Meta Messenger**, activa el interruptor **Habilitar Webhook de Meta Messenger** (esto genera automáticamente tu URL dinámica única `https://<tu-dominio>/webhook/messenger/wh_...` con botón **Copiar** y **Nueva URL**), pega tu **Verify Token**, **App Secret** y **Page Access Token**, y pulsa **Guardar**.
3. En [Meta for Developers](https://developers.facebook.com/apps/), crea una app de tipo **Empresa (Business)**, agrega **Messenger** y configura:
   - **Webhooks:** pega exactamente la URL dinámica generada (`https://<tu-dominio>/webhook/messenger/wh_...`) y el mismo `META_VERIFY_TOKEN`, luego pulsa **Verificar y guardar**.
   - **Tokens de acceso:** conecta tu Página de Facebook, genera el **`Page Access Token`** y suscribe el campo **`messages`** (y `messaging_postbacks`).
   - **Clave secreta (`App Secret`):** cópiala desde **Configuración de la app → Básica**.
4. En `/configuracion` → **API de IA**, pega tu **API Key de IA** (OpenAI `sk-...`, Google Gemini `AIza...` / `AQ....`, Groq `gsk_...` u OpenRouter `sk-or-...`) y pulsa **Guardar**.

---

## Arquitectura y Estructura del Proyecto

El backend sigue **Arquitectura Hexagonal (Ports & Adapters)** con principios **SOLID / DRY** y patrones **Singleton, Factory, Strategy, Proxy, Decorator, Repository e Inyección de Dependencias**:

```mermaid
flowchart TB
    W["Chat Web (HeroUI v3)"] --> API["Express 5 (Helmet · CORS · RateLimit · Zod · AdminAuth)"]
    M["Meta Messenger (Webhook HTTPS + HMAC)"] --> API
    API --> APP["Application Core (ProcessIncomingMessage + SystemPrompt + 5 Tools Autónomas)"]
    APP --> DOM["Domain Core (0 Dependencias Externas)"]
    APP --> SQL["MySQL 8 (10 tablas · TX ACID FOR UPDATE)"]
    APP --> VEC["LanceDB Vector DB (RAG 11+ FAQs)"]
    APP --> AI["IA Multi-Proveedor (OpenAI / Gemini + Respaldo Local)"]
    APP --> META["Meta Send API v22.0"]
```

```text
├── .env.example                 # Plantilla rápida (solo configura MySQL para empezar)
├── src/
│   ├── domain/                  # Entidades, Money (S/), reglas de negocio, 10 productos y 11 FAQs
│   ├── application/             # Casos de uso, SystemPromptBuilder, puertos y 5 herramientas autónomas
│   ├── infrastructure/          # MySQL, LanceDB/Vectra, proveedores IA, Meta Messenger, Express 5, Seguridad y DI
│   └── main.ts                  # Arranque en puerto 1003 con precarga automática y shutdown ordenado
├── web/                         # SPA React 19 + HeroUI v3 + Tailwind CSS v4 (compila a public/)
└── tests/                       # Pruebas unitarias y E2E con Vitest + Supertest
```

---

## Base de Datos (MySQL + Base Vectorial)

- **MySQL 8 (10 tablas):** `users`, `products` (10 productos con `CHECK stock >= 0`), `conversations`, `messages` (historial contextual de 16 mensajes e idempotencia por `mid`), `orders` + `order_items` (registro atómico con `ORDER BY id ASC FOR UPDATE`), `faq_documents`, y `admin_users` + `admin_sessions` + `app_keys` (registro único inicial con hash `scrypt`, firma JWT `HS256` y revocación por `jti`).
- **LanceDB (Base Vectorial RAG):** indexa las 11 FAQs sobre productos, servicios y horarios (más cualquier conocimiento nuevo agregado desde `/base-vectorial`) para búsqueda por similitud coseno en lenguaje natural, manteniendo precios y stock siempre en tiempo real desde MySQL.

---

## Endpoints API REST y Webhook

| Método y Ruta | Acceso | Descripción |
|---|---|---|
| `GET /api/auth/status` · `POST /api/auth/register` · `login` · `logout` | Público | Registro único inicial, emisión de Access Token JWT (`HS256`) y cierre de sesión con revocación |
| `GET /api/health` | Público | Estado de salud de MySQL y LanceDB |
| `GET /webhook/messenger/:webhookId` · `POST /webhook/messenger/:webhookId` | Meta (URL dinámica generada en `/configuracion`) | Handshake oficial y recepción firmada con `X-Hub-Signature-256`; no expone ruta estática ni muestra `Forbidden` en navegador |
| `POST /api/chat/message` · `reset` · `GET /api/chat/conversations*` | JWT Bearer | Chat autónomo, reinicio y auditoría de sesiones `WEB` y `MESSENGER` |
| `GET/PATCH /api/products` · `GET/POST /api/orders` | JWT Bearer | Catálogo de 10 productos y registro de pedidos multi-producto ACID |
| `GET/POST/DELETE /api/faqs` · `search` · `reindex` | JWT Bearer | Base vectorial RAG (protege las 11 FAQs base) |
| `GET/PUT /api/settings` · `POST /api/settings/test-openai` | JWT Bearer | Configuración en caliente (`.env` atómico `0600`), activación del webhook y prueba de IA |

---

## Seguridad y Pruebas Automatizadas

- **Seguridad aplicada:** layout separado de registro inicial único y login (`/registro`, `/login`) con hash `scrypt` + sal aleatoria, **Access Token JWT firmado `HS256`** (`Authorization: Bearer`, revocable en `admin_sessions`), webhook de Meta deshabilitado por defecto hasta activar desde `/configuracion`, defensa SSRF y anti-exfiltración de API Keys, validación inmutable `X-Hub-Signature-256` en producción, escritura atómica `chmod 600` sobre `.env`, CORS estricto, Helmet CSP y rate limiting diferenciado.
- **Ejecutar pruebas (23 pruebas unitarias, E2E y de seguridad):**
  ```bash
  npm test
  ```
