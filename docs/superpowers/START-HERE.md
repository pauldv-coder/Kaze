# START HERE — Kaze · Mejoramiento de procesos

> Léeme primero al retomar. Última actualización: **2026-12-13** (Captura de procesos EN PRODUCCIÓN).
> Guía permanente del repo (comandos, peculiaridades del entorno): `AGENTS.md` en la raíz
> (Claude Code la carga sola vía `CLAUDE.md`). Este archivo es el **estado vivo**.

## Plan en ejecución: Captura de procesos (BPMN)

**Spec:** `docs/superpowers/specs/2026-09-24-kaze-captura-procesos-design.md` (aprobado).
**Plan:** `docs/superpowers/plans/2026-09-24-kaze-captura-procesos.md`.
**Metodología:** `superpowers:subagent-driven-development` — subagentes **siempre en primer plano**
(nunca `run_in_background`).

**Decisiones del usuario (2026-09-24, §0 del plan):**
- Este módulo va **antes** que las T11–T14 del plan de SSO.
- §1.3 confirmado tal cual: sin SMTP, sin IA, documento `jsonb`, Word/.zip/SVG en el navegador.
- En `/aprobar` el código hace falta **también para leer**: tras un código válido, el servidor pone
  una cookie `httpOnly` firmada (HMAC) por solicitud y persona.
- Se agrega `@playwright/test`: los escenarios de `ESCENARIOS.md` se automatizan en `e2e/`.

**Estado de las fases (§3 del plan), a 2026-12-12:**

