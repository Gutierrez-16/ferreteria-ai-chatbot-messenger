import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ quiet: true });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(1003),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_NAME: z.string().min(1).default('Ferretería El Constructor AI'),
  TRUST_PROXY: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_]+$/, { error: 'DB_NAME solo puede contener letras, números y guion bajo' })
    .default('ferreteria_chatbot'),
  DB_USER: z.string().min(1).default('ferreteria_user'),
  DB_PASSWORD: z.string().default('ferreteria123'),
  DB_SSL: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),

  AI_PROVIDER: z
    .enum(['auto', 'openai', 'google', 'groq', 'openrouter', 'custom', 'fallback'])
    .default('auto'),
  OPENAI_API_KEY: z.string().optional().default(''),
  AI_BASE_URL: z.string().optional().default(''),
  AI_CHAT_MODEL: z.string().optional().default(''),
  OPENAI_CHAT_MODEL: z.string().min(1).default('gpt-4o-mini'),
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
  OPENAI_TEMPERATURE: z.coerce.number().min(0).max(1).default(0.2),
  OPENAI_MAX_TOOL_ITERATIONS: z.coerce.number().int().min(1).max(10).default(5),

  VECTOR_STORE_DRIVER: z.enum(['auto', 'lancedb', 'vectra']).default('auto'),
  VECTOR_DATA_DIR: z.string().min(1).default('./data/vector-store'),
  VECTOR_TOP_K: z.coerce.number().int().min(1).max(10).default(4),
  VECTOR_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.32),

  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, { error: 'META_GRAPH_API_VERSION debe tener formato v22.0' })
    .default('v22.0'),
  META_VERIFY_TOKEN: z.string().min(1).default('ferreteria_verify_token_2026'),
  META_APP_SECRET: z.string().optional().default(''),
  META_PAGE_ACCESS_TOKEN: z.string().optional().default(''),
  META_ENFORCE_SIGNATURE: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),
  META_WEBHOOK_ENABLED: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),
  META_WEBHOOK_ID: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{0,64}$/, { error: 'META_WEBHOOK_ID inválido' })
    .optional()
    .default(''),

  CONVERSATION_HISTORY_LIMIT: z.coerce.number().int().min(4).max(100).default(20),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).default(120),
  CORS_ORIGIN: z.string().default(''),
});

const ALLOWED_RUNTIME_ENV_KEYS = new Set<string>([
  'APP_NAME',
  'AI_PROVIDER',
  'OPENAI_API_KEY',
  'AI_BASE_URL',
  'AI_CHAT_MODEL',
  'OPENAI_CHAT_MODEL',
  'OPENAI_EMBEDDING_MODEL',
  'OPENAI_TEMPERATURE',
  'META_GRAPH_API_VERSION',
  'META_VERIFY_TOKEN',
  'META_APP_SECRET',
  'META_PAGE_ACCESS_TOKEN',
  'META_ENFORCE_SIGNATURE',
  'META_WEBHOOK_ENABLED',
  'META_WEBHOOK_ID',
]);

export type AppConfig = z.infer<typeof EnvSchema> & {
  readonly resolvedVectorDataDir: string;
};

/**
 * Singleton Pattern: garantiza una única configuración validada con Zod en toda la app
 * y permite persistir cambios controlados de configuración desde el panel de Configuración.
 */
export class ConfigSingleton {
  private static instance: AppConfig | null = null;
  private static persistQueue: Promise<unknown> = Promise.resolve();

  private constructor() {}

  static getInstance(): AppConfig {
    if (!ConfigSingleton.instance) {
      const parsed = EnvSchema.safeParse(process.env);
      if (!parsed.success) {
        const formatted = parsed.error.issues
          .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
          .join('; ');
        throw new Error(`Configuración de entorno inválida: ${formatted}`);
      }

      // En producción, la validación de firma HMAC de Meta es siempre obligatoria (fail-closed)
      const enforcedMetaSig =
        parsed.data.NODE_ENV === 'production' ? true : parsed.data.META_ENFORCE_SIGNATURE;

      ConfigSingleton.instance = {
        ...parsed.data,
        META_ENFORCE_SIGNATURE: enforcedMetaSig,
        resolvedVectorDataDir: path.resolve(process.cwd(), parsed.data.VECTOR_DATA_DIR),
      };
    }

    return ConfigSingleton.instance;
  }

  static resetForTesting(): void {
    ConfigSingleton.instance = null;
  }

  static persistAndReload(updates: Record<string, string>): Promise<AppConfig> {
    const task = ConfigSingleton.persistQueue.then(() => ConfigSingleton.persistAndReloadUnlocked(updates));
    ConfigSingleton.persistQueue = task.catch(() => undefined);
    return task;
  }

  private static async persistAndReloadUnlocked(updates: Record<string, string>): Promise<AppConfig> {
    const sanitizedUpdates: Record<string, string> = {};
    for (const [key, val] of Object.entries(updates)) {
      if (!ALLOWED_RUNTIME_ENV_KEYS.has(key)) {
        throw new Error(`Variable de entorno no modificable por API: ${key}`);
      }
      sanitizedUpdates[key] = val.replace(/[\r\n]/g, '');
    }

    const rawEnvPath = path.resolve(process.cwd(), '.env');
    const envPath = await fs.realpath(rawEnvPath).catch(() => rawEnvPath);
    let existing = '';
    try {
      existing = await fs.readFile(envPath, 'utf8');
    } catch {
      existing = '';
    }

    const lines = existing ? existing.split(/\r?\n/) : [];
    const seen = new Set<string>();
    const updatedLines = lines.map((line) => {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
      if (!match?.[1]) return line;
      const key = match[1];
      if (Object.prototype.hasOwnProperty.call(sanitizedUpdates, key)) {
        seen.add(key);
        return `${key}=${sanitizedUpdates[key] ?? ''}`;
      }
      return line;
    });

    for (const [key, safeVal] of Object.entries(sanitizedUpdates)) {
      process.env[key] = safeVal;
      if (!seen.has(key)) {
        updatedLines.push(`${key}=${safeVal}`);
      }
    }

    const finalContent = `${updatedLines.filter((l, i, arr) => i < arr.length - 1 || l !== '').join('\n')}\n`;
    const tmpPath = `${envPath}.tmp.${process.pid}.${Date.now()}`;
    await fs.writeFile(tmpPath, finalContent, { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.chmod(tmpPath, 0o600);
    } catch {
      // En Windows chmod POSIX puede no aplicar; en Linux garantiza 0600 estricto
    }
    await fs.rename(tmpPath, envPath);

    ConfigSingleton.instance = null;
    return ConfigSingleton.getInstance();
  }
}
