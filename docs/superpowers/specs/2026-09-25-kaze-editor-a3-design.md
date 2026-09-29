# Editor A3 — diseño

> **Estado:** diseño aprobado por secciones el 2026-09-25/26 con `superpowers:brainstorming`
> (Secciones 1–4). Pendiente de la revisión del usuario sobre este documento escrito; después,
> `superpowers:writing-plans`.
>
> Las notas de trabajo del brainstorming están en `2026-09-25-kaze-editor-a3-brainstorming.md`. Donde
> discrepen, **manda este spec**.

## 0. Qué es y alcance

El Editor A3 es la pantalla central de Kaze: la que se abre al hacer clic en un proyecto de
`/proyectos` y la que llena el A3 de 7 pasos (1 Contexto · 2 Condición actual · 3 Meta · 4 Análisis ·
5 Contramedidas · 6 Plan · 7 Seguimiento). Hoy no existe: la app en producción es solo la lista y
`/admin`.

La especificación visual es el prototipo `reference/prototype/Cota - Editor A3 v2.dc.html` (caso A3-014
«Reducir reprocesos en conciliaciones»). Es solo referencia: no se ejecuta, se porta.

**Alcance: el editor completo de una vez**, los 7 pasos editables con sus diagramas (decisión 1). Es el
plan más grande hasta ahora; se compensa con fases cortas y un primer punto usable a mitad de camino
(§10).

**Criterio técnico: cero dependencias nuevas.** Diagramas con SVG a mano (como el prototipo: 6 `<svg>`,
0 `<canvas>`, nada de arrastrar ni dibujar libre) y validación con normalizadores escritos a mano (como
Captura), sin `zod` ni librerías de gráficas.

## 1. Decisiones (no re-litigar)

| # | Pregunta | Decisión |
|---|---|---|
| 1 | ¿Cómo cortar la primera tajada? | El editor completo, los 7 pasos con visualizaciones. |
| 2 | Pasos que pisan datos que ya tienen tabla | **Mandan las tablas.** `a3_content` guarda solo lo que no tiene tabla. Aplica a los pasos 6–7 (`actions`, `measurements`) **y a los KPIs de los pasos 1 y 3** (`kpis`). |
| 3 | ¿Cómo se guarda? | Autoguardado, con escrituras parciales por paso. |
| 4 | Herramientas «genéricas» del paso 4 | Una tarjeta de solo texto, un único componente para las 19. |
| 5 | Seleccionar en el paso 5 | Automático con guardia. **La unidad es la contramedida**: marcar «Al plan» la primera propuesta de C1 crea la acción C1; desmarcar la última la retira si está intacta; si no, se bloquea con aviso. |
| 6 | ¿Quién decide que un paso está completo? | Mixto: pasa a «en curso» solo al escribir algo; a «completo» solo cuando el consultor lo marca. |
| E | Estructura de pantalla | **Una ruta por paso** bajo un layout común (`/proyectos/A3-014/4`). |
| K | KPIs | El paso 1 crea y edita las filas de `kpis`; el paso 3 fija su `meta`; el paso 7 registra sus `measurements`. |
| V | Vínculo con Captura | Tarjeta de solo lectura en el paso 2. Nada se sincroniza. Última tarea del plan, condicionada a que `kaze.procesos` exista en `main`. |

Vigentes de antes (`START-HERE.md`): A3 profundo como `jsonb` en `projects.a3_content` (no se
normalizan Ishikawa/VSM/etc.), RLS «equipo total ahora / por-cliente después», el prototipo es solo
referencia visual.

### 1.1 Lo que el prototipo v2 dice y el spec de Fundación no

El spec de Fundación (§5.10) describía `a3_content` con otra forma. El código del prototipo v2 manda:

- **Paso 5:** cada propuesta (P1, T1, M1…; la letra alude a la categoría del Ishikawa) lleva una
  contramedida `C1`–`C5`, y varias pueden converger en la misma (P1 y M1 → C1).
- **Paso 6:** una fila **por contramedida** con al menos una propuesta «Al plan», con responsable,
  inicio, cierre, peso, «Iniciada» y **actividades** (nombre, responsable, inicio, cierre, peso; los
  pesos deben sumar 100 %). Tiene **Control de cambios**: cambiar una fecha de cierre pide motivo y
  quién autorizó, y queda registrado.
- **Paso 7:** la «bitácora» son **reuniones con compromisos** (fecha, tema, notas; compromisos con
  texto, responsable y hecho).
- Los KPIs aparecen en tres listas sueltas (paso 1, «de → a» del paso 3, paso 7). Aquí se unifican en
  la tabla `kpis` (decisión K).

## 2. Rutas y pantalla

```
/proyectos                 la lista actual — sus filas pasan a ser enlaces en F9 (§10)
/proyectos/[code]          redirige al primer paso no completado (si los 7 lo están, al paso 1)
/proyectos/[code]/[paso]   paso = 1…7
```

- Código de proyecto inexistente, paso fuera de 1–7, o proyecto invisible por RLS → `notFound()`.
- **Layout común** (`app/(app)/proyectos/[code]/layout.tsx`): cabecera con código, título, cliente,
  chip de estado y equipo (reutiliza `estado-chip.tsx` y `team-avatars.tsx` de
  `app/(app)/proyectos/_components/`), y la barra de 7 pestañas con el estado de cada paso
  (`todo`/`wip`/`done`). Solo carga eso.
- **Cada paso es su propia página** y carga únicamente sus datos.
- La barra de pestañas es un componente de cliente que recibe los estados iniciales del servidor y se
  actualiza con lo que devuelven los guardados (un paso que pasa a `wip`, uno marcado completo), sin
  recargar la página.
- Cada paso tiene su botón «Marcar paso como completo» / «Reabrir paso».
- La edición es directa (no hay modo «Editar paso / Guardar» como en el prototipo): formularios con el
  diagrama al lado, que se redibuja en vivo.
- Next.js 16: `params` es asíncrono. Antes de escribir código, leer la guía local
  (`node_modules/next/dist/docs/`) para rutas dinámicas, layouts, server actions y `notFound`.

## 3. Modelo de datos

### 3.1 Qué vive dónde

| Paso | Fuente |
|---|---|
| 1 Contexto | `a3_content.contexto` + filas de `kpis` |
| 2 Condición actual | `a3_content.actual` + `kaze.procesos` vinculados (solo lectura, §5.2) |
| 3 Meta | `a3_content.meta` + `kpis.meta` |
| 4 Análisis | `a3_content.analisis` |
| 5 Contramedidas | `a3_content.contramedidas` (y sincroniza `actions`, §4.2) |
| 6 Plan | `actions` con `contramedida` no nula + `actividades` + `cambios_plan` |
| 7 Seguimiento | `kpis` + `measurements` + `reuniones` + `compromisos` |
| Estado de los 7 pasos | `a3_pasos` |