| Fase | Tareas | Estado |
|---|---|---|
| F0 Preparación | 0.1–0.3 | ✅ `f334328`, `7770156`, `2eac14f` |
| F1 Lógica pura | 1.1–1.11 | ✅ `55bd028`…`a7badae` (incluye arreglos de seguridad de 1.7 y 1.11) |
| F2 Datos y seguridad | 2.1–2.7 | ✅ `6e36ac1`…`0d44f1a` — **701 tests de Captura en verde** (854 en total), `tsc` y `build` limpios |
| F3 Lista | 3.1–3.2 | ✅ `be48b61`…`74cb0a1` — **713 tests de Captura** (884 en total) + **13 e2e** (A1–A6 × escritorio y móvil) |
| F4 Editor | 4.1–4.13 (+4.6b, 4.6c, 4.7a/b) | ✅ hasta `fb62e88` (+ el A\* de F5, adelantado) — **1063 tests de Captura** (1490 en total) + **292 e2e** (7 omitidos) |
| F5 Diagrama | 5.1–5.3 | ✅ `2d63da5`…`edeedea` — **1111 tests de Captura** (1538 en total) + **324 e2e** (7 omitidos) |
| F6 Documento y Storage | 6.1–6.3 | ✅ `928b0c7`…`b9500a9` (6.1 R1 con dos rondas; 6.2+6.3 con su ronda de arreglos `6f1b72a`…`b9500a9`) — **1588 tests** (1136 de Captura) + **374 e2e** (7 omitidos) |
| F7 Aprobación | 7.1–7.8 (+7.4b, 7.6b) | 🔄 **7.1–7.4 ✅** (`3645052`…`c7bb605`); **7.5 + 7.6 ✅** (`814db12`…`e86b7f5`, ronda de seguridad re-revisada); **7.4b ✅** (`abe44a1`…`8b9b369`: topes elegidos por el usuario 285 actividades / 30 decisiones / 40 eventos por versión → SVG de envío 1,79 MB; historial de cambios pedidos); **7.6b ✅** (`635f70e`…`1ad9cd9`: correos automáticos con Resend, tabla `aprobacion_correos`, migraciones `2026120…` nuevas — ver ledger). **7.6c ✅** (`ecc9f47`, `dd00712`: remitente `info@ventosolutions.ca`, `maxDuration = 60` en el editor y `/aprobar`); **7.7 ✅** (`6f14d59`, `93305ad`: e2e K y L, cada caso mapeado a una prueba, correos automáticos con el buzón); **7.8 ✅** (`6a8a968`…`336ed99`: revisión de seguridad adversarial + re-revisión; carries de 7.6/7.6b, `lock_timeout` 2 s en `aprobacion_enviar` y `crear_version_siguiente`, `nosniff` + CSP sin nonces, enlaces neutralizados en el correo de cambios, **Next 16.5.1**). ✅ **F7 cerrada 2026-12-12** — 1922 tests + 494 e2e (9 omitidos), bundle limpio |
| F8 Cierre y despliegue | 8.1–8.4 | 🔄 **8.1–8.3 ✅** (`b292960`…`56554d3`: proceso de ejemplo en el seed, idempotente y **solo local** (`scripts/seed-proceso.ts`); verificación completa: 1923 tests ×3 en verde, 498 e2e (9 omitidos), #418 de «hace N s» arreglado, tiempos de 1 s medidos en CPU sin subir límites, textos tras un fallo al enviar; documentación en AGENTS.md/DEPLOY.md). **Antes del despliegue** (`1d5d9b0`, `1fe7b61`): «ocupado» ante un 55P03 y el diagrama encuadrado fuera de la paleta. **8.4 ✅ 2026-12-13** (con el usuario): `db push` de las 7 migraciones (comprobaciones previas y posteriores en orden), push `0e20732..1fe7b61` (incluye el Editor A3 F0), arreglos de configuración en Vercel/Resend/DNS (ver «8.4 hecha») y recorrido en producción: crear, enviar, correo recibido, aprobado desde `/aprobar`. **Falta:** la revisión final de integración de toda la rama (paso 4 de la 8.2; el usuario eligió hacerla después del despliegue) |

**Dónde va F2:**

| Tarea | Estado |
|---|---|
| 2.1 Migración `20260924000001` (tablas, RLS, grants) | ✅ `6e36ac1` + arreglos `eaf6776` |
| 2.2 Migración `20260924000002` (5 funciones, solo `service_role`) | ✅ `cd22b0c` + `1ba6658` + `1a74772` |
| 2.3 `requireMiembro()` | ✅ `b872ae4` |
| 2.4 `lib/data/procesos.ts` (+ vista `procesos_lista`) | ✅ `439cac8` + `ec5dbbd` |
| 2.5 `lib/data/aprobaciones.ts` | ✅ `f4d5dc0` + `42aafe9` |
| 2.6 `lib/data/aprobacion-publica.ts` | ✅ `efadbd1` + **dos rondas de arreglos de seguridad**: `9962370`…`9a25091` (la capa exige el acceso; `ipDelCliente`; identificar sin `for update`) y `5f1c4f1`…`8099d52` (`for no key update`; reloj y uuid canónico en la cookie; `ocupado`; retiro en carrera = enlace; topes al módulo puro; tests con lista permitida) + `0d44f1a` |
| 2.7 Cierre de F2 | ✅ `npm test` 854/854, `tsc` y `build` limpios |

**Cómo quedó la capa pública de `/aprobar`** (la Task 7.6 del plan ya está reescrita sobre esto, `06161de`):
- `lib/data/aprobacion-publica.ts` exporta **solo** `paginaAprobar`, `identificar` y `responderConAcceso`:
  reciben el token, el **valor** de la cookie de acceso y `KAZE_APROBAR_SECRETO`, verifican la cookie ellas
  mismas y devuelven solo lo que se pinta. La página y las acciones no leen filas, no verifican nada y no
  reciben ids. Una solicitud **retirada se ve igual que un enlace inexistente** en los tres caminos.
- Un `lock_timeout` (55P03) sale como `ocupado` (reintentable), no como excepción.
- `MAX_CODIGO` y `MAX_COMENTARIO` viven en `lib/captura/aprobacion.ts` (puro: los usa el cliente sin
  arrastrar `node:crypto`). `COOKIE_ACCESO` lo crea la 7.6 en `firma.ts` (un `use server` solo exporta
  funciones async).
- SQL: `aprobacion_identificar` **no** bloquea la solicitud; `registrar`, `retirar` y
  `crear_version_siguiente` la bloquean con **`for no key update`**, que no choca con el `FOR KEY SHARE`
  de la FK de `aprobacion_intentos` (antes, un intento fallido esperaba hasta el `lock_timeout` y
  arrastraba a los demás del proceso). Un test lee la migración y falla si alguien devuelve un `for
  update` o borra solicitudes: es lo que sostiene que `ocupado` no sea un oráculo.

**Dónde va F4 (✅ cerrada el 2026-11-30):** cerradas 4.1–4.3 (sistema de diseño), 4.4 (cola de guardado), 4.5 (primitivas), 4.6
(raíz del editor), **4.6b** (la sesión caducada llega a `/login` desde las server actions; toca el proxy de toda la app y
añade un test estático de guardias) y **4.6c** (un documento malo u hostil no deja el proceso inservible ni bloquea el
servidor: lista blanca, topes, presupuesto en el enrutado y un corpus hostil con test de tiempo por consumidor). La 4.7
se dividió en dos (nota al principio de la Task 4.7 del plan):
- **4.7a** ✅ (Resumen, contactos y RACI, vínculos y prefijo por `cola.exclusivo`, topes en la interfaz): `b70cfca`…`03ae3d0`.
  La revisión pidió que los selectores de Vínculos no escriban en cada `change` de teclado (se perdía el A3 y el foco).
- **A\* de F5 adelantado** ✅ (`b9e5a26`…`3be8d39`): el test de tiempo del corpus fallaba a ratos por falta de margen; el
  diagrama «todo al tope» baja de ~3 s a ~0,8 s con resultado idéntico (huellas de todo el corpus). La revisión encontró un
  Critical (crecer la tabla al crear el estado inicial → bucle infinito), arreglado con test contra el enrutador viejo.
- **4.7b** ✅ (R1, `4534de4`…`6117cb4`): guardado de punta a punta (B5–B6, N1, N2 con el foco, N5, Atrás/Adelante,
  conciliación, sesión caducada en un campo), borrador con foco ante un documento ajeno, sin editar hasta conciliar tras
  Atrás (`inert`, tope de 10 s), revisión del diagrama en un **Web Worker**, y un fallo del cálculo como estado propio
  (`revisionBloquea`: **las puertas de 6.3 y 7.1 deben usarlo**). 992 tests de Captura, 120 e2e. El foco inicial del `Modal` se
  prueba en la 4.9. Ledger del controlador: `.superpowers/sdd/2026-09-24-kaze-captura-procesos/progress.md` (git-ignorado).
- **4.8** Fases ✅ (`ac44e67`…`c528b3c`) · **4.9** Listar ✅ (`cea274f`…`3a86aec`; D1/D3 de Fases y el foco del `Modal` se prueban
  aquí) · **4.10** Caracterizar ✅ (`aa5124f`…`4b2468a`) · **4.11** Tabla ✅ (`6b87868`…`f424dcd`) · **4.12** Versiones ✅
  (`553281c`…`53a22af`: `descartar()` en la cola —**solo sin nada en vuelo**, lanza si no—, deshacer no cruza una versión
  bloqueada, To-Be y versión siguiente por `exclusivo`, recarga caída tras crear el To-Be = editor inerte que reintenta). 1060
  tests de Captura, 253 e2e.
- **4.13** cierre de F4 ✅ (`5ceac8f`…`4512d77` + ronda de arreglos `f0ad971`…`fb62e88`): móvil a 400 px (`e2e/movil.spec.ts`,
  el error de guardado se lee escrito), e2e de los límites de error (`e2e/limites-error.spec.ts`, sin puerta de pruebas: reescribe
  la respuesta RSC en el navegador), y el repaso de accesibilidad: foco que no cae al `body` (Fases, eventos, formatos,
  decisiones, salidas, eliminar actividad, Anterior/Siguiente, «Deshacer»; `Confirmar` toma el foco en «Cancelar»), contexto de
  fila en la Tabla, motivo de los topes con `aria-describedby` (`apagadoPorTope`/`BotonTope` en `ui.tsx`; también en el DS
  `tablero-fases.tsx`), aviso al pegar más de lo que cabe. La recarga tras crear el To-Be solo deja de reintentar ante un
  `{ ok: false }` del servidor. El C4 intermitente era una carrera **de la prueba** (escribía antes de la conciliación del
  montaje): arreglado sin reintentos.
- **F5 Diagrama ✅** (2026-12-01): **5.1** lienzo bpmn.io (`2d63da5`, `9cc2bd6`: `lienzo.ts` con `import type` y bpmn-js por
  `import()`; `diagrama.tsx` por `next/dynamic` sin SSR) · **5.2** pestaña Diagrama sincronizada (`f94532b`, `ee21e1a`): el XML
  del lienzo **sale del worker** de la revisión (nada de `generarBPMN` en el hilo principal); el lienzo solo acepta gestos si su
  diagrama es de la copia en pantalla; los cambios van por `cambiar(…, { rechazar, esperado })` (topes, bloqueo, deshacer de
  la captura); `tareaBpmn` ya está en `Actividad` · **5.3** exportar .bpmn (directo, sin zip), SVG y XML (`e52e7c0`,
  `b256018`): `xmlParaExportar` exige revisión lista sin errores, la copia en pantalla y el lienzo sin gestos a medias · ronda
  de la revisión (`ecb0376`, `edeedea`): versión bloqueada de solo lectura **también por teclado** (lista blanca de acciones del
  editor de bpmn-js), puntos de quiebre enderezados en vez de rechazados, `role="application"`.
  Quedó fuera (no bloquea): en el móvil diagram-js no tiene paneo ni pellizco táctil; no hay ruta de teclado de una forma a su
  «Ficha» (la pestaña Actividades es la ruta equivalente); el lienzo ignora gestos sin avisar mientras llega su diagrama (~0,5 s
  en 200 pasos); `__KZ_PRUEBA`/`__kzModeler` (puerta de las pruebas, heredada del prototipo) va en el bundle de producción:
  solo expone el lienzo en el propio navegador; documentada donde se fija.
- **F6 Documento y Storage ✅** (2026-12-02):
  - **6.1** bucket `kaze-captura` ✅ (R1, `928b0c7`…`12c72b9`, migración `20261201124823`): privado, 25 MiB, lista de tipos
    permitidos (nada que el navegador ejecute: ni SVG, ni HTML, ni XML genérico); los miembros solo leen y crean
    (**escritura única**: sin update ni delete, y la policy de insert rechaza copiar y mover por la forma del `metadata`);
    nombre de descarga saneado y con la extensión guardada. Dos rondas de arreglos tras la revisión adversarial.
  - **6.2** formatos con archivo, implementada (`734cbc0`, `71ce65b`): zona de soltar, «elige uno», «Cambiar» y «Descargar»
    contra Storage; constantes puras en `lib/captura/archivos.ts`.
  - **6.3** Word y .zip, implementada (`ef7c404`, `49fdbe0`): `lib/captura/word.ts` + `modal-documento.tsx`; el .docx se arma en
    un Web Worker por exportación (Turbopack recuerda un chunk que falló: sin worker nuevo, «Reintentar» no recargaba
    `docx`); el XML del diagrama sale de un worker aparte; la ficha de una versión en revisión o aprobada sale de su
    fotografía (`leerFotografiaSolicitud`); puerta: `revisionBloquea`.
  - Revisión conjunta R2 de 6.2 + 6.3 hecha: 6.2 aprobable (menores), 6.3 con una Important (la puerta del Word/.zip lee
    la revisión del editor, que puede ser de otra copia: debe usar la que calcula el worker del propio modal).
  - Ronda de arreglos (`6f1b72a`…`b9500a9`): la puerta del Word/.zip es la revisión que calcula el worker del propio
    modal **para la copia que se exporta** (y exporta esa misma copia); «Reintentar» recalcula una revisión fallida; una
    versión bloqueada sin su solicitud en la lista es un error, no la ficha viva; cerrar a media exportación no baja nada;
    lo apagado mientras sube dice por qué. Copy nuevo a bendecir: «No se encontró la versión enviada. Recarga la página y
    vuelve a abrir el documento.» y «Reintentar» junto a «No se pudo revisar el diagrama…».
  - Visto de paso (para la 8.2): «Guardado · hace N s» cambia cada segundo entre los 10 y 60 s tras guardar, así que el
    HTML del servidor y la hidratación pueden no coincidir (React #418) y un e2e que abra el editor en esa ventana falla a
    ratos. Arreglo: `suppressHydrationWarning` en ese texto o calcularlo tras montar (`components/kaze`, compartido).
  - **Siguiente: F7** (aprobación).
- **F7 en curso (2026-12-05):** 7.1 enviar a revisión (`3645052`…`a2d187a`): puerta y SVG de la **copia exacta** que se
  envía; el SVG va sin las capas de interacción de bpmn-js y su tope de 2 MB se mira en el cliente (spec §6.5, `6199ef8`);
  el servidor no envía sin SVG. 7.2 correos, 7.3 seguimiento/registro a mano/retiro/reenvío y 7.4 cambios pedidos
  (`1b1aeac`…`c7bb605`): el reenvío conserva la etapa de visto bueno aunque su contacto ya no exista; lo que no se sabe se
  dice («no pudimos confirmar…»); `aprobacion_retirar` con `lock_timeout` 2 s (migración editada en su sitio + `alter
  function` en local). Ledger: decisiones, diferidos y copy en `task-7.1-report.md` y `task-7.2-7.4-report.md`.
- **F7 cerrada (2026-12-12):** 7.5–7.6 `/aprobar` (testigo de identidad y «¿No eres …?»; ahora lee hasta 16 cookies
  `kz_aprobar` y, si valen varias, usa la que vence más tarde), 7.6b correos automáticos (Resend; «en Vercel» =
  `VERCEL_ENV` production/preview, así que el buzón de prueba no se usa nunca allí; la vuelta de correos tras responder en
  `/aprobar` tiene 45 s; un 409 de Resend por clave repetida con otro cuerpo ya no atasca el correo; el enfriamiento de
  «Reenviar» se cuenta con el reloj de la base), 7.7 e2e K/L, 7.8 revisión de seguridad. **El comentario de quien pide
  cambios llega al analista con los enlaces neutralizados y «Texto escrito por {nombre}; Kaze no revisa los enlaces que
  contenga.»** (decisión del usuario, spec §6.8). La checklist de la 8.4 del plan está al día (7 migraciones, permisos del
  reclamo de correos, Storage y comprobación tras el push de que las migraciones editadas en su sitio llegaron).
- **Next 16.5.1 (7.8, decisión del usuario 2026-12-12):** 16.2.10 tenía 25 avisos publicados (dos altos: DoS con server
  actions, y `/aprobar` es anónima). Subido `next` + `eslint-config-next`; `catchError`/`retry` estables; `images:
  { unoptimized: true }`; test de versión mínima (`tests/data/dependencias.test.ts`). **El React #310 queda arreglado** (la
  tercera prueba de `e2e/limites-error.spec.ts` está invertida). Cambió el protocolo de acciones: id desconocido → 409 y la
  redirección de una acción → 200 con `x-action-redirect` (ajustado en `e2e/sesion-caducada.spec.ts`). **Afecta también al
  Editor A3** (mismo `node_modules`): al retomarlo, `npm install` y sus pruebas.

**Cómo se trabaja (lecciones de esta sesión, no redescubrir):**
- **Rigor por nivel de riesgo** (§3b del plan): R1 completo con revisión adversarial y re-revisión si hubo Critical o
  Important; R2 una revisión combinada; R3 implementador sonnet y revisión por bloque. Las revisiones adversariales
  encontraron fallos reales **en cada R1**: no se recortan.
- **Plan primero:** si una revisión encuentra un defecto del plan o del spec, se corrige allí (`docs(plan)`) antes del
  código, y desde ahí manda el código. Los bocetos de código del plan son orientativos (sección 3b).
- **Los subagentes salen en segundo plano** aunque se pidan en primer plano: esperar el aviso, no sondear.
- **Cortes por límite de uso:** frecuentes. El agente cortado se **reanuda con `SendMessage`** (conserva el contexto), no
  se lanza otro. Pedirle commits intermedios y el test en rojo commiteado primero.
- **Servidor para e2e:** `npm run build` + `npx next start --port 3100` (Playwright lo reutiliza). **No** `next dev`: Next 16
  no deja dos en el mismo directorio y suele haber uno de la otra sesión en el **3210, que no se toca**. Parar el propio
  **por puerto**, **nunca matando procesos por nombre** (`vitest`, `node`…): una vez se mataron tests de la otra sesión.
- **Si los tests de `tests/data/` fallan con `fetch failed` a los ~7 s:** Docker Desktop está caído. Arrancarlo
  (`C:\Program Files\Docker\Docker\Docker Desktop.exe`) y esperar a que `supabase_db_cota` esté sano; el seed se conserva.
- Contexto: una sesión larga gasta muchos tokens por turno. Al cerrar cada tarea, valorar abrir sesión nueva.

**Pendientes del usuario que dejó F4** (además de los de arriba):
- Bendecir el copy nuevo que no viene del prototipo: el de F3 («Elige un cliente», «Sin proyecto A3», «Creando…»,
  «Eliminando…», «Proceso eliminado»), los textos de error del indicador de guardado (4.6), y los de vínculos y prefijo
  de la 4.7a («Prefijo del código», «Cambiar prefijo», sus mensajes de error) y el de la 4.7b («No se pudo revisar el
  diagrama.»), y el de 4.8–4.12: los topes («Hasta 1000 fases», «Hasta 500 actividades», «Hasta 50 eventos por actividad»,
  «Hasta 2000 eventos por versión», «Hasta 50 formatos por actividad», «Hasta 500 decisiones», «Hasta 20 salidas por decisión»,
  «Hasta 100 entregables por fase» y sus avisos «… admite hasta N: se guardaron/agregaron los primeros.»), el título de límite
  «la lista para pegar» y los avisos de Versiones (lista en el informe de la 4.12 del ledger).
  Y el de la 4.13: «El To-Be se creó, pero no pudimos traerlo: recarga la página para seguir.», «Recargar la página»,
  «Ya lo estamos intentando: espera un momento.», «Confirmado · ver estado y ficha» (botón del estado en la Tabla), las
  descripciones de fila («ACT-04 · Investigar diferencias») y ««X» admite hasta 50.000 caracteres: se pegó solo el principio.».
- Copy nuevo de la 6.2: «No se pudo subir «X». Vuelve a intentarlo.», «No se pudo subir «X»: ese tipo de archivo no se
  admite.», «El nombre del archivo es demasiado largo: hasta 200 caracteres.», «El archivo «X» ya no está guardado.». Y de
  la 6.3: «Reintentar»; «Revisando el diagrama…», «Trayendo la versión enviada…», «No se puede exportar: el diagrama tiene
  un error.» / «… N errores.»; «N archivo(s) adjunto(s) no se pudo/pudieron traer y no va(n) en el .zip.»; «No se pudo
  traer la versión enviada…», «La versión enviada ya no está», «No se pudo leer la versión enviada».
- **F7 — decisiones del usuario (2026-12-06, ya en spec/plan `54f965e`):** (1) topes ajustados para que el SVG de envío
  quepa en 2 MB (Task 7.4b; ~300 actividades); (2) fecha de aprobación = la de registro (`cerrada_at`), sin cambios;
  (3) «Cambios pedidos» guarda el **historial** de todas las rondas (7.4b); (4) **correos automáticos con Resend**, remitente
  `info@ventosolutions.ca`, «Responder a» el analista (Task 7.6b, R1, **diseñar antes de implementar**; el
  usuario verifica el dominio en Resend y pone `RESEND_API_KEY` en Vercel); (5) **copy nuevo de F3–F7 aprobado**.
- **F7: participantes en la fotografía.** El «Elaboró» del Word sale de los participantes vivos (la fotografía no los
  guarda): en una versión aprobada puede cambiar después. ¿Guardarlos en la fotografía al enviar?
- **Portada del Word (6.3):** hoy solo muestra las solicitudes **aprobadas**, como dice el plan; el prototipo también
  mostraba la solicitud abierta («Pendiente» / «Pidió cambios»). ¿Se recupera?
- ~~¿Subir Next a ≥ 16.3?~~ **Hecho en la 7.8: Next 16.5.1** (ver «F7 cerrada»).
- **Pendientes menores de F7 (no bloquean):** ~~55P03 → «ocupado»~~ hecho (`1d5d9b0`, copy aprobado por el usuario); el
  neutralizado de enlaces no toca una IPv4 suelta sin esquema (informativo); `npm audit` aún marca `source-map-js` (alto) y
  `baseline-browser-mapping` (moderado), solo de compilación; el reenvío forzado espera ~52–60 s tras el envío anterior.
- ~~Diagrama con el borde izquierdo recortado~~ (recorrido de la 8.2): no era recorte, lo tapaba la paleta de bpmn-js.
  Arreglado en `1fe7b61` (`lib/captura/bpmn/encuadre.ts`, al abrir y con «Ajustar»).
- **Decisiones pendientes del usuario** (de las revisiones de F4–F7; recomendación entre paréntesis): 1) «Elaboró» del
  Word guardado en la fotografía (sí); 2) portada del Word: recuperar la solicitud abierta (sí); 3) código de aprobación
  de 6 caracteres (sí); 4) tope por IP (no hace falta con 6); 5) botón «Salir» en `/aprobar` (sí); 6) bug del relato de
  ramas paralelas (corregir); 7) traducir el 404 (sí); 8) flechas en las pestañas del editor (sí); 9) `?error=` en login
  y `/auth/confirm` (sí); 10) ESLint ignora `reference/**` (sí, lo edita el usuario); 11) tanda de accesibilidad (sí).
