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
- **Revisión de ubicaciones** (`/ubicaciones`): prepara tandas para que cada persona las resuelva en su propia sesión de Claude, comprueba los puntos en OpenStreetMap y publica sólo lo que alguien aprueba después de compararlo con Google Maps. Contrato en [`locations.md`](https://github.com/matiaszenteno/patoapp-scrapers/blob/main/docs/locations.md#propuestas-desde-openstreetmap)
- **Pipeline**: publicar beneficios pendientes, regenerar descripciones IA y actualizar ubicaciones scrapeadas
- **Notificaciones**: campañas manuales con el mismo texto para todos y notificaciones personalizadas (un beneficio por persona según interés y comunas), con vista previa y confirmación de la cantidad de destinatarios antes de enviar. Una campaña manual puede anunciar una campaña in-app activa: al tocar la push, la app muestra ese modal en vez de navegar. Se guarda como borrador, se puede probar en la cuenta propia y se aprueba por versión antes de enviarse; un borrador o una campaña aprobada se cancela desde el historial ([catálogo de capacidades](https://github.com/matiaszenteno/patoapp/blob/main/docs/campaign-capabilities.md)). La pestaña **Programadas** crea reglas semanales de personalizadas (días, hora de Chile, audiencia y límites; revisión previa o envío automático si pasa los límites), las aprueba por versión, pausa y archiva, muestra las próximas horas y las ocurrencias, y tiene el interruptor general; una campaña manual también se puede programar para una hora ([contrato](https://github.com/matiaszenteno/patoapp-scrapers/blob/main/docs/notification-personalization.md#programadas))
- **Consentimiento OAuth** (`/oauth/consent`): pantalla donde un admin aprueba que un cliente de chat (MCP de campañas) actúe con su sesión ([campaigns-mcp.md](https://github.com/matiaszenteno/patoapp/blob/main/docs/campaigns-mcp.md))

## Acceso autorizado

Solo los siguientes emails tienen permisos de escritura (definido en la función `is_developer_email()` de Supabase):

- c.mansillabrito@gmail.com
- nicolas.canalespm@gmail.com
- cristobal.a.garridov@gmail.com

Para agregar un nuevo desarrollador: actualizar el array en la función SQL y en la migración `supabase/migrations/20260519000001_backoffice_rls.sql`.

## Contratos de operación

- [Comparación básica de beneficios](docs/reconciliation-contract.md): alcance, evidencia, denominadores y filtros del backoffice.