### 3.2 Forma de `projects.a3_content`

`a3_content` guarda **solo contenido**; el estado y el `rev` viven en `a3_pasos`. Hoy vale `{}` en los
tres proyectos de producción, así que no hay datos que migrar.

```ts
type A3Content = {
  contexto?: {
    descripcion: string
    generales: { icono: Icono; etiqueta: string; valor: string }[]        // ≤ 10
    flujo: {
      inicio: string                                                     // p. ej. 'Inicio'
      actividades: { etiqueta: string; kpiId: string | null }[]          // ≤ 20; kpiId = kpis.id
      fin: string                                                        // p. ej. 'Cierre'
    }
  }
  actual?: {
    metricas: { etiqueta: string; valor: string; unidad: string; dolor: string }[]  // ≤ 10
    flujo: { etiqueta: string; problema: boolean }[]                                // ≤ 20
  }
  meta?: { objetivo: string; fecha: string | null }                      // fecha 'YYYY-MM-DD'
  analisis?: { herramientas: Herramienta[] }                             // ≤ 12 (§6)
  contramedidas?: {
    titulos: Partial<Record<Cm, string>>                                 // Cm = 'C1'|'C2'|'C3'|'C4'|'C5'
    propuestas: {
      id: string                                                         // editable: 'P1', 'T1', 'M1'…
      nombre: string
      resultado: string
      dificultad: 'Baja' | 'Media' | 'Alta'
      impacto: 'Alto' | 'Medio' | 'Bajo'
      cm: Cm
      alPlan: boolean
    }[]                                                                  // ≤ 12
    flujoFuturo: { etiqueta: string; cambio: 'igual' | 'nuevo' | 'modificado' | 'eliminado' }[]  // ≤ 20
  }
}
```

- `Icono` es una de las 12 opciones fijas del prototipo: 🏢 👥 🔁 🏦 🧾 ⏱️ 📉 💸 📊 🗂️ ✅ ⚠️.
- Las métricas del paso 2 son **diagnóstico**, no indicadores de seguimiento: `valor` es texto libre
  (`'11,0'`, `'42'`) y no va a `kpis`.
- Los topes de 10 generales y 12 propuestas vienen del prototipo; el resto son topes de seguridad.
- Textos cortos (etiquetas, nombres, ids, títulos): ≤ 200 caracteres. Textos largos (descripción,
  objetivo, dolor, hallazgos, conclusión, notas): ≤ 4000.

### 3.3 Cambios de esquema

Dos archivos timestamped al nivel superior de `supabase/migrations/`, con el timestamp del momento en que
se crean (§11): uno con tablas, columnas, secuencia, RLS, permisos y relleno; otro con las funciones de
§4 (como hizo Captura), para poder iterarlas con `create or replace`.

**`kaze.actions`** gana tres columnas:

```sql
alter table kaze.actions
  add column inicio date,
  add column peso integer check (peso between 0 and 100),
  add column contramedida text check (contramedida in ('C1','C2','C3','C4','C5')),
  add constraint actions_contramedida_unica unique (project_id, contramedida);
```

- `vence` es la fecha de cierre del Gantt; `owner_id` es el responsable (un perfil, el mismo del
  Kanban); «Iniciada» es `estado` (§5.6).
- Las acciones existentes quedan con `contramedida` nula: siguen en el Kanban y no aparecen en el
  Gantt. La sincronización del paso 5 **nunca** toca una acción con `contramedida` nula.
- El `unique` admite varias nulas (semántica de Postgres) y es lo que impide crear dos veces la acción
  de una contramedida.

**Código de las acciones nuevas:** secuencia `kaze.actions_code_seq`. La acción creada por la
sincronización toma `'AC-' || nextval(...)`, saltando en bucle los códigos que ya existan (el seed local
inserta códigos fijos `AC-33`…`AC-58` **después** de aplicar la migración, así que la secuencia no puede
calcularse una vez y fiarse). El `unique` de `code` sigue siendo la última red.

**Tablas nuevas:**

```sql
create table kaze.a3_pasos (
  project_id      uuid not null references kaze.projects(id) on delete cascade,
  paso            smallint not null check (paso between 1 and 7),
  estado          text not null default 'todo' check (estado in ('todo','wip','done')),
  rev             integer not null default 0 check (rev >= 0),
  ultimo_guardado uuid,                          -- id del último guardado aceptado (§4.2)
  updated_at      timestamptz not null default now(),
  updated_by      uuid references kaze.profiles(id) on delete set null,
  primary key (project_id, paso)
);

create table kaze.actividades (
  id          uuid primary key default gen_random_uuid(),
  action_id   uuid not null references kaze.actions(id) on delete cascade,
  orden       integer not null,
  nombre      text not null,
  responsable text,                              -- texto libre: «Soporte TI» no es usuario de Kaze
  inicio      date,
  fin         date,
  peso        integer check (peso between 0 and 100),
  created_at  timestamptz not null default now()
);

create table kaze.cambios_plan (
  id            uuid primary key default gen_random_uuid(),
  action_id     uuid not null references kaze.actions(id) on delete cascade,
  actividad_id  uuid references kaze.actividades(id),
  tipo          text not null default 'fecha' check (tipo in ('fecha','alta')),  -- 'alta': §4.3
  fin_anterior  date,   -- las dos, solo en 'fecha' (check de forma)
  fin_nuevo     date,
  motivo        text not null check (length(trim(motivo)) > 0),
  autorizo      text not null check (length(trim(autorizo)) > 0),
  autor_id      uuid references kaze.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table kaze.reuniones (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references kaze.projects(id) on delete cascade,
  fecha       date not null,
  tema        text not null,
  notas       text,
  created_by  uuid references kaze.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table kaze.compromisos (
  id          uuid primary key default gen_random_uuid(),
  reunion_id  uuid not null references kaze.reuniones(id) on delete cascade,
  orden       integer not null,
  texto       text not null,
  responsable text,                              -- texto libre
  hecho       boolean not null default false,
  created_at  timestamptz not null default now()
);
```

Más índices por las FK de lectura (`actividades(action_id)`, `cambios_plan(action_id)`,
`cambios_plan(actividad_id)`, `reuniones(project_id)`, `compromisos(reunion_id)`).

- **El registro de cambios no pierde su sentido.** Con `on delete set null`, borrar una actividad dejaría
  sus cambios con `actividad_id` nulo, y se leerían como cambios del cierre de la acción. Por eso
  `actividad_id` usa la acción por defecto (`no action`, comprobada al final de la sentencia): **no se
  puede borrar una actividad con cambios registrados** (la capa de datos lo avisa con un mensaje), pero
  borrar la acción o el proyecto sigue funcionando, porque la misma cascada se lleva sus cambios.
  `action_id` sigue en `cascade`: el único camino del editor que borra acciones (la sincronización del
  paso 5, §4.3) ya se niega si tienen cambios.