- **Conocidos para después de F8 (no bloquean):** limpieza de huérfanos de Storage; menú móvil; importar .bpmn; IA;
  `seed-captura.ts` solo si se pide el ejemplo en producción (hoy `sembrarProcesoEjemplo` se niega fuera de local).
- **8.4 hecha (2026-12-13) — lo que no hay que redescubrir:**
  - **`db push` desde el CLI:** pide `SUPABASE_DB_PASSWORD` (la escribe el usuario en su terminal). El `--dry-run` también
    termina con «Finished supabase db push»: mirar que diga «DRY RUN» antes de dar por aplicadas las migraciones. El aviso
    «failed to cache migrations catalog … pgdelta-target-ca.crt» es de la caché local del CLI y no afecta a lo aplicado.
  - **md5 de funciones local vs prod:** `aprobacion_registrar` y `aprobacion_retirar` difieren solo por CRLF en la base
    LOCAL (se reaplicaron a mano); comparar con `md5(replace(pg_get_functiondef(oid), chr(13), ''))`.
  - **`SUPABASE_SERVICE_ROLE_KEY` de Production era inválida** (401 «Invalid API key» de PostgREST; `/admin` también
    estaba roto sin que nadie lo notara). El usuario la reemplazó por una `sb_secret_` vigente del proyecto compartido.
    Síntoma en `/aprobar`: 500 solo con un token de forma válida (uno mal formado no consulta la base).
  - **`KAZE_APROBAR_SECRETO` faltaba en Production** al primer despliegue (500 en todo `/aprobar`). Toda variable nueva
    exige **Redeploy**.
  - **Resend:** el dominio `ventosolutions.ca` se verificó el 2026-12-13 con 3 registros en Hostinger (`TXT
    resend._domainkey`, `CNAME send`, `CNAME rsend`). Sin dominio verificado Resend devuelve 403 y Kaze muestra «el envío
    de correos no está configurado». **El *tracking* de Resend debe seguir APAGADO**: proponía un CNAME `kaze` que pisaría
    `kaze.ventosolutions.ca` (Vercel) y además pasaría el enlace con token por un redireccionador. Nunca usar el botón
    automático «Go to Hostinger».
  - **Contraseña olvidada:** `https://hubvento.ventosolutions.ca/recuperar` (cuenta compartida HUB/CMS/Kaze).
- Accesibilidad que quedó fuera de F4 (no bloquea): a 400 px «Sin conexión · N cambios en cola» es solo un punto ámbar; el
  motivo de un tope no lo ve quien navega con teclado sin lector (está en `title` y en texto para lector: haría falta una pista
  visible, cambio de diseño); los campos con `maxLength` fuera de `Entrada` (textarea de «Pegar lista», nueva pregunta,
  formulario de formato, alta de actividad) recortan un pegado sin avisar.
- El 404 de toda la app sale en inglés («This page could not be found.»): ¿traducirlo? (afecta a toda la app).
- Las pestañas del editor no se recorren con flechas (igual que el prototipo): ¿modelo de teclado estándar?
- El login y `/auth/confirm` pintan texto libre de la URL en `?error=` (lo mismo que se arregló en la contraseña en la
  4.6b); otra pantalla, fuera de Captura.

**Antes, para retomar F4:** **Siguiente: F4** (4.1 estilos del DS y del módulo). F3 dejó dos reglas que aplican a todo F4–F7, ya en la
sección 1 del plan: **en las server actions lo esperable se devuelve (`{ ok:false, error }`) y solo
`redirect()` lanza**; y los diálogos usan `app/(app)/procesos/use-dialogo.ts` (candado en vuelo incluido).

**Pendiente para la 8.1** (de F3): limpiar las filas `E2E · …` que dejan los e2e en `kaze.procesos`; probar
que con solicitudes no aparece «Eliminar» y el `role="alert"` de los errores (los dos necesitan un proceso con
solicitudes, que hoy solo se fabrica a mano). **Para el usuario:** bendecir el copy nuevo que no viene del
prototipo — «Elige un cliente», «Sin proyecto A3», «Creando…», «Eliminando…», «Proceso eliminado».

**Pendiente anotado de esta fase** (no bloquea, decidir en F7/F8): el tope por IP se evade con 5 IPs o 5
bloques /64, así que la cota real es el total de 50 fallidos / 15 min por proceso; con un `verif` de 20
bits eso da ~3 % de acierto por semana a quien tenga el enlace. Si preocupa: tope de ventana larga o
aviso al analista.

**Cómo se está ejecutando:** desde la 4.1, el rigor va **por nivel de riesgo** (plan, §3b, acordado con el
usuario el 2026-11-21): **R1** (seguridad, datos, concurrencia: 4.4, 4.6, 6.1, 7.1, 7.3, 7.5, 7.6, 7.8) con
el proceso completo y revisión adversarial; **R2** (interfaz con lógica) con una sola revisión combinada;
**R3** (ports mecánicos: 4.1–4.3, 4.5, 4.8, 4.11, 4.13, 5.1, 5.3, 8.1–8.3) con implementador sonnet y
revisión agrupada por bloque (la del **DS** va al cerrar la 4.3). Se mantienen siempre la mutación de los
tests y el «plan primero» ante un defecto del plan. Al subagente se le da el **rango de líneas** de su tarea
(`grep -n "^### Task" <plan>`) + las reglas (líneas 40–66) + lo ya hecho que le afecte, no el plan
entero. **Las revisiones están encontrando defectos del propio plan** (SQL y seguridad): se corrigen plan
y spec en un commit `docs(plan)` y, desde entonces, **manda el código** (el plan lo dice en cada nota).

**Decisiones tomadas durante la ejecución (ya en spec/plan/código; no re-litigar):**
- **SVG** (`lib/captura/svg.ts`): lista blanca + escáner lineal (sin regex sobre la entrada), falla cerrado;
  fuera `<use>`, `<style>`, `<a>`, SMIL y todo lo que tenga `:`; `marker-*` solo en path/line/polyline/
  polygon y fuera de `<marker>`; `<marker>` solo como hijo de `<defs>`; ≤ 64 atributos; 2 MB en bytes.
  Enviar con un SVG que no se sanea → error `diagrama` (visible, no se envía sin diagrama).
- **Cookie de `/aprobar`** (`lib/aprobar/firma.ts`): `exigirSecreto` (≥ 32), subclaves derivadas
  (`acceso`/`ip`), `leerAcceso(…, { solicitud })` atada a la solicitud del token.
