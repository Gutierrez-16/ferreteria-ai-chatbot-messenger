import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_SEED } from '../../../domain/constants/catalog-seed.js';
import { FAQ_SEED } from '../../../domain/constants/faq-seed.js';
import { LoggerSingleton } from '../../logging/pino.logger.js';
import { MySQLPoolSingleton } from './mysql-connection.singleton.js';

export async function runSeed(options: { resetStock?: boolean } = {}): Promise<void> {
  const pool = MySQLPoolSingleton.getPool();
  const logger = LoggerSingleton.getInstance();

  for (const item of CATALOG_SEED) {
    const updateClause = options.resetStock
      ? 'name = VALUES(name), description = VALUES(description), category = VALUES(category), unit = VALUES(unit), price = VALUES(price), stock = VALUES(stock), is_active = 1'
      : 'name = VALUES(name), description = VALUES(description), category = VALUES(category), unit = VALUES(unit), price = VALUES(price), is_active = 1';

    await pool.execute(
      `INSERT INTO products (sku, name, description, category, unit, price, stock, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE ${updateClause}`,
      [item.sku, item.name, item.description, item.category, item.unit, item.price, item.stock]
    );
  }

  for (const faq of FAQ_SEED) {
    await pool.execute(
      `INSERT INTO faq_documents (faq_code, category, question, answer)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         category = VALUES(category),
         question = VALUES(question),
         answer = VALUES(answer)`,
      [faq.faqCode, faq.category, faq.question, faq.answer]
    );
  }

  logger.info(
    { productsSeeded: CATALOG_SEED.length, faqsSeeded: FAQ_SEED.length },
    'Datos iniciales (catálogo y FAQs) sincronizados en MySQL'
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const resetStock = process.argv.includes('--reset-stock');
  runSeed({ resetStock })
    .then(async () => {
      await MySQLPoolSingleton.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error ejecutando seed MySQL:', err);
      await MySQLPoolSingleton.close();
      process.exit(1);
    });
}