- En `a3_pasos`, **fila ausente = `todo` con `rev` 0**. Las funciones hacen `insert … on conflict`.
- Reuniones, compromisos y cambios van en tablas y no en el `jsonb` porque varias personas **añaden
  filas**: dos `insert` nunca chocan; dos añadidos a la misma lista del `jsonb`, sí.

### 3.4 RLS y permisos

- Las 5 tablas nuevas: las mismas cuatro policies `miembros_*` con `kaze.es_miembro()` que crea el
  bucle de `20260920000002_kaze_rls.sql` (ese bucle solo cubrió las tablas que existían; aquí se crean
  explícitamente).
- `cambios_plan`: solo policies de `select` e `insert`, y el `insert` exige además
  `autor_id = auth.uid()` (nadie registra un cambio a nombre de otro; `plan_cambiar_cierre` ya lo
  pone así). Permisos: `revoke all` y luego solo `select, insert` para `authenticated`.
- GRANTs explícitos **partiendo de cero**, como la migración de Captura: `revoke all … from anon,
  public` en las tablas nuevas y la secuencia, y luego los `grant` (los `alter default privileges` dan
  permisos a `authenticated` en tablas nuevas y el proyecto compartido expone tablas nuevas solo; el
  patrón es no depender de eso en silencio: se escriben y se prueban, también por el lado positivo).
- Toda función nueva hace `revoke execute … from public, anon` explícito: el `alter default privileges
  … revoke execute on functions from public` por esquema **no** quita el permiso global de Postgres.
- `grant usage on sequence kaze.actions_code_seq to authenticated` (la sincronización corre como el
  usuario, §4.7).
- `anon` no recibe nada; `service_role` todo.

### 3.5 Relleno de `a3_pasos` en la migración

Hoy `avance_pasos` vale 4 en A3-014, 7 en A3-012 y 1 en A3-030 (y otros valores en los proyectos del
seed local), con el contenido vacío. Para que desde el primer momento **`avance_pasos` = número de
pasos en `done`**, la migración marca `done` los pasos 1…N de cada proyecto, con N = su `avance_pasos`
actual:

```sql
insert into kaze.a3_pasos (project_id, paso, estado)
select p.id, g.n, 'done'
from kaze.projects p cross join generate_series(1, 7) as g(n)
where g.n <= p.avance_pasos;
```

Va dentro de una función, `kaze.a3_rellenar_desde_avance()` (solo `service_role`), que solo rellena los
proyectos **sin ninguna fila** en `a3_pasos` (idempotente). La migración la llama una vez (eso cubre
producción), y **`scripts/seed.ts` la llama tras insertar los proyectos**: en local, `db reset` aplica la
migración con la tabla de proyectos vacía, así que sin esa llamada el seed dejaría `avance_pasos` sin
pasos que lo respalden.

La lista de `/proyectos` no cambia en producción. Precio aceptado: A3-012 abre con los 7 pasos
«completos» pero vacíos, que es lo que la lista ya afirma hoy.

## 4. Guardado, concurrencia y estados

### 4.1 Autoguardado (cliente)

- El **texto** se guarda ~1 s después de dejar de escribir.
- Los **cambios estructurales** (marcar «Al plan», cambiar la contramedida de una propuesta, añadir o
  quitar filas, marcar completo) se guardan al momento, y **antes** se vacía cualquier texto pendiente
  en un guardado propio.
- **Un guardado en vuelo por paso.** Los cambios que llegan mientras tanto se juntan en el siguiente.
- **Indicador discreto:** «Guardando…», «Guardado», «Sin conexión, reintentando» (espera creciente) o el
  error.
- Al cambiar de paso se envía lo pendiente; si se intenta cerrar la pestaña con algo sin guardar, aviso
  `beforeunload`.

### 4.2 Pasos 1–5: `kaze.a3_guardar_paso`

```
kaze.a3_guardar_paso(p_project_id uuid, p_paso smallint, p_contenido jsonb,
                     p_rev_esperado integer, p_guardado_id uuid, p_tiene_contenido boolean,
                     p_motivo text default null, p_autorizo text default null)
  returns jsonb
```

`p_paso` ∈ 1–5 (claves `contexto`, `actual`, `meta`, `analisis`, `contramedidas`). En una transacción:

1. `select … for no key update` sobre la fila del proyecto (serializa los guardados sin bloquear los
   `insert` de tablas hijas; con `for update` había interbloqueo con `a3_tocar_paso`). Si no la ve (no
   existe o el RLS la oculta) → `raise exception` y la server action lo reporta como error.
2. Lee la fila de `a3_pasos` del paso (ausente = `rev` 0).
3. Si `rev ≠ p_rev_esperado`:
   - si `ultimo_guardado = p_guardado_id`, **ese guardado ya había entrado** y solo se perdió la
     respuesta → devuelve `ok` con el `rev` actual (el truco de `ultimo_guardado` de Captura);
   - si no → devuelve `conflicto` con el contenido y el `rev` actuales del paso.
4. **Solo en el paso 5, evalúa la guardia de retiro** (§4.3) **antes de escribir nada**. Si alguna
   acción a retirar no está intacta, devuelve `bloqueado` sin haber escrito (en `plpgsql`, devolver un
   valor no deshace lo ya escrito: por eso la comprobación va primero).
5. `a3_content = jsonb_set(a3_content, '{<clave>}', p_contenido)` — **solo la clave de ese paso**.
6. Upsert de `a3_pasos`: `rev + 1`, `ultimo_guardado = p_guardado_id`, `updated_by = auth.uid()`,
   `updated_at = now()`, y `estado = 'wip'` si era `todo` y `p_tiene_contenido`.
7. **Solo en el paso 5, aplica la sincronización** con `actions` (§4.3): crear, renombrar, retirar.

Resultados:

```json
{ "resultado": "ok",         "rev": 8, "estado": "wip" }
{ "resultado": "conflicto",  "rev": 9, "contenido": { … } }
{ "resultado": "bloqueado",  "contramedida": "C1", "motivo": "C1 ya tiene trabajo; no se puede retirar del plan", "rev": 8, "contenido": { … } }
{ "resultado": "falta_motivo", "contramedidas": ["C3"], "rev": 8, "contenido": { … } }
```

- **Conflicto:** mismo patrón y mismo texto que Captura. El editor reemplaza su copia por la del
  servidor y dice «Alguien más actualizó este paso: ves la versión más reciente». El último guardado
  **no** gana. Dos consultores en pasos distintos nunca chocan.