- **La evidencia no se borra con el proceso**: `aprobacion_solicitudes.proceso_id` es `on delete restrict`;
  «Eliminar proceso» solo para procesos nunca enviados (23503 → «Este proceso ya pasó por aprobación…»).
- Policy de insert de `procesos` exige `created_by = auth.uid()` (o null); `rev >= 0`; permisos desde
  `revoke all` + grants explícitos.
- **Funciones SQL** más estrictas que el plan (manda la migración): códigos nuevos `aprobada`, `invalido`,
  `estado` (versión siguiente solo desde revisión/aprobado), `fecha` (registro manual: día de Bogotá entre
  el envío y hoy, y la final no antes del último visto bueno), `documento`; `crear_version_siguiente(…,
  p_tobe)` solo hace `jsonb_set` de `versiones.tobe`; intentos contados **por proceso** con advisory lock,
  solo se graban los fallidos; `lock_timeout` 2 s; `codigo_hash` recalculado en SQL; `registrada_at`.
- Las funciones que suben `rev` ponen `ultimo_guardado = null`; el reintento propio es solo
  `ultimo_guardado === guardadoId` (§5.3). `cambiarPrefijo(db, id, prefijo, revEsperada)` sube el `rev`.
- Vista `kaze.procesos_lista` (`security_invoker`) para la lista; `guardarProceso` rechaza `estructura`
  y `caracteres` (NUL o surrogates).
- Capa de aprobación: remitente y registrador salen **de la sesión** (no se pasan); errores específicos
  `demasiadas_personas`, `datos_persona {contacto, campo, maximo}`, `documento_grande`.
- La migración de Storage (6.1) lleva el timestamp de su creación, **posterior** a la última del directorio.

**Coordinación con la otra sesión (Editor A3), mismo `main`:**
- `npm run db:reset` recrea la base local de las dos; si un test falla con `AuthRetryableFetchError`,
  la otra sesión reseteó: esperar y repetir. Commits con `git add <archivos>` o `git commit -- <archivos>`.
- La otra sesión **ya hizo push** una vez y arrastró commits de Captura hasta `91bd098` (lógica pura:
  inofensivo). **Hoy `main` va 46 commits por delante de `origin`** con migraciones de las dos líneas.
  Las de Captura (`20260924000001/2`) aún se editan **en su sitio** porque no están en producción: **nadie
  debe hacer `db push` ni push sin coordinarlo** con el usuario (Tareas 8.4 de Captura y 9.6 del Editor A3).

**Pendientes del usuario (Captura):**
- ¿Corregir el bug del prototipo en ramas paralelas del relato? (`narrador.ts`, comentario junto a
  `R(mayus1(...), r)`; hoy dice «Sí, todo cruza: sigue en el paso 6…» en vez de «El paso 6 (…)»).
- ¿Código de aprobación de 4 o 6 caracteres aleatorios? (decisión de §1.2; hoy 4).
- Agregar `"reference/**"` a `globalIgnores` de `eslint.config.mjs` (el agente no puede editarlo).
- En F8: `KAZE_URL` (Config) y `KAZE_APROBAR_SECRETO` (Secret) en Vercel.
- **Storage de Captura (Task 6.1), antes del `db push` de la 8.4** (proyecto compartido con el CMS y el HUB; la revisión
  adversarial no pudo mirar producción). Correr en `nrysdnavawyhaqgruunl` y revisar con el usuario:
  1. `select tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname='storage' order by 1,2;` —
     toda policy sobre `objects`, `buckets` y `s3_multipart_uploads*` debe filtrar por un bucket concreto. Marcar cualquier
     `using (true)`, `auth.role()='authenticated'`, `auth.uid() is not null`, `storage.foldername(...)` sin filtro de bucket,
     o lo concedido a `public`/`anon` (Postgres suma las policies permisivas: una ajena sin filtro abre `kaze-captura`).
  2. `storage.buckets` sin policies de INSERT/UPDATE/DELETE para `anon`/`authenticated` (si hay, un no miembro puede volver
     público o vaciar el bucket).
  3. Policies UPDATE sobre `objects` cuyo `with_check` no filtre bucket (moverían objetos hacia/desde `kaze-captura`).
  4. Código que lea `storage.objects` saltándose el RLS: funciones `security definer` que lo mencionen
     (`select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prosecdef and
     p.prosrc ilike '%storage.objects%';`) y vistas sobre él (`information_schema.view_table_usage`).
  5. Que no exista ya el bucket `kaze-captura` ni policies `kaze_captura_*`; que el límite global de subida sea ≥ 25 MiB;
     que `storage` no esté en los esquemas expuestos; quién tiene la `service_role` y claves S3 (saltan el RLS).
  6. Si `db push` falla con `must be owner of table objects`: parar.
  6b. **Versión de Storage de producción.** La policy de insert depende de lo que Storage le pasa al RLS (`metadata` con
     solo `mimetype`/`contentLength`; al firmar, `application/json`; al copiar, el metadata entero de la fuente): así se
     rechaza copiar y mover. Medido con storage-api v1.65.1 en local. Falla cerrado: si producción es otra versión y
     pasa otra forma, las subidas fallan (no se abre nada). Comprobar la versión y, tras el push, subir un formato.
  7. Tras el push, con una cuenta solo del CMS o del HUB: `list`, descargar, `createSignedUrl`, subir y
     `PUT /bucket/kaze-captura {"public":true}` deben fallar; y un SVG no se sube (`allowed_mime_types`).
- **Aceptado (6.1):** los enlaces firmados sobreviven a la baja de un miembro. Un miembro puede firmar con su sesión una URL
  de descarga larga, y una URL de subida firmada vale 2 h aunque lo den de baja (Storage comprueba el RLS al firmar, no al
  subir). Los objetos son de una sola escritura para los miembros, así que no se pueden reemplazar; revocar del todo exige
  rotar el secreto JWT, que afecta a todo el proyecto compartido. Tampoco se cierra (por API de Storage directa): un miembro
  puede firmar una URL de subida con `upsert` para una ruta **nueva** y reescribir **su propio** archivo durante 2 h (el PUT
  firmado corre sin RLS). No alcanza archivos de otros (las rutas llevan uuid y una ruta existente no se firma con
  `upsert`); los tipos y el tamaño se siguen validando.

**Trampas del entorno que NO hay que redescubrir:**
- La herramienta Write/Edit **convierte los escapes `\uXXXX` en caracteres literales** (invisibles en el
  caso de los diacríticos combinantes). Verificar con `LC_ALL=C.UTF-8 grep -nP "[\x{0300}-\x{036f}]"` y
  reescribir la línea con `node -e` armando la barra con `String.fromCharCode(92)`.
- En Next 16 + Turbopack el CSS compilado está en `.next/static/chunks/*.css`, no en `.next/static/css/`.
- En scripts `npx tsx` fuera del repo, importar con ruta `C:/Users/...` (no `/c/Users/...`).
- Backlog anotado: retención de `aprobacion_intentos.ip_hash`; limpieza de huérfanos de Storage; agregar
  `tareaBpmn` al tipo `Actividad` al portar `sincronizar` (5.2); índices redundantes en `aprobacion_*`.

`npm run e2e` (Playwright) necesita el stack local levantado y seedeado (`npx supabase status`), y
`.env.local` con `KAZE_URL` y `KAZE_APROBAR_SECRETO` (ya están en local).

## Plan en ejecución: Editor A3 (otra línea de trabajo, en paralelo a Captura)

**Hay dos líneas de trabajo vivas sobre el mismo `main`:** Captura de procesos (sección de arriba,
con su propia sesión y su propio prompt más abajo) y el **Editor A3** (esta sección). Usa el prompt
que toque.

El Editor A3 es la pantalla que se abre al hacer clic en un proyecto de `/proyectos` y que llena
`a3_content`. **No existe todavía**: hoy la app en producción es solo la portada (lista + `/admin`).
El usuario lo priorizó el 2026-09-25.

**Estado (2026-09-27):** el usuario **aprobó el plan** y está **en ejecución** con
`superpowers:subagent-driven-development` (subagentes **siempre en primer plano**).

- **Spec:** `docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md` (manda sobre las notas del
  brainstorming, que quedan como histórico).
- **Plan:** `docs/superpowers/plans/2026-09-26-kaze-editor-a3.md` — 53 tareas en 10 fases, con código,
  pruebas y commit por tarea.

**Dónde va:** **F0 ✅ cerrada** (`f685fdd`, 2026-09-27): `npm test` en verde salvo el test en rojo de
Captura en curso (`tests/captura/firma.test.ts`, sin commitear, de la otra sesión) y `tsc` limpio.

| Tarea | Estado |
|---|---|
| 0.1 Tablas, RLS, permisos, relleno | ✅ `6e0c25b` + arreglos de revisión `bbc51d9` + pruebas `68acb6c` |
| 0.2 `a3_guardar_paso` / `a3_tocar_paso` / `a3_marcar_paso` | ✅ `c57e3e9` + arreglos `ccd8875` + menores `f2cf083` |
| 0.3 Sincronización del paso 5 | ✅ `8687ce2` + arreglos `eee766b`, `11dde89`, `c30b2aa` (plan/spec `14848a1`) |
| 0.4 `plan_cambiar_cierre` | ✅ `c948afe` + arreglos `f685fdd` (plan/spec `d518e70`, `2c7fcf2`: recorte como los títulos, `ok` con `anterior`) |
| 0.5 Cierre de F0 | ✅ |

**Siguiente: F1, Task 1.1** (lógica pura en `lib/a3/`, sin stack).

**Pendiente menor (no bloquea):** el `P0002` («proyecto no encontrado») de `a3_guardar_paso`,
`a3_tocar_paso` y `a3_marcar_paso` sale por PostgREST como **HTTP 500** (clase `P0`); la capa de datos lo
traduce igual, así que solo ensucia los logs de la API. Si molesta, cambiarlo por un código propio
(`KZ002`, que sale como 400) en funciones, pruebas de `a3-funciones` y `mensajeDeError` (Task 2.1).

**Pregunta abierta al usuario (no bloquea; mientras no conteste, se sigue el spec):** con el plan en
línea base (paso 6 completo), ¿se puede **agregar** una contramedida nueva al plan desde el paso 5? Hoy
sí (en §4.3 crear no tiene condición): la acción nace sin fechas y, como la primera fecha no cuenta como
cambio, entra al plan sin rastro en el Control de cambios. Alternativas: bloquearlo como el retiro, o
permitirlo registrándolo. Afecta a la Task 6.1 (UI del paso 5) y quizá a `a3_guardar_paso`.

