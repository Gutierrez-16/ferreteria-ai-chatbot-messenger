# Reglas Obligatorias de Calidad, Arquitectura y Revisión de Interfaces (AGENTS.md)

Estas reglas aplican a cualquier agente o desarrollador que modifique código, endpoints, prompts, bases de datos o interfaz gráfica en este repositorio.

## 1. Integridad Arquitectónica (Hexagonal + SOLID + DRY)
- Respetar estrictamente la dirección de dependencias:
  - `src/domain/` no debe importar nada de `application/`, `infrastructure/` ni librerías externas (`express`, `mysql2`, `openai`, `@lancedb/lancedb`).
  - `src/application/` solo depende de `src/domain/` y de sus propios puertos (`ports/`).
  - `src/infrastructure/` implementa los adaptadores concretos y se ensambla únicamente en `src/infrastructure/di/container.ts`.
- Evitar duplicación de lógica (DRY): reutilizar utilidades compartidas, esquemas Zod, componentes UI y fábricas.
- Aplicar explícitamente los patrones de diseño documentados: **Singleton**, **Factory**, **Strategy**, **Repository** e **Inyección de Dependencias**.

## 2. Reglas de Negocio del ChatBot Ferretero (Cero Regresiones)
- **Saludo inicial obligatorio**: Toda primera interacción con un cliente nuevo debe comenzar con `"Hola, ¿en qué puedo ayudarte hoy?"`.
- **Prohibido usar menús numerados**: Nunca generar opciones tipo `"Elige 1 para... o 2 para..."`. El bot debe conversar en lenguaje natural y decidir autónomamente qué herramientas consultar.
- **Respaldo ante falta de información**: Si no hay información suficiente en FAQs ni catálogo, responder: `"Por ahora no cuento con la información que solicitas, pero la consultaré y te responderé en cuanto disponga de los datos necesarios."`
- **Stock y pedidos multi-producto**: Verificar siempre disponibilidad real en MySQL antes de confirmar, mostrar resumen detallado con precios en `S/` y solicitar nombre, celular, dirección y lista final de productos antes de registrar la transacción ACID con descuento de stock (`SELECT ... FOR UPDATE`).

## 3. Revisión Obligatoria de Pantallas, Vistas y Peticiones (Cero Errores)
- Después de modificar cualquier vista, componente o endpoint, **verificar realmente** cada vista afectada y cada petición HTTP; nunca asumir que compilar TypeScript o pasar un test unitario es suficiente.
- Inspeccionar visualmente en navegador real (`http://localhost:1003`) cuando esté disponible:
  - **Temas Claro y Oscuro**: comprobar contraste, bordes, iconos, badges, inputs, estados activos, deshabilitados y de error.
  - **Responsive**: verificar vistas en escritorio (1280px+) y móvil (390px) sin recortes, desbordamientos horizontales ni superposición de controles o botones.
  - **Interacción real**: probar envío de mensajes en el chat, trazas de herramientas autónomas, actualización en vivo de stock y pedidos, búsqueda semántica vectorial y simulador firmado de Meta Messenger.
  - **Cero errores**: confirmar 0 errores en consola del navegador (`console.error`), 0 excepciones no capturadas y 0 peticiones fallidas inesperadas (`4xx`/`5xx`).
- Si un componente compartido cambia, revisar todas las vistas donde se renderiza.

## 4. Seguridad, Limpieza y Control de Repositorio
- **Un único `README.md`**: Solo debe existir el `README.md` general en la raíz del proyecto. No crear archivos `README.md` adicionales en subcarpetas.
- **Cero archivos basura o temporales**: Eliminar inmediatamente cualquier script temporal, archivo de prueba suelto o artefacto intermedio antes de finalizar.
- **Cero secretos o credenciales en Git**: Nunca versionar `.env`, claves de API ni tokens de Meta.
- Validar toda entrada HTTP con Zod, usar consultas SQL parametrizadas y validar `X-Hub-Signature-256` con `crypto.timingSafeEqual`.