- **Bloqueado:** el editor recarga el contenido del paso 5 del servidor (con eso la casilla vuelve a
  quedar marcada o la propuesta vuelve a su contramedida) y muestra el motivo. Como los cambios
  estructurales van en un guardado propio tras vaciar el texto pendiente (§4.1), no se pierde nada
  escrito.
- **Falta_motivo:** solo en el paso 5 y solo con línea base, cuando el guardado metería contramedidas
  nuevas al plan sin decir por qué (§4.3). No se escribe nada; el editor pide motivo y quién autorizó y
  reenvía el mismo contenido con ellos.
- `p_tiene_contenido` lo calcula el servidor con el normalizador (§4.6). Un cliente que llamara la RPC
  a mano y mintiera solo lograría que un paso vacío quede en `wip`: inocuo.

### 4.3 Sincronización del paso 5 con `actions`

Dentro de `a3_guardar_paso(…, 5, …)`, a partir del contenido que se acaba de guardar:

- **Contramedidas deseadas** = las `cm` con al menos una propuesta `alPlan`.
- **Crear:** por cada deseada sin acción (`actions.contramedida = cm` en el proyecto): `insert` con
  `code` nuevo (§3.3), `titulo` = `titulos[cm]` o `'Contramedida ' || cm`, `estado = 'todo'`, el resto
  nulo o por defecto.
  - **Con el paso 6 `done` (línea base) se permite, pero queda registrado** (decisión del usuario,
    2026-09-28): el guardado exige `motivo` y quién autorizó, y por cada acción creada inserta una fila
    `tipo = 'alta'` en `cambios_plan` (§3.3), en la misma transacción. Sin ellos devuelve
    `falta_motivo` con las contramedidas que entrarían, sin escribir nada; el editor pide los datos en
    el mismo diálogo del paso 6 y reenvía. Es la contrapartida del retiro, que la línea base bloquea.
- **Renombrar:** si la acción existe y `titulos[cm]` difiere de su `titulo`, se actualiza. **El título
  manda desde el paso 5**: un renombrado hecho en otro sitio (el futuro Kanban) se sobrescribe al
  siguiente guardado del paso 5.
- **Retirar:** por cada acción con `contramedida` no nula que ya no está deseada:
  - **con el paso 6 `done` (línea base), nunca**: **bloqueado** con «El plan está completo (línea
    base): reabre el Paso 6 para retirar Cn.» (decisión del usuario, 2026-09-26);
  - si no, y está **intacta** — `estado` es `todo` o nulo, y no tiene `action_notes`, ni `actividades`,
    ni cambios de fecha en `cambios_plan` — se borra, **aunque tenga responsable, inicio, cierre o peso**:
    antes de la línea base esa planificación se puede descartar, y la UI del paso 5 pide confirmación
    (§5.5). La fila `tipo = 'alta'` de su propia entrada **no** cuenta como trabajo (si no, un alta con
    línea base sería irreversible): documenta una entrada al plan y se va con la acción, en cascada;
  - si no, **bloqueado** (§4.2) con la primera contramedida que falle.
  - Solo se bloquean con `for update` las acciones que se van a retirar (las que se quedan no
    frenan los `insert` de actividades o notas durante cada autoguardado).
- Las acciones con `contramedida` nula no se tocan nunca.
- Contramedidas deseadas y títulos se calculan con **la misma regla en SQL y en `lib/a3/pick.ts`**:
  `alPlan` solo cuenta si es exactamente `true`, `cm` solo C1–C5, `propuestas` que no sea un arreglo
  cuenta como vacío, un título que no sea texto cuenta como ausente, y el recorte del título quita
  espacios, tabuladores, saltos de línea y NBSP en los dos lados (en el código, escritos como escapes:
  `\u00A0` en SQL, `\u00a0` en TS; nunca el carácter invisible).

### 4.4 Pasos 6–7 y KPIs (escrituras de fila)

- Server actions con el **cliente de sesión**, que envían **solo los campos que cambiaron**
  (`update … set <campo> = …`). Dos personas editando campos distintos de la misma fila no se pisan; el
  mismo campo → gana el último. Aceptado: son campos cortos y el caso es raro.
- Cubren: `kpis` (pasos 1 y 3), `actions` y `actividades` (paso 6), `measurements`, `reuniones` y
  `compromisos` (paso 7).
- **KPIs:** como mucho 5 por proyecto (lo comprueba la server action). **No se borra un KPI con
  mediciones**: `measurements` se borra en cascada y se perdería el historial; la server action lo
  rechaza con un mensaje. Al borrar un KPI sin mediciones, las actividades del flujo del paso 1 que lo
  apuntaban se quedan con un `kpiId` huérfano; el normalizador lo convierte en `null` al leer.
- Toda escritura desde un paso lo pasa a `wip` si estaba en `todo`, con `kaze.a3_tocar_paso(proyecto,
  paso)` (idempotente; nunca degrada un `done`). La escritura de un KPI desde el paso 1 toca el paso 1;
  desde el paso 3, el 3. Solo toca el paso **desde el que se escribe**: que la sincronización del paso 5
  cree acciones no pasa el paso 6 a `wip`.
- Las fechas de cierre **no** se escriben por aquí: van por §4.5.

### 4.5 Fechas de cierre: `kaze.plan_cambiar_cierre`

```
kaze.plan_cambiar_cierre(p_action_id uuid, p_fin date default null, p_actividad_id uuid default null,
                         p_motivo text default null, p_autorizo text default null) returns jsonb
```

Cambia `actions.vence` (si `p_actividad_id` es nulo) o `actividades.fin`. En una transacción:

1. Bloquea la fila (`for no key update`, acción y luego actividad: no frena los `insert` de sus hijas,
   y sí espera al retiro desde el paso 5) y lee la fecha anterior. Si la acción o la actividad no existe (o el RLS la oculta)
   → error con código propio `KZ001`, que la capa de datos traduce a «Ese elemento ya no existe (otra
   persona lo quitó): recarga la página.» (lo mismo para un `23503` o un `PGRST116`: pasa cuando otra
   persona retiró o borró la fila mientras tanto).
2. Si la anterior es nula o igual a `p_fin` → actualiza sin registro (**poner la primera fecha nunca
   cuenta como cambio**). Con el paso 6 `done`, **vaciar** una fecha que ya existía devuelve
   `fecha_requerida` sin cambiar nada (la línea base no se borra).
3. Si el **paso 6 del proyecto está `done`** (el plan completo es la línea base):
   - sin `p_motivo` o sin `p_autorizo` (vacíos tras recortar espacios, tabuladores, saltos de línea y
     NBSP, el mismo conjunto que los títulos de §4.3) → devuelve `falta_motivo` sin cambiar nada;
   - con ambos → actualiza e inserta en `cambios_plan` (recortados) con `autor_id = auth.uid()`.
     Llamada con `service_role` (sin `auth.uid()`): el registro queda sin autor; la app no la llama así.