**Cómo se está ejecutando (repetir igual):** por tarea, implementador (sonnet) → revisión de spec
(sonnet) → revisión de calidad (opus) → arreglos por el mismo implementador → re-revisión. Al
implementador se le da el **rango de líneas** de su tarea en el plan (`grep -n "^### Task" <plan>`) más
las líneas 29–84 (reglas; §1 creció con la de los escapes Unicode) y un bloque de reglas de coordinación, en vez de pegar tareas de cientos de
líneas. **Las revisiones de calidad están encontrando defectos del propio plan** (SQL): se corrigen
plan y spec en un commit `docs(editor-a3)` antes de que el implementador los aplique.

**Decisiones tomadas durante la ejecución (ya en spec y plan; no re-litigar):**
- `cambios_plan.actividad_id` con FK `no action`: no se borra una actividad con cambios registrados
  (`borrarActividad` avisa); borrar la acción o el proyecto sí, por cascada. `action_id` sigue en `cascade`.
- Permisos desde cero (`revoke all … from anon, public`) y `revoke execute … from public, anon` en cada
  función: el `alter default privileges … revoke execute from public` por esquema **no** hace nada
  (nota para `AGENTS.md` en la Tarea 9.5). El `insert` de `cambios_plan` exige `autor_id = auth.uid()`.
- `for no key update` sobre el proyecto (con `for update` había interbloqueo con `a3_tocar_paso`).
- **Línea base bloquea el retiro** (decisión del usuario, 2026-09-26): con el paso 6 completo no se
  retira ninguna acción desde el paso 5; antes de la línea base se retira aunque tenga responsable,
  fechas o peso, y la UI del paso 5 pide confirmación si se pierde esa planificación.
- Misma regla en SQL y en `lib/a3/pick.ts` para contramedidas al plan y recorte de títulos
  (`contramedidasRetiradas` alimenta la confirmación). Acción o actividad inexistente en
  `plan_cambiar_cierre` → código propio `KZ001`; `mensajeDeError` traduce `KZ001`/`23503`/`PGRST116` a
  «Ese elemento ya no existe (otra persona lo quitó): recarga la página.»
- `getContenidoPaso` (F2) lee contenido y `rev` en **una** consulta; `bloqueado` devuelve `rev` y
  `contenido` leídos bajo el bloqueo; `guardarPaso` relanza los errores de transporte (sin `code`)
  para que la cola reintente con el mismo id.

**Ojo con el entorno:** la sesión de Captura deja a veces tests **sin commitear** en el árbol
(`tests/data/*.test.ts`, `tests/captura/*.test.ts`) que pueden fallar en `npm test` (p. ej. las de
tiempos de `aprobaciones-sql.test.ts`): no bloquean, se reportan aparte. **Límites de uso:** tres
subagentes se cortaron (dos por límite de sesión, uno por el semanal). Antes de relanzar, mirar
`git log` y `git status`: a veces alcanzan a commitear antes de cortarse. Los ids de subagente de una
sesión no sirven en otra: en una sesión nueva, relanzar la tarea con un implementador nuevo. Dentro de
la misma sesión, un subagente cortado se reanuda con `SendMessage` a su id (conserva su contexto).
**Kong tras `db:reset`:** a veces el `seed` da 502 (`AuthRetryableFetchError`) porque Kong se queda con
la IP vieja del contenedor de auth: `docker restart supabase_kong_cota`, esperar a `healthy` y repetir.
**Escapes Unicode:** las herramientas Edit/Write convierten `\u00a0` y compañía en el carácter
literal (regla en §1 del plan): comprobar los bytes y, si hace falta, escribirlos con un script de Node.

| Fase | Tareas | Estado |
|---|---|---|
| F0 Base de datos | 0.1–0.5 | ✅ `f685fdd` |
| F1 Lógica pura | 1.1–1.13 | ⬜ |
| F2 Datos | 2.1–2.7 | ⬜ |
| F3 Esqueleto | 3.1–3.4 | ⬜ |
| F4 Pasos 1–3 (primer punto usable) | 4.1–4.4 | ⬜ |
| F5 Paso 4 | 5.1–5.6 | ⬜ |
| F6 Paso 5 | 6.1–6.2 | ⬜ |
| F7 Paso 6 | 7.1–7.3 | ⬜ |
| F8 Paso 7 | 8.1–8.3 | ⬜ |
| F9 Cierre (semilla, E2E, enlaces, despliegue con el usuario) | 9.1–9.6 | ⬜ |

Ojo al ejecutar: `npm run db:reset` recrea la base local **de las dos sesiones**; las filas de
`/proyectos` solo se vuelven enlaces en la 9.4 (para que un push de Captura no publique un editor a
medias); migraciones `20260926…` con timestamp posterior a las de Captura (`20260924…`): el `db push` a
producción va coordinado (Tarea 9.6).

Correcciones importantes respecto a las notas viejas: lo que pasa al plan es la **contramedida** (no la
propuesta), el paso 6 tiene actividades y control de cambios, el paso 7 son reuniones con compromisos,
y **los KPIs de los pasos 1/3/7 son las filas de `kpis`**.

Dos hechos que cambian el diseño y no hay que redescubrir: **`a3_content` está vacío (`{}`) en los
tres proyectos de producción** (el seed nunca cargó el contenido del prototipo), y **las tablas
`kpis`, `actions` y `business_cases` sí tienen datos** de A3-014 y A3-012.

### Prompt para retomar el Editor A3 (copiar y pegar)

```
Retoma el Editor A3 de Kaze en C:\Users\pauld\dev\cota. Lee docs/superpowers/START-HERE.md
(sección "Plan en ejecución: Editor A3") y AGENTS.md, y verifica git log + git status
(rama main, origin github.com/pauldv-coder/Kaze).

El plan docs/superpowers/plans/2026-09-26-kaze-editor-a3.md está APROBADO y en ejecución
con superpowers:subagent-driven-development. Sigue exactamente donde dice START-HERE:
primero cierra lo que esté a medias (la tabla "Dónde va" y el párrafo "Siguiente"; mira
git status por cambios del Editor A3 sin commitear), y luego la siguiente tarea ⬜, sin
pararte a preguntarme entre tareas.

Por tarea: implementador (sonnet) → revisión de spec (sonnet) → revisión de calidad (opus)
→ arreglos del mismo implementador → re-revisión. A cada subagente pásale el rango de
líneas de su tarea en el plan (grep -n "^### Task" <plan>) y las líneas 29–84 de reglas,
no el plan entero. Si una revisión encuentra un defecto del propio plan, corrige plan y
spec (commit docs) antes de que se aplique en código; si es una decisión de producto,
pregúntame. Al cerrar cada tarea/fase, actualiza la tabla de §3 del plan y la de
START-HERE. Si un subagente se corta por límite de uso, mira git log/status antes de
relanzarlo (a veces alcanza a commitear).

El prototipo (solo referencia visual) está en
reference/prototype/Cota - Editor A3 v2.dc.html; léelo con grep (en el panel del navegador
sale como instantánea sin renderizar).

OJO: Captura de procesos lo estoy trabajando EN OTRA SESIÓN sobre el mismo main. No toques
lib/captura, app/(app)/procesos, reference/captura, lib/data/procesos.ts,
lib/data/aprobaciones.ts, lib/auth/guards.ts ni su plan/spec; haz git add por nombre de
archivo (nunca -A ni .); no reescribas su sección ni su prompt en START-HERE; y no hagas
push sin preguntarme (push = deploy y arrastra también sus commits). npm run db:reset
recrea la base local de las dos sesiones: tras cada reset, npm run seed.

No introduzcas contraseñas ni pegues claves en servicios externos: eso lo hago yo. A los
subagentes, TODO en primer plano (nunca run_in_background). En bash usa rutas /c/Users/...,
no C:\Users\...
```

## ✅ Estado a 2026-09-25: SSO FUNCIONANDO en las TRES apps

**Una sesión iniciada en Kaze abre el HUB y el CMS sin volver a autenticarse.** Verificado sin
navegador, presentando la misma cookie a las tres:

| Prueba (una sola sesión, emitida por Kaze) | Resultado |
|---|---|
| `kaze.ventosolutions.ca/proyectos` | `200` ✅ |
| `hubvento.ventosolutions.ca/` | `200` ✅ |
| `vento-cms.ventosolutions.ca/studio` | `200` ✅ |
| `vento-cms.../login` **con** sesión | `307 -> /studio` ✅ (el proxy reconoce al usuario) |
| los tres sin sesión (control) | `307 -> /login` ✅ |

La cookie es una sola: `sb-nrysdnavawyhaqgruunl-auth-token`, `Domain=.ventosolutions.ca`, `Path=/`,
`Secure`, `SameSite=lax`.

⚠️ **Al probar el CMS, gatea `/studio`, no `/`.** Su `proxy.ts` solo protege `/studio`; la raíz
redirige por su cuenta y da un `307` que parece un fallo de SSO sin serlo. La señal más limpia es
`/login` **con** sesión: si el SSO funciona, responde `307 -> /studio`.

Cómo reproducir la prueba en cualquier momento, sin contraseñas: generar un token de `recovery`
(ver "Recuperar el acceso del admin"), canjearlo con `curl -c jar` contra
`kaze.ventosolutions.ca/auth/confirm`, y presentar ese `jar` a las dos apps con `curl -b jar`.

### La T10 (contexto anterior, 2026-09-22)

Producción corre el código nuevo (`50bd33b`) contra el proyecto compartido y lee el esquema `kaze`.
Verificado de punta a punta:

| Comprobación | Resultado |
|---|---|
| Deploy de producción | `50bd33b` · `● Ready` (build 26 s) |
| `https://kaze.ventosolutions.ca/proyectos` sin sesión | `307 -> /login` |
| `https://kaze.ventosolutions.ca/login` | `200`, TLS válido |
| Escaneo del bundle (HTML + 9 chunks JS) | **cero** `sb_secret_` |
| Los 3 A3 en `/proyectos` | confirmado por el usuario con `info@ventosolutions.ca` |

**`/admin` vuelve a ser seguro de usar**: las server actions escriben en `kaze.profiles`, no en el
`public` del CMS. El dominio definitivo es **`kaze.ventosolutions.ca`** (Hostinger sí aceptó el
nombre corto; no hizo falta el alterno `kazevento`). DNS: `CNAME` en la zona de Hostinger apuntando
al destino que da Vercel — **sin** carpeta ni subdominio de hosting, que Hostinger aquí es solo DNS.

### Lo único que falta de la T10

**[USUARIO] Redirect URLs** — Supabase → `nrysdnavawyhaqgruunl` → Authentication → URL Configuration:
añadir `https://kaze.ventosolutions.ca/**` a *Redirect URLs* (**añadir, no sustituir**; el Site URL
sigue apuntando al HUB). El login con contraseña no lo necesita; **las invitaciones de `/admin` sí**.

