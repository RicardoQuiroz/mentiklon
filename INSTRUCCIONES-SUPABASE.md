# Puesta en marcha con Supabase + GitHub Pages

La carpeta `docs/` contiene la versión estática de la app: no necesita servidor Node ni Docker. El navegador habla directamente con Supabase, que aporta la base de datos PostgreSQL, la API automática y el tiempo real por websockets (los votos aparecen en vivo igual que en la versión con Socket.IO).

## Parte 1 — Crear la base de datos en Supabase

1. Entra en [supabase.com](https://supabase.com) e inicia sesión.
2. Pulsa **New project**. Elige tu organización, ponle nombre (ej. `mentiklon`), define una contraseña de base de datos (guárdala, aunque esta app no la necesita) y elige la región más cercana. Pulsa **Create new project** y espera 1-2 minutos a que se aprovisione.
3. En el menú lateral abre **SQL Editor** → **New query**.
4. Abre el archivo `supabase/01_schema.sql` de este proyecto, copia TODO su contenido, pégalo en el editor y pulsa **Run** (o Ctrl+Enter). Debe terminar en "Success. No rows returned". Esto crea las 5 tablas, las políticas de seguridad y activa el tiempo real.
4b. Las tablas se crean en un esquema propio llamado `mentiklon` (así la app puede compartir proyecto con otras sin mezclar tablas). Ve a **Integrations → Data API → Settings → Exposed schemas**, marca `mentiklon` y pulsa **Save**. Sin este paso la app da error "schema must be one of…".
5. En una **nueva query**, pega el contenido de `supabase/02_seed.sql` y pulsa **Run**. Esto crea la presentación "Demo Mentiklon" con 8 slides y una sesión finalizada con 3 participantes y 18 respuestas, para que puedas verificar el historial de inmediato.
5b. En otra **nueva query**, ejecuta `supabase/03_dueno_y_diseno.sql`. Activa el acceso solo para el dueño, el diseño por presentación y el almacenamiento de imágenes/audio/video (bucket `mentiklon-media`, máx. 20 MB por archivo).
5b2. En otra **nueva query**, ejecuta `supabase/04_fijar.sql`. Añade la columna `pinned` para fijar presentaciones con la chincheta 📌.
5b3. En otra **nueva query**, ejecuta `supabase/05_etiquetas_e_incrustar.sql`. Añade las etiquetas por presentación y la incrustación en un LMS (botón **</> Incrustar** de cada tarjeta, que genera el código `<iframe>` para Moodle).
5b4. En otra **nueva query**, ejecuta `supabase/06_color_tarjeta.sql`. Añade el color de fondo de cada tarjeta del panel (botón 🎨).
5c. Crea tu cuenta de dueño: **Authentication → Users → Add user → Create new user** (correo + contraseña, marca *Auto Confirm User*). La **primera** cuenta que inicie sesión en `login.html` queda registrada como dueña; ninguna otra podrá entrar después. Para cambiar de dueño: `DELETE FROM mentiklon.owners;` y vuelve a iniciar sesión con la cuenta nueva.
6. Comprueba en **Table Editor** (eligiendo el esquema `mentiklon`) que existen las tablas `presentations`, `slides`, `sessions`, `participants` y `responses` con datos.

## Parte 2 — Conectar el frontend

7. En Supabase ve a **Settings** (engranaje) → **API** (o "Data API"). Copia dos valores:
   - **Project URL** (algo como `https://abcdefgh.supabase.co`)
   - La clave **anon / public** (un texto largo)
8. Abre `docs/js/config.js` y reemplaza los dos valores:

```js
export const SUPABASE_URL = 'https://abcdefgh.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```

> La clave anon está pensada para usarse en el navegador; lo que protege los datos son las políticas RLS. Las de `01_schema.sql` son abiertas (cualquiera con la clave puede leer/escribir), suficiente para una demo. Para producción habría que restringirlas con autenticación.

## Parte 3 — Publicar en GitHub Pages

9. Sube el proyecto a un repositorio de GitHub (incluida la carpeta `docs/` con tu `config.js` ya editado).
10. En GitHub: tu repositorio → **Settings** → **Pages**.
11. En "Build and deployment": Source = **Deploy from a branch**; Branch = **main** y carpeta **/docs**. Guarda.
12. Espera 1-2 minutos. Tu app quedará en `https://TU-USUARIO.github.io/TU-REPO/`.

## Parte 4 — Verificar

13. Abre la URL de GitHub Pages: debe aparecer la presentación **Demo Mentiklon**.
14. Pulsa **Historial** en la tarjeta demo: verás la sesión finalizada (código 111111) con los resultados de los 8 slides: barras de opción múltiple, nube de palabras, escalas, ranking, Q&A con upvote, quiz y leaderboard (Ana 950, Luis 780, Marta 0).
15. Prueba el flujo en vivo:
    - Pulsa **Presentar** en la tarjeta demo → se abre la pantalla del presentador con un código nuevo y su QR.
    - Desde el celular (o una ventana de incógnito) escanea el QR o entra a `.../join.html`, escribe el código y un nombre.
    - Vota: la gráfica del presentador se actualiza al instante (Supabase Realtime).
    - Navega los slides con las flechas; en el quiz pulsa **▶ Iniciar pregunta** para el countdown con puntos por rapidez.
    - Al pulsar **Finalizar sesión** todo queda guardado en el historial.

## Solución de problemas

- **"Configura docs/js/config.js…"**: no guardaste la URL/clave, o el navegador cachea el archivo viejo (fuerza recarga con Ctrl+F5).
- **Los votos no aparecen en vivo pero sí al cambiar de slide**: falta el paso del realtime. Ejecuta en SQL Editor:
  `ALTER PUBLICATION supabase_realtime ADD TABLE sessions; ALTER PUBLICATION supabase_realtime ADD TABLE participants; ALTER PUBLICATION supabase_realtime ADD TABLE responses;`
  (si dice "already member", ya está activo). También puedes verificarlo en Database → Publications.
- **Error 401/403 en las peticiones**: revisa que copiaste la clave **anon public** completa (no la `service_role`) y que ejecutaste las políticas RLS de `01_schema.sql`.
- **La página funciona en local pero no en GitHub Pages**: verifica que Pages apunta a la carpeta `/docs` de la rama `main` y que `docs/js/config.js` editado esté subido al repo.

## Nota sobre las dos versiones

- `docs/` → versión estática (GitHub Pages + Supabase). Es la que usarás.
- `server/` + `public/` → versión original con Node/Express/Socket.IO y PostgreSQL propio; sigue funcionando si algún día prefieres tu propio servidor.

Las diferencias técnicas: la versión estática reemplaza la API REST propia por PostgREST (la API automática de Supabase), Socket.IO por Supabase Realtime (suscripción a cambios de las tablas `responses`, `sessions` y `participants`), y la agregación de resultados se ejecuta en el navegador (`docs/js/aggregate.js`, el mismo módulo que usaba el servidor).