4. Si el paso 6 no está `done` → actualiza sin registro.

Resultados: `{ resultado: 'ok', fin, registrado, anterior }` (`anterior`: la fecha leída bajo el
bloqueo, con la que el editor arma la fila del Control de cambios), `{ resultado: 'falta_motivo', fin }`
o `{ resultado: 'fecha_requerida', fin }` (`fin`: la fecha que sigue vigente). La capa de datos
acota y recorta motivo y autorizo antes de llamar (§4.7).

El editor pide motivo y quién autorizó en un diálogo **solo** cuando el paso 6 está completo y la fecha
anterior no es nula, como el modal del prototipo («Descartar cambio» / «Registrar cambio»). Todo cambio
de fecha de cierre del paso 6 pasa por esta función; el de inicio, no.

### 4.6 Marcar completo: `kaze.a3_marcar_paso`

```
kaze.a3_marcar_paso(p_project_id uuid, p_paso smallint, p_completo boolean) returns jsonb
```

Pone el paso en `done` (o lo devuelve a `wip`) y **recalcula `avance_pasos`** = `count(*)` de sus
pasos en `done`, en la misma transacción. Por el editor, la barra de `/proyectos` nunca se desincroniza
(se revalida `/proyectos` tras la llamada); una escritura directa de `a3_pasos.estado` por la Data API sí
podría desincronizarla, y se acepta por §4.8 (mismo nivel de confianza que sobre `projects`). Editar un paso completo **no** lo desmarca: solo el consultor (decisión
6). Marcar completo un paso vacío está permitido.

### 4.7 Validación

- Un **normalizador escrito a mano por paso** en `lib/a3/` (como `normalizarProceso` de Captura),
  aplicado **en el servidor** antes de llamar a `a3_guardar_paso`: descarta claves desconocidas, fuerza
  tipos y enumerados, recorta longitudes (§3.2) por puntos de código y sin dejar sustitutos UTF-16
  sueltos (Postgres rechaza uno suelto al convertir a `jsonb`), aplica los topes, parsea decimales en formato es-CO
  (`'6,5'` → 6.5) donde el campo es numérico, y devuelve además `tieneContenido`.
- Nada que venga del navegador llega al `jsonb` sin pasar por él.
- Las server actions de tablas validan igual sus campos (fechas `YYYY-MM-DD`, pesos 0–100, textos
  recortados).
- El mismo normalizador se aplica **al leer**, para que un `a3_content` antiguo o incompleto nunca rompa
  un paso.

### 4.8 Funciones: permisos

- Las cuatro (`a3_guardar_paso`, `a3_tocar_paso`, `a3_marcar_paso`, `plan_cambiar_cierre`) son
  `plpgsql`, `security invoker`, `set search_path = kaze, pg_temp`, y se llaman con **`.rpc()` desde
  el cliente de sesión**: el RLS de `es_miembro()` decide igual que en todo lo demás.
- `grant execute … to authenticated, service_role`; `revoke … from public` (y por tanto de `anon`).
- **Distinto a propósito** de las funciones de aprobación de Captura, que van solo con la clave de
  servicio: aquí se quiere que las llame el miembro.
- Una cuenta del CMS o del HUB (autenticada, sin fila en `kaze.profiles`) que las llame no ve el
  proyecto y recibe error.
- No se bloquea la escritura directa de `a3_content`/`a3_pasos` por la Data API: es el mismo nivel de
  confianza que los miembros ya tienen sobre `projects`.
- Tampoco la de `actions.vence` / `actividades.fin`: el control de cambios de §4.5 es **de
  aplicación** (el editor siempre pasa por la función; `for no key update` con `security invoker`
  necesita el privilegio `UPDATE` del miembro). Un PATCH directo cambiaría la fecha sin registro:
  mismo nivel de confianza, decisión explícita.

### 4.9 Lecturas

- Por paso, en server components, con el cliente de sesión.
- Toda lectura de lista pasa por `selectAllRows` (`lib/data/query.ts`, guardia de truncamiento del techo
  de 1000 filas) y todo `.order()` lleva desempate por `id`.
- Las mediciones de un proyecto se leen por sus KPIs (`kpi_id in (…)`), ordenadas por `fecha`, `id`.

## 5. Los 7 pasos

Cada paso: formulario a la izquierda (o arriba en móvil) y su visualización al lado, redibujada en
vivo.

### 5.1 Paso 1 · Contexto

- **Edita:** descripción; datos generales (icono de la lista fija, etiqueta, valor; ≤ 10); **KPIs**
  (filas de `kpis`: nombre, dolor → `descripcion`, línea base → `base`, unidad, «mejor si baja» →
  `mejor_baja`; ≤ 5); flujo del proceso (inicio, actividades, fin; cada actividad puede apuntar a un
  KPI).
- **Dibuja:** el flujo como cadena de nodos, marcando qué KPI se mide en cada actividad.

### 5.2 Paso 2 · Condición actual

- **Edita:** métricas de diagnóstico (etiqueta, valor, unidad, dolor; ≤ 10); flujo actual con la casilla
  «problema» por actividad.
- **Dibuja:** el flujo con las actividades problema resaltadas y su recuento.
- **Tarjeta «Procesos vinculados»** (solo lectura): los `kaze.procesos` con `project_id` = este A3,
  con nombre, código y enlace a `/procesos/[id]`. El A3 conserva sus flujos simples (son el resumen de
  una página, no el BPMN); nada se copia ni se sincroniza; el vínculo lo crea Captura con su selector de
  A3. **Es la última tarea del plan** y solo se hace si la migración de `kaze.procesos` ya está en
  `main`; si no, se pospone (sin detectar en tiempo de ejecución si la tabla existe).

### 5.3 Paso 3 · Meta

- **Edita:** objetivo (texto) y fecha objetivo (`a3_content.meta`); la **meta de cada KPI**
  (`kpis.meta`).
- **Muestra:** «base → meta» por KPI, con su unidad. Sin KPIs, invita a crearlos en el paso 1.

### 5.4 Paso 4 · Análisis

Ver §6.

### 5.5 Paso 5 · Contramedidas

- **Edita:** propuestas (≤ 12): id editable, nombre, resultado esperado, dificultad, impacto,
  contramedida (C1–C5) y «Al plan»; **título de cada contramedida** en uso; flujo futuro con el tipo de
  cambio por actividad.
