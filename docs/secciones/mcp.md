# MCP de Areben — ficha

La puerta por la que Claude consulta y carga en el monitor (`/api/mcp`, `api/_mcp.js`). Bruno, 29-dic-2026: «ir sumando claves, y
permisos segun cada persona … desde aca sabemos quien es ese usuario y que hace».

- 🔑 **Una clave por persona** (`mcp_clave`, base de BDI): permisos, cada uno con SUS marcas (`lib/mcp/claves.core.js`), y vencimiento. Se guarda el hash.
  ⛔ Es el token `erk_` del ERP: ése es de una app y de UN negocio; una persona mira varias marcas y además carga.
- 🔴 **Se carga, ⛔ se edita**: `insert` y nunca `upsert` (`_solicitudes.js` sí pisa la del mismo id). Lo cuida `tests/mcp.test.ts`.
- 🔴 **Todo se anota ANTES de hacerse** (`mcp_registro`); si ⛔ se puede anotar, ⛔ se hace.
- **Cargar son dos pasos**: preparar guarda un borrador y lo muestra; confirmar carga ESE borrador (1 hora, sólo con la misma clave).
- La solicitud es el mismo documento que arma `NuevaPos.tsx` (comparado en `tests/mcp-solicitud-fotos.test.ts`) + `via: 'mcp'`.
  El lado se decide con prioridad Depósito: ⛔ lee `prioridadRetiro` de Reposición (sólo importa si hay en los dos lados).
- Stock = `listaDeStock` (el Disponible de ERP › Stock); ventas = `ventasPorProducto`. ⛔ Salen plata, costos ni clientes.
- **Sumar una herramienta**: una entrada en `HERRAMIENTAS` con su permiso; a quien ya tiene clave se le suma con `cambiar`, ⛔ hace falta otra. Si escribe: preparar + confirmar.
- Claves: `node scripts/mcp-clave.mjs crear|cambiar|baja|lista|registro`. Tablas: `node scripts/apply-mcp.mjs` (antes de publicar).
