# Backoffice — Patoapp

Herramienta web local para que los desarrolladores puedan gestionar beneficios y ubicaciones de merchants directamente sobre Supabase.

## Levantar localmente

```bash
# Desde la raíz del repo
cd backoffice
npm install

# Copiar variables de entorno (solo la primera vez)
cp .env.example .env
# Editar .env con los valores del .env.local del repo raíz:
#   VITE_SUPABASE_URL  →  EXPO_PUBLIC_SUPABASE_URL
#   VITE_SUPABASE_ANON_KEY  →  EXPO_PUBLIC_SUPABASE_ANON_KEY
#   VITE_LOCATION_PIPELINE_SECRET  →  LOCATION_PIPELINE_SECRET

npm run dev
# Abre http://localhost:5173
```

Loguearse con el email de desarrollador (el acceso de escritura está protegido por RLS en Supabase).

## Funcionalidades

- **Beneficios**: buscar, editar, crear manualmente y eliminar beneficios
- **Ubicaciones**: editar dirección, nombre de local y coordenadas (con mapa arrastrable) de los merchants
- **Pipeline**: publicar beneficios pendientes, regenerar descripciones IA y actualizar ubicaciones scrapeadas
- **Notificaciones**: campañas manuales con el mismo texto para todos y notificaciones personalizadas (un beneficio por persona según interés y comunas), con vista previa y confirmación de la cantidad de destinatarios antes de enviar. Una campaña manual puede anunciar una campaña in-app activa: al tocar la push, la app muestra ese modal en vez de navegar. Se guarda como borrador, se puede probar en la cuenta propia y se aprueba por versión antes de enviarse; un borrador o una campaña aprobada se cancela desde el historial ([catálogo de capacidades](https://github.com/matiaszenteno/patoapp/blob/main/docs/campaign-capabilities.md))
- **Campañas**: calendario mensual de campañas de emisores (reservadas y enviadas), cupos de cada plan, créditos disponibles y tope mensual. Desde una campaña se redacta la notificación, se prueba en la cuenta propia y se envía con confirmación. Nada sale solo en la fecha agendada
- **Contratos**: registro interno de los planes de comercios y emisores (plan, vigencia, logo, color, precio y notas), con vista previa del pin del mapa, y créditos de campañas por emisor. No reemplaza el documento firmado
- **Reportes**: totales del mes para cada emisor con plan Estratégico (detallado) o Preferente (básico), listos para imprimir o guardar como PDF. Nunca muestra grupos de menos de 10 personas. Los calcula `patoapp-scrapers`
- **Consentimiento OAuth** (`/oauth/consent`): pantalla donde un admin aprueba que un cliente de chat (MCP de campañas) actúe con su sesión ([campaigns-mcp.md](https://github.com/matiaszenteno/patoapp/blob/main/docs/campaigns-mcp.md))

## Acceso autorizado

Solo los siguientes emails tienen permisos de escritura (definido en la función `is_developer_email()` de Supabase):

- c.mansillabrito@gmail.com
- nicolas.canalespm@gmail.com
- cristobal.a.garridov@gmail.com

Para agregar un nuevo desarrollador: actualizar el array en la función SQL y en la migración `supabase/migrations/20260519000001_backoffice_rls.sql`.

## Contratos de operación

- [Comparación básica de beneficios](docs/reconciliation-contract.md): alcance, evidencia, denominadores y filtros del backoffice.