- **Muestra:** la matriz PICK (§7.1) con cada propuesta en su cuadrante; la vista agrupada por
  contramedida («N propuesta(s) convergen aquí»); las propuestas no marcadas, rotuladas «No migra al
  plan»; el flujo futuro con sus cambios codificados.
- Marcar/desmarcar «Al plan» o cambiar la contramedida de una propuesta crea/retira acciones al
  momento (§4.3). Si un cambio va a retirar una contramedida cuya acción ya tiene responsable, inicio,
  cierre o peso, la UI pide confirmación antes («Se retirará C1 del plan y se perderán su responsable,
  fechas y peso»). Con el paso 6 completo, el servidor lo impide y la casilla vuelve a su sitio con el
  aviso de línea base.
  Al revés —marcar «Al plan» una contramedida que aún no está en él— con el paso 6 completo **sí** se
  puede, pero el editor pide motivo y quién autorizó antes de guardar, y el alta queda en el Control de
  cambios (§4.3).

### 5.6 Paso 6 · Plan

- **Muestra** las acciones del proyecto con `contramedida` no nula, ordenadas por `contramedida`. Sin
  ninguna: «Ninguna propuesta está seleccionada en el Paso 5», con enlace al paso 5.
- **Edita por acción:** responsable (selector de perfiles → `owner_id`), inicio, cierre (`vence`, vía
  §4.5), peso e «Iniciada».
- **«Iniciada» es el `estado` del Kanban:** marcarla pasa de `todo` a `doing`; desmarcarla, de `doing` a
  `todo`. En `check` o `done` la casilla solo muestra el estado y no se cambia desde aquí.
- **Actividades por acción:** añadir, quitar, reordenar; nombre, responsable (texto libre), inicio,
  cierre (vía §4.5), peso. Aviso «ponderación suma N % (≠100)» por acción si sus actividades no suman
  100, y a nivel de plan si los pesos de las acciones no suman 100 (un peso nulo cuenta como 0).
- **Gantt** (§7.4) con zoom mes / semana / día y marca de hoy.
- **Semáforo** de las acciones no iniciadas (`estado` `todo`) cuyo inicio ya pasó (§7.5).
- **Control de cambios:** tabla de `cambios_plan` del proyecto (tarea, cambio, motivo, autorizó, quién
  y cuándo), más reciente primero. Dos clases de fila: un cambio de fecha de cierre («27 jun → 4 jul») y
  un alta con línea base («entró al plan», sin fechas).

### 5.7 Paso 7 · Seguimiento

- **Muestra** por KPI: una tarjeta con valor actual (última medición), unidad, meta, estado (§7.6) y la
  gráfica de su serie con la línea de meta (§7.4).
- **Edita:** añadir y borrar mediciones (fecha, valor); reuniones (fecha, tema, notas; añadir y
  borrar) con sus compromisos (texto, responsable libre, hecho; añadir, marcar, borrar). Reuniones más
  recientes primero.

## 6. Paso 4 · Caja de herramientas

- **Catálogo** de 23 herramientas en 4 categorías, **en código** (`lib/a3/catalogo.ts`), no en la
  base, con `id`, `kind`, categoría, icono, nombre y descripción copiados del prototipo:

  | Categoría | Con editor y diagrama propios (`kind`) | Genéricas |
  |---|---|---|
  | Causa raíz | `cincoporques` (`whys`), `ishikawa`, `pareto` | `a3` |
  | Lean / flujo | `vsm` | `celulas cincos heijunka hoshin jit kaizen kanban muda smed takt` |
  | Estadística | — | `anova doe hipotesis regresion` |
  | Calidad | — | `fmea jidoka pokayoke tpm` |

- Se añaden con un selector con buscador (por categoría, en el orden `CAT_ORDER` del prototipo) y se
  quitan. Cada instancia es `{ clave, toolId, datos }`; `clave` es única dentro del A3; el `kind` sale
  del catálogo, no se guarda.

```ts
type Herramienta =
  | { clave: string; toolId: 'cincoporques'; datos: { problema: string; porques: string[] /* 1–5 */; causaRaiz: string } }
  | { clave: string; toolId: 'ishikawa';     datos: { efecto: string; categorias: { nombre: Categoria6M; causas: string[] /* ≤ 10 */ }[]; conclusion: string } }
  | { clave: string; toolId: 'pareto';       datos: { filas: { causa: string; n: number | null }[] /* ≤ 20 */ } }
  | { clave: string; toolId: 'vsm';          datos: { vista: 'actual' | 'futuro'; actual: EstadoVsm; futuro: EstadoVsm } }
  | { clave: string; toolId: IdGenerica;     datos: { objetivo: string; filas: { campo: string; dato: string }[] /* ≤ 20 */; hallazgos: string; conclusion: string } }

type Categoria6M = 'Método' | 'Mano de obra' | 'Medición' | 'Material / dato' | 'Máquina / sistema' | 'Entorno'

type EstadoVsm = {
  proveedor: string; cliente: string; control: string; infoElectronica: boolean; takt: number | null
  etapas: {                                          // ≤ 20
    nombre: string
    ct: number | null      // tiempo de ciclo, min
    co: number | null      // cambio de formato, min
    disp: number | null    // disponibilidad, %
    espera: number | null  // inventario / espera, días
    ca: number | null      // calidad a la primera, %
    cuello: boolean
  }[]
}
```

- **5 porqués:** problema, entre 1 y 5 porqués encadenados (sangría creciente), causa raíz.
- **Ishikawa:** efecto, las 6M fijas con sus causas, conclusión. Dibuja la espina (§7.3).
- **Pareto:** causas con frecuencia. Dibuja barras ordenadas de mayor a menor, curva acumulada y la línea
  del 80 % (§7.2).
- **VSM:** alterna la vista actual/futuro; «copiar el actual al futuro»; proveedor, cliente, control,
  información electrónica y takt; etapas con sus campos (añadir, quitar, subir, bajar, marcar cuello de
  botella). Dibuja la franja de flujo con la línea de tiempo y muestra lead time, tiempo de proceso y
  eficiencia de flujo (§7.2), coloreando disponibilidad y C/A con los umbrales del prototipo, y compara
  actual contra futuro cuando ambos tienen datos.
- **Las 19 genéricas:** un único componente de solo texto con objetivo, filas campo/dato, hallazgos y
  conclusión, encabezado con el nombre y el icono de la herramienta (decisión 4).

## 7. Cálculos (funciones puras en `lib/a3/`, con tests unitarios)

### 7.1 Matriz PICK

Regla del prototipo (`pickCat`): `alto = impacto ∈ {Alto, Medio}`, `facil = dificultad ∈ {Baja,
Media}`. `alto ∧ facil` → **Implementar**; `alto ∧ ¬facil` → **Considerar**; `¬alto ∧ facil` →
**Posible**; `¬alto ∧ ¬facil` → **Kill**. Posición en la matriz: x por dificultad (Baja 20 %, Media
50 %, Alta 80 %), y por impacto (Alto 20 %, Medio 50 %, Bajo 80 %).