### Por qué el SSO llevaba 69 días sin encenderse (no era el código)

El commit del SSO del HUB (`a5668af`) estaba en `origin/main` **desde el 15-jul-2026** y aun así no
funcionaba nada. Tres causas encadenadas, ninguna en el código:

1. **El HUB nunca llegó a desplegar ese commit.** Sus deploys se quedaban en `Queued` para siempre
   (el CLI los muestra como `UNKNOWN` pasado un tiempo). En plan **Hobby solo se construye un build
   a la vez**, y basta un deploy colgado para que todos los siguientes esperen tras él. Producción
   siguió sirviendo el build del 14-jul, un día anterior al commit. **Síntoma a reconocer:
   deployments en `Queued` sin avanzar y "Another build is in progress" en el dashboard. Se arregla
   cancelándolos todos y lanzando UNO.**
2. **Las variables de Supabase del HUB en producción eran distintas de las de su `.env.local`**:
   tenían otra clave publicable (`sb_publishable_KYDRu…` en vez de `…Fbza7…`). Ambas son válidas
   contra el proyecto, así que nada fallaba de forma ruidosa. Como estaban de tipo `Secret`, **nadie
   podía leerlas para comparar** — ni el usuario ni el agente. Pasarlas a `Config` fue lo que
   permitió verlas y corregirlas.
3. **Guardar varias variables seguidas en Vercel disparó un redeploy por cada guardado**, y uno de
   esos builds se construyó justo cuando una variable estaba borrada. Al terminar se auto-promovió y
   **tumbó el HUB con 500**. Lo salvó el *fail-closed* de su `proxy.ts`, que devuelve 500 cuando
   faltan `NEXT_PUBLIC_SUPABASE_URL`/`ANON_KEY` en vez de servir una app que no puede hablar con
   Supabase. Se restauró con `npx vercel promote <deployment-anterior>`.

**Reglas que salen de aquí:** edita todas las variables y haz **un solo** redeploy al final; las
`NEXT_PUBLIC_*` se hornean en el build, así que cambiarlas no surte efecto sin reconstruir; y un
`● Ready` no prueba que el alias sirva ese build — hay que mirar `vercel alias ls`.

### Qué significa "Cerrar sesión" ahora (T12 Step 3, verificado)

Con la cookie de apex, **cerrar sesión en cualquiera de las tres apps cierra las tres**. Es el
comportamiento deseado — un "Cerrar sesión" que te dejara dentro del HUB sería peor — y **no se
arregla** cambiando `scope: 'local'` a `'global'`: eso además tumbaría las sesiones del usuario en
sus otros dispositivos.

Verificado ejecutando el mismo `signOut({ scope: 'local' })` que la server action de Kaze:

- Emite **dos** borrados del mismo nombre de cookie: uno con `domain=.ventosolutions.ca` y otro
  **host-only**. El segundo es la limpieza de cookies antiguas que trae `@supabase/ssr` 0.12.0
  (el HUB, con 0.10.3, **no** la hace).
- Además **revoca la sesión en el servidor**: al reenviar después los mismos bytes de cookie, las
  tres apps responden `307 -> /login`. O sea, `scope: 'local'` significa "esta sesión", no "esta app",
  y copiar la cookie a otro sitio no la resucita.

### El CMS llevaba 71 días sin desplegar por el AUTOR de un commit (resuelto)

`vento-cms` no construía nada desde hacía 71 días y sus deploys aparecían como **`● Blocked`** en el
listado, sin alerta ni correo. El motivo lo dio el dashboard:

> *"The deployment was blocked because the commit author did not have contributing access to the
> project on Vercel. The Hobby Plan does not support collaboration for private repositories."*

**En plan Hobby, un repo PRIVADO solo despliega commits cuyo autor Vercel reconoce como dueño del
proyecto.** El commit del SSO (`eb1e0f0`) se había firmado con el correo **global**
`pauldiazveg@gmail.com`, mientras que ese repo usa en su config local el correo `noreply` de GitHub
(`83824766+pauldv-coder@users.noreply.github.com`). GitHub no lo atribuyó a la cuenta → Vercel lo
bloqueó.

Por qué no se notó antes en los otros repos: **`Kaze` es público** (la restricción no aplica) y
`vento-hub` es privado pero su config local ya usaba el correo bueno.

**Arreglo, sin reescribir historia:** a Vercel le basta con que **el commit de cabeza** tenga el autor
correcto. Un commit vacío firmado con la identidad del repo desbloquea el deploy (`a1eeaab`):

```bash
git -c user.email="83824766+pauldv-coder@users.noreply.github.com" commit --allow-empty -m "chore: desbloquear deploy"
```

**Prevención:** en cada repo privado, `git config user.email` debe ser el correo que GitHub atribuye
a la cuenta. Si un repo privado "no despliega", mira el autor del commit de cabeza **antes** de
sospechar del build.

Después de desbloquearlo hizo falta lo mismo que en el HUB: sus tres `NEXT_PUBLIC_*` eran `Secret`
(ilegibles) y tenían la clave publicable vieja. Pasadas a `Config` con los valores buenos y
reconstruido, el SSO del CMS quedó verificado.

### Cómo quedaron las variables de Vercel — y la trampa del *tipo*

Estado final (proyecto `kaze`, Production + Preview):

