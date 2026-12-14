# CLAUDE.md

App "locaciones": React + Vite (PWA) sobre Supabase. Producción: locaciones.vercel.app.
Esquema, funciones y permisos de la base: `SCHEMA.md` (mantenerlo al día con cada migración).

## Cómo se trabaja

- Se commitea y se pushea directo a `main`, cuando se pide.
- Migraciones en `supabase/migrations/` (con `begin;` / `commit;`); se aplican a la base con la herramienta MCP de Supabase.
- Antes de aplicar, probar en una transacción que termina en `raise exception` con los resultados (así se deshace todo). Las obiras de prueba usan ids 999901 en adelante para no gastar la secuencia `Obiras_id_seq`.
- Antes de commitear: `npx eslint` sobre lo tocado y `npm run build`.
- No van al repo: los `.docx` del procedimiento PO-MS-0XX ni los `.xml` / `.mpp` de los cronogramas.

## Obiras (Gestión industrial › TPS › Obiras)

"Obiras" es el nombre de la sección, no es un error de "Obras". Procedimiento: PO-MS-0XX "Carga y gestión de Obiras".
Código: `src/obiras.js` (reglas y constantes), `src/drawers/ObiraDrawer.jsx` (formulario), `src/views/ObirasView.jsx` (tablero).
Las reglas viven en la base (funciones `security definer`); `src/obiras.js` repite la cuenta solo para mostrarla. Si se cambia una, cambiar las dos.

### Flujo de estado: Figura 7 del procedimiento (diagrama revisado)

Desde la migración `20261211190000_obiras_flujo_figura7.sql` la app sigue el diagrama:

1. **Etapas**, en este orden: 1 Alta del ítem, 2 Contención (acción inmediata), 3 Repeticiones, 4 Análisis, 5 Causa raíz, 6 Respuesta rápida, 7 Solución (contramedidas definitivas). Antes eran 2 Repeticiones y 3 Contención.
2. **Sin "Sin iniciar"**: al aprobarla, la obira pasa directo a **En proceso**.
3. **"En verificación" es un estado**: con todas las contramedidas definitivas implementadas y sin repetirse después de implementarlas (`obira_estado_gestion` en la base, `estadoGestion` en `src/obiras.js`). Vuelve a En proceso si se agrega una contramedida, se desmarca una implementada o el problema se repite después de la implementación.

Estados: En aprobación → En proceso ↔ En verificación → Finalizada, o En aprobación → Rechazada. Ninguno se elige a mano.

**Rechazada es final** (desde `20261214120000_obiras_rechazada_cerrada.sql`): no se corrige ni se reenvía a aprobación, ni siquiera un admin (`guardar_obira` lo rechaza). Si el problema sigue, se carga una obira nueva. Un admin la puede eliminar.

### Verificación de eficacia (PO-MS-0XX 5.8.2)

- **Frecuencia de repetición (F)**: días entre la fecha de ocurrencia y la fecha de la **última** repetición (no es un promedio). Sin repeticiones, F = 0.
- **Período de verificación**: si F es mayor a 3 meses, el período es F; si es menor o igual a 3 meses (o 0), son 3 meses. Los 3 meses se cuentan en meses calendario sobre las fechas de F: 01/06 → 01/09 son 3 meses justos, así que el período es 3 meses.
- **Empieza** el día en que quedó implementada la última contramedida definitiva (`ObirasAcciones.implementada_at`, lo pone un trigger), o el de la última reapertura si es posterior.
- **Si se repite durante el período**, vuelve a En proceso (revisar la causa raíz y las contramedidas). Si no se repite, pasa sola a **Finalizada**: lo hace `finalizar_obiras_verificadas`, que corre pg_cron todos los días a las 00:10 de Argentina.
- **Finalizada no se marca a mano**: no hay botón, y la base lo rechaza. Quien cargó la obira o un admin pueden reabrirla.