### 7.2 Pareto y VSM

- **Pareto:** filas con `n > 0`, ordenadas por `n` descendente (desempate por orden de entrada);
  porcentaje y acumulado sobre el total; línea de corte en 80 %.
- **VSM** (`vsmMetrics` del prototipo, jornada de 8 h): `procMin = Σ ct`, `esperaD = Σ espera`,
  `procH = procMin / 60`, `leadD = esperaD + procMin / (60·8)`, `flujo % = leadD > 0 ? procH / (leadD·8)
  · 100 : 0`. Umbrales de color: C/A ≥ 85 verde, ≥ 75 ámbar, si no rojo; disponibilidad ≥ 95 verde,
  ≥ 85 ámbar, si no rojo; sin dato, gris.

### 7.3 Geometrías de diagramas

Portadas del prototipo como funciones que devuelven coordenadas (los componentes solo pintan SVG):
espina del Ishikawa (`fishGeom`), barras y curva del Pareto, línea de tiempo del VSM (`vsmTimeline`),
serie de KPI con línea de meta (`geom`), y la del Gantt (§7.4).

### 7.4 Gantt

- Píxeles por día según zoom: mes 4, semana 12, día 34.
- Rango: desde el menor inicio − 2 días hasta el mayor cierre + 4 días, considerando acciones y
  actividades; sin fechas, de hoy a hoy + 30 días.
- Barra de ancho mínimo 0,6 días. Marca vertical en hoy.

### 7.5 Semáforo del plan

Para una acción con `estado` `todo` e `inicio` ≤ hoy: `atraso = hoy − inicio` en días de calendario;
0 → verde, 1–2 → amarillo, ≥ 3 → rojo. Acciones iniciadas o sin inicio → verde. **Hoy = el día real en
`America/Bogota`** (`diaDelNegocio` de `lib/data/metrics.ts`); el prototipo lo fija en 2026-06-16 y eso
no se porta.

### 7.6 Estado de un KPI

Con la serie de mediciones ordenada por `fecha`, `id`; referencia = `base`, o la primera medición si
`base` es nula; «mejor que» según `mejor_baja`:

- **Sin datos:** menos de 2 mediciones.
- **Deterioro:** la última medición es peor que la referencia.
- **Mejora:** la última es mejor que la referencia **y** la última variación es favorable
  (`deltaFavorable(serie.slice(-2), mejor_baja)`).
- **Alerta:** el resto (igual a la referencia, o mejor pero estancada o retrocediendo).

## 8. Semilla de A3-014

- Una función `sembrarA3` la usan:
  - `scripts/seed.ts` en local, al final, si A3-014 está en la selección (respeta `SEED_ONLY`);
  - un script dirigido, `scripts/seed-a3.ts`, contra producción. **Nunca `seed.ts` contra el proyecto
    compartido** (no es idempotente). El script lee las credenciales del entorno; las pone el usuario.
- **Idempotente y no pisa trabajo real:** si `a3_content` de A3-014 no es `{}`, no hace nada.
- Construye su propio cliente con `db: { schema: 'kaze' }` (los scripts no lo heredan de
  `lib/supabase/`).
- **Fechas:** las del prototipo se desplazan **+4 días**, para que su «hoy» (2026-06-16) caiga en el
  «hoy» congelado del seed (`HOY = '2026-06-20'`, `scripts/seed.ts`), al que ya están anclados las
  mediciones y los vencimientos de A3-014 en local y en producción. (Anclarlas al día en que corre el
  script dejaría, p. ej., el inicio de C1 después del `vence` de AC-41.) El semáforo sí usa el día real,
  así que en la demo las acciones no iniciadas aparecen atrasadas: es coherente con los datos.
- **Contenido:**
  - pasos 1–5 con los datos del prototipo;
  - el objetivo del paso 3 **reescrito para cuadrar con los KPIs de la tabla** y sin fecha dentro del
    texto: «Subir las declaraciones sin reproceso del 84 % al 97 % y bajar el lead time de cierre de 11
    a 5 días.» (el del prototipo habla de otros indicadores). La fecha objetivo va en `meta.fecha`,
    desplazada como las demás (en el prototipo, 2026-09-30);
  - `titulos` de las contramedidas = los títulos actuales de las acciones que las representan (C1
    «Estandarizar el checklist de conciliación», de AC-41; C2 «Validación poka-yoke al cargar asientos»,
    de AC-39; C3 «Automatizar el cuadre de bancos», del plan del prototipo), para que el primer guardado
    del paso 5 no renombre acciones sembradas (§4.3: el título manda desde el paso 5);
  - **no toca las filas de `kpis`** (ya tienen mediciones). El flujo del paso 1 las enlaza por nombre:
    «Captura de movimientos» y «Ajuste / reproceso» → «Declaraciones sin reproceso»; «Cuadre manual» →
    «Lead time de cierre»;
  - plan: AC-41 recibe `contramedida = 'C1'` y AC-39 `'C2'`, con su `inicio` y `peso` del prototipo;
    se conservan su `vence`, responsable y `estado`. Se crea la acción C3 completa (título de `titulos`,
    fechas y peso del prototipo). Actividades de C1–C3 del prototipo. **AC-44** («Capacitación NIIF») se queda
    sin contramedida: sigue en el Kanban, fuera del Gantt;
  - responsables de acción por iniciales si existe el perfil (en producción solo existe el admin); si
    no, nulo;
  - las 2 reuniones del prototipo con sus compromisos;
  - estados del prototipo: pasos 1, 2, 3 y 5 `done`; 4 y 6 `wip`; 7 `todo` → `avance_pasos` = 4, igual
    que hoy. `rev` de los pasos rellenados = 1.

## 9. Pruebas

- **Unitarias (Vitest):** normalizadores de cada paso (claves desconocidas, topes, recortes, decimales
  es-CO, `kpiId` huérfano, `tieneContenido`); PICK; Pareto; métricas del VSM; Gantt; semáforo; estado de
  KPI; geometrías.
