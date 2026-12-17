import { buildApplicationContainer } from './infrastructure/di/container.js';

async function bootstrap(): Promise<void> {
  const container = await buildApplicationContainer({ autoBootstrapData: true });
  const { config, logger, app, shutdown } = container;

  const server = app.listen(config.PORT, config.HOST, () => {
    logger.info(
      {
        port: config.PORT,
        host: config.HOST,
        env: config.NODE_ENV,
        url: `http://localhost:${config.PORT}`,
        webhook: `http://localhost:${config.PORT}/webhook/messenger`,
      },
      `Servidor ${config.APP_NAME} activo en puerto ${config.PORT}`
    );
  });

  const gracefulShutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Iniciando apagado controlado del servidor...');
    server.close(async () => {
      await shutdown();
      logger.info('Servidor y pool MySQL cerrados correctamente.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('Error fatal al iniciar el servidor:', error);
  process.exit(1);
});
