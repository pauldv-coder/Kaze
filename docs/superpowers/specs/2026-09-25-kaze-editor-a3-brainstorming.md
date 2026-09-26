# Editor A3 — notas de brainstorming (EN CURSO, no es el spec aprobado)

> **Estado a 2026-09-26:** las **4 secciones del diseño están APROBADAS** y el spec está escrito en
> `docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md`, **que manda sobre estas notas**. Falta
> la revisión del usuario sobre el spec escrito y después `superpowers:writing-plans`.
> (Sección 4 aprobada tal como se presentó: relleno de `a3_pasos` desde `avance_pasos`, semilla
> `sembrarA3` + `scripts/seed-a3.ts`, pruebas, fases F0–F9, riesgos; todo volcado en el spec.)
>
> Cuando el diseño esté aprobado, el spec va a `docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md`.
> Este archivo es la memoria de trabajo del brainstorming; no lo trates como spec.

## Qué es y por qué ahora

El Editor A3 es **la pantalla central de Kaze**: la que se abre al hacer clic en un proyecto de
`/proyectos` y la que llena `projects.a3_content`. Hoy **no existe**: al hacer clic en una fila no pasa
nada, y eso está anotado desde el principio como decisión ("filas no navegables hasta que exista el
Editor A3"), no como bug.

El usuario lo priorizó el 2026-09-25 al ver producción y notar que "todo parece dummy". Tenía razón en
la sensación: la app en producción es solo la **portada** (tajada 1 + `/admin`). Ojo, el usuario
recordaba que el editor "estaba casi listo, solo faltaba desplegar": eso era la **tajada 1** (lista de
proyectos), terminada el 2026-09-20. Lo que se parecía a un editor era el **prototipo**
`reference/prototype/Cota - Editor A3 v2.dc.html` (206 KB de HTML interactivo con los 7 pasos
rellenos) y la barra de 7 pasitos de cada fila (`a3-progress.tsx`). Verificado: en ninguna rama del
historial existe una ruta `/proyectos/[código]`.

## Decisiones tomadas (no re-litigar)

| # | Pregunta | Decisión |
|---|---|---|
| 1 | ¿Cómo cortar la primera tajada? | **El editor completo de una**: los 7 pasos editables, incluidas las visualizaciones. Se le advirtió que es un plan largo y sin nada utilizable hasta avanzado; lo eligió igual. Compensar con fases bien cortadas, como el plan de Captura (F0–F8). |
| 2 | Los pasos 6–7 pisan datos que ya tienen tabla. ¿Quién manda? | **Mandan las tablas.** `a3_content` guarda solo lo que no tiene tabla: pasos 1–5. Los pasos 6 y 7 leen y escriben `actions`, `kpis`, `measurements`. |
| 3 | ¿Cómo se guarda lo escrito? | **Autoguardado**, con escrituras parciales por paso para que editar el paso 1 no toque el 3. |
| 4 | ¿Qué es una herramienta "genérica" del paso 4? | **Tarjeta de texto**: nombre e icono de la herramienta + hallazgos en texto libre. Las 19 genéricas con un único componente. |
| 5 | Al seleccionar una propuesta en el paso 5, ¿cómo llega al plan? | **Automático con guardia**: seleccionar crea su fila en `actions` al momento. Deseleccionar la retira solo si la acción no arrancó; si ya está en curso o tiene notas, se bloquea con aviso en vez de borrar trabajo. |
| 6 | ¿Quién decide que un paso está completo? | **Mixto**: pasa a "en curso" solo al escribir algo; pasa a "completo" solo cuando el consultor lo marca. |
| E | Estructura de pantalla | **Enfoque A — una ruta por paso** bajo un layout común (`/proyectos/A3-014/4`). Descartados: B (una página con pestañas en memoria) y C (documento de scroll continuo). |

Ya decididas antes y vigentes (están en `START-HERE.md` → "Decisiones ya tomadas"): **A3 profundo como
`jsonb` en `projects.a3_content`** (no normalizar Ishikawa/VSM/etc. en tablas), RLS "equipo total
ahora / por-cliente después", el prototipo es solo referencia visual.

## Hechos verificados durante el brainstorming (no redescubrir)

**Datos de producción** (proyecto compartido `nrysdnavawyhaqgruunl`, esquema `kaze`):

- **`a3_content` está vacío (`{}`) en los tres proyectos.** El spec de Fundación (§8) pedía sembrar al
  menos A3-014 con el contenido real del prototipo; **el seed nunca lo hizo**. Consecuencia buena:
  reorganizar la forma de `a3_content` **no cuesta ninguna migración de datos**.
- Las tablas relacionales **sí** tienen datos, por proyecto:

  | Tabla | A3-014 | A3-012 | A3-030 |
  |---|---|---|---|
  | `kpis` | 3 | 1 | — |
  | `actions` | 3 | 1 | — |
  | `business_cases` | 1 | — | — |

  Totales: 3 `projects`, 3 `clients`, 4 `kpis`, 24 `measurements`, 1 `business_cases`, 5 `expenses`,
  4 `actions`, 0 `action_notes`, 1 `profiles`.
- Columnas de `projects`: `id, code, titulo, client_id, estado, fase, consultor_id, lider_id,
  miembros, fecha_inicio, fecha_fin, ahorro_anual, avance_pasos, a3_content, updated_at, created_at`.
  `avance_pasos int not null default 0 check (between 0 and 7)`.

**Esquema de las tablas de los pasos 6–7** (`supabase/migrations/20260920000001_kaze_schema.sql`):

- `actions(id, code unique, project_id, titulo, descripcion, estado check in
  ('todo','doing','check','done'), prioridad check in ('alta','media','baja'), owner_id → profiles,
  vence date, inversion bool, created_at)`. **Le falta lo que pide el Gantt: `inicio` y `peso`.** Y
  no tiene forma de saber qué propuesta del paso 5 la creó.
- `action_notes(id, action_id, fecha timestamptz, autor_id, texto)` — notas **por acción**.
- `kpis(id, project_id, nombre, descripcion, unidad, base, meta, mejor_baja, created_at)`.
- `measurements(id, kpi_id, fecha date, valor numeric, ahorro numeric, created_at)`.
- **No hay tabla para la bitácora del proyecto** (`{fecha, autor, texto}` por proyecto).

**Forma de `a3_content` según el spec de Fundación** (§5.10,
`docs/superpowers/specs/2026-07-05-cota-foundation-design.md:183`): `contexto`, `actual`, `meta`,
`analisis` (`cincoPorques`, `pareto`, `ishikawa`, `vsm`), `contramedidas.pick`, `plan.gantt`,
`seguimiento.kpis/bitacora`. Por la decisión 2, **`plan` y `seguimiento` salen del `jsonb`**.

**El prototipo v2** (`reference/prototype/Cota - Editor A3 v2.dc.html`, caso A3-014 «Reducir reprocesos
en conciliaciones»):

- 7 pasos en pestañas: 1 Contexto · 2 Condición actual · 3 Meta · 4 Análisis de causa raíz ·
  5 Contramedidas · 6 Plan · 7 Seguimiento. Cada pestaña con estado `todo` / `wip` / `done` y un
  "Semáforo de avance".
- Todo se llena con **formularios** (59 `<input>`, 8 `<textarea>`) y los **diagramas se dibujan solos
  a partir de los datos** con SVG a mano (6 `<svg>`, 0 `<canvas>`, nada de arrastrar ni dibujar libre).
- **Paso 4 = caja de herramientas**: catálogo de 23 en 4 categorías; el consultor elige cuáles aplican.

  | Categoría | Con editor y diagrama propios (`kind`) | Genéricas (`kind:'generic'`) |
  |---|---|---|
  | Causa raíz | `cincoporques` (`whys`), `ishikawa`, `pareto` | `a3` |
  | Lean / flujo | `vsm` | `celulas cincos heijunka hoshin jit kaizen kanban muda smed takt` |
  | Calidad | — | `fmea jidoka pokayoke tpm` |
  | Estadística | — | `anova doe hipotesis regresion` |

  El VSM es la pieza más grande (75 menciones): por proceso *Cycle time (min)*, *Inventario / espera
  (días)*, takt a partir de la demanda del cliente, lead time calculado.
- **Paso 5 = matriz PICK**: cada propuesta con `dificultad` × `impacto` cae en *Implementar /
  Considerar / Posible / Descartar (Kill)*, y se marca `seleccionada`.
- **Paso 6 muestra solo las propuestas seleccionadas** como Gantt (inicio, fin, peso). Sin ninguna,
  dice textualmente *"Ninguna propuesta está seleccionada en el Paso 5"*.

**El módulo de Captura de procesos** (otra sesión, en paralelo — ver "Coordinación" abajo):

- Cada proceso pertenece a un cliente (obligatorio) y **puede vincularse a un A3**:
  `kaze.procesos.project_id → kaze.projects(id) on delete set null`. Su seed liga un proceso a A3-014.
- Resolvió la **concurrencia con control optimista**: columna `rev`, el guardado manda `rev_esperado`,
  el servidor exige `rev = rev_esperado` y hace `rev = rev + 1`; un autoguardado atrasado choca.
  (`docs/superpowers/specs/2026-09-24-kaze-captura-procesos-design.md`, §5.3 y §6.1.) **El Editor A3
  debe usar el mismo patrón**, pero por paso.
- Está creando un sistema de diseño en `@/components/kaze` (p. ej. `CabeceraPagina`, recreada desde la
  cabecera de `/proyectos`). A 2026-09-25 **aún no existe en el repo**.

**Dependencias:** no hay librería de gráficas (sin `recharts`) ni de validación (sin `zod`). Sí hay
`@playwright/test` (lo añadió Captura) y `bpmn-js`. **Criterio: cero dependencias nuevas** — diagramas
con SVG a mano como el prototipo, validación con normalizadores escritos a mano como hace Captura.

## Sección 1 de 4 — ✅ APROBADA (2026-09-25, segunda sesión) con estas correcciones

Al retomar se leyó el código del prototipo v2 y **las notas tenían mal los pasos 5–7** (venían del spec
de Fundación, no del prototipo). Lo aprobado es esto, y **manda sobre el borrador de abajo**:

- **Lo que pasa al plan es la CONTRAMEDIDA, no la propuesta.** Cada propuesta (P1, T1, M1…) lleva
  `cm` (C1–C5) y varias convergen en una (P1 y M1 → C1). El paso 6 muestra una fila por contramedida
  con ≥1 propuesta «Al plan»; cada fila tiene `resp`, `inicio`, `fin`, `peso`, `iniciada` y
  **actividades** (`subs`: nombre, resp, inicio, fin, peso; suman 100 %). La decisión 5 sigue, con esa
  unidad: marcar la primera propuesta de C1 crea la acción C1; desmarcar la última la retira con guardia.
- **Paso 6 tiene «Control de cambios»**: cambiar la fecha de cierre (acción o actividad) pide motivo y
  quién autorizó, y queda registrado.
- **La «bitácora» del paso 7 son reuniones con compromisos** (`reuniones[{fecha, tema, notas,
  compromisos[{texto, resp, hecho}]}]`).
- Esquema aprobado: `actions` + `inicio`, `peso`, `contramedida` con `unique (project_id,
  contramedida)` (las acciones existentes quedan con `contramedida` nula: en el Kanban, fuera del
  Gantt); tablas nuevas `actividades` (responsable = texto libre), `cambios_plan` (solo inserción),
  `reuniones` + `compromisos`, y **`a3_pasos(project_id, paso 1–7, estado, rev, updated_by)`** en
  vez de meter estado y `rev` en `a3_content` (fila ausente = `todo`, rev 0; `avance_pasos` = nº de
  `done`). Todo con RLS `es_miembro()` y GRANTs explícitos.
- **Vínculo con Captura aprobado**: tarjeta de solo lectura «Procesos vinculados» en el paso 2
  (nombre, código, enlace a `/procesos/[id]`); el A3 conserva sus flujos simples; nada se sincroniza.
  Es **la última tarea del plan** y solo se hace si la migración de `kaze.procesos` ya está en `main`
  (sin detección en tiempo de ejecución).

Lo que se había presentado la primera vez (histórico):

**Rutas**

```
/proyectos                 la lista actual — las filas por fin se vuelven enlaces
/proyectos/A3-014          redirige al primer paso no completado
/proyectos/A3-014/1 … /7   un paso cada una
```

Un **layout compartido** pinta la cabecera (código, título, cliente, estado) y las 7 pestañas con su
estado. Solo carga eso. Cada paso es su propia página y carga **únicamente sus datos**.

| Paso | Fuente |
|---|---|
| 1 · Contexto | `a3_content.contexto` |
| 2 · Condición actual | `a3_content.actual` + **procesos de Captura vinculados a este A3** (solo lectura, con enlace) |
| 3 · Meta | `a3_content.meta` |
| 4 · Análisis | `a3_content.analisis` — las herramientas elegidas y sus datos |
| 5 · Contramedidas | `a3_content.contramedidas` — las propuestas de la matriz PICK |
| 6 · Plan | tabla `actions` — las creadas desde el paso 5 |
| 7 · Seguimiento | tablas `kpis` + `measurements` + bitácora (tabla nueva) |

**Cambios de esquema** (una sola migración):

- `actions` gana `inicio` y `peso` (el Gantt los necesita) y `contramedida_id`, que dice qué propuesta
  del paso 5 la creó: es lo que permite la guardia al deseleccionar y evita crearla dos veces
  (`unique (project_id, contramedida_id)`).
- `kaze.bitacora(project_id, fecha, autor_id, texto)`, nueva. En tabla y no en el `jsonb` porque la
  escriben varias personas añadiendo entradas: dos añadiendo a una lista del `jsonb` chocan; dos
  `insert`, nunca.
- `a3_content` sigue siendo el `jsonb`. Gana, por paso, un contador de revisión (guardado sin pisar) y el
  estado de los 7 pasos. `avance_pasos` pasa a calcularse a partir de esos estados.

El vínculo con Captura del paso 2 es una **propuesta**, no una decisión del usuario: confirmarlo al
retomar. Si la tabla `kaze.procesos` aún no existe en producción cuando se construya el editor, esa
parte se oculta sin romper nada.

## Secciones 2–4 — por presentar (borrador de trabajo)

Esto es lo que se iba a proponer; **no está validado con el usuario**. Presentarlo sección a sección y
esperar su aprobación en cada una.

### Sección 2 — ✅ APROBADA (2026-09-25) tal como se presentó en la conversación

Resumen de lo aprobado (manda sobre el borrador de abajo): autoguardado ~1 s tras dejar de escribir,
cambios estructurales al momento (vaciando antes el texto pendiente), un guardado en vuelo por paso,
indicador, aviso `beforeunload`. Pasos 1–5: `kaze.a3_guardar_paso(proyecto, paso, contenido,
rev_esperado, guardado_id)` bloquea el proyecto, compara `rev` en `a3_pasos`, `jsonb_set` de solo esa
clave, `rev+1`, `todo→wip` si hay contenido; **en el paso 5 sincroniza `actions` en la misma
transacción** (crea / renombra / retira la de la contramedida que se quedó sin propuestas, solo si está
intacta: `estado='todo'`, sin notas, sin actividades, sin cambios; si no, rechaza con `bloqueado` y el
editor re-marca la casilla). Devuelve `ok | conflicto | bloqueado`. Conflicto = patrón y copy de
Captura; reintento propio vía `ultimo_guardado`. Normalizadores a mano en `lib/a3/`. Pasos 6–7: server
actions con cliente de sesión que mandan solo los campos cambiados (mismo campo → gana el último,
aceptado). `kaze.plan_cambiar_cierre` = fecha + fila en `cambios_plan`, atómico. `kaze.a3_marcar_paso`
= done/wip + recalcula `avance_pasos`. Las tres funciones `security invoker`, `.rpc()` con el cliente
de sesión, `EXECUTE` a `authenticated` y no a `anon`; no se bloquea la escritura directa por Data API.

Borrador original:

- **Autoguardado** con espera corta tras dejar de escribir e indicador discreto ("Guardando… /
  Guardado ✓ / Sin conexión, reintentando").
- **Escritura parcial por paso con control optimista**, patrón de Captura: una función de Postgres
  (`kaze.a3_guardar_paso(project_id, paso, contenido, rev_esperado)`) que solo reescribe la clave de ese
  paso con `jsonb_set` si su `rev` coincide, e incrementa la `rev`. Dos consultores en pasos distintos
  nunca chocan; en el mismo paso, el segundo recibe un aviso ("otro consultor cambió este paso,
  recarga") en vez de pisar. **Sería el primer `.rpc()` del repo**: necesita `security invoker` para
  que el RLS de `es_miembro()` siga aplicando, `grant execute` a `authenticated` y ninguno a `anon`.
- **Estados**: la misma función pasa el paso de `todo` a `wip` en el primer guardado con contenido.
  Marcar/desmarcar "completo" es otra función que además recalcula `avance_pasos` en la misma
  transacción, para que la barra de `/proyectos` nunca se desincronice.
- **Validación**: normalizadores escritos a mano por paso en `lib/` (como `normalizarProceso` de
  Captura), aplicados en el servidor antes de escribir. Nada del navegador llega al `jsonb` sin pasar
  por ellos.

### Sección 3 — ✅ APROBADA (2026-09-25) tal como se presentó en la conversación

Lo aprobado (manda sobre el borrador de abajo):
- **KPIs unificados con la tabla `kpis`**: paso 1 crea/edita filas (nombre, dolor→`descripcion`, base,
  unidad, `mejor_baja`; ≤5), paso 3 fija `kpis.meta` (+ objetivo y fecha en `jsonb`), paso 7 registra
  `measurements`. No se borra un KPI con mediciones (cascada).
- Paso 1: descripción, generales (icono de lista fija, etiqueta, valor; ≤10), KPIs, flujo con enlace
  actividad→KPI por id. Paso 2: métricas de diagnóstico en `jsonb` (etiqueta, valor, unidad, dolor),
  flujo actual con «problema», tarjeta Procesos vinculados. Paso 5: propuestas ≤12 (id editable, nombre,
  resultado, dificultad, impacto, cm C1–C5, Al plan), **título editable por contramedida**, flujo
  futuro (igual/nuevo/modificado/eliminado), PICK con `pickCat` del prototipo. Paso 6: por acción
  `owner_id` (perfil), inicio, `vence`, peso, Iniciada; actividades (responsable libre); Gantt
  mes/sem/día; aviso pesos ≠100; semáforo 1–2 d amarillo, ≥3 rojo en `America/Bogota`; control de
  cambios. Paso 7: añadir/borrar mediciones; reuniones + compromisos.
- Paso 4: catálogo de 23 en `lib/a3/catalogo.ts`; 5 porqués (≤5), Ishikawa (6M fijas), Pareto (barras +
  acumulado + 80 %), VSM (actual/futuro, copiar actual→futuro, métricas `vsmMetrics` con jornada de 8 h),
  genérica = objetivo + filas campo/dato + hallazgos + conclusión.
- Reglas: motivo de cambio de fecha exigido **desde que el paso 6 está completo** (primera fecha no
  cuenta); «Iniciada» = `estado` todo↔doing (en check/done solo se muestra); estado KPI = Mejora (mejor
  que base y última variación favorable, `deltaFavorable`) / Deterioro (peor que base) / Alerta (resto) /
  Sin datos (<2 mediciones).
- Fuera: herramientas sugeridas, tarjeta de casos de negocio del paso 5, «Ver seguimiento completo»,
  compromisos→acciones.
- Todos los cálculos y geometrías = funciones puras en `lib/a3/` con tests unitarios.

Borrador original:

- **1–3** (Contexto, Condición actual, Meta): texto + listas con la forma del spec de Fundación
  (`generales`, `dolores`, `objetivos`).
- **4** (Análisis): catálogo de 23 herramientas; el consultor añade las que aplican. 5 porqués (lista
  encadenada), Ishikawa (causas por categoría → espina dibujada), Pareto (tabla causa/% → barras + curva
  acumulada), VSM (procesos con tiempo de ciclo e inventario → franja con lead time y takt), y las 19
  genéricas como tarjeta de texto.
- **5** (Contramedidas): propuestas con dificultad × impacto → cuadrante PICK calculado; casilla
  "seleccionada" que crea/retira la acción con la guardia (retirar solo si `estado = 'todo'` y sin
  `action_notes`).
- **6** (Plan): Gantt de las acciones del proyecto (`inicio`, `vence` como fin, `peso`), editable.
- **7** (Seguimiento): gráficas de KPI desde `measurements` (ya hay un `sparkline.tsx` en
  `/proyectos/_components` que se puede aprovechar), alta de mediciones y bitácora.

### Sección 4 — Semilla, pruebas, riesgos y coordinación

- **Sembrar A3-014** con el contenido real del prototipo para que el editor abra con algo, mediante un
  **script dirigido e idempotente** (como `scripts/seed-captura.ts`), **nunca** `scripts/seed.ts` contra
  el proyecto compartido, que no es idempotente.
- **Pruebas**: unitarias de los normalizadores y de los cálculos (cuadrante PICK, lead time/takt del
  VSM, acumulado del Pareto); integración de las funciones de Postgres (choque de `rev`, transición de
  estados, `avance_pasos`) y del RLS de no-miembro sobre la tabla nueva; e2e con Playwright.
- **Riesgos**: tamaño (decisión 1); el paso 4 concentra la mitad del trabajo; primer `.rpc()` del repo.
- **Coordinación con Captura** (abajo).

## Coordinación con la sesión de Captura de procesos

El usuario trabaja **Captura de procesos en otra sesión, sobre el mismo `main`**. A 2026-09-25 esa
sesión commitea en paralelo y deja commits suyos sin pushear. Reglas para no pisarse:

- **No tocar** `lib/captura/`, `app/(app)/procesos/`, `reference/captura/`, ni su plan
  (`docs/superpowers/plans/2026-09-24-kaze-captura-procesos.md`) ni su spec.
- **Hacer `git add` por nombre de archivo, nunca `git add -A` ni `git add .`**: puede haber cambios
  suyos sin commitear en el árbol.
- **No hacer push sin preguntar**: push es deploy y arrastra también sus commits.
- En `START-HERE.md`, la sección "Plan en ejecución: Captura de procesos" y su "Prompt para retomar"
  son **de esa sesión**: no reescribirlos.
- Puntos de contacto reales entre ambos módulos: `kaze.procesos.project_id` (vínculo del paso 2), el
  sistema de diseño `@/components/kaze` (reutilizarlo si ya existe cuando se construya el editor, no
  duplicarlo), el sidebar y `lib/database.types.ts`, que se regenera y puede generar conflictos.

## Próximos pasos del brainstorming

1. Retomar la **Sección 1**: el usuario tenía que aprobarla. Confirmar además el vínculo con Captura.
2. Presentar Secciones 2, 3 y 4, una por mensaje, esperando aprobación.
3. Escribir el spec en `docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md`, hacer la
   auto-revisión del skill (placeholders, contradicciones, alcance, ambigüedad) y commitearlo.
4. Pedir al usuario que revise el spec escrito.
5. Con el spec aprobado, invocar `superpowers:writing-plans`.

El prototipo se puede abrir en el panel del navegador con `preview_start` y
`file:///C:/Users/pauld/dev/cota/reference/prototype/Cota%20-%20Editor%20A3%20v2.dc.html` (se ve
como instantánea estática: el usuario puede verlo, el agente no puede interactuar; el agente lee el
HTML con `grep`).