- **Integración (Vitest contra el stack local seedeado).** Cada test crea su propio proyecto y lo borra
  en `finally` (la lección de `tests/data/users.test.ts`):
  - `a3_guardar_paso`: choque de `rev`; reintento propio con el mismo `guardado_id`; que solo cambie su
    clave (guardar el paso 1 no altera el 3); `todo → wip` con y sin contenido; paso 5 que crea,
    renombra, retira y **bloquea** (con notas, con actividades, con cambios, con `estado` ≠ `todo`), y
    que tras `bloqueado` nada del paso 5 se guardó; que no toca acciones con `contramedida` nula; código
    nuevo que salta los existentes.
  - `a3_marcar_paso` y la igualdad `avance_pasos` = pasos en `done`, **incluido el relleno de la
    migración** sobre los proyectos del seed.
  - `plan_cambiar_cierre`: primera fecha sin registro; paso 6 no completo sin registro; paso 6 completo
    → `falta_motivo` sin motivo, y con motivo, fecha + fila en `cambios_plan` en la misma transacción.
  - `a3_tocar_paso`: idempotente, no degrada `done`.
  - **RLS de no-miembro** (`ajeno@cota.test`) en las 5 tablas nuevas y en las 4 funciones; `anon` sin
    `EXECUTE`; `cambios_plan` sin `update` ni `delete` para `authenticated`.
  - KPIs: tope de 5; no se borra uno con mediciones.
- **E2E (Playwright, `e2e/`):**
  - abrir A3-014 desde `/proyectos` y aterrizar en el primer paso no completado;
  - escribir en el paso 1, recargar y ver que persiste;
  - marcar «Al plan» una propuesta de una contramedida nueva y verla en el Gantt del paso 6;
  - conflicto con dos contextos de navegador en el mismo paso;
  - marcar un paso completo y ver moverse la barra en `/proyectos`.

## 10. Fases

Metodología: `superpowers:subagent-driven-development`, subagentes **siempre en primer plano** (nunca
`run_in_background`), TDD en la capa de datos, commits frecuentes en `main`, `git add` por nombre de
archivo.

| Fase | Contenido |
|---|---|
| F0 Base de datos | Migración (tablas, columnas, secuencia, funciones, RLS, GRANTs, relleno), `npm run db:types`, pruebas de integración de las funciones y del RLS |
| F1 Lógica pura | `lib/a3/`: catálogo, tipos, normalizadores, cálculos y geometrías |
| F2 Datos | Lecturas por paso (`lib/data/a3.ts`) y server actions |
| F3 Esqueleto | Rutas, layout con cabecera y pestañas, redirección, hook de autoguardado + indicador, marcar completo |
| F4 Pasos 1–3 | Incluye los KPIs. **Primer punto usable** |
| F5 Paso 4 | Catálogo, 5 porqués, Ishikawa, Pareto, VSM, tarjeta genérica |
| F6 Paso 5 | Propuestas, PICK, títulos, flujo futuro, sincronización con `actions` |
| F7 Paso 6 | Gantt, actividades, semáforo, control de cambios |
| F8 Paso 7 | Tarjetas y gráficas de KPI, mediciones, reuniones y compromisos |
| F9 Cierre | Semilla, E2E, tarjeta «Procesos vinculados» si la migración de Captura ya está en `main`, **filas de `/proyectos` como enlaces**, despliegue coordinado con el usuario |

## 11. Riesgos y coordinación con Captura

Captura de procesos se trabaja **en otra sesión sobre el mismo `main`**.

- **No tocar** `lib/captura/`, `app/(app)/procesos/`, `reference/captura/`, ni su plan ni su spec; en
  `START-HERE.md`, no reescribir su sección ni su prompt.
- **Push = deploy y arrastra los commits de ambas sesiones.** No se hace push sin preguntar. Si la
  sesión de Captura hace push a mitad de este plan, se llevaría un editor a medias: por eso **las filas
  de `/proyectos` se vuelven enlaces solo en F9**. Hasta entonces las rutas existen, pero nadie llega a
  ellas, y `/proyectos` no lee nada del esquema nuevo, así que no se rompe aunque la migración aún no
  esté aplicada en producción.
- **Orden de migraciones:** `supabase db push` se niega a aplicar una migración con timestamp anterior a
  otra ya aplicada. La nuestra toma el timestamp de su creación, y el `db push` a producción se coordina
  con el usuario junto con las de Captura.
- **`lib/database.types.ts`:** lo regeneran las dos sesiones. Ante un conflicto no se resuelve a mano: se
  regenera desde la base local con ambas migraciones aplicadas.
- **`@/components/kaze`:** si existe al llegar a F3, se reutiliza. Si no, los componentes del editor
  viven en `app/(app)/proyectos/[code]/_components/` y **no** se crea `components/kaze`.
- **Primer `.rpc()` del repo** (salvo que Captura llegue antes): `security invoker` + RLS con pruebas
  de no-miembro y de `anon` (§9).
- **Tamaño:** el plan más grande hasta ahora; F5 (paso 4, con el VSM) es la fase más pesada. F4 deja
  algo usable a mitad de camino.
- **Fechas:** siempre el día real en `America/Bogota`; nunca `new Date(...)` a mano contra columnas
  `date`.

## 12. Fuera de alcance

- «Herramientas sugeridas» con su porqué (en el prototipo están escritas a mano para el caso).
- Tarjeta de casos de negocio del paso 5 (inversión, fecha límite, payback) → módulo Casos de negocio.
- «Ver seguimiento completo» del paso 7 → módulo Indicadores.
- Convertir compromisos en acciones (el prototipo lo marca «futuro módulo propio»).
- Subir/editar la columna `measurements.ahorro` (se deja nula).
- Historial de versiones del A3, deshacer/rehacer, exportar el A3 a documento.
- Permisos por rol dentro del A3 (todos los miembros editan todo: «equipo total ahora»).

## 13. Criterios de aceptación

- [ ] Migración aplicada con `npm run db:reset`; tipos regenerados; relleno verificado
      (`avance_pasos` = pasos en `done` en todos los proyectos del seed).
- [ ] Las 4 funciones con sus resultados (`ok`/`conflicto`/`bloqueado`/`falta_motivo`) probadas en
      integración; RLS de no-miembro y `anon` probados en las 5 tablas y las 4 funciones.
- [ ] `/proyectos/[code]` redirige al primer paso no completado; código o paso inválido → 404.
- [ ] Los 7 pasos editan y dibujan lo descrito en §5–§6, con autoguardado, indicador, conflicto y
      reintento.
- [ ] Marcar «Al plan» crea la acción de la contramedida; desmarcar la última la retira si está intacta
      y bloquea con aviso si no.
- [ ] Cambiar un cierre con el paso 6 completo exige motivo y quién autorizó, y queda en Control de
      cambios.
- [ ] Marcar/reabrir un paso mueve la barra de `/proyectos`.
- [ ] A3-014 sembrado en local con el contenido del prototipo; `scripts/seed-a3.ts` idempotente.
- [ ] Unitarias, integración y E2E en verde; `npx tsc --noEmit` y `npm run build` limpios.
- [ ] Las filas de `/proyectos` son enlaces (F9).
- [ ] Despliegue y `db push` hechos **con el usuario**.