| Variable | Tipo | Valor |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Config** | `https://nrysdnavawyhaqgruunl.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Config** | `sb_publishable_…` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | `sb_secret_…` (solo servidor; **reemplazada el 2026-12-13**: la anterior daba 401, ver «8.4 hecha») |

Lo que costó media sesión descubrir: **las tres se habían creado como tipo `Secret`**, y una variable
`Secret` en Vercel es de **solo escritura** — `vercel env pull` devuelve `[SENSITIVE]` en vez del
valor, así que *nadie* (ni el usuario ni el agente) puede verificar qué contiene. Además Vercel ahora
**bloquea** guardar una variable `NEXT_PUBLIC_` de tipo `Secret`, porque Next.js la inyecta en el
bundle del navegador: sale el aviso *"Remove the public framework prefix… or change the variable to
Config"*. **No hay que borrar y recrear**: el propio aviso trae un botón **"Change to Config"** que
lo arregla en un clic (el valor de la `ANON_KEY` sí hay que volver a pegarlo, porque siendo `Secret`
Vercel ya no puede mostrarlo).

Corolario para el futuro: **`NEXT_PUBLIC_*` → `Config`; todo lo demás → `Secret`.** Y el comando de
verificación de abajo solo sirve contra variables `Config`; una `Secret` siempre saldrá
`[SENSITIVE]`, y eso es lo correcto.

Verificación segura sin exponer valores (solo prefijos; borra el archivo al terminar):
```bash
cd /c/Users/pauld/dev/cota && npx vercel env pull /tmp/kaze-env.tmp --environment=production --yes >/dev/null 2>&1 && for v in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY; do printf "%-32s " "$v"; grep "^$v=" /tmp/kaze-env.tmp | cut -d= -f2- | tr -d '"' | cut -c1-15; done; rm -f /tmp/kaze-env.tmp
```

### Recuperar el acceso del admin sin depender del correo

`info@ventosolutions.ca` es **la misma cuenta en Kaze, el HUB y el CMS** (comparten `auth.users`):
una sola contraseña para las tres, y cambiarla en una la cambia en todas.

Si se pierde, no hace falta SMTP ni tocar el Site URL. `app/auth/confirm/route.ts` acepta **cualquier**
`EmailOtpType`, así que se genera un token de `recovery` con la clave de servicio y se arma el enlace
a mano — **esto esquiva por completo la lista de Redirect URLs**:

```js
// node con NODE_PATH=/c/Users/pauld/dev/cota/node_modules; la clave sale del .env.local del HUB
const { data } = await db.auth.admin.generateLink({ type: 'recovery', email: 'info@ventosolutions.ca' })
// -> https://kaze.ventosolutions.ca/auth/confirm?token_hash=<data.properties.hashed_token>&type=recovery
```

El enlace canjea el token en el servidor y deja al usuario en `/cuenta/contrasena`, donde **él**
escribe la contraseña. Es de un solo uso y caduca (1 h por defecto). **El agente no introduce
contraseñas**; solo genera el enlace.

### El incidente de la clave secreta (resuelto, sin exposición)

Al configurar Vercel se pegó por error la `sb_secret_` en `NEXT_PUBLIC_SUPABASE_ANON_KEY`, y el
redeploy corrió con eso. **Verificado que NO se expuso**, por dos vías:
- **Empírica:** se descargó el HTML y los 8 chunks JS que recibe el navegador en `/login` del deploy
  afectado y se buscó el prefijo `sb_secret_`: **cero apariciones**.
- **Estructural:** `lib/supabase/client.ts` (el único cliente de navegador) **no lo importa nadie**
  — es código muerto — y ninguno de los 5 componentes `'use client'` toca Supabase. La variable solo
  vive en código de servidor, que nunca se envía al visitante.

Por eso **no hizo falta rotar la clave** (rotarla habría tumbado también el HUB, que usa la misma).
Pero fue suerte de arquitectura: el día que un componente de navegador use ese cliente, una secreta
en esa variable **sí** se filtraría.

Escaneo reutilizable (solo reporta si aparece; nunca imprime el valor):
```bash
U="https://<deployment>.vercel.app"; T=$(mktemp -d); curl -s "$U/login" -o "$T/p.html"; grep -oE '/_next/static/[^"'"'"' ]+\.js' "$T/p.html" | sort -u | while read -r c; do curl -s "$U$c" | grep -q "sb_secret_" && echo "!! sb_secret_ en $c"; done; grep -q sb_secret_ "$T/p.html" && echo "!! en el HTML"; echo "escaneo terminado"; rm -rf "$T"
```

## Plan de migración a esquema `kaze` + SSO — ✅ cerrado (2026-09-25)

**Cerrado.** Las 14 tareas hechas y desplegadas, con el SSO verificado en las tres apps (ver "Estado a
2026-09-25" arriba). Solo queda sin hacer el **Step 2 de la T12** (no-miembro en producción), que
necesita una cuenta desechable: está en "Pendientes conocidos".

**Plan:** `docs/superpowers/plans/2026-09-20-kaze-migracion-esquema-sso.md` (14 tareas, 5 fases).
**Spec:** `docs/superpowers/specs/2026-09-20-kaze-migracion-esquema-sso-design.md` (aprobado).
**Metodología:** `superpowers:subagent-driven-development`, un subagente por tarea.

Kaze se consolida dentro del proyecto Supabase compartido **`nrysdnavawyhaqgruunl`** (donde ya
viven el CMS en `public` y el HUB en `hub`) como esquema **`kaze`**, en vez de restaurar su proyecto
propio pausado. Motivo: el plan Free permite 2 proyectos activos y están ocupados.

| Tarea | Estado |
|---|---|
| T1 esquema `kaze` sin trigger en `auth.users` | ✅ `22d4f5e` + `b45d536` |
| T2 RLS por membresía (`kaze.es_miembro()`) | ✅ `9ff4ffb` |
| T3 clientes y tipos apuntando a `kaze` | ✅ `2dade33` |
| T4 seed crea perfiles + usuario `ajeno` | ✅ `b8719e6` + `6208bb4` |
| T5 suite existente contra `kaze` | ✅ `90a314b` |
| T6 test de no-miembro (probado en rojo y en verde) | ✅ `4e04175` + `df950f2` |
| T7 invitación crea perfil, admite cuentas del CMS | ✅ `6787988` |
| T8 cierre de la fase local | ✅ `42a0cd2` — **51/51 tests**, tsc, build |
| T9 aplicar en el proyecto compartido | ✅ `f80f730` — ver abajo |
| **T10 Vercel + dominio → producción arreglada** | ✅ **hito cumplido** — falta solo el Step 3 (Redirect URLs, [USUARIO]) |
| T11 flip de cookies apex en los 3 repos (SSO) | ✅ desplegado en los **tres**: Kaze `73cd257`+`5862bdb`, HUB `a5668af`, CMS `eb1e0f0`+`a1eeaab` |
| T12 verificar SSO | ✅ Steps 1 y 3 verificados en las tres apps; **Step 2 pendiente** (necesita una cuenta de prueba, ver Pendientes) |
| T13 tile en `hub.modules` | ✅ fila `improvement` → Kaze, `production`, url `kaze.ventosolutions.ca`; tile verificado renderizado en la portada del HUB |
| T14 docs + revisión final | ✅ `START-HERE.md` y `docs/DEPLOY.md` al día |

**Cómo se ejecutó la T10:** se verificó primero contra la URL de Vercel
(`kaze-pauldvcoders-projects.vercel.app`) para no esperar al DNS, y el dominio se resolvió en
paralelo. Funcionó: el DNS de Hostinger ya había propagado cuando se comprobó. El login con
contraseña no depende de las Redirect URLs de Supabase; las invitaciones de `/admin` sí, así que hay
que añadirlas **antes** de usar `/admin` (es el único paso que queda de la T10).

### Qué quedó en el proyecto compartido (T9, verificado)

9 tablas en `kaze`, 34 policies, `es_miembro` como `security definer`, esquema expuesto en la Data
API junto a `api`, `public`, `hub` y `graphql_public`. Datos: **3 proyectos** (A3-012, A3-014,
A3-030), **3 clientes**, **1 perfil** (`info@ventosolutions.ca`, rol `admin`), **0** usuarios
`@cota.test`, **0** miembros colgados. `anon` recibe `permission denied for schema kaze`.

### Hallazgos de la ejecución que NO hay que redescubrir

1. **El plan tenía tres defectos que habrían mordido en producción**, todos corregidos:
   migraciones en subdirectorio (el CLI no recursa: habría aplicado las viejas y recreado el
   trigger), scripts que construían su propio cliente sin la opción de esquema, y el `upsert` del
   admin dentro del `else` — que en el proyecto compartido, donde esa cuenta ya existe, habría dejado
   al admin entrando sin membresía y sin ver nada.
2. **Exposed schemas vive en Integrations → Data API**, es un desplegable que **solo lista esquemas
   que existen**, y **hay que pulsar Save**. Por eso primero se aplica la migración y después se expone.
3. **No hay NINGÚN trigger sobre `auth.users` en el proyecto compartido.** El `on_auth_user_created`
   del `schema.sql` del CMS no existe en el proyecto vivo. No lo quitamos nosotros (el escaneo previo
   descartó cualquier `drop trigger`), pero **no se tomó foto de antes** — debió hacerse. Para Kaze da
   igual. **Para el CMS puede significar que sus usuarios nuevos no reciben perfil** — avisado al
   usuario, pendiente de que lo revise en el repo del CMS.
4. **El proyecto compartido tiene activado "Automatically expose new tables"**, que la propia Supabase
   recomienda desactivar. Es de todo el proyecto (afecta al CMS y al HUB): no tocar sin revisar.
   Para `kaze` verificado que no concede nada a `anon`.
5. **`/rest/v1/` raíz exige clave secreta**, pero un endpoint de tabla con `Accept-Profile: <esquema>`
   y la clave publicable devuelve `PGRST106` listando los esquemas expuestos. Útil para verificar.
6. **Docker Desktop estaba detenido** al cerrar la sesión. Arrancarlo antes de trabajar en local.
7. **La carpeta temporal de la sesión de Claude no es visible desde la terminal del usuario.** Si se
   le da un script para correr, ponerlo en `~/` y borrarlo después.
8. **En bash, las rutas Windows con `\` se rompen.** Dar siempre `/c/Users/...`.

## Siguiente después de la migración

La migración y el SSO están **cerrados**. Lo que sigue, en paralelo y en sesiones distintas:

- **Captura de procesos**: en ejecución (ver la primera sección). Reemplazó al diagramador BPMN: el
  spec `docs/superpowers/specs/2026-07-26-kaze-diagramador-bpmn-design.md` queda **sustituido** por
  `docs/superpowers/specs/2026-09-24-kaze-captura-procesos-design.md`.
- **Editor A3**: en ejecución (ver "Plan en ejecución: Editor A3").

Después, el orden previsto sigue siendo: Casos de negocio → Indicadores → Kanban → Vista de Cliente.

## Prompt para retomar Captura de procesos (copiar y pegar en la siguiente sesión)

```
Retoma Captura de procesos de Kaze en C:\Users\pauld\dev\cota. Lee docs/superpowers/START-HERE.md
(sección "Plan en ejecución: Captura de procesos (BPMN)") y AGENTS.md, y verifica git log +
git status (rama main, origin github.com/pauldv-coder/Kaze).

El plan docs/superpowers/plans/2026-09-24-kaze-captura-procesos.md (spec
docs/superpowers/specs/2026-09-24-kaze-captura-procesos-design.md) está APROBADO y en
ejecución con superpowers:subagent-driven-development. F0–F8 están cerradas y Captura está EN
PRODUCCIÓN desde el 2026-12-13 (HEAD esperado: el commit que deja este prompt, o posterior; Next 16.5.1).
Siguiente: la revisión final de integración de toda la rama, ya desplegada (paso 4 de la 8.2;
references/final-review.md del skill, con el ruling del ledger: revisión de integración en opus sobre las
costuras entre fases + triage de los diferidos del ledger; UNA ronda de arreglos y UNA re-revisión). Lo que
salga se despliega con push coordinado conmigo. Después, las «Decisiones pendientes del usuario» de START-HERE.
NADA de `npm run db:reset` (la base local es compartida) ni `npm run seed` sobre la base ya sembrada.
Re-extrae los encargos con el script task-brief (el plan cambió). Mira en el ledger los
«carry» y diferidos (p. ej. KAZE_URL para la 8.3). Medida: un bloque R1 gasta ~70 % del límite de
5 horas; cuando el límite corta a un subagente, se reanuda con SendMessage tras el reinicio.
Sigue sin pararte hasta cerrar la revisión y su ronda de arreglos; antes de cada paso mira el uso
(mcp__ccd_session_mgmt__get_usage) y para con un relevo limpio si no alcanza
(la 8.4, el despliegue, la hacemos juntos). Lo diferido de cada revisión está en el ledger
del controlador (.superpowers/sdd/2026-09-24-kaze-captura-procesos/progress.md). Lee en START-HERE «Dónde va F4» y «Cómo se
trabaja» antes de empezar: el rigor va por nivel de riesgo (§3b del plan). Por tarea:
implementador → revisión según su nivel → arreglos del mismo implementador → verificación
tuya (tests + diff). A cada subagente pásale el rango de líneas de su tarea
(grep -n "^### Task" <plan>), las reglas (líneas 40–70) y las notas que abren su tarea, no
el plan entero. Si una revisión encuentra un defecto del propio plan, corrige plan y spec
(commit docs(plan)) antes de aplicarlo en código; desde ahí manda el código. Al cerrar cada
fase, actualiza la tabla de START-HERE (solo la sección de Captura).

OJO: el Editor A3 lo estoy trabajando EN OTRA SESIÓN sobre el mismo main. No toques
lib/a3, app/(app)/proyectos/[code], tests/data/a3-*, las migraciones 20260926*, ni su
plan/spec; haz git add por nombre de archivo (nunca -A ni .) o git commit -- <archivos>;
no reescribas su sección ni su prompt en START-HERE. Un db:reset recrea la base de las dos
sesiones: si un test falla con AuthRetryableFetchError, espera y repite. NO hagas push ni
`npx supabase db push` sin preguntarme (push = deploy y arrastra también sus commits).

No introduzcas contraseñas ni pegues claves en servicios externos: eso lo hago yo. A los
subagentes, TODO en primer plano (nunca run_in_background). Antes de trabajar en local:
Docker Desktop y `npx supabase status` (si no corre, `npx supabase start`; puertos 553xx;
no tocar *_loro). En bash usa rutas /c/Users/..., no C:\Users\...
```

## Coordenadas

| Qué | Dónde |
|---|---|
| Repo | `C:\Users\pauld\dev\cota` — rama `main` · remoto `github.com/pauldv-coder/Kaze` |
| **App en producción** | **`https://kaze.ventosolutions.ca`** — alias de Vercel `kaze` (scope `pauldvcoders-projects`); sigue sirviendo también en `kaze-pauldvcoders-projects.vercel.app` |
| DNS del dominio | zona de Hostinger (NS `ns1/ns2.dns-parking.com`), `CNAME` al destino que da Vercel. **Nunca** con la herramienta "Subdominios" del hPanel: eso crea carpeta + `A` al hosting |
| Login producción (admin real) | `info@ventosolutions.ca` — **misma cuenta y contraseña que el HUB y el CMS** |
| **Supabase de producción** | **`nrysdnavawyhaqgruunl`** (compartido con CMS y HUB), esquema `kaze` |
| Repo enlazado a | `nrysdnavawyhaqgruunl` (`supabase/.temp/project-ref`) |
| Proyecto viejo | `kvjpxnswvlxzxdzgycbh` — **pausado**, sin datos únicos, pendiente de borrado deliberado |
| Claves del proyecto compartido | `C:\Users\pauld\dev\vento-hub\.env.local` (`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`) |
| Supabase local | API `http://127.0.0.1:55321` · Studio `55323` · keys: `npx supabase status` |
| Login local (demo, admin) | `carmen@cota.test` / `cota-demo-2026` |
| Vento HUB | `C:\Users\pauld\dev\vento-hub` · `hubvento.ventosolutions.ca` · esquema `hub` |
| Vento CMS | `C:\Users\pauld\OneDrive\Documentos\Full Stack\vento-cms` · esquema `public` |

## Qué es esto

Port del módulo de mejoramiento de procesos de **Cota** (consultoría lean): prototipo `.dc.html` →
app real **Next.js 16 + Supabase**, marca de producto **Kaze**. Orden de trabajo: Fundación ✅ →
módulo admin ✅ → Lista de Proyectos tajada 1 ✅ → **migración a `kaze` + SSO (en curso)** →
diagramador BPMN → Editor A3 → Casos → Indicadores → Kanban → Vista de Cliente.

## Notas técnicas que NO hay que redescubrir

Todas las reglas duras están en `AGENTS.md` (esquema `kaze`, migraciones timestamped, nada de
triggers en `auth.users`, `es_miembro()`, techo de 1000 filas, zona horaria `America/Bogota`,
`.order()` con desempate, `h-dvh` en el shell, puertos 553xx, `proxy.ts` y no `middleware.ts`).
Lo específico de esta fase:

- **Nada crea perfiles solo.** Si un usuario entra y no ve **nada**, sospechar de un perfil ausente
  en `kaze.profiles` antes que del RLS. Los crean `/admin` al invitar, el seed y `create-admin.ts`.
- **`scripts/` y los tests construyen su propio cliente**: no heredan `db: { schema: 'kaze' }` de
  `lib/supabase/`. Hay que pasarlo explícitamente.
- **El test de seguridad `tests/data/rls-no-miembro.test.ts`** depende de que `ajeno@cota.test`
  exista en local **sin** perfil. Existe solo en local: en producción se borró a propósito.
- **Invitar desde Kaze a alguien que ya tiene cuenta del CMS** no crea usuario nuevo: solo le añade
  la fila en `kaze.profiles`. `/admin` muestra "Ya tenía cuenta en el ecosistema Vento".

## Hallazgos de la revisión final de la migración (2026-09-25)

### ✅ RESUELTO — `/admin` ya se gatea por membresía (`6f8868c`)

Era el hallazgo crítico: `/admin` se había quedado con el modelo mental viejo de `auth.users` y
listaba a **todos** los usuarios del proyecto compartido, así que un admin de Kaze veía el correo de
cada usuario del CMS y del HUB; además *reactivar* levantaba bloqueos que Kaze nunca puso.

Arreglado con TDD (6 tests nuevos, 5 en rojo primero):

- **`getUsers` parte ahora de `kaze.profiles`**, no de `auth.admin.listUsers()`, y enriquece con
  `getUserById` por miembro en paralelo. El motivo de no usar `listUsers` está en el código: su
  techo de 1000 filas es sobre el **pool compartido**, así que el día que el CMS pase de 1000
  usuarios, miembros legítimos de Kaze desaparecerían de la lista sin aviso.
- **`assertMiembro()` guarda las tres acciones** (`setRole`, `desactivar`, `reactivar`) y falla con
  un mensaje que dice qué pasó. Sustituye a `rolOf`, que era quien producía el `PGRST116`. En
  `setRoleCore` la guardia va **antes** del corto-circuito: si no, promover a admin se la saltaba.

**Deuda consciente (decisión del usuario):** `desactivar` **sigue baneando la cuenta compartida**, o
sea expulsa también del HUB y del CMS. La alternativa correcta — revocar solo la membresía de Kaze —
exige migración (columna de estado en `kaze.profiles` y que `es_miembro()` la mire). Está
documentado en el propio `deactivateUserCore` para que nadie lo lea como un descuido.

### 🟠 La cookie del apex es legible por JavaScript en todo `*.ventosolutions.ca`

El spec (`§ riesgos`) aceptó la cookie de apex razonando que el sitio corporativo *"no puede leerla
si es `httpOnly`"*. La implementación hace lo contrario, y con razón: `cookie-options.ts` dice
**"NUNCA httpOnly: el browser client escribe vía document.cookie"**. O sea, la premisa que sostenía
la mitigación es falsa: **un XSS o un script de terceros en cualquier subdominio del apex — incluido
el sitio de marketing — se lleva la sesión de las tres apps**. Queda anotado, no resuelto.

### 🟡 La invariante "archivo byte-idéntico" ya está rota

Los tres `cookie-options.ts` **no** son byte-idénticos (`md5sum` distinto): la copia de Kaze actualizó
la cabecera y la del CMS además está en CRLF. El **objeto exportado sí** es idéntico en los tres, así
que el SSO no corre peligro — pero la invariante, tal como está redactada, ya no detecta nada.

### 🟡 Otros

- **Tercer comentario obsoleto sobre el trigger eliminado**, además de los dos ya anotados:
  `tests/data/projects-list.test.ts:44` (habla de un default que el trigger escribía; ni hay trigger
  ni la columna tiene default, y cita un archivo que ya no existe con ese nombre).
- **`getProjects` (`lib/data/projects.ts:11-18`) sin guardia de truncamiento** — el único hueco; el
  resto de lecturas de lista pasan por `selectAllRows`. Es código muerto en la app (solo lo usan los
  tests) y es **anterior** a esta migración.
- **`scripts/create-admin.ts:55-64` borra en duro** todo correo `@cota.test` de `auth.users`. Antes
  esa tabla era solo de Kaze; ahora la comparten el CMS y el HUB, y el borrado es en cascada.
- **La limpieza de `tests/data/users.test.ts:106` no está en `finally`:** si ese test falla antes,
  deja a `ajeno@cota.test` con perfil y **`rls-no-miembro.test.ts` falla en todas las corridas
  siguientes** hasta un `db:reset` — justo el test que más importa de este bloque.
- **El seed del HUB (`vento-hub/supabase/schema-hub.sql:61`) sigue diciendo** `url: null` /
  `status: 'development'` para `improvement`. El tile se actualizó en el alojado (así lo decidió el
  plan), pero el repo del HUB miente sobre su propio seed.

## Pendientes conocidos

- **(Usuario, bloquea `/admin`)** añadir `https://kaze.ventosolutions.ca/**` a las Redirect URLs del
  proyecto compartido — T10 Step 3, ver arriba.
- **(Usuario)** pasar `NEXT_PUBLIC_COOKIE_DOMAIN` del HUB de `Secret` a `Config`. Sigue ilegible: si
  contuviera `ventosolutions.ca` **sin** el punto inicial, el HUB escribiría cookies que Kaze no ve y
  no habría forma de detectarlo mirando. (En el CMS y en Kaze ya es `Config` y está verificada.)
- **(T12 Step 2, único paso del plan sin hacer)** comprobar en producción que una cuenta **sin** fila
  en `kaze.profiles` entra pero ve **cero** proyectos. No se hizo porque la única cuenta candidata del
  proyecto compartido (`a52bd991…`) puede ser de otra persona y entrar como ella no es del agente
  decidirlo. Lo limpio es crear una cuenta desechable, comprobarlo y borrarla. El comportamiento ya
  está cubierto por `tests/data/rls-no-miembro.test.ts`, probado en rojo y en verde; lo que falta es
  la confirmación en producción.
- **Deriva de versiones de `@supabase/ssr` entre repos**: Kaze `0.12.0`, HUB `0.10.3`. Hoy
  interoperan (mismos defaults de cookie, mismo `base64url`, mismo `MAX_CHUNK_SIZE`) y está
  verificado que la 0.10.3 lee lo que escribe la 0.12.0. Pero un archivo de opciones byte-idéntico
  **no garantiza cookies idénticas**: cada versión mezcla contra sus propios defaults. El invariante
  real es alinear también la versión del paquete en los tres repos.
- **El comentario de `cookie-options.ts` dice "las versiones actuales limpian las cookies host-only
  viejas"**, lo cual es cierto en Kaze (0.12.0) y **falso en el HUB** (0.10.3). Al ser archivo
  byte-idéntico, corregirlo exige editarlo a la vez en los tres repos.
- **(Usuario)** revisar en el repo del CMS por qué no existe su trigger `on_auth_user_created` en el
  proyecto vivo, y si sus usuarios nuevos están recibiendo perfil.
- **(Usuario)** decidir sobre "Automatically expose new tables" en el proyecto compartido.
- **(Usuario, opcional)** hoy `npm run lint` da **111 errores y 92 warnings, todos en `reference/`**;
  falta que el usuario agregue `"reference/**"` a `globalIgnores` de `eslint.config.mjs` — un hook
  local bloquea que el agente edite ese archivo.
- **`lib/supabase/client.ts` es código muerto.** Borrarlo cierra la puerta a que una clave secreta en
  la variable pública llegue algún día al navegador.
- **Re-invitar a un invitado que nunca aceptó** toma la rama "ya existe": le da membresía pero no le
  genera enlace, y `/admin` le dice que entre con su contraseña — que no tiene. Además la creación
  no es atómica (si falla el insert del perfil queda un usuario huérfano). Relacionado con el
  `resendInviteCore` del backlog admin v1.1.
- **Techo de 1000 usuarios en `/admin`** (`listUsers` de GoTrue, fuera del alcance de `selectAllRows`).
- **Dos comentarios obsoletos** mencionan el trigger eliminado: `lib/data/users.ts:20-21` y
  `lib/data/projects.ts:59`.
- **Contraste AA pendiente** en cabeceras de tabla y sub-rótulos del strip (`text-apagado` sobre
  `bg-panel`, 4.25:1).
- **Deuda de datos:** `kaze.clients` y el Clients Core (`core`) de la Fase 2 del HUB son el mismo
  maestro de clientes; habrá que reconciliarlos.

## Decisiones ya tomadas (no re-litigar)

- Portar a Next.js; el prototipo es solo referencia visual.
- **Consolidar Kaze en el proyecto Supabase del HUB/CMS** como esquema `kaze`, en vez de restaurar el
  pausado. Mudanza + SSO + tile en un solo plan (el usuario lo eligió pese a la advertencia de tamaño).
- **La pertenencia a Kaze la define `kaze.profiles`**, no `hub.staff`: los usuarios reales son
  consultores de Cota, no staff de Vento. `hub.staff` es solo la intranet.
- **Alta solo por invitación explícita**; sin triggers automáticos.
- **Datos de producción recreados** con migraciones + seed selectivo; el proyecto viejo no se restaura.
- **Zona horaria del negocio: `America/Bogota`.** Celda del strip: **"Activos"**, no "KPIs mejorando".
- Filas de la tabla no navegables hasta que exista el Editor A3 — **por diseño, no un bug**.
- Metodología: `superpowers:subagent-driven-development`, commits frecuentes en `main`; push solo al
  cerrar cada bloque (push = deploy).
