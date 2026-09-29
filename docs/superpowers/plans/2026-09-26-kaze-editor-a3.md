# Kaze · Editor A3 — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Subagentes SIEMPRE en primer plano** (nunca `run_in_background`).

**Goal:** Construir el Editor A3 de Kaze —la pantalla que se abre al hacer clic en un proyecto de
`/proyectos`— con los 7 pasos editables, sus diagramas, autoguardado con control de concurrencia y la
sincronización del paso 5 con el plan.

**Architecture:** Una ruta por paso (`/proyectos/[code]/[paso]`) bajo un layout común con cabecera y
pestañas. Los pasos 1–5 guardan en `projects.a3_content` (`jsonb`) mediante la función
`kaze.a3_guardar_paso`, que escribe solo la clave de su paso y controla un `rev` por paso en
`kaze.a3_pasos`; los pasos 6–7 y los KPIs escriben filas en tablas (`actions`, `actividades`,
`cambios_plan`, `kpis`, `measurements`, `reuniones`, `compromisos`). Todo lo calculable (normalizadores,
PICK, Pareto, VSM, Gantt, semáforo, estado de KPI, geometrías, colas de guardado) es lógica pura en
`lib/a3/` con tests unitarios; el acceso a datos vive en `lib/data/a3/` con tests de integración contra
el stack local.

**Tech Stack:** Next.js 16.2 (App Router, server actions), React 19, TypeScript, Tailwind v4, Supabase
(Postgres 17, esquema `kaze`, RLS por `kaze.es_miembro()`), Vitest 4, Playwright 1.63. **Cero
dependencias nuevas.**

**Spec:** `docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md` (citado como «§n»).
**Referencia visual:** `reference/prototype/Cota - Editor A3 v2.dc.html` (citado como «proto:línea»).
Se lee con `grep`/`sed`; en el navegador sale como instantánea sin renderizar.

---

## 0. Decisiones y precisiones

Las decisiones de diseño están en §1 del spec: **no re-litigar**. Precisiones tomadas al escribir este
plan (ya volcadas en el spec):

| Tema | Precisión |
|---|---|
| Migraciones | Dos archivos, como Captura: `20260926000001_kaze_editor_a3.sql` (tablas, RLS, permisos, relleno) y `20260926000002_kaze_editor_a3_funciones.sql` (funciones). |
| Relleno de `a3_pasos` | Función `kaze.a3_rellenar_desde_avance()` (solo `service_role`). La llama la migración (producción) **y `scripts/seed.ts`** (en local la migración corre con la tabla de proyectos vacía). |
| Vaciar una fecha de cierre con línea base | `plan_cambiar_cierre` devuelve `fecha_requerida` y no cambia nada. |
| Fechas de la semilla | Las del prototipo **+4 días**: su «hoy» (2026-06-16) cae en el `HOY = '2026-06-20'` de `scripts/seed.ts`, al que ya están anclados los datos de A3-014. |
| Cola de guardado | `lib/a3/cola-guardado.ts` propia (misma idea que la de Captura, Task 4.4 de su plan), **sin importar de `lib/captura/`** para no acoplar los módulos. |
| Sesión en server actions | Helper propio del editor. **No se toca `lib/auth/guards.ts`** (Captura le añade `requireMiembro()` en su F2). |

## 1. Reglas que aplican a TODAS las tareas

- **Coordinación con Captura (otra sesión, mismo `main`):** no tocar `lib/captura/`,
  `app/(app)/procesos/`, `reference/captura/`, ni su plan/spec; en `START-HERE.md` no reescribir su
  sección ni su prompt. **`git add` por nombre de archivo, nunca `-A` ni `.`.** **No hacer push ni
  `supabase db push`**: lo hace el usuario en la Tarea 9.6.
- **Archivos compartidos con Captura:** `scripts/seed.ts`, `lib/database.types.ts`, `app/globals.css`,
  `START-HERE.md`. Releerlos justo antes de editarlos y cambiar lo mínimo. `lib/database.types.ts` **no
  se edita a mano**: se regenera con `npm run db:types`; ante un conflicto, se regenera.
- **`npm run db:reset` recrea la base local de las DOS sesiones** (y `npm run seed` la repuebla). Es el
  procedimiento normal del repo; si un test de Captura falla en ese minuto, es por eso. Tras cada reset:
  `npm run seed`.
- Stack local antes de cualquier test de integración: Docker Desktop encendido y `npx supabase status`
  (si no corre, `npx supabase start`; puertos 553xx; **no tocar `*_loro`**).
- Esquema `kaze`, nunca `public`. Migraciones timestamped **al nivel superior** de
  `supabase/migrations/`. Sin triggers sobre `auth.users`.
- Toda lectura de lista sin `.limit()` pasa por `selectAllRows(tabla, query con { count: 'exact' })`
  (`lib/data/query.ts`). Todo `.order()` lleva desempate por `id`.
- Fechas de negocio: `diaDelNegocio(new Date())` de `lib/data/metrics.ts` (zona `America/Bogota`);
  nunca `new Date('YYYY-MM-DD')` contra columnas `date`.
- **`lib/a3/` es lógica pura:** sin `window`/`document`, sin Supabase, sin `server-only`, sin React.
  **Imports relativos dentro de `lib/a3/`** (`./texto`, `../data/metrics`): los usa también
  `scripts/` vía `tsx`.
- Sin `any` ni `@ts-nocheck`. Tipos de `lib/a3/tipos.ts`.
- Next 16: `params` es una **Promise** (`PageProps<'/ruta'>`, `LayoutProps<'/ruta'>` son globales).
  Antes de escribir código de Next, leer la guía local citada en la tarea (`node_modules/next/dist/docs/`).
- Tailwind v4: tokens en `app/globals.css` (`marca`, `tinta`, `panel`, `borde`, `apagado`,
  `estado-bien`, `estado-alerta`, `estado-mal`, `estado-alerta-texto`, `sugerencia-ia`…); **no** crear
  `tailwind.config.ts`. En SVG, colores con `var(--color-…)`.
- Archivos UTF-8 sin BOM (herramienta Write). En bash, rutas `/c/Users/...`.
- **Escapes Unicode en el código (`\u00a0`, `\u2003`, `\ufffd`…):** las herramientas
  Edit/Write los convierten en el carácter literal, invisible, y una prueba así deja de probar lo que
  dice. Nunca caracteres invisibles literales en el código: tras escribir un escape, comprobar los
  bytes (`grep -n 'u00a0' <archivo>` lo encuentra y `grep -c $'\xc2\xa0' <archivo>` da 0); si
  quedó literal, reescribirlo con un script de Node (`String.fromCharCode(92) + 'u00a0'`).
- Credenciales: los tests usan la demo local `carmen@cota.test` / `ajeno@cota.test` con
  `cota-demo-2026` (AGENTS.md). **Nunca** contra producción; el agente no escribe contraseñas reales.
- Commits frecuentes estilo conventional, terminados con la línea `Co-Authored-By` del modelo que hace
  el commit (la que indique su sistema; los mensajes de ejemplo de este plan traen la del coordinador).
- Al cerrar cada fase, actualizar la tabla de estado de §3 de este plan y la sección «Editor A3» de
  `docs/superpowers/START-HERE.md`.

## 2. Mapa de archivos

```
supabase/migrations/20260926000001_kaze_editor_a3.sql            tablas, columnas, secuencia, RLS, permisos, relleno
supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql  a3_guardar_paso, a3_tocar_paso, a3_marcar_paso, plan_cambiar_cierre

lib/a3/                          LÓGICA PURA (tests en tests/a3/, sin stack)
  pasos.ts                       PASOS, NumeroPaso, EstadoPaso, estadosDesdeFilas, primerPasoPendiente
  catalogo.ts                    CATALOGO (23), CAT_ORDER, ICONOS, CATEGORIAS_6M
  tipos.ts                       Contexto, Actual, Meta, Analisis, Herramienta…, Contramedidas, ContenidoPorPaso
  texto.ts                       corto, largo, decimal, formatoDecimal, esFecha, esUuid, peso, lista, objeto
  listas.ts                      reemplazar, actualizar, quitar, agregar, mover
  normalizar.ts                  normalizarPaso (1,2,3,5), tieneContenido, contenidoVacio
  normalizar-analisis.ts         normalizarAnalisis (paso 4), herramientaNueva, estadoVsmVacio
  pick.ts                        categoriaPick, posicionPick, contramedidasAlPlan, agruparPorContramedida
  pareto.ts                      calcularPareto
  vsm.ts                         metricasVsm, umbralCa, umbralDisp, compararVsm
  plan.ts                        rangoGantt, barraGantt, marcasGantt, semaforoAccion, sumaPesos
  kpi.ts                         estadoKpi
  geometria.ts                   geometriaSerie, geometriaPareto, geometriaIshikawa, geometriaLineaVsm
  cola-guardado.ts               ColaGuardado (pasos 1–5: un guardado en vuelo, rev, reintentos)
  guardado-filas.ts              GuardadoFilas (pasos 6–7 y KPIs: diferido por campo)
lib/data/a3/                     ACCESO A DATOS (reciben el cliente; tests en tests/data/)
  lectura.ts                     getCabeceraA3, getContenidoPaso, getKpisA3, getPlanA3, getSeguimientoA3, getPerfilesA3
  pasos.ts                       guardarPaso, marcarPaso, tocarPaso
  kpis.ts                        crearKpi, actualizarKpi, borrarKpi, crearMedicion, borrarMedicion
  plan.ts                        actualizarAccion, crear/actualizar/borrar/moverActividad, cambiarCierre
  seguimiento.ts                 crear/actualizar/borrar Reunion y Compromiso
  procesos.ts                    getProcesosVinculados (solo si Tarea 9.3 aplica)
app/(app)/proyectos/[code]/
  layout.tsx, page.tsx           cabecera + pestañas; redirección al primer paso pendiente
  [paso]/page.tsx                carga los datos del paso y pinta su componente
  actions.ts                     server actions (delgadas: sesión + lib/data/a3 + tocar paso)
  _datos.ts                      getCabeceraA3 con cache() de React (layout y página comparten la consulta)
  _components/                   proveedor-a3, cabecera-a3, pestanas-a3, campos, indicador-guardado,
                                 dialogo-cambio (línea base: fecha de cierre y alta de contramedida),
                                 boton-completo, use-autoguardado, use-guardado-filas, paso-pendiente
  _components/paso-1/ … paso-7/  un componente por paso (+ piezas propias)
scripts/a3-semilla.ts            sembrarA3 (lo usan seed.ts y seed-a3.ts)
scripts/seed-a3.ts               semilla dirigida contra producción (la corre el usuario)
tests/a3/*.test.ts               unitarios
tests/data/_a3.ts                helpers de integración (no es *.test.ts)
tests/data/a3-*.test.ts          integración
e2e/editor-a3.spec.ts            E2E
```

## 3. Estado de las fases

| Fase | Tareas | Estado |
|---|---|---|
| F0 Base de datos | 0.1–0.6 | 🔄 0.1–0.5 ✅ `f685fdd` — 0.1 (`6e0c25b`, `bbc51d9`, `68acb6c`) · 0.2 (`c57e3e9`, `ccd8875`, `f2cf083`) · 0.3 (`8687ce2`, `eee766b`, `11dde89`, `c30b2aa`) · 0.4 (`c948afe`, `f685fdd`) |
| F1 Lógica pura | 1.1–1.13 | ⬜ |
| F2 Datos | 2.1–2.7 | ⬜ |
| F3 Esqueleto | 3.1–3.4 | ⬜ |
| F4 Pasos 1–3 (primer punto usable) | 4.1–4.4 | ⬜ |
| F5 Paso 4 | 5.1–5.6 | ⬜ |
| F6 Paso 5 | 6.1–6.2 | ⬜ |
| F7 Paso 6 | 7.1–7.3 | ⬜ |
| F8 Paso 7 | 8.1–8.3 | ⬜ |
| F9 Cierre | 9.1–9.6 | ⬜ |

---

# F0 · Base de datos

### Task 0.1: Tablas, columnas, RLS, permisos y relleno de `a3_pasos`

**Files:**
- Create: `supabase/migrations/20260926000001_kaze_editor_a3.sql`
- Modify: `scripts/seed.ts` (una llamada tras insertar los proyectos)
- Create: `tests/data/_a3.ts`, `tests/data/a3-esquema.test.ts`
- Regenerate: `lib/database.types.ts`

- [ ] **Step 1: Stack local arriba**

Run: `npx supabase status`
Expected: lista `API URL: http://127.0.0.1:55321`. Si no corre: `npx supabase start` (Docker Desktop
encendido).

- [ ] **Step 2: Helpers de integración** — crear `tests/data/_a3.ts`:

```ts
// Helpers de integración del Editor A3. No es *.test.ts: Vitest no lo corre solo.
import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'

// Mismo tipo que usan lib/data/*.ts (`SupabaseClient<Database>`) y mismo patrón de cliente que
// tests/data/rls-no-miembro.test.ts: así el cliente de prueba se puede pasar a lib/data/a3/*.
export type DB = SupabaseClient<Database>

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

export const admin: DB = createClient<Database>(URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  db: { schema: 'kaze' }, auth: { persistSession: false },
})

export function anonimo(): DB {
  return createClient<Database>(URL, ANON, { db: { schema: 'kaze' }, auth: { persistSession: false } })
}

// Credenciales de la demo LOCAL (AGENTS.md). Nunca contra producción.
export async function sesion(email: 'carmen@cota.test' | 'ajeno@cota.test'): Promise<DB> {
  const db: DB = createClient<Database>(URL, ANON, { db: { schema: 'kaze' }, auth: { persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email, password: 'cota-demo-2026' })
  if (error) throw error
  return db
}

let n = 0
/** Proyecto propio del test. Borrarlo en `finally`: la cascada se lleva pasos, acciones, KPIs, reuniones… */
export async function proyectoDePrueba(avance = 0) {
  const code = `T-A3-${Date.now()}-${++n}`
  const { data, error } = await admin.from('projects')
    .insert({ code, titulo: 'Proyecto de prueba del Editor A3', avance_pasos: avance })
    .select('id').single()
  if (error) throw error
  return {
    id: data.id,
    code,
    borrar: async () => {
      const { error: e } = await admin.from('projects').delete().eq('id', data.id)
      if (e) throw e
    },
  }
}

export async function filaPaso(projectId: string, paso: number) {
  const { data, error } = await admin.from('a3_pasos').select('estado, rev, ultimo_guardado')
    .eq('project_id', projectId).eq('paso', paso).maybeSingle()
  if (error) throw error
  return data
}

export async function contenidoA3(projectId: string) {
  const { data, error } = await admin.from('projects').select('a3_content').eq('id', projectId).single()
  if (error) throw error
  return data.a3_content
}

export async function accionesPlan(projectId: string) {
  const { data, error } = await admin.from('actions')
    .select('id, code, titulo, contramedida, estado')
    .eq('project_id', projectId).not('contramedida', 'is', null).order('contramedida')
  if (error) throw error
  return data
}

export function guardar(db: DB, projectId: string, paso: number, contenido: Json, rev: number,
  guardadoId: string = crypto.randomUUID(), tieneContenido = true,
  justificacion: { motivo?: string; autorizo?: string } = {}) {
  return db.rpc('a3_guardar_paso', {
    p_project_id: projectId, p_paso: paso, p_contenido: contenido,
    p_rev_esperado: rev, p_guardado_id: guardadoId, p_tiene_contenido: tieneContenido,
    p_motivo: justificacion.motivo, p_autorizo: justificacion.autorizo,
  })
}

export function marcar(db: DB, projectId: string, paso: number, completo: boolean) {
  return db.rpc('a3_marcar_paso', { p_project_id: projectId, p_paso: paso, p_completo: completo })
}
```

> Si la anotación `: DB` choca con el tipo que infiere `createClient<Database>(…, { db: { schema: 'kaze' } })`,
> quitar solo las anotaciones y usar `type DB = ReturnType<typeof anonimo>`; el objetivo es que el cliente
> se pueda pasar a funciones que reciben `SupabaseClient<Database>` (como ya hacen los tests existentes).

- [ ] **Step 3: Test que falla** — crear `tests/data/a3-esquema.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, anonimo, sesion, proyectoDePrueba, type DB } from './_a3'

const TABLAS = ['a3_pasos', 'actividades', 'cambios_plan', 'reuniones', 'compromisos'] as const

describe('relleno de a3_pasos desde avance_pasos (spec §3.5)', () => {
  it('en los proyectos del seed, avance_pasos = número de pasos en done', async () => {
    const { data: ps, error } = await admin.from('projects').select('id, code, avance_pasos').like('code', 'A3-%')
    if (error) throw error
    expect(ps.length).toBeGreaterThan(0)
    for (const p of ps) {
      const { count, error: e } = await admin.from('a3_pasos')
        .select('*', { count: 'exact', head: true }).eq('project_id', p.id).eq('estado', 'done')
      if (e) throw e
      expect(count, p.code).toBe(p.avance_pasos)
    }
  })

  it('rellena 1…N solo en proyectos sin filas, y no pisa los que ya tienen', async () => {
    const p = await proyectoDePrueba(3)
    try {
      const r1 = await admin.rpc('a3_rellenar_desde_avance')
      expect(r1.error).toBeNull()
      const { data } = await admin.from('a3_pasos').select('paso, estado').eq('project_id', p.id).order('paso')
      expect(data).toEqual([
        { paso: 1, estado: 'done' }, { paso: 2, estado: 'done' }, { paso: 3, estado: 'done' },
      ])
      await admin.from('a3_pasos').update({ estado: 'wip' }).eq('project_id', p.id).eq('paso', 3)
      const r2 = await admin.rpc('a3_rellenar_desde_avance')
      expect(r2.error).toBeNull()
      const { data: d3 } = await admin.from('a3_pasos').select('estado').eq('project_id', p.id).eq('paso', 3).single()
      expect(d3?.estado).toBe('wip')
    } finally {
      await p.borrar()
    }
  })

  it('un miembro no puede llamar al relleno (solo service_role)', async () => {
    const carmen = await sesion('carmen@cota.test')
    const { error } = await carmen.rpc('a3_rellenar_desde_avance')
    expect(error?.code).toBe('42501')
  })
})

describe('RLS de las tablas nuevas', () => {
  let ajeno: DB
  beforeAll(async () => { ajeno = await sesion('ajeno@cota.test') })

  it.each(TABLAS)('un no-miembro no lee %s', async t => {
    const { data, error } = await ajeno.from(t).select('*')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('un no-miembro no escribe', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await ajeno.from('a3_pasos').insert({ project_id: p.id, paso: 1 })
      expect(a.error?.code).toBe('42501')
      const r = await ajeno.from('reuniones').insert({ project_id: p.id, fecha: '2026-06-20', tema: 'Intrusa' })
      expect(r.error?.code).toBe('42501')
    } finally {
      await p.borrar()
    }
  })

  it('anon no llega al esquema', async () => {
    const { error } = await anonimo().from('a3_pasos').select('*')
    // Verificado en T9 de la migración: anon recibe «permission denied for schema kaze».
    expect(error?.code).toBe('42501')
  })
})

describe('cambios_plan es solo inserción', () => {
  it('un miembro no puede actualizar ni borrar', async () => {
    const carmen = await sesion('carmen@cota.test')
    const cero = '00000000-0000-0000-0000-000000000000'
    const u = await carmen.from('cambios_plan').update({ motivo: 'x' }).eq('id', cero)
    expect(u.error?.code).toBe('42501')
    const d = await carmen.from('cambios_plan').delete().eq('id', cero)
    expect(d.error?.code).toBe('42501')
  })
})
```

- [ ] **Step 4: Verificar que falla**

Run: `npx vitest run tests/data/a3-esquema.test.ts`
Expected: FAIL (`relation "kaze.a3_pasos" does not exist` / función no encontrada).

- [ ] **Step 5: Migración** — crear `supabase/migrations/20260926000001_kaze_editor_a3.sql`:

```sql
-- 20260926000001_kaze_editor_a3.sql — Editor A3: tablas, columnas, RLS, permisos y relleno.
-- Spec: docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md §3.

-- Paso 6: lo que pide el Gantt, y el vínculo con la contramedida del paso 5 que la creó (§3.3).
-- El unique admite varias nulas: las acciones existentes (sin contramedida) no chocan entre sí.
alter table kaze.actions
  add column inicio date,
  add column peso integer check (peso between 0 and 100),
  add column contramedida text check (contramedida in ('C1','C2','C3','C4','C5')),
  add constraint actions_contramedida_unica unique (project_id, contramedida);

-- a3_content siempre es un objeto: con otro tipo, jsonb_set fallaría en todos los guardados del proyecto.
alter table kaze.projects
  add constraint projects_a3_content_objeto check (jsonb_typeof(a3_content) = 'object');

-- Códigos AC-n de las acciones que crea la sincronización del paso 5. El seed local inserta códigos
-- fijos DESPUÉS de esta migración, así que quien la use salta los que ya existan (§3.3).
create sequence kaze.actions_code_seq;
-- Numeración monótona en producción: arranca tras el mayor AC-n existente (en local la tabla está vacía
-- al migrar y el seed inserta códigos fijos después; el bucle de a3_guardar_paso salta los ocupados).
select setval('kaze.actions_code_seq',
  coalesce((select max(substring(code from 4)::bigint) from kaze.actions where code ~ '^AC-[0-9]{1,18}$'), 0) + 1,
  false);

-- Estado y revisión de cada paso. Fila ausente = 'todo' con rev 0 (§3.3).
create table kaze.a3_pasos (
  project_id      uuid not null references kaze.projects(id) on delete cascade,
  paso            smallint not null check (paso between 1 and 7),
  estado          text not null default 'todo' check (estado in ('todo','wip','done')),
  rev             integer not null default 0 check (rev >= 0),
  ultimo_guardado uuid,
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

create table kaze.cambios_plan (                 -- solo inserción (§3.4)
  id            uuid primary key default gen_random_uuid(),
  action_id     uuid not null references kaze.actions(id) on delete cascade,
  actividad_id  uuid references kaze.actividades(id),   -- no action: no se borra una actividad con cambios (spec §3.3)
  tipo          text not null default 'fecha' check (tipo in ('fecha', 'alta')),
  fin_anterior  date,
  fin_nuevo     date,
  motivo        text not null check (length(trim(motivo)) > 0),
  autorizo      text not null check (length(trim(autorizo)) > 0),
  autor_id      uuid references kaze.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  -- 'fecha' lleva las dos fechas (§4.5); 'alta' es una contramedida que entra al plan con línea base
  -- (§4.3): no tiene fechas y siempre es de la acción, nunca de una actividad.
  constraint cambios_plan_forma check (
    case tipo
      when 'fecha' then fin_anterior is not null and fin_nuevo is not null
      when 'alta' then fin_anterior is null and fin_nuevo is null and actividad_id is null
    end)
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

create index on kaze.actividades (action_id);
create index on kaze.cambios_plan (action_id);
create index on kaze.cambios_plan (actividad_id);
create index on kaze.reuniones (project_id);
create index on kaze.compromisos (reunion_id);

-- RLS: las mismas policies de miembro que 20260920000002_kaze_rls.sql (su bucle solo cubrió las tablas
-- que existían entonces).
alter table kaze.a3_pasos     enable row level security;
alter table kaze.actividades  enable row level security;
alter table kaze.cambios_plan enable row level security;
alter table kaze.reuniones    enable row level security;
alter table kaze.compromisos  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['a3_pasos','actividades','reuniones','compromisos'] loop
    execute format($f$
      create policy "miembros_select" on kaze.%1$I for select to authenticated using (kaze.es_miembro());
      create policy "miembros_insert" on kaze.%1$I for insert to authenticated with check (kaze.es_miembro());
      create policy "miembros_update" on kaze.%1$I for update to authenticated using (kaze.es_miembro()) with check (kaze.es_miembro());
      create policy "miembros_delete" on kaze.%1$I for delete to authenticated using (kaze.es_miembro());
    $f$, t);
  end loop;
end $$;

create policy "miembros_select" on kaze.cambios_plan for select to authenticated using (kaze.es_miembro());
-- Nadie registra un cambio a nombre de otro: plan_cambiar_cierre ya pone autor_id = auth.uid().
create policy "miembros_insert" on kaze.cambios_plan for insert to authenticated
  with check (kaze.es_miembro() and autor_id = auth.uid());

-- GRANTs explícitos partiendo de cero, como la migración de Captura: los alter default privileges de
-- 20260920000002 dan permisos a authenticated en tablas nuevas y el proyecto compartido expone tablas
-- nuevas solo. cambios_plan queda en select/insert (solo inserción).
revoke all on kaze.a3_pasos, kaze.actividades, kaze.cambios_plan, kaze.reuniones, kaze.compromisos from anon, public, authenticated;
grant select, insert, update, delete on kaze.a3_pasos, kaze.actividades, kaze.reuniones, kaze.compromisos to authenticated;
grant select, insert on kaze.cambios_plan to authenticated;
grant all on kaze.a3_pasos, kaze.actividades, kaze.cambios_plan, kaze.reuniones, kaze.compromisos to service_role;
-- La sincronización del paso 5 corre como el usuario (security invoker) y toma nextval.
revoke all on sequence kaze.actions_code_seq from anon, public;
grant usage, select on sequence kaze.actions_code_seq to authenticated, service_role;

-- Relleno: marca done los pasos 1…avance_pasos de cada proyecto SIN filas en a3_pasos (§3.5).
-- Idempotente. La llama esta migración (producción) y scripts/seed.ts (local).
create function kaze.a3_rellenar_desde_avance() returns integer
  language sql security invoker set search_path = kaze, pg_temp
as $$
  with ins as (
    insert into kaze.a3_pasos (project_id, paso, estado)
    select p.id, g.n, 'done'
    from kaze.projects p cross join generate_series(1, 7) as g(n)
    where g.n <= p.avance_pasos
      and not exists (select 1 from kaze.a3_pasos x where x.project_id = p.id)
    on conflict do nothing
    returning 1
  )
  select count(*)::int from ins
$$;

-- Explícito: el alter default privileges por esquema NO quita el EXECUTE global de PUBLIC.
revoke execute on function kaze.a3_rellenar_desde_avance() from public, anon, authenticated;
grant execute on function kaze.a3_rellenar_desde_avance() to service_role;

select kaze.a3_rellenar_desde_avance();
```

- [ ] **Step 6: El seed rellena tras insertar proyectos** — en `scripts/seed.ts`, justo después de:

```ts
  const { data: projRows, error: pErr } = await db.from('projects').insert(projInput).select()
  if (pErr) throw pErr
```

añadir:

```ts
  // Editor A3: a3_pasos respalda avance_pasos (spec §3.5). En local la migración corre con la tabla de
  // proyectos vacía, así que el relleno se repite aquí.
  {
    const { error } = await db.rpc('a3_rellenar_desde_avance')
    if (error) throw error
  }
```

- [ ] **Step 7: Aplicar, repoblar y regenerar tipos**

Run: `npm run db:reset`
Expected: termina con `Finished supabase db reset` (el `WARN: no files matched pattern: supabase/seed.sql` es normal).

Run: `npm run seed`
Expected: termina sin error.

Run: `npm run db:types`
Expected: `lib/database.types.ts` ahora incluye `a3_pasos`, `actividades`, `cambios_plan`, `reuniones`,
`compromisos` y la función `a3_rellenar_desde_avance`.

- [ ] **Step 8: Verificar que pasa**

Run: `npx vitest run tests/data/a3-esquema.test.ts`
Expected: PASS (todos).

- [ ] **Step 9: Suite completa y tipos**

Run: `npm test`
Expected: todo en verde (la suite existente sigue pasando: `projects-list.test.ts` espera
`avancePasos: 4` en A3-014 y no cambia).

Run: `npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations/20260926000001_kaze_editor_a3.sql scripts/seed.ts lib/database.types.ts tests/data/_a3.ts tests/data/a3-esquema.test.ts
git commit -m "feat(editor-a3): tablas del editor, RLS y relleno de a3_pasos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 0.2: Funciones de guardado y estado (`a3_guardar_paso`, `a3_tocar_paso`, `a3_marcar_paso`)

**Files:**
- Create: `supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql`
- Create: `tests/data/a3-funciones.test.ts`
- Modify: `tests/data/_a3.ts` (vuelven `guardar()` y `marcar()`: la Tarea 0.1 los quitó porque sus
  funciones SQL aún no existían y `tsc` fallaba)
- Regenerate: `lib/database.types.ts`

- [ ] **Step 0: Helpers** — añadir a `tests/data/_a3.ts` (y el `import type { Database, Json }`),
sustituyendo el comentario que dejó la 0.1:

```ts
export function guardar(db: DB, projectId: string, paso: number, contenido: Json, rev: number,
  guardadoId: string = crypto.randomUUID(), tieneContenido = true,
  justificacion: { motivo?: string; autorizo?: string } = {}) {
  return db.rpc('a3_guardar_paso', {
    p_project_id: projectId, p_paso: paso, p_contenido: contenido,
    p_rev_esperado: rev, p_guardado_id: guardadoId, p_tiene_contenido: tieneContenido,
    p_motivo: justificacion.motivo, p_autorizo: justificacion.autorizo,
  })
}

export function marcar(db: DB, projectId: string, paso: number, completo: boolean) {
  return db.rpc('a3_marcar_paso', { p_project_id: projectId, p_paso: paso, p_completo: completo })
}
```

(Vitest no comprueba tipos: con los helpers ya puestos, el Step 2 falla por «función no encontrada»,
que es lo que se busca; `tsc` queda en verde tras el `db:types` del Step 4.)

- [ ] **Step 1: Test que falla** — crear `tests/data/a3-funciones.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, anonimo, sesion, proyectoDePrueba, filaPaso, contenidoA3, guardar, marcar, type DB } from './_a3'

let carmen: DB
let ajeno: DB
beforeAll(async () => {
  carmen = await sesion('carmen@cota.test')
  ajeno = await sesion('ajeno@cota.test')
})

describe('a3_guardar_paso (spec §4.2)', () => {
  it('primer guardado: rev 1, todo → wip, y escribe solo su clave', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data, error } = await guardar(carmen, p.id, 1, { descripcion: 'hola' }, 0)
      expect(error).toBeNull()
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'wip' })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'hola' } })
      expect(await filaPaso(p.id, 1)).toMatchObject({ estado: 'wip', rev: 1 })
    } finally { await p.borrar() }
  })

  it('guardar el paso 3 no toca el 1', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 1, { descripcion: 'uno' }, 0)
      const { data } = await guardar(carmen, p.id, 3, { objetivo: 'meta' }, 0)
      expect(data).toMatchObject({ resultado: 'ok', rev: 1 })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'uno' }, meta: { objetivo: 'meta' } })
    } finally { await p.borrar() }
  })

  it('sin contenido guarda pero no pasa a wip', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 2, { metricas: [], flujo: [] }, 0, crypto.randomUUID(), false)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'todo' })
    } finally { await p.borrar() }
  })

  it('rev atrasado: conflicto con el contenido actual, sin escribir', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 1, { descripcion: 'primero' }, 0)
      const { data } = await guardar(carmen, p.id, 1, { descripcion: 'atrasado' }, 0)
      expect(data).toEqual({ resultado: 'conflicto', rev: 1, contenido: { descripcion: 'primero' } })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'primero' } })
    } finally { await p.borrar() }
  })

  it('reintento del mismo guardado: ok con el rev actual y sin volver a escribir', async () => {
    const p = await proyectoDePrueba()
    try {
      const id = crypto.randomUUID()
      await guardar(carmen, p.id, 2, { metricas: [] }, 0, id)
      const { data } = await guardar(carmen, p.id, 2, { metricas: [] }, 0, id)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'wip' })
      expect((await filaPaso(p.id, 2))?.rev).toBe(1)
    } finally { await p.borrar() }
  })

  it('un paso completo sigue completo al editarlo (decisión 6)', async () => {
    const p = await proyectoDePrueba()
    try {
      await marcar(carmen, p.id, 1, true)
      const { data } = await guardar(carmen, p.id, 1, { descripcion: 'retoque' }, 0)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'done' })
    } finally { await p.borrar() }
  })

  it('un paso sin jsonb (6) es un error 22023', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await guardar(carmen, p.id, 6, {}, 0)
      expect(error?.code).toBe('22023')
    } finally { await p.borrar() }
  })

  it('un no-miembro no encuentra el proyecto (P0002) y no escribe', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await guardar(ajeno, p.id, 1, { descripcion: 'intruso' }, 0)
      expect(error?.code).toBe('P0002')
      expect(await contenidoA3(p.id)).toEqual({})
    } finally { await p.borrar() }
  })
})

describe('a3_tocar_paso', () => {
  it('todo → wip, idempotente, y no degrada un done', async () => {
    const p = await proyectoDePrueba()
    try {
      const r1 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(r1.data).toBe('wip')
      const r2 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(r2.data).toBe('wip')
      await marcar(carmen, p.id, 7, true)
      const r3 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 7 })
      expect(r3.data).toBe('done')
    } finally { await p.borrar() }
  })

  it('un no-miembro recibe P0002', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await ajeno.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(error?.code).toBe('P0002')
    } finally { await p.borrar() }
  })
})

describe('a3_marcar_paso (spec §4.6)', () => {
  it('marca, recalcula avance_pasos y reabre', async () => {
    const p = await proyectoDePrueba()
    try {
      expect((await marcar(carmen, p.id, 2, true)).data).toEqual({ estado: 'done', avance_pasos: 1 })
      expect((await marcar(carmen, p.id, 5, true)).data).toEqual({ estado: 'done', avance_pasos: 2 })
      expect((await marcar(carmen, p.id, 2, false)).data).toEqual({ estado: 'wip', avance_pasos: 1 })
      const { data } = await admin.from('projects').select('avance_pasos').eq('id', p.id).single()
      expect(data?.avance_pasos).toBe(1)
    } finally { await p.borrar() }
  })

  it('un no-miembro recibe P0002 y anon no tiene EXECUTE', async () => {
    const p = await proyectoDePrueba()
    try {
      expect((await marcar(ajeno, p.id, 1, true)).error?.code).toBe('P0002')
      expect((await marcar(anonimo(), p.id, 1, true)).error?.code).toBe('42501')
      const { data } = await admin.from('projects').select('avance_pasos').eq('id', p.id).single()
      expect(data?.avance_pasos).toBe(0)
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2: Verificar que falla**

Run: `npx vitest run tests/data/a3-funciones.test.ts`
Expected: FAIL (función `kaze.a3_guardar_paso` no encontrada).

- [ ] **Step 3: Migración de funciones** — crear `supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql`:

```sql
-- 20260926000002_kaze_editor_a3_funciones.sql — Escrituras del Editor A3 (spec §4).
-- Todas: plpgsql, security invoker (el RLS de es_miembro() decide, como en todo lo demás) y search_path
-- fijo. Se llaman con .rpc() desde el cliente de SESIÓN: a propósito distinto de las funciones de
-- aprobación de Captura, que solo ejecuta service_role. Un autenticado sin fila en kaze.profiles (CMS,
-- HUB) no ve el proyecto: recibe P0002 (KZ001 en plan_cambiar_cierre, que no ve la acción).

-- Pasos 1–5: escribe SOLO la clave de su paso en projects.a3_content, con control optimista por rev.
-- p_motivo y p_autorizo solo los usa la sincronización del paso 5 (§4.3, Task 0.3): con línea base, una
-- contramedida que entra al plan se registra en cambios_plan.
create or replace function kaze.a3_guardar_paso(
  p_project_id uuid, p_paso smallint, p_contenido jsonb,
  p_rev_esperado integer, p_guardado_id uuid, p_tiene_contenido boolean,
  p_motivo text default null, p_autorizo text default null
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_clave text := case p_paso when 1 then 'contexto' when 2 then 'actual' when 3 then 'meta'
                              when 4 then 'analisis' when 5 then 'contramedidas' end;
  v_rev integer;
  v_ultimo uuid;
  v_estado text;
begin
  if v_clave is null then
    raise exception 'el paso % no guarda en a3_content', p_paso using errcode = '22023';
  end if;
  if p_contenido is null then
    raise exception 'contenido nulo' using errcode = '22004';
  end if;

  -- for no key update (no for update): serializa los guardados del proyecto sin bloquear los insert de
  -- tablas hijas (su FK toma key share). Con for update, un a3_tocar_paso simultáneo se interbloqueaba.
  perform 1 from kaze.projects where id = p_project_id for no key update;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  select rev, ultimo_guardado, estado into v_rev, v_ultimo, v_estado
    from kaze.a3_pasos where project_id = p_project_id and paso = p_paso;
  v_rev := coalesce(v_rev, 0);
  v_estado := coalesce(v_estado, 'todo');

  if v_rev is distinct from p_rev_esperado then
    -- Reintento de un guardado que ya había entrado (se perdió la respuesta): éxito sin reescribir.
    -- Contrato: un mismo guardado_id lleva siempre el mismo contenido (lo garantiza la cola del editor,
    -- que reintenta el MISMO documento con el MISMO id); aquí no se puede comprobar.
    if v_ultimo = p_guardado_id then
      return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
    end if;
    return jsonb_build_object('resultado', 'conflicto', 'rev', v_rev,
      'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
  end if;

  update kaze.projects set a3_content = jsonb_set(a3_content, array[v_clave], p_contenido, true)
    where id = p_project_id;

  insert into kaze.a3_pasos as a (project_id, paso, estado, rev, ultimo_guardado, updated_at, updated_by)
    values (p_project_id, p_paso, case when p_tiene_contenido then 'wip' else 'todo' end,
            1, p_guardado_id, now(), auth.uid())
  on conflict (project_id, paso) do update set
    rev = a.rev + 1,
    ultimo_guardado = excluded.ultimo_guardado,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by,
    estado = case when a.estado = 'todo' and p_tiene_contenido then 'wip' else a.estado end
  returning a.rev, a.estado into v_rev, v_estado;

  return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
end $$;

-- Toda escritura de fila desde un paso lo pasa a wip si estaba en todo. Nunca degrada un done (§4.4).
create or replace function kaze.a3_tocar_paso(p_project_id uuid, p_paso smallint) returns text
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text;
begin
  if p_paso is null or p_paso not between 1 and 7 then
    raise exception 'paso inválido: %', p_paso using errcode = '22023';
  end if;
  perform 1 from kaze.projects where id = p_project_id;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  insert into kaze.a3_pasos as a (project_id, paso, estado, updated_at, updated_by)
    values (p_project_id, p_paso, 'wip', now(), auth.uid())
  on conflict (project_id, paso) do update set estado = 'wip', updated_at = now(), updated_by = auth.uid()
    where a.estado = 'todo';

  select estado into v_estado from kaze.a3_pasos where project_id = p_project_id and paso = p_paso;
  return v_estado;
end $$;

-- Marcar/reabrir un paso y recalcular avance_pasos en la misma transacción (§4.6).
create or replace function kaze.a3_marcar_paso(p_project_id uuid, p_paso smallint, p_completo boolean)
returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_estado text := case when p_completo then 'done' else 'wip' end;
  v_avance integer;
begin
  if p_paso is null or p_paso not between 1 and 7 then
    raise exception 'paso inválido: %', p_paso using errcode = '22023';
  end if;
  if p_completo is null then
    raise exception 'completo nulo' using errcode = '22004';
  end if;
  perform 1 from kaze.projects where id = p_project_id for no key update;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  insert into kaze.a3_pasos as a (project_id, paso, estado, updated_at, updated_by)
    values (p_project_id, p_paso, v_estado, now(), auth.uid())
  on conflict (project_id, paso) do update set
    estado = excluded.estado, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  select count(*) into v_avance from kaze.a3_pasos where project_id = p_project_id and estado = 'done';
  update kaze.projects set avance_pasos = v_avance where id = p_project_id;

  return jsonb_build_object('estado', v_estado, 'avance_pasos', v_avance);
end $$;

revoke execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean, text, text) from public, anon;
revoke execute on function kaze.a3_tocar_paso(uuid, smallint) from public, anon;
revoke execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) from public, anon;
grant execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean, text, text) to authenticated, service_role;
grant execute on function kaze.a3_tocar_paso(uuid, smallint) to authenticated, service_role;
grant execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) to authenticated, service_role;
```

- [ ] **Step 4: Aplicar y regenerar**

Run: `npm run db:reset && npm run seed && npm run db:types`
Expected: sin errores; `lib/database.types.ts` incluye las tres funciones en `Functions`.

- [ ] **Step 5: Verificar que pasa**

Run: `npx vitest run tests/data/a3-funciones.test.ts tests/data/a3-esquema.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql lib/database.types.ts tests/data/a3-funciones.test.ts
git commit -m "feat(editor-a3): guardado por paso con rev, tocar y marcar pasos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 0.3: Sincronización del paso 5 con `actions`

**Files:**
- Modify: `supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql` (se reemplaza la definición de `kaze.a3_guardar_paso`)
- Create: `tests/data/a3-sincronizar.test.ts`
- Regenerate: `lib/database.types.ts` (sin cambios de firma; se regenera por disciplina)

- [ ] **Step 1: Test que falla** — crear `tests/data/a3-sincronizar.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, filaPaso, contenidoA3, accionesPlan, guardar, type DB } from './_a3'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })

const prop = (id: string, cm: string, alPlan: boolean) =>
  ({ id, nombre: `Propuesta ${id}`, resultado: '', dificultad: 'Baja', impacto: 'Alto', cm, alPlan })
const paso5 = (propuestas: ReturnType<typeof prop>[], titulos: Record<string, string> = {}) =>
  ({ titulos, propuestas, flujoFuturo: [] })

describe('a3_guardar_paso(5) sincroniza actions (spec §4.3)', () => {
  it('crea una acción por contramedida con alguna propuesta al plan', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 5,
        paso5([prop('P1', 'C1', true), prop('M1', 'C1', true), prop('T1', 'C2', false)], { C1: 'Trabajo estandarizado' }), 0)
      expect(data).toMatchObject({ resultado: 'ok', rev: 1 })
      const acc = await accionesPlan(p.id)
      expect(acc).toHaveLength(1)
      expect(acc[0]).toMatchObject({ contramedida: 'C1', titulo: 'Trabajo estandarizado', estado: 'todo' })
      expect(acc[0].code).toMatch(/^AC-\d+$/)
    } finally { await p.borrar() }
  })

  it('título por defecto, y renombrar desde el paso 5 renombra la acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', true)]), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Contramedida C2')
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', true)], { C2: '  Poka-yoke  ' }), 1)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Poka-yoke')
    } finally { await p.borrar() }
  })

  it('retira la acción intacta cuando su contramedida se queda sin propuestas al plan', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('cambiar la contramedida de una propuesta mueve la acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C3', true)]), 1)
      expect((await accionesPlan(p.id)).map(a => a.contramedida)).toEqual(['C3'])
    } finally { await p.borrar() }
  })

  const TRABAJO: Record<string, (actionId: string) => Promise<void>> = {
    actividades: async id => {
      const { error } = await admin.from('actividades').insert({ action_id: id, orden: 1, nombre: 'Levantar criterios' })
      if (error) throw error
    },
    notas: async id => {
      const { error } = await admin.from('action_notes').insert({ action_id: id, texto: 'Avance' })
      if (error) throw error
    },
    cambios: async id => {
      const { error } = await admin.from('cambios_plan').insert({
        action_id: id, fin_anterior: '2026-06-20', fin_nuevo: '2026-06-27', motivo: 'Proveedor', autorizo: 'R. Andrade',
      })
      if (error) throw error
    },
    estado: async id => {
      const { error } = await admin.from('actions').update({ estado: 'doing' }).eq('id', id)
      if (error) throw error
    },
  }

  it.each(Object.keys(TRABAJO))('bloquea el retiro si la acción tiene %s, y no guarda nada', async clave => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const [accion] = await accionesPlan(p.id)
      await TRABAJO[clave](accion.id)

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1', motivo: 'C1 ya tiene trabajo; no se puede retirar del plan', rev: 1,
      })
      // El contenido que devuelve es el guardado (leído bajo el bloqueo), no el rechazado.
      const devuelto = (data as { contenido: { propuestas: { alPlan: boolean }[] } }).contenido
      expect(devuelto.propuestas[0].alPlan).toBe(true)
      expect(await accionesPlan(p.id)).toHaveLength(1)
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)
      const c = await contenidoA3(p.id) as { contramedidas: { propuestas: { alPlan: boolean }[] } }
      expect(c.contramedidas.propuestas[0].alPlan).toBe(true)
    } finally { await p.borrar() }
  })

  it('nunca toca acciones sin contramedida', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await admin.from('actions')
        .insert({ code: `T-AC-${Date.now()}`, project_id: p.id, titulo: 'Acción del Kanban', estado: 'todo' })
      if (error) throw error
      await guardar(carmen, p.id, 5, paso5([]), 0)
      const { count } = await admin.from('actions').select('*', { count: 'exact', head: true }).eq('project_id', p.id)
      expect(count).toBe(1)
    } finally { await p.borrar() }
  })

  it('el código nuevo salta los AC-n que ya existen', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const k = Number((await accionesPlan(p.id))[0].code.slice(3))
      // upsert que ignora duplicados: la secuencia es global, así que k+1 o k+2 pueden ser AC-n fijos del
      // seed (AC-39, AC-41…). Ocupados igual cumplen la precondición; los propios caen con la cascada.
      const { error } = await admin.from('actions').upsert([
        { code: `AC-${k + 1}`, project_id: p.id, titulo: 'Ocupa k+1', estado: 'todo' },
        { code: `AC-${k + 2}`, project_id: p.id, titulo: 'Ocupa k+2', estado: 'todo' },
      ], { onConflict: 'code', ignoreDuplicates: true })
      if (error) throw error
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P2', 'C2', true)]), 1)
      expect(data).toMatchObject({ resultado: 'ok' })
      const c2 = (await accionesPlan(p.id)).find(a => a.contramedida === 'C2')!
      expect(Number(c2.code.slice(3))).toBeGreaterThanOrEqual(k + 3)
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2: Verificar que falla**

Run: `npx vitest run tests/data/a3-sincronizar.test.ts`
Expected: FAIL (no se crea ninguna acción).

- [ ] **Step 3: Reemplazar `kaze.a3_guardar_paso`** en `20260926000002_kaze_editor_a3_funciones.sql` por
esta definición completa (el resto del archivo no cambia):

```sql
-- Pasos 1–5: escribe SOLO la clave de su paso en projects.a3_content, con control optimista por rev.
-- En el paso 5, además, sincroniza actions (§4.3). La guardia de retiro se evalúa ANTES de escribir:
-- en plpgsql devolver un valor no deshace lo ya escrito.
create or replace function kaze.a3_guardar_paso(
  p_project_id uuid, p_paso smallint, p_contenido jsonb,
  p_rev_esperado integer, p_guardado_id uuid, p_tiene_contenido boolean,
  p_motivo text default null, p_autorizo text default null
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_clave text := case p_paso when 1 then 'contexto' when 2 then 'actual' when 3 then 'meta'
                              when 4 then 'analisis' when 5 then 'contramedidas' end;
  v_rev integer;
  v_ultimo uuid;
  v_estado text;
  v_deseadas text[];
  v_altas text[];
  v_base boolean := false;
  v_bloqueo text;
  v_cm text;
  v_titulo text;
  v_code text;
  v_action_id uuid;
  -- Mismo recorte que plan_cambiar_cierre (§4.5).
  v_motivo text := btrim(p_motivo, E' \t\n\r\u00A0');
  v_autorizo text := btrim(p_autorizo, E' \t\n\r\u00A0');
begin
  if v_clave is null then
    raise exception 'el paso % no guarda en a3_content', p_paso using errcode = '22023';
  end if;
  if p_contenido is null then
    raise exception 'contenido nulo' using errcode = '22004';
  end if;

  -- for no key update (no for update): serializa los guardados del proyecto sin bloquear los insert de
  -- tablas hijas (su FK toma key share). Con for update, un a3_tocar_paso simultáneo se interbloqueaba.
  perform 1 from kaze.projects where id = p_project_id for no key update;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  select rev, ultimo_guardado, estado into v_rev, v_ultimo, v_estado
    from kaze.a3_pasos where project_id = p_project_id and paso = p_paso;
  v_rev := coalesce(v_rev, 0);
  v_estado := coalesce(v_estado, 'todo');

  if v_rev is distinct from p_rev_esperado then
    if v_ultimo = p_guardado_id then
      return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
    end if;
    return jsonb_build_object('resultado', 'conflicto', 'rev', v_rev,
      'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
  end if;

  if p_paso = 5 then
    -- Contramedidas con al menos una propuesta al plan. MISMA regla que contramedidasAlPlan en
    -- lib/a3/pick.ts: alPlan solo si es exactamente true, cm solo C1–C5, propuestas no-arreglo = vacío.
    -- Nota para cuando el RLS sea por cliente: estos exists corren con el RLS del invocador, mientras que
    -- la cascada y el unique(code) corren como dueño de la tabla.
    select coalesce(array_agg(distinct x ->> 'cm'), '{}') into v_deseadas
      from jsonb_array_elements(case when jsonb_typeof(p_contenido -> 'propuestas') = 'array'
                                     then p_contenido -> 'propuestas' else '[]'::jsonb end) as x
      where (x -> 'alPlan') = 'true'::jsonb
        and x ->> 'cm' in ('C1', 'C2', 'C3', 'C4', 'C5');

    -- Bloquea SOLO las acciones que se van a retirar (una actividad o nota que llegue a la vez espera a
    -- este commit y luego falla limpia); las que se quedan no frenan a nadie en cada autoguardado.
    perform 1 from kaze.actions
      where project_id = p_project_id and contramedida is not null
        and not (contramedida = any (v_deseadas))
      order by id
      for update;

    -- Con el plan completo (línea base, paso 6 done) no se retira ninguna acción (decisión del usuario,
    -- 2026-09-26): hay que reabrir el paso 6. Agregar sí se puede, pero queda registrado (ver abajo).
    v_base := exists (select 1 from kaze.a3_pasos where project_id = p_project_id and paso = 6 and estado = 'done');
    if v_base then
      select a.contramedida into v_bloqueo
        from kaze.actions a
        where a.project_id = p_project_id and a.contramedida is not null
          and not (a.contramedida = any (v_deseadas))
        order by a.contramedida
        limit 1;
      if v_bloqueo is not null then
        return jsonb_build_object('resultado', 'bloqueado', 'contramedida', v_bloqueo,
          'motivo', 'El plan está completo (línea base): reabre el Paso 6 para retirar ' || v_bloqueo || '.',
          'rev', v_rev,
          'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
      end if;
    end if;

    -- Guardia: solo se retira una acción intacta (estado todo, sin notas, actividades ni cambios).
    -- Responsable, fechas y peso NO cuentan: antes de la línea base esa planificación se puede
    -- descartar (la UI del paso 5 pide confirmación).
    select a.contramedida into v_bloqueo
      from kaze.actions a
      where a.project_id = p_project_id and a.contramedida is not null
        and not (a.contramedida = any (v_deseadas))
        and (coalesce(a.estado, 'todo') <> 'todo'
             or exists (select 1 from kaze.action_notes n where n.action_id = a.id)
             or exists (select 1 from kaze.actividades t where t.action_id = a.id)
             -- Solo los cambios de FECHA son trabajo: la fila 'alta' es el acta de su propia entrada
             -- al plan (§4.3), y si la acción se retira se va con ella en cascada.
             or exists (select 1 from kaze.cambios_plan c where c.action_id = a.id and c.tipo = 'fecha'))
      order by a.contramedida
      limit 1;
    if v_bloqueo is not null then
      -- rev y contenido leídos bajo el mismo bloqueo, como en conflicto: el editor vuelve a esta versión
      -- sin una segunda lectura que pudiera mezclar contenido y rev de momentos distintos.
      return jsonb_build_object('resultado', 'bloqueado', 'contramedida', v_bloqueo,
        'motivo', v_bloqueo || ' ya tiene trabajo; no se puede retirar del plan',
        'rev', v_rev,
        'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
    end if;

    -- Con línea base, una contramedida que ENTRA al plan se permite pero se registra (decisión del
    -- usuario, 2026-09-28): sin motivo ni quién autorizó no se escribe nada y el editor los pide.
    if v_base then
      select coalesce(array_agg(cm order by cm), '{}') into v_altas
        from unnest(v_deseadas) as cm
        where not exists (select 1 from kaze.actions a
                          where a.project_id = p_project_id and a.contramedida = cm);
      if array_length(v_altas, 1) is not null
         and (coalesce(v_motivo, '') = '' or coalesce(v_autorizo, '') = '') then
        return jsonb_build_object('resultado', 'falta_motivo', 'contramedidas', to_jsonb(v_altas),
          'rev', v_rev,
          'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
      end if;
    end if;
  end if;

  update kaze.projects set a3_content = jsonb_set(a3_content, array[v_clave], p_contenido, true)
    where id = p_project_id;

  insert into kaze.a3_pasos as a (project_id, paso, estado, rev, ultimo_guardado, updated_at, updated_by)
    values (p_project_id, p_paso, case when p_tiene_contenido then 'wip' else 'todo' end,
            1, p_guardado_id, now(), auth.uid())
  on conflict (project_id, paso) do update set
    rev = a.rev + 1,
    ultimo_guardado = excluded.ultimo_guardado,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by,
    estado = case when a.estado = 'todo' and p_tiene_contenido then 'wip' else a.estado end
  returning a.rev, a.estado into v_rev, v_estado;

  if p_paso = 5 then
    foreach v_cm in array v_deseadas loop
      -- El título manda desde el paso 5 (§4.3). Solo cuenta si es texto (como normalizarContramedidas), con
      -- el mismo recorte que tituloContramedida en lib/a3/pick.ts: espacios, tabuladores, saltos y NBSP
      -- (escrito \u00A0 para que se vea: la base es UTF8, en local y en la alojada).
      v_titulo := coalesce(
        nullif(btrim(case when jsonb_typeof(p_contenido -> 'titulos' -> v_cm) = 'string'
                          then p_contenido -> 'titulos' ->> v_cm end, E' \t\n\r\u00A0'), ''),
        'Contramedida ' || v_cm);
      if exists (select 1 from kaze.actions where project_id = p_project_id and contramedida = v_cm) then
        update kaze.actions set titulo = v_titulo
          where project_id = p_project_id and contramedida = v_cm and titulo is distinct from v_titulo;
      else
        loop
          v_code := 'AC-' || nextval('kaze.actions_code_seq');
          exit when not exists (select 1 from kaze.actions where code = v_code);
        end loop;
        insert into kaze.actions (code, project_id, titulo, estado, contramedida)
          values (v_code, p_project_id, v_titulo, 'todo', v_cm)
          returning id into v_action_id;
        -- Con línea base, el alta va al control de cambios en la misma transacción (§4.3).
        if v_base then
          insert into kaze.cambios_plan (action_id, tipo, motivo, autorizo, autor_id)
            values (v_action_id, 'alta', v_motivo, v_autorizo, auth.uid());
        end if;
      end if;
    end loop;

    -- La guardia de arriba ya garantizó que todas las que se borran están intactas.
    delete from kaze.actions
      where project_id = p_project_id and contramedida is not null
        and not (contramedida = any (v_deseadas));
  end if;

  return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
end $$;
```

- [ ] **Step 4: Aplicar**

Run: `npm run db:reset && npm run seed && npm run db:types`
Expected: sin errores.

- [ ] **Step 5: Verificar que pasa**

Run: `npx vitest run tests/data/a3-sincronizar.test.ts tests/data/a3-funciones.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql lib/database.types.ts tests/data/a3-sincronizar.test.ts
git commit -m "feat(editor-a3): el paso 5 crea, renombra y retira acciones con guardia

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 0.4: `plan_cambiar_cierre` (control de cambios)

**Files:**
- Modify: `supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql` (añadir al final)
- Create: `tests/data/a3-cierre.test.ts`
- Regenerate: `lib/database.types.ts`

- [ ] **Step 1: Test que falla** — crear `tests/data/a3-cierre.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, type DB } from './_a3'

let carmen: DB
let ajeno: DB
beforeAll(async () => {
  carmen = await sesion('carmen@cota.test')
  ajeno = await sesion('ajeno@cota.test')
})

let k = 0
// Una acción por contramedida y proyecto (unique): para una segunda acción, otra cm o null.
async function accion(projectId: string, vence: string | null, contramedida: string | null = 'C1') {
  const { data, error } = await admin.from('actions').insert({
    code: `T-AC-${Date.now()}-${++k}`, project_id: projectId, titulo: 'Acción', estado: 'todo',
    contramedida, vence,
  }).select('id').single()
  if (error) throw error
  return data.id
}
async function lineaBase(projectId: string) {
  const { error } = await admin.from('a3_pasos').upsert({ project_id: projectId, paso: 6, estado: 'done' })
  if (error) throw error
}
async function venceDe(actionId: string) {
  const { data, error } = await admin.from('actions').select('vence').eq('id', actionId).single()
  if (error) throw error
  return data.vence
}
async function finDe(actividadId: string) {
  const { data, error } = await admin.from('actividades').select('fin').eq('id', actividadId).single()
  if (error) throw error
  return data.fin
}
// Los helpers lanzan si la lectura falla: un error no puede pasar por «no hay cambios».
async function cambios(actionId: string) {
  const { data, error } = await admin.from('cambios_plan').select('*').eq('action_id', actionId)
    .order('created_at').order('id')
  if (error) throw error
  return data
}
const cerrar = (db: DB, args: { p_action_id: string; p_fin?: string; p_actividad_id?: string; p_motivo?: string; p_autorizo?: string }) =>
  db.rpc('plan_cambiar_cierre', args)

describe('plan_cambiar_cierre (spec §4.5)', () => {
  it('sin línea base: cambia la fecha sin registro', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: false, anterior: '2026-06-20' })
      expect(await venceDe(a)).toBe('2026-06-30')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la primera fecha nunca cuenta como cambio, aun con línea base', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, null)
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: false, anterior: null })
      expect(await venceDe(a)).toBe('2026-06-30')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la primera fecha de una actividad tampoco, aunque su acción ya tenga cierre', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-07-01')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: a, orden: 1, nombre: 'Sin fecha aún' }).select('id').single()
      if (error) throw error
      const { data } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-18', registrado: false, anterior: null })
      expect(await finDe(act.id)).toBe('2026-06-18')
      expect(await venceDe(a)).toBe('2026-07-01')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, sin motivo o sin quién autorizó (tras el recorte): falta_motivo y no cambia nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const faltan: { p_motivo?: string; p_autorizo?: string }[] = [
        { p_motivo: 'Proveedor', p_autorizo: '  ' },
        { p_motivo: '\t \n', p_autorizo: 'R. Andrade' },
        { p_motivo: 'Proveedor', p_autorizo: '\u00a0' },
        {},
      ]
      for (const f of faltan) {
        const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30', ...f })
        expect(data).toEqual({ resultado: 'falta_motivo', fin: '2026-06-20' })
      }
      expect(await venceDe(a)).toBe('2026-06-20')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base y motivo: cambia y registra recortado, con el autor', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30', p_motivo: ' Proveedor tarde \n', p_autorizo: '\tR. Andrade\u00a0' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: true, anterior: '2026-06-20' })
      const [c] = await cambios(a)
      const { data: yo } = await carmen.auth.getUser()
      expect(c).toMatchObject({
        fin_anterior: '2026-06-20', fin_nuevo: '2026-06-30', motivo: 'Proveedor tarde', autorizo: 'R. Andrade',
        actividad_id: null, autor_id: yo.user?.id,
      })
    } finally { await p.borrar() }
  })

  it('con línea base, vaciar una fecha existente: fecha_requerida', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a })
      expect(data).toEqual({ resultado: 'fecha_requerida', fin: '2026-06-20' })
      expect(await venceDe(a)).toBe('2026-06-20')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('funciona igual para actividades', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-07-01')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: a, orden: 1, nombre: 'Redactar checklist', fin: '2026-06-16' }).select('id').single()
      if (error) throw error
      const { data } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18', p_motivo: 'Vacaciones', p_autorizo: 'C. Vidal' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-18', registrado: true, anterior: '2026-06-16' })
      expect(await finDe(act.id)).toBe('2026-06-18')
      expect(await venceDe(a)).toBe('2026-07-01')
      expect((await cambios(a))[0]).toMatchObject({ actividad_id: act.id, fin_anterior: '2026-06-16' })
    } finally { await p.borrar() }
  })

  it('con línea base, la misma fecha no es un cambio: ok sin registro', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-20' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-20', registrado: false, anterior: '2026-06-20' })
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('sin línea base, vaciar la fecha la deja en null', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a })
      expect(data).toEqual({ resultado: 'ok', fin: null, registrado: false, anterior: '2026-06-20' })
      expect(await venceDe(a)).toBeNull()
    } finally { await p.borrar() }
  })

  it('acción inexistente, o actividad de otra acción: KZ001 y nada cambia', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error: e1 } = await cerrar(carmen, { p_action_id: crypto.randomUUID(), p_fin: '2026-06-30' })
      expect(e1?.code).toBe('KZ001')
      const a = await accion(p.id, '2026-06-20')
      const b = await accion(p.id, '2026-06-25', 'C2')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: b, orden: 1, nombre: 'De otra acción', fin: '2026-06-16' }).select('id').single()
      if (error) throw error
      const { error: e2 } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18' })
      expect(e2?.code).toBe('KZ001')
      expect(await finDe(act.id)).toBe('2026-06-16')
      expect(await venceDe(a)).toBe('2026-06-20')
    } finally { await p.borrar() }
  })

  it('un no-miembro no ve la acción: KZ001, y no cambia nada', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { error } = await cerrar(ajeno, { p_action_id: a, p_fin: '2026-06-30' })
      expect(error?.code).toBe('KZ001')
      expect(await venceDe(a)).toBe('2026-06-20')
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2: Verificar que falla**

Run: `npx vitest run tests/data/a3-cierre.test.ts`
Expected: FAIL (función no encontrada).

- [ ] **Step 3: Añadir al final de `20260926000002_kaze_editor_a3_funciones.sql`** (y en su cabecera,
la última frase pasa a «Un autenticado sin fila en kaze.profiles (CMS, HUB) no ve el proyecto: recibe
P0002 (KZ001 en plan_cambiar_cierre, que no ve la acción).»):

```sql
-- Paso 6: cambia la fecha de cierre de una acción (vence) o de una actividad (fin). Con el paso 6 done
-- (plan = línea base), cambiar una fecha existente exige motivo y quién autorizó, y queda en
-- cambios_plan en la misma transacción (§4.5). Poner la primera fecha nunca cuenta como cambio.
-- Motivo y autorizo, con el mismo recorte que los títulos del paso 5 (§4.3): espacios, tabuladores,
-- saltos y NBSP. El ok devuelve 'anterior', la fecha leída bajo el bloqueo: con él arma la UI la fila
-- del Control de cambios, aunque otra persona haya movido la fecha mientras tanto.
create or replace function kaze.plan_cambiar_cierre(
  p_action_id uuid, p_fin date default null, p_actividad_id uuid default null,
  p_motivo text default null, p_autorizo text default null
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_project uuid;
  v_anterior date;
  v_base boolean;
  v_registrado boolean := false;
  v_motivo text := btrim(p_motivo, E' \t\n\r\u00A0');
  v_autorizo text := btrim(p_autorizo, E' \t\n\r\u00A0');
begin
  -- for no key update (como el proyecto en a3_guardar_paso): aquí no cambia ninguna clave, y así no se
  -- frenan los insert de actividades, notas o cambios de la acción (su FK toma key share). El retiro
  -- desde el paso 5 (for update) y el borrado de una actividad sí esperan a este commit, y viceversa.
  -- Orden fijo acción → actividad, el mismo del borrado en cascada: sin interbloqueos.
  select project_id, vence into v_project, v_anterior from kaze.actions where id = p_action_id for no key update;
  if not found then raise exception 'acción no encontrada' using errcode = 'KZ001'; end if;

  if p_actividad_id is not null then
    select fin into v_anterior from kaze.actividades
      where id = p_actividad_id and action_id = p_action_id for no key update;
    if not found then raise exception 'actividad no encontrada' using errcode = 'KZ001'; end if;
  end if;

  v_base := exists (select 1 from kaze.a3_pasos where project_id = v_project and paso = 6 and estado = 'done');

  if v_base and v_anterior is not null and p_fin is distinct from v_anterior then
    if p_fin is null then
      return jsonb_build_object('resultado', 'fecha_requerida', 'fin', v_anterior);
    end if;
    if coalesce(v_motivo, '') = '' or coalesce(v_autorizo, '') = '' then
      return jsonb_build_object('resultado', 'falta_motivo', 'fin', v_anterior);
    end if;
    insert into kaze.cambios_plan (action_id, actividad_id, fin_anterior, fin_nuevo, motivo, autorizo, autor_id)
      values (p_action_id, p_actividad_id, v_anterior, p_fin, v_motivo, v_autorizo, auth.uid());
    v_registrado := true;
  end if;

  if p_actividad_id is null then
    update kaze.actions set vence = p_fin where id = p_action_id;
  else
    update kaze.actividades set fin = p_fin where id = p_actividad_id;
  end if;

  return jsonb_build_object('resultado', 'ok', 'fin', p_fin, 'registrado', v_registrado, 'anterior', v_anterior);
end $$;

revoke execute on function kaze.plan_cambiar_cierre(uuid, date, uuid, text, text) from public, anon;
grant execute on function kaze.plan_cambiar_cierre(uuid, date, uuid, text, text) to authenticated, service_role;
```

- [ ] **Step 4: Aplicar**

Run: `npm run db:reset && npm run seed && npm run db:types`
Expected: sin errores; `plan_cambiar_cierre` aparece en `Functions` con `p_fin?`, `p_actividad_id?`,
`p_motivo?`, `p_autorizo?` opcionales.

- [ ] **Step 5: Verificar que pasa**

Run: `npx vitest run tests/data/a3-cierre.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql lib/database.types.ts tests/data/a3-cierre.test.ts
git commit -m "feat(editor-a3): cambio de fecha de cierre con registro y línea base

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 0.5: Cierre de F0

**Files:** Modify `docs/superpowers/plans/2026-09-26-kaze-editor-a3.md` (§3), `docs/superpowers/START-HERE.md` (sección Editor A3)

- [ ] **Step 1: Verificación completa**

Run: `npm test`
Expected: todo en verde.

Run: `npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 2: Estado** — en §3 de este plan, F0 → `✅ <hash corto del último commit>`. En
`START-HERE.md`, sección «Plan escrito: Editor A3» (renombrarla a «Plan en ejecución: Editor A3» si
aún no lo está): «F0 cerrada (`<hash>`); siguiente: Task 1.1».

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "docs(editor-a3): F0 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 0.6: Alta de contramedida con línea base (registro en el control de cambios)

> **Decisión del usuario (2026-09-28):** con el plan completo (línea base), **agregar** una contramedida
> al plan desde el paso 5 **se permite**, pero queda registrada en el control de cambios con motivo y
> quién autorizó. (Retirar sigue bloqueado.) Los bloques de las Tasks 0.1 y 0.3 de arriba ya están
> actualizados: esta tarea los lleva a los archivos y añade las pruebas.

**Files:**
- Modify: `supabase/migrations/20260926000001_kaze_editor_a3.sql` (tabla `cambios_plan`: `tipo`, fechas
  nulables y `cambios_plan_forma`), `supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql`
  (`a3_guardar_paso`: dos parámetros nuevos, `falta_motivo` y el registro del alta; y los
  `revoke`/`grant` de esa función, que nombran los tipos de sus argumentos)
- Modify: `tests/data/_a3.ts` (el helper `guardar` pasa la justificación), `tests/data/a3-sincronizar.test.ts`
- Regenerate: `lib/database.types.ts` (cambia la firma de `a3_guardar_paso` y la tabla `cambios_plan`)

- [ ] **Step 1: Pruebas que fallan** — ampliar `tests/data/_a3.ts` con el `guardar` de arriba y añadir a
`tests/data/a3-sincronizar.test.ts`, dentro del `describe` existente:

```ts
  const alPlan = (cm: string) => paso5([prop('P1', cm, true)])
  const cambiosDe = async (projectId: string) => {
    const { data, error } = await admin.from('cambios_plan')
      .select('tipo, fin_anterior, fin_nuevo, motivo, autorizo, autor_id, action_id')
      .in('action_id', (await accionesPlan(projectId)).map(a => a.id))
    if (error) throw error
    return data
  }

  it('con línea base, agregar una contramedida sin motivo: falta_motivo y no crea nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      const { data } = await guardar(carmen, p.id, 5, alPlan('C2'), 1)
      expect(data).toMatchObject({ resultado: 'falta_motivo', contramedidas: ['C2'], rev: 1 })
      // Devuelve el contenido guardado (leído bajo el bloqueo), no el rechazado.
      expect((data as { contenido: { propuestas: unknown[] } }).contenido.propuestas).toEqual([])
      expect(await accionesPlan(p.id)).toEqual([])
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)

      // Con un motivo pero sin quién autorizó (o al revés, o en blanco) sigue faltando.
      for (const j of [{ motivo: 'Riesgo nuevo' }, { autorizo: 'R. Andrade' }, { motivo: ' ', autorizo: 'R. Andrade' }]) {
        const r = await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true, j)
        expect(r.data).toMatchObject({ resultado: 'falta_motivo' })
      }
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base y motivo: crea la acción y la registra como alta', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      const { data } = await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true,
        { motivo: '  Riesgo nuevo\n', autorizo: '\tR. Andrade ' })
      expect(data).toMatchObject({ resultado: 'ok', rev: 2 })
      const [accion] = await accionesPlan(p.id)
      expect(accion).toMatchObject({ contramedida: 'C2', titulo: 'Contramedida C2' })

      const { data: yo } = await carmen.auth.getUser()
      expect(await cambiosDe(p.id)).toEqual([{
        tipo: 'alta', fin_anterior: null, fin_nuevo: null, motivo: 'Riesgo nuevo', autorizo: 'R. Andrade',
        autor_id: yo.user?.id, action_id: accion.id,
      }])
    } finally { await p.borrar() }
  })

  it('el alta con línea base se puede deshacer reabriendo el paso 6', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()
      await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true,
        { motivo: 'Riesgo nuevo', autorizo: 'R. Andrade' })
      expect(await accionesPlan(p.id)).toHaveLength(1)

      // La fila 'alta' que acaba de nacer NO es trabajo: reabriendo el paso 6 se puede desmarcar.
      expect((await marcar(carmen, p.id, 6, false)).error).toBeNull()
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', false)]), 2)
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, varias altas a la vez: una fila por acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()
      const dos = paso5([prop('P4', 'C4', true), prop('P2', 'C2', true)])

      const { data: sinMotivo } = await guardar(carmen, p.id, 5, dos, 1)
      expect(sinMotivo).toMatchObject({ resultado: 'falta_motivo', contramedidas: ['C2', 'C4'] })

      await guardar(carmen, p.id, 5, dos, 1, crypto.randomUUID(), true,
        { motivo: 'Dos frentes', autorizo: 'R. Andrade' })
      const acciones = await accionesPlan(p.id)
      expect(acciones.map(a => a.contramedida)).toEqual(['C2', 'C4'])
      const cambios = await cambiosDe(p.id)
      expect(cambios).toHaveLength(2)
      expect(cambios.map(c => c.action_id).sort()).toEqual(acciones.map(a => a.id).sort())
    } finally { await p.borrar() }
  })

  it('sin línea base no se registra el alta, aunque venga con motivo', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 5, alPlan('C1'), 0, crypto.randomUUID(), true,
        { motivo: 'Riesgo nuevo', autorizo: 'R. Andrade' })
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toHaveLength(1)
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, un guardado que no agrega contramedidas no pide motivo', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      // Solo renombra la que ya está en el plan.
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: 'Otro título' }), 1)
      expect(data).toMatchObject({ resultado: 'ok', rev: 2 })
      expect((await accionesPlan(p.id))[0].titulo).toBe('Otro título')
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, un retiro bloqueado gana sobre el alta: no se crea ni se registra nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      const [c1] = await accionesPlan(p.id)
      await TRABAJO.estado(c1.id)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      // Quita C1 (con trabajo) y mete C3 a la vez, con justificación.
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false), prop('P3', 'C3', true)]), 1,
        crypto.randomUUID(), true, { motivo: 'Cambio de enfoque', autorizo: 'R. Andrade' })
      // Con línea base gana el bloqueo de línea base, no la guardia de trabajo: lo dice el motivo.
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1', motivo: expect.stringContaining('línea base'),
      })
      expect((await accionesPlan(p.id)).map(a => a.contramedida)).toEqual(['C1'])
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la forma de cambios_plan: alta sin fechas, fecha con las dos', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      const [accion] = await accionesPlan(p.id)
      const base = { action_id: accion.id, motivo: 'M', autorizo: 'A' }
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: accion.id, orden: 1, nombre: 'Una actividad' }).select('id').single()
      if (error) throw error
      const malas = [
        { ...base, tipo: 'alta', fin_anterior: '2026-06-20', fin_nuevo: '2026-06-27' },
        { ...base, tipo: 'alta', fin_nuevo: '2026-06-27' },   // una sola fecha
        { ...base, tipo: 'alta', actividad_id: act.id },      // un alta es de la acción
        { ...base, tipo: 'fecha' },
        { ...base, tipo: 'fecha', fin_nuevo: '2026-06-27' },  // una sola fecha
        { ...base, tipo: 'raro' },
      ]
      for (const fila of malas) {
        const { error } = await admin.from('cambios_plan').insert(fila)
        expect(error).not.toBeNull()
      }
    } finally { await p.borrar() }
  })
```

- [ ] **Step 2: Verificar que fallan**

Run: `npx vitest run tests/data/a3-sincronizar.test.ts`
Expected: FAIL (la función no acepta `p_motivo`, la tabla no tiene `tipo`).

- [ ] **Step 3: Aplicar** en los dos archivos de migración exactamente los bloques ya actualizados de la
Task 0.1 (tabla `cambios_plan`) y de la Task 0.3 (`a3_guardar_paso` completa), más las dos líneas de
`revoke`/`grant` de `a3_guardar_paso` del final del archivo de funciones, que ahora nombran
`(uuid, smallint, jsonb, integer, uuid, boolean, text, text)`.

- [ ] **Step 4: Aplicar**

Run: `npm run db:reset && npm run seed && npm run db:types`
Expected: sin errores; `a3_guardar_paso` aparece con `p_motivo?` y `p_autorizo?`, y `cambios_plan` con
`tipo` y las fechas nulables.

- [ ] **Step 5: Verificar que pasan**

Run: `npx vitest run tests/data/a3-sincronizar.test.ts tests/data/a3-cierre.test.ts tests/data/a3-funciones.test.ts tests/data/a3-esquema.test.ts`
Expected: PASS (la 0.4 no cambia: `plan_cambiar_cierre` inserta con el `tipo` por defecto).

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260926000001_kaze_editor_a3.sql supabase/migrations/20260926000002_kaze_editor_a3_funciones.sql lib/database.types.ts tests/data/_a3.ts tests/data/a3-sincronizar.test.ts
git commit -m "feat(editor-a3): con línea base, la contramedida que entra al plan queda registrada"
```

---
# F1 · Lógica pura (`lib/a3/`)

Todo `lib/a3/` corre en `node` bajo Vitest, sin stack. Imports **relativos** dentro de `lib/a3/`.
Cada tarea: test que falla → implementación → test en verde → commit.

### Task 1.1: Pasos y estados (`pasos.ts`)

**Files:** Create `lib/a3/pasos.ts` · Test `tests/a3/pasos.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { PASOS, esEstadoPaso, esNumeroPaso, esPasoContenido, estadosDesdeFilas, parsearPaso, primerPasoPendiente } from '@/lib/a3/pasos'

const done = (...ns: number[]) => ns.map(paso => ({ paso, estado: 'done' }))

describe('pasos', () => {
  it('siete pasos en orden, con las etiquetas del prototipo y las claves de a3_content', () => {
    expect(PASOS.map(p => p.etiqueta)).toEqual(
      ['Contexto', 'Condición actual', 'Meta', 'Análisis', 'Contramedidas', 'Plan', 'Seguimiento'])
    // Las claves son contrato de persistencia (a3_guardar_paso y la semilla); n protege PASOS[paso - 1].
    expect(PASOS.map(p => [p.n, p.clave])).toEqual([
      [1, 'contexto'], [2, 'actual'], [3, 'meta'], [4, 'analisis'], [5, 'contramedidas'], [6, 'plan'], [7, 'seguimiento'],
    ])
  })
  it('parsearPaso acepta solo 1–7 exactos', () => {
    for (const s of ['1', '4', '7']) expect(parsearPaso(s)).toBe(Number(s))
    for (const s of ['0', '8', '04', '4a', '', ' 4', '1.0']) expect(parsearPaso(s)).toBeNull()
  })
  it('guardas de número de paso y de estado', () => {
    expect([1, 7, 0, 8, 2.5, '3', null].map(esNumeroPaso)).toEqual([true, true, false, false, false, false, false])
    expect(['todo', 'wip', 'done', 'raro', null].map(esEstadoPaso)).toEqual([true, true, true, false, false])
  })
  it('fila ausente = todo; se ignoran filas inválidas', () => {
    expect(estadosDesdeFilas([
      { paso: 2, estado: 'done' }, { paso: 5, estado: 'wip' }, { paso: 9, estado: 'done' }, { paso: 3, estado: 'raro' },
      { paso: 0, estado: 'done' }, { paso: 2.5, estado: 'done' },
    ])).toEqual({ 1: 'todo', 2: 'done', 3: 'todo', 4: 'todo', 5: 'wip', 6: 'todo', 7: 'todo' })
  })
  it('primer paso pendiente (un wip también lo es); con los 7 completos, el 1', () => {
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4)))).toBe(5)
    expect(primerPasoPendiente(estadosDesdeFilas([...done(1, 2, 3, 5), { paso: 4, estado: 'wip' }]))).toBe(4)
    expect(primerPasoPendiente(estadosDesdeFilas([]))).toBe(1)
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4, 5, 6, 7)))).toBe(1)
  })
  it('esPasoContenido: solo 1–5', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 0, 2.5, '1'].map(esPasoContenido)).toEqual([true, true, true, true, true, false, false, false, false, false])
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/pasos.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** `lib/a3/pasos.ts`:

```ts
// Los 7 pasos del A3 y su estado (spec §2–§4). Lógica pura.

export const PASOS = [
  { n: 1, clave: 'contexto', etiqueta: 'Contexto' },
  { n: 2, clave: 'actual', etiqueta: 'Condición actual' },
  { n: 3, clave: 'meta', etiqueta: 'Meta' },
  { n: 4, clave: 'analisis', etiqueta: 'Análisis' },
  { n: 5, clave: 'contramedidas', etiqueta: 'Contramedidas' },
  { n: 6, clave: 'plan', etiqueta: 'Plan' },
  { n: 7, clave: 'seguimiento', etiqueta: 'Seguimiento' },
] as const

export type NumeroPaso = (typeof PASOS)[number]['n']
/** Pasos cuyo contenido vive en `projects.a3_content`; el 6 y el 7 viven en tablas. */
export type PasoContenido = 1 | 2 | 3 | 4 | 5
export type EstadoPaso = 'todo' | 'wip' | 'done'
export type EstadosPasos = Record<NumeroPaso, EstadoPaso>

/** Guarda de entrada no confiable (URL, server actions, filas de la base): entero 1–7. */
export function esNumeroPaso(v: unknown): v is NumeroPaso {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7
}

export function parsearPaso(s: string): NumeroPaso | null {
  return /^[1-7]$/.test(s) ? (Number(s) as NumeroPaso) : null
}

export function esPasoContenido(n: unknown): n is PasoContenido {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5
}

export function esEstadoPaso(v: unknown): v is EstadoPaso {
  return v === 'todo' || v === 'wip' || v === 'done'
}

/** Fila ausente = `todo` (spec §3.3). */
export function estadosDesdeFilas(filas: readonly { paso: number; estado: string }[]): EstadosPasos {
  const e: EstadosPasos = { 1: 'todo', 2: 'todo', 3: 'todo', 4: 'todo', 5: 'todo', 6: 'todo', 7: 'todo' }
  for (const f of filas) if (esNumeroPaso(f.paso) && esEstadoPaso(f.estado)) e[f.paso] = f.estado
  return e
}

/** Destino de `/proyectos/[code]`: el primer paso no completado; con los 7 completos, el 1. */
export function primerPasoPendiente(e: EstadosPasos): NumeroPaso {
  for (const p of PASOS) if (e[p.n] !== 'done') return p.n
  return 1
}
```

(El avance de la barra de `/proyectos` lo calcula el SQL, `a3_marcar_paso`; aquí no se duplica.)

- [ ] **Step 4:** Run `npx vitest run tests/a3/pasos.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/pasos.ts tests/a3/pasos.test.ts
git commit -m "feat(editor-a3): pasos y estados

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.2: Catálogo del paso 4 y tipos del contenido

**Files:** Create `lib/a3/catalogo.ts`, `lib/a3/tipos.ts` · Test `tests/a3/catalogo.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { CATALOGO, CAT_ORDER, CATEGORIAS_6M, ICONOS, esIcono, esIdGenerica, esIdHerramienta, itemCatalogo } from '@/lib/a3/catalogo'

describe('catálogo (proto:1383-1407)', () => {
  it('23 herramientas: 4 con editor propio y 19 genéricas', () => {
    expect(CATALOGO).toHaveLength(23)
    expect(CATALOGO.filter(c => c.kind !== 'generic').map(c => c.id)).toEqual(['cincoporques', 'ishikawa', 'pareto', 'vsm'])
    expect(CATALOGO.filter(c => c.kind === 'generic')).toHaveLength(19)
  })
  it('ids únicos y categorías del orden del prototipo', () => {
    expect(new Set(CATALOGO.map(c => c.id)).size).toBe(23)
    for (const c of CATALOGO) expect(CAT_ORDER).toContain(c.cat)
    // El selector del paso 4 agrupa por CAT_ORDER y respeta el orden del array (§6).
    expect(CAT_ORDER).toEqual(['Causa raíz', 'Lean / flujo', 'Estadística', 'Calidad'])
    expect(CATALOGO.filter(c => c.cat === 'Estadística').map(c => c.id)).toEqual(['anova', 'doe', 'hipotesis', 'regresion'])
    expect(CATALOGO.filter(c => c.cat === 'Calidad').map(c => c.id)).toEqual(['fmea', 'jidoka', 'pokayoke', 'tpm'])
  })
  it('búsqueda y guardas', () => {
    expect(itemCatalogo('vsm')?.nombre).toBe('Value Stream Mapping')
    expect(itemCatalogo('nada')).toBeUndefined()
    expect(esIdHerramienta('kanban')).toBe(true)
    expect(esIdHerramienta(3)).toBe(false)
    expect(esIdGenerica('kanban')).toBe(true)
    expect(esIdGenerica('pareto')).toBe(false)
  })
  it('12 iconos fijos y las 6M', () => {
    expect(ICONOS).toHaveLength(12)
    expect(esIcono('🏢')).toBe(true)
    expect(esIcono('💀')).toBe(false)
    expect(CATEGORIAS_6M).toEqual(['Método', 'Mano de obra', 'Medición', 'Material / dato', 'Máquina / sistema', 'Entorno'])
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/catalogo.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/catalogo.ts`:

```ts
// Catálogo del paso 4 (spec §6), copiado de proto:1383-1407. En código, no en la base.

export const CAT_ORDER = ['Causa raíz', 'Lean / flujo', 'Estadística', 'Calidad'] as const
export type CategoriaHerramienta = (typeof CAT_ORDER)[number]
export type KindHerramienta = 'whys' | 'ishikawa' | 'pareto' | 'vsm' | 'generic'

type Item = { id: string; kind: KindHerramienta; cat: CategoriaHerramienta; icono: string; nombre: string; desc: string }

export const CATALOGO = [
  { id: 'cincoporques', kind: 'whys', cat: 'Causa raíz', icono: '5?', nombre: '5 Por qués', desc: 'Cadena causal hasta la causa raíz.' },
  { id: 'ishikawa', kind: 'ishikawa', cat: 'Causa raíz', icono: '⤙', nombre: 'Diagrama de Ishikawa', desc: 'Causas agrupadas por categoría (6M).' },
  { id: 'pareto', kind: 'pareto', cat: 'Causa raíz', icono: '▦', nombre: 'Análisis de Pareto', desc: 'Las pocas causas vitales, priorizadas.' },
  { id: 'a3', kind: 'generic', cat: 'Causa raíz', icono: 'A3', nombre: 'A3 (Resolución de problemas)', desc: 'Estructura de resolución en una página.' },
  { id: 'vsm', kind: 'vsm', cat: 'Lean / flujo', icono: '⇶', nombre: 'Value Stream Mapping', desc: 'Flujo de valor con tiempos y esperas.' },
  { id: 'cincos', kind: 'generic', cat: 'Lean / flujo', icono: '5S', nombre: '5S', desc: 'Orden y estandarización del puesto.' },
  { id: 'celulas', kind: 'generic', cat: 'Lean / flujo', icono: 'CM', nombre: 'Células de Manufactura', desc: 'Reorganiza el flujo en células.' },
  { id: 'heijunka', kind: 'generic', cat: 'Lean / flujo', icono: 'HJ', nombre: 'Heijunka', desc: 'Nivelación de la carga de trabajo.' },
  { id: 'hoshin', kind: 'generic', cat: 'Lean / flujo', icono: 'HK', nombre: 'Hoshin Kanri', desc: 'Despliegue de objetivos estratégicos.' },
  { id: 'jit', kind: 'generic', cat: 'Lean / flujo', icono: 'JIT', nombre: 'JIT (Just in Time)', desc: 'Producir lo justo, cuando se necesita.' },
  { id: 'kanban', kind: 'generic', cat: 'Lean / flujo', icono: 'KB', nombre: 'Kanban', desc: 'Señal visual que regula el flujo.' },
  { id: 'kaizen', kind: 'generic', cat: 'Lean / flujo', icono: 'KZ', nombre: 'Kaizen (Eventos)', desc: 'Evento de mejora rápida y enfocada.' },
  { id: 'muda', kind: 'generic', cat: 'Lean / flujo', icono: 'MU', nombre: 'Muda (Desperdicios)', desc: 'Identifica los 8 desperdicios.' },
  { id: 'smed', kind: 'generic', cat: 'Lean / flujo', icono: 'SM', nombre: 'SMED (Cambio rápido)', desc: 'Reduce el tiempo de setup.' },
  { id: 'takt', kind: 'generic', cat: 'Lean / flujo', icono: 'TT', nombre: 'Takt Time', desc: 'Ritmo de la demanda del cliente.' },
  { id: 'anova', kind: 'generic', cat: 'Estadística', icono: 'AV', nombre: 'ANOVA (Análisis de varianza)', desc: 'Compara medias de varios grupos.' },
  { id: 'doe', kind: 'generic', cat: 'Estadística', icono: 'DOE', nombre: 'Diseño de Experimentos (DOE)', desc: 'Prueba factores e interacciones.' },
  { id: 'hipotesis', kind: 'generic', cat: 'Estadística', icono: 'PH', nombre: 'Pruebas de Hipótesis', desc: 'Contrasta una afirmación con datos.' },
  { id: 'regresion', kind: 'generic', cat: 'Estadística', icono: 'RG', nombre: 'Regresión (Lineal)', desc: 'Relación entre variables.' },
  { id: 'fmea', kind: 'generic', cat: 'Calidad', icono: 'FM', nombre: 'FMEA (AMFE)', desc: 'Modos de fallo, efectos y riesgo.' },
  { id: 'jidoka', kind: 'generic', cat: 'Calidad', icono: 'JD', nombre: 'Jidoka (Autonomación)', desc: 'Detener ante el defecto.' },
  { id: 'pokayoke', kind: 'generic', cat: 'Calidad', icono: 'PY', nombre: 'Poka-Yoke', desc: 'A prueba de error: previene el defecto.' },
  { id: 'tpm', kind: 'generic', cat: 'Calidad', icono: 'TPM', nombre: 'TPM (Mant. productivo total)', desc: 'Mantenimiento que evita paradas.' },
] as const satisfies readonly Item[]

export type EntradaCatalogo = (typeof CATALOGO)[number]
export type IdHerramienta = EntradaCatalogo['id']
export type IdGenerica = Extract<EntradaCatalogo, { kind: 'generic' }>['id']

const POR_ID = new Map<string, EntradaCatalogo>(CATALOGO.map(c => [c.id, c]))

/** Con un id ya probado (`esIdHerramienta`) devuelve la entrada, sin `undefined` ni `!` en quien llama. */
export function itemCatalogo(id: IdHerramienta): EntradaCatalogo
export function itemCatalogo(id: string): EntradaCatalogo | undefined
export function itemCatalogo(id: string): EntradaCatalogo | undefined {
  return POR_ID.get(id)
}
export function esIdHerramienta(v: unknown): v is IdHerramienta {
  return typeof v === 'string' && POR_ID.has(v)
}
export function esIdGenerica(v: unknown): v is IdGenerica {
  return esIdHerramienta(v) && POR_ID.get(v)!.kind === 'generic'
}

/** Iconos de los datos generales del paso 1 (proto:1410). Ojo: ⏱️, 🗂️ y ⚠️ llevan un selector de
 *  variación (U+FE0F) invisible; `esIcono` compara los codepoints exactos, así que el glifo «pelado»
 *  escrito a mano en una semilla o fixture NO es el mismo icono y el normalizador lo descarta. */
export const ICONOS = ['🏢', '👥', '🔁', '🏦', '🧾', '⏱️', '📉', '💸', '📊', '🗂️', '✅', '⚠️'] as const
export type Icono = (typeof ICONOS)[number]
export function esIcono(v: unknown): v is Icono {
  return typeof v === 'string' && (ICONOS as readonly string[]).includes(v)
}

/** Las 6M del Ishikawa, fijas y en este orden (proto:1666). */
export const CATEGORIAS_6M = ['Método', 'Mano de obra', 'Medición', 'Material / dato', 'Máquina / sistema', 'Entorno'] as const
export type Categoria6M = (typeof CATEGORIAS_6M)[number]
```

- [ ] **Step 4: Tipos** — crear `lib/a3/tipos.ts` (forma de §3.2 y §6 del spec):

```ts
// Forma de projects.a3_content (spec §3.2) y de las herramientas del paso 4 (spec §6).
import type { Categoria6M, Icono, IdGenerica } from './catalogo'

export const CMS = ['C1', 'C2', 'C3', 'C4', 'C5'] as const
export type Cm = (typeof CMS)[number]
export const DIFICULTADES = ['Baja', 'Media', 'Alta'] as const
export type Dificultad = (typeof DIFICULTADES)[number]
export const IMPACTOS = ['Alto', 'Medio', 'Bajo'] as const
export type Impacto = (typeof IMPACTOS)[number]
export const TIPOS_CAMBIO = ['igual', 'nuevo', 'modificado', 'eliminado'] as const
export type TipoCambio = (typeof TIPOS_CAMBIO)[number]

export type DatoGeneral = { icono: Icono; etiqueta: string; valor: string }
export type ActividadFlujo = { etiqueta: string; kpiId: string | null }
export type Contexto = {
  descripcion: string
  generales: DatoGeneral[]
  flujo: { inicio: string; actividades: ActividadFlujo[]; fin: string }
}

export type MetricaActual = { etiqueta: string; valor: string; unidad: string; dolor: string }
export type Actual = { metricas: MetricaActual[]; flujo: { etiqueta: string; problema: boolean }[] }

export type Meta = { objetivo: string; fecha: string | null }

export type DatosPorques = { problema: string; porques: string[]; causaRaiz: string }
export type DatosIshikawa = { efecto: string; categorias: { nombre: Categoria6M; causas: string[] }[]; conclusion: string }
export type DatosPareto = { filas: { causa: string; n: number | null }[] }
export type EtapaVsm = {
  nombre: string
  ct: number | null      // tiempo de ciclo, min
  co: number | null      // cambio de formato, min
  disp: number | null    // disponibilidad, %
  espera: number | null  // inventario / espera, días
  ca: number | null      // calidad a la primera, %
  cuello: boolean
}
export type EstadoVsm = { proveedor: string; cliente: string; control: string; infoElectronica: boolean; takt: number | null; etapas: EtapaVsm[] }
export type DatosVsm = { vista: 'actual' | 'futuro'; actual: EstadoVsm; futuro: EstadoVsm }
export type DatosGenerica = { objetivo: string; filas: { campo: string; dato: string }[]; hallazgos: string; conclusion: string }

export type Herramienta =
  | { clave: string; toolId: 'cincoporques'; datos: DatosPorques }
  | { clave: string; toolId: 'ishikawa'; datos: DatosIshikawa }
  | { clave: string; toolId: 'pareto'; datos: DatosPareto }
  | { clave: string; toolId: 'vsm'; datos: DatosVsm }
  | { clave: string; toolId: IdGenerica; datos: DatosGenerica }

export type Analisis = { herramientas: Herramienta[] }

export type Propuesta = {
  id: string
  nombre: string
  resultado: string
  dificultad: Dificultad
  impacto: Impacto
  cm: Cm
  alPlan: boolean
}
export type Contramedidas = {
  titulos: Partial<Record<Cm, string>>
  propuestas: Propuesta[]
  flujoFuturo: { etiqueta: string; cambio: TipoCambio }[]
}

export type ContenidoPorPaso = { 1: Contexto; 2: Actual; 3: Meta; 4: Analisis; 5: Contramedidas }
```

- [ ] **Step 5:** Run `npx vitest run tests/a3/catalogo.test.ts` → PASS. Run `npx tsc --noEmit` → sin errores.
- [ ] **Step 6: Commit**

```bash
git add lib/a3/catalogo.ts lib/a3/tipos.ts tests/a3/catalogo.test.ts
git commit -m "feat(editor-a3): catálogo del paso 4 y tipos del contenido

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.3: Coerción de texto y listas (`texto.ts`, `listas.ts`)

**Files:** Create `lib/a3/texto.ts`, `lib/a3/listas.ts` · Test `tests/a3/texto.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { booleano, corto, decimal, esFecha, esUuid, fechaONull, formatoDecimal, largo, lista, objeto, peso } from '@/lib/a3/texto'
import { actualizar, agregar, mover, quitar, reemplazar } from '@/lib/a3/listas'

describe('texto', () => {
  it('corto/largo: solo strings, recortados, sin trim', () => {
    expect(corto(5)).toBe('')
    expect(corto('a'.repeat(300))).toHaveLength(200)
    expect(largo('x'.repeat(5000))).toHaveLength(4000)
    expect(corto(' con espacios ')).toBe(' con espacios ')
  })
  it('corta por puntos de código y nunca deja un sustituto suelto', () => {
    const e = '😀' // dos unidades UTF-16
    expect(corto('a'.repeat(199) + e + 'b')).toBe('a'.repeat(199) + e)
    expect(corto(e.repeat(150))).toBe(e.repeat(150))
    expect(corto('x\ud83d')).toBe('x\ufffd')
  })
  it('decimal: coma o punto, y el punto de miles es-CO', () => {
    expect(decimal('6,5')).toBe(6.5)
    expect(decimal('6.5')).toBe(6.5)
    expect(decimal('1.234,5')).toBe(1234.5)
    expect(decimal('12.500')).toBe(12500) // es-CO: doce mil quinientos
    expect(decimal('1.234.567')).toBe(1234567)
    // Espacio fino y NBSP: lo que pega Excel como separador de miles (el escape, como texto).
    expect(decimal('1\u202f234,5')).toBe(1234.5)
    expect(decimal('1\u00a0234')).toBe(1234)
    expect(decimal(' 12 ')).toBe(12)
    expect(decimal(3)).toBe(3)
    for (const v of ['', 'abc', '1e999', Infinity, null, {}]) expect(decimal(v)).toBeNull()
  })
  it('formatoDecimal: coma decimal, sin miles', () => {
    expect(formatoDecimal(3.84375)).toBe('3,8')
    expect(formatoDecimal(11)).toBe('11')
    expect(formatoDecimal(2.456, 2)).toBe('2,46')
    expect(formatoDecimal(null)).toBe('')
  })
  it('fechas de calendario reales', () => {
    expect(esFecha('2026-06-20')).toBe(true)
    expect(esFecha('2026-02-30')).toBe(false)
    expect(esFecha('20-06-2026')).toBe(false)
    expect(esFecha('0000-01-01')).toBe(false) // Postgres no tiene año cero: date lo rechaza
    expect(fechaONull('x')).toBeNull()
    expect(fechaONull('2026-09-30')).toBe('2026-09-30')
  })
  it('uuid', () => {
    expect(esUuid('11111111-1111-4111-8111-111111111111')).toBe(true)
    expect(esUuid('no')).toBe(false)
  })
  it('peso: entero 0–100', () => {
    expect(peso('30')).toBe(30)
    expect(peso(140)).toBe(100)
    expect(peso(-3)).toBe(0)
    expect(peso('12,6')).toBe(13)
    expect(peso('')).toBeNull()
  })
  it('lista y objeto', () => {
    expect(lista([1, 'a', 2, 3], 2, x => (typeof x === 'number' ? x : null))).toEqual([1, 2])
    expect(lista('no', 5, x => x)).toEqual([])
    // Descarta por null, no por falsy: '' y 0 son valores válidos (un «por qué» vacío, un conteo 0).
    expect(lista(['', 'a'], 5, x => (typeof x === 'string' ? x : null))).toEqual(['', 'a'])
    expect(objeto(null)).toEqual({})
    expect(objeto([1])).toEqual({})
    expect(objeto({ a: 1 })).toEqual({ a: 1 })
  })
  it('booleano: solo el literal true', () => {
    expect([true, 'true', 1, 'on', false, null].map(booleano)).toEqual([true, false, false, false, false, false])
  })
})

describe('listas (inmutables)', () => {
  const a = ['x', 'y', 'z']
  it('reemplazar, quitar, agregar con tope, mover', () => {
    expect(reemplazar(a, 1, 'Y')).toEqual(['x', 'Y', 'z'])
    expect(quitar(a, 0)).toEqual(['y', 'z'])
    expect(agregar(a, 'w', 3)).toEqual(['x', 'y', 'z'])
    expect(agregar(a, 'w', 4)).toEqual(['x', 'y', 'z', 'w'])
    expect(mover(a, 0, 1)).toEqual(['y', 'x', 'z'])
    expect(mover(a, 0, -1)).toEqual(['x', 'y', 'z'])
    expect(mover(a, 2, 1)).toEqual(['x', 'y', 'z']) // sin la guarda de arriba, aparecería un undefined
    expect(a).toEqual(['x', 'y', 'z'])
  })
  it('actualizar mezcla un objeto', () => {
    expect(actualizar([{ a: 1, b: 1 }], 0, { b: 2 })).toEqual([{ a: 1, b: 2 }])
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/texto.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/texto.ts`:

```ts
// Coerción de lo que llega del navegador (spec §4.7). Todo entra como `unknown`. Sin trim: el editor
// conserva su copia mientras se escribe; recortar espacios aquí no aporta y confunde.

export const MAX_CORTO = 200
export const MAX_LARGO = 4000

/** Solo strings, bien formados y cortados en `max` puntos de código. No por unidades UTF-16: cortar a
 *  mitad de un emoji deja un sustituto suelto, que Postgres rechaza al convertir a jsonb (el guardado
 *  fallaría en cada reintento). toWellFormed cubre el que ya llegue suelto del navegador. */
export function texto(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  const s = v.toWellFormed()
  return s.length <= max ? s : Array.from(s).slice(0, max).join('')
}
export const corto = (v: unknown) => texto(v, MAX_CORTO)
export const largo = (v: unknown) => texto(v, MAX_LARGO)

export function booleano(v: unknown): boolean {
  return v === true
}

export function objeto(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** Lista acotada: descarta lo que `f` rechaza (null) y corta en `max`. */
export function lista<T>(v: unknown, max: number, f: (x: unknown) => T | null): T[] {
  if (!Array.isArray(v)) return []
  const out: T[] = []
  for (const x of v) {
    if (out.length >= max) break
    const y = f(x)
    if (y !== null) out.push(y)
  }
  return out
}

/** Miles es-CO sin decimales: '12.500' es doce mil quinientos, no 12,5 (con coma manda la coma). */
const MILES = /^[+-]?\d{1,3}(\.\d{3})+$/
/** Decimal escrito con coma o con punto: '6,5' → 6.5; '1.234,5' → 1234.5; '12.500' → 12500; '6.5' → 6.5. */
export function decimal(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  // \s quita también el NBSP y el espacio fino que llegan al pegar desde Excel.
  let s = v.trim().replace(/\s/g, '')
  if (s === '') return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (MILES.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Como fmtNum del prototipo (proto:1703): redondeo y coma decimal, sin separador de miles. */
export function formatoDecimal(n: number | null, decimales = 1): string {
  if (n === null || !Number.isFinite(n)) return ''
  const f = 10 ** decimales
  return String(Math.round(n * f) / f).replace('.', ',')
}

const RE_FECHA = /^(?!0000)\d{4}-\d{2}-\d{2}$/
/** 'YYYY-MM-DD' de calendario real (rechaza 2026-02-30). */
export function esFecha(v: unknown): v is string {
  if (typeof v !== 'string' || !RE_FECHA.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
export function fechaONull(v: unknown): string | null {
  return esFecha(v) ? v : null
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function esUuid(v: unknown): v is string {
  return typeof v === 'string' && RE_UUID.test(v)
}

/** Peso de acción o actividad: entero 0–100, o null. */
export function peso(v: unknown): number | null {
  const n = decimal(v)
  return n === null ? null : Math.min(100, Math.max(0, Math.round(n)))
}
```

- [ ] **Step 4: Implementar** `lib/a3/listas.ts`:

```ts
// Actualizaciones inmutables de listas para los editores (nunca mutan la entrada).

export function reemplazar<T>(a: readonly T[], i: number, v: T): T[] {
  return a.map((x, j) => (j === i ? v : x))
}
export function actualizar<T>(a: readonly T[], i: number, cambio: Partial<T>): T[] {
  return a.map((x, j) => (j === i ? { ...x, ...cambio } : x))
}
export function quitar<T>(a: readonly T[], i: number): T[] {
  return a.filter((_, j) => j !== i)
}
export function agregar<T>(a: readonly T[], v: T, max: number): T[] {
  return a.length >= max ? [...a] : [...a, v]
}
export function mover<T>(a: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir
  if (i < 0 || i >= a.length || j < 0 || j >= a.length) return [...a]
  const b = [...a]
  ;[b[i], b[j]] = [b[j], b[i]]
  return b
}
```

- [ ] **Step 5:** Run `npx vitest run tests/a3/texto.test.ts` → PASS.
- [ ] **Step 6: Commit**

```bash
git add lib/a3/texto.ts lib/a3/listas.ts tests/a3/texto.test.ts
git commit -m "feat(editor-a3): coerción de texto y listas inmutables

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.4: Normalizador del paso 4 (`normalizar-analisis.ts`)

**Files:** Create `lib/a3/normalizar-analisis.ts` · Test `tests/a3/normalizar-analisis.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { claveNueva, estadoVsmVacio, herramientaNueva, normalizarAnalisis } from '@/lib/a3/normalizar-analisis'
import { CATEGORIAS_6M } from '@/lib/a3/catalogo'
import type { Herramienta } from '@/lib/a3/tipos'

const una = (h: unknown): Herramienta => normalizarAnalisis({ herramientas: [h] }).herramientas[0]

describe('normalizarAnalisis', () => {
  it('descarta herramientas desconocidas y corta en 12', () => {
    const raw = { herramientas: [{ toolId: 'nada' }, ...Array.from({ length: 14 }, (_, i) => ({ clave: `k${i}`, toolId: 'kanban' }))] }
    const r = normalizarAnalisis(raw)
    expect(r.herramientas).toHaveLength(12)
    expect(r.herramientas[0]).toMatchObject({ clave: 'k0', toolId: 'kanban' })
    expect(normalizarAnalisis('basura')).toEqual({ herramientas: [] })
  })
  it('claves únicas: repetidas o vacías pasan a hN', () => {
    const r = normalizarAnalisis({ herramientas: [{ clave: 'a', toolId: 'pareto' }, { clave: 'a', toolId: 'vsm' }, { toolId: 'kanban' }] })
    expect(r.herramientas.map(h => h.clave)).toEqual(['a', 'h1', 'h2'])
  })
  it('5 porqués: hasta 5, nunca vacío', () => {
    expect(una({ clave: 'w', toolId: 'cincoporques', datos: { problema: 'P', porques: ['a', 'b', 'c', 'd', 'e', 'f'], causaRaiz: 'R' } }).datos)
      .toEqual({ problema: 'P', porques: ['a', 'b', 'c', 'd', 'e'], causaRaiz: 'R' })
    expect(una({ clave: 'w', toolId: 'cincoporques' }).datos).toEqual({ problema: '', porques: [''], causaRaiz: '' })
  })
  it('Ishikawa: siempre las 6M en orden, con sus causas por nombre', () => {
    const h = una({ clave: 'i', toolId: 'ishikawa', datos: { efecto: 'E', categorias: [
      { nombre: 'Entorno', causas: ['ruido'] }, { nombre: 'Inventada', causas: ['x'] },
    ] } })
    if (h.toolId !== 'ishikawa') throw new Error('tipo')
    expect(h.datos.categorias.map(c => c.nombre)).toEqual([...CATEGORIAS_6M])
    expect(h.datos.categorias[5].causas).toEqual(['ruido'])
    expect(h.datos.categorias[0].causas).toEqual([''])
    expect(h.datos.efecto).toBe('E')
  })
  it('Pareto: frecuencia decimal no negativa', () => {
    expect(una({ clave: 'p', toolId: 'pareto', datos: { filas: [{ causa: 'A', n: '54' }, { causa: 'B', n: '-2' }, { causa: 'C', n: '3,5' }] } }).datos)
      .toEqual({ filas: [{ causa: 'A', n: 54 }, { causa: 'B', n: null }, { causa: 'C', n: 3.5 }] })
  })
  it('VSM: vista, estados y etapas; estado ausente = 3 etapas vacías', () => {
    const h = una({ clave: 'v', toolId: 'vsm', datos: { vista: 'futuro', actual: {
      proveedor: 'Bancos', takt: '6,5', etapas: [{ nombre: 'Cuadre', ct: '55', espera: '1,5', ca: 68, cuello: true }],
    } } })
    if (h.toolId !== 'vsm') throw new Error('tipo')
    expect(h.datos.vista).toBe('futuro')
    expect(h.datos.actual).toEqual({
      proveedor: 'Bancos', cliente: '', control: '', infoElectronica: false, takt: 6.5,
      etapas: [{ nombre: 'Cuadre', ct: 55, co: null, disp: null, espera: 1.5, ca: 68, cuello: true }],
    })
    expect(h.datos.futuro).toEqual(estadoVsmVacio())
  })
  it('genérica: objetivo, filas campo/dato, hallazgos, conclusión', () => {
    expect(una({ clave: 'g', toolId: 'kanban', datos: { objetivo: 'O', filas: [{ campo: 'WIP', dato: '5' }], hallazgos: 'H' } }).datos)
      .toEqual({ objetivo: 'O', filas: [{ campo: 'WIP', dato: '5' }], hallazgos: 'H', conclusion: '' })
  })
  it('herramientaNueva usa los valores iniciales del prototipo (proto:1663-1671)', () => {
    expect(herramientaNueva('cincoporques', 'h1').datos).toEqual({ problema: '', porques: ['', '', ''], causaRaiz: '' })
    expect(herramientaNueva('pareto', 'h1').datos).toEqual({ filas: [{ causa: '', n: null }, { causa: '', n: null }, { causa: '', n: null }] })
    expect(herramientaNueva('kanban', 'h1').datos).toMatchObject({ filas: [{ campo: '', dato: '' }, { campo: '', dato: '' }] })
    expect(herramientaNueva('vsm', 'h1').datos).toEqual({ vista: 'actual', actual: estadoVsmVacio(), futuro: estadoVsmVacio() })
  })
  it('claveNueva toma el primer hN libre', () => {
    expect(claveNueva(['h1', 'h3'])).toBe('h2')
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/normalizar-analisis.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/normalizar-analisis.ts`:

```ts
// Normalizador del paso 4 (spec §4.7 y §6). Se aplica en el servidor antes de guardar y al leer.
import { CATEGORIAS_6M, esIdGenerica, esIdHerramienta, itemCatalogo, type IdHerramienta } from './catalogo'
import type {
  Analisis, DatosGenerica, DatosIshikawa, DatosPareto, DatosPorques, DatosVsm, EstadoVsm, EtapaVsm, Herramienta,
} from './tipos'
import { booleano, corto, decimal, largo, lista, objeto, texto } from './texto'

export const TOPES_ANALISIS = { herramientas: 12, porques: 5, causas: 10, filasPareto: 20, etapas: 20, filasGenerica: 20 } as const

function noNegativo(v: unknown): number | null {
  const n = decimal(v)
  return n === null || n < 0 ? null : n
}

function porques(raw: unknown): DatosPorques {
  const o = objeto(raw)
  const ps = lista(o.porques, TOPES_ANALISIS.porques, x => (typeof x === 'string' ? largo(x) : null))
  return { problema: largo(o.problema), porques: ps.length ? ps : [''], causaRaiz: largo(o.causaRaiz) }
}

function ishikawa(raw: unknown): DatosIshikawa {
  const o = objeto(raw)
  const cats = Array.isArray(o.categorias) ? o.categorias.map(objeto) : []
  return {
    efecto: largo(o.efecto),
    categorias: CATEGORIAS_6M.map(nombre => {
      const c = cats.find(x => x.nombre === nombre)
      const causas = lista(c?.causas, TOPES_ANALISIS.causas, x => (typeof x === 'string' ? corto(x) : null))
      return { nombre, causas: causas.length ? causas : [''] }
    }),
    conclusion: largo(o.conclusion),
  }
}

function pareto(raw: unknown): DatosPareto {
  const filas = lista(objeto(raw).filas, TOPES_ANALISIS.filasPareto, x => {
    const f = objeto(x)
    return { causa: corto(f.causa), n: noNegativo(f.n) }
  })
  return { filas: filas.length ? filas : [{ causa: '', n: null }] }
}

export function etapaVsmVacia(): EtapaVsm {
  return { nombre: '', ct: null, co: null, disp: null, espera: null, ca: null, cuello: false }
}
export function estadoVsmVacio(): EstadoVsm {
  return { proveedor: '', cliente: '', control: '', infoElectronica: false, takt: null, etapas: [etapaVsmVacia(), etapaVsmVacia(), etapaVsmVacia()] }
}

function estadoVsm(raw: unknown): EstadoVsm {
  const o = objeto(raw)
  if (Object.keys(o).length === 0) return estadoVsmVacio()
  return {
    proveedor: corto(o.proveedor),
    cliente: corto(o.cliente),
    control: corto(o.control),
    infoElectronica: booleano(o.infoElectronica),
    takt: noNegativo(o.takt),
    etapas: lista(o.etapas, TOPES_ANALISIS.etapas, x => {
      const e = objeto(x)
      return {
        nombre: corto(e.nombre), ct: noNegativo(e.ct), co: noNegativo(e.co), disp: noNegativo(e.disp),
        espera: noNegativo(e.espera), ca: noNegativo(e.ca), cuello: booleano(e.cuello),
      }
    }),
  }
}

function vsm(raw: unknown): DatosVsm {
  const o = objeto(raw)
  return { vista: o.vista === 'futuro' ? 'futuro' : 'actual', actual: estadoVsm(o.actual), futuro: estadoVsm(o.futuro) }
}

function generica(raw: unknown): DatosGenerica {
  const o = objeto(raw)
  const filas = lista(o.filas, TOPES_ANALISIS.filasGenerica, x => {
    const f = objeto(x)
    return { campo: corto(f.campo), dato: corto(f.dato) }
  })
  return { objetivo: largo(o.objetivo), filas: filas.length ? filas : [{ campo: '', dato: '' }], hallazgos: largo(o.hallazgos), conclusion: largo(o.conclusion) }
}

export function normalizarHerramienta(raw: unknown, clave: string): Herramienta | null {
  const o = objeto(raw)
  // La rama genérica primero: con la guarda, el toolId entra en el tipo sin cast (son 19 de las 23).
  if (esIdGenerica(o.toolId)) return { clave, toolId: o.toolId, datos: generica(o.datos) }
  if (!esIdHerramienta(o.toolId)) return null
  switch (itemCatalogo(o.toolId).kind) {
    case 'whys': return { clave, toolId: 'cincoporques', datos: porques(o.datos) }
    case 'ishikawa': return { clave, toolId: 'ishikawa', datos: ishikawa(o.datos) }
    case 'pareto': return { clave, toolId: 'pareto', datos: pareto(o.datos) }
    case 'vsm': return { clave, toolId: 'vsm', datos: vsm(o.datos) }
    default: return null // 'generic' ya salió arriba
  }
}

export function claveNueva(existentes: readonly string[]): string {
  let i = 1
  while (existentes.includes(`h${i}`)) i++
  return `h${i}`
}

export function normalizarAnalisis(raw: unknown): Analisis {
  const vistas: string[] = []
  const herramientas = lista(objeto(raw).herramientas, TOPES_ANALISIS.herramientas, x => {
    let clave = texto(objeto(x).clave, 40)
    if (clave === '' || vistas.includes(clave)) clave = claveNueva(vistas)
    const h = normalizarHerramienta(x, clave)
    if (h) vistas.push(clave)
    return h
  })
  return { herramientas }
}

/** Herramienta recién añadida, con los valores iniciales del prototipo (defaultArtData, proto:1663). */
export function herramientaNueva(toolId: IdHerramienta, clave: string): Herramienta {
  const kind = itemCatalogo(toolId).kind
  const datos =
    kind === 'whys' ? { porques: ['', '', ''] }
    : kind === 'pareto' ? { filas: [{}, {}, {}] }
    : kind === 'generic' ? { filas: [{}, {}] }
    : {}
  return normalizarHerramienta({ toolId, datos }, clave)!
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/normalizar-analisis.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/normalizar-analisis.ts tests/a3/normalizar-analisis.test.ts
git commit -m "feat(editor-a3): normalizador del paso 4 (herramientas)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.5: Normalizadores de los pasos 1, 2, 3 y 5 (`normalizar.ts`)

**Files:** Create `lib/a3/normalizar.ts` · Test `tests/a3/normalizar.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import {
  contenidoVacio, normalizarActual, normalizarContexto, normalizarContramedidas, normalizarMeta, normalizarPaso, tieneContenido,
} from '@/lib/a3/normalizar'

const KPI = '11111111-1111-4111-8111-111111111111'

describe('normalizarContexto', () => {
  it('iconos fuera de la lista pasan a 📊; kpiId inválido a null; inicio/fin por defecto', () => {
    const c = normalizarContexto({
      descripcion: 'D',
      generales: [{ icono: '🏢', etiqueta: 'Área', valor: 'Ops' }, { icono: '💀', etiqueta: 'x', valor: 'y' }],
      flujo: { actividades: [{ etiqueta: 'Captura', kpiId: KPI }, { etiqueta: 'Cuadre', kpiId: 'no-uuid' }] },
    })
    expect(c.generales[1].icono).toBe('📊')
    expect(c.flujo).toEqual({ inicio: 'Inicio', actividades: [{ etiqueta: 'Captura', kpiId: KPI }, { etiqueta: 'Cuadre', kpiId: null }], fin: 'Fin' })
  })
  it('con kpiIds, un KPI que ya no existe queda en null', () => {
    const c = normalizarContexto({ flujo: { actividades: [{ etiqueta: 'A', kpiId: KPI }] } }, { kpiIds: new Set() })
    expect(c.flujo.actividades[0].kpiId).toBeNull()
  })
  it('topes: 10 datos generales, 20 actividades', () => {
    expect(normalizarContexto({ generales: Array(15).fill({}) }).generales).toHaveLength(10)
    expect(normalizarContexto({ flujo: { actividades: Array(25).fill({}) } }).flujo.actividades).toHaveLength(20)
  })
})

describe('normalizarActual y normalizarMeta', () => {
  it('métricas de diagnóstico en texto libre y flujo con problema', () => {
    expect(normalizarActual({ metricas: [{ etiqueta: 'Lead time', valor: '11,0', unidad: 'd', dolor: 'Tarde' }], flujo: [{ etiqueta: 'Cuadre', problema: true }, { etiqueta: 'X', problema: 'sí' }] }))
      .toEqual({ metricas: [{ etiqueta: 'Lead time', valor: '11,0', unidad: 'd', dolor: 'Tarde' }], flujo: [{ etiqueta: 'Cuadre', problema: true }, { etiqueta: 'X', problema: false }] })
  })
  it('meta: fecha válida o null', () => {
    expect(normalizarMeta({ objetivo: 'O', fecha: '2026-09-30' })).toEqual({ objetivo: 'O', fecha: '2026-09-30' })
    expect(normalizarMeta({ fecha: '30 sep 2026' }).fecha).toBeNull()
  })
})

describe('normalizarContramedidas', () => {
  it('enumerados con valor por defecto, títulos solo C1–C5, tope de 12 propuestas', () => {
    const c = normalizarContramedidas({
      titulos: { C1: 'Estandarizar', C9: 'x' },
      propuestas: [
        { id: 'P1', nombre: 'N', resultado: 'R', dificultad: 'Alta', impacto: 'Bajo', cm: 'C2', alPlan: true },
        { id: 'P2', dificultad: 'Extrema', cm: 'C7', alPlan: 'sí' },
      ],
      flujoFuturo: [{ etiqueta: 'Cierre', cambio: 'raro' }],
    })
    expect(c.titulos).toEqual({ C1: 'Estandarizar' })
    expect(c.propuestas[0]).toEqual({ id: 'P1', nombre: 'N', resultado: 'R', dificultad: 'Alta', impacto: 'Bajo', cm: 'C2', alPlan: true })
    expect(c.propuestas[1]).toEqual({ id: 'P2', nombre: '', resultado: '', dificultad: 'Media', impacto: 'Medio', cm: 'C1', alPlan: false })
    expect(c.flujoFuturo).toEqual([{ etiqueta: 'Cierre', cambio: 'igual' }])
    expect(normalizarContramedidas({ propuestas: Array(20).fill({}) }).propuestas).toHaveLength(12)
  })
})

describe('normalizarPaso y tieneContenido', () => {
  it('despacha por paso; basura → contenido vacío', () => {
    expect(normalizarPaso(1, null)).toEqual(contenidoVacio(1))
    expect(normalizarPaso(4, 'x')).toEqual({ herramientas: [] })
    expect(contenidoVacio(5)).toEqual({ titulos: {}, propuestas: [], flujoFuturo: [] })
  })
  it('tieneContenido ignora espacios y los inicio/fin por defecto', () => {
    expect(tieneContenido(1, contenidoVacio(1))).toBe(false)
    expect(tieneContenido(1, { ...contenidoVacio(1), descripcion: '   ' })).toBe(false)
    expect(tieneContenido(1, { ...contenidoVacio(1), descripcion: 'x' })).toBe(true)
    expect(tieneContenido(2, contenidoVacio(2))).toBe(false)
    expect(tieneContenido(3, { objetivo: '', fecha: '2026-09-30' })).toBe(true)
    expect(tieneContenido(4, { herramientas: [] })).toBe(false)
    expect(tieneContenido(5, { ...contenidoVacio(5), titulos: { C1: 'x' } })).toBe(true)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/normalizar.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/normalizar.ts`:

```ts
// Normalizadores de los pasos con contenido jsonb (spec §4.7). Se aplican en el servidor antes de
// a3_guardar_paso y también al leer, para que un a3_content viejo o incompleto nunca rompa un paso.
import { esIcono } from './catalogo'
import { normalizarAnalisis } from './normalizar-analisis'
import type { PasoContenido } from './pasos'
import { CMS, DIFICULTADES, IMPACTOS, TIPOS_CAMBIO, type Actual, type Analisis, type ContenidoPorPaso, type Contexto, type Contramedidas, type Meta } from './tipos'
import { booleano, corto, esUuid, fechaONull, largo, lista, objeto, texto } from './texto'

export const TOPES = { generales: 10, flujo: 20, metricas: 10, propuestas: 12 } as const

export type OpcionesNormalizar = { kpiIds?: ReadonlySet<string> }

function enumerado<T extends string>(v: unknown, valores: readonly T[], porDefecto: T): T {
  return typeof v === 'string' && (valores as readonly string[]).includes(v) ? (v as T) : porDefecto
}

export function normalizarContexto(raw: unknown, op: OpcionesNormalizar = {}): Contexto {
  const o = objeto(raw)
  const f = objeto(o.flujo)
  return {
    descripcion: largo(o.descripcion),
    generales: lista(o.generales, TOPES.generales, x => {
      const g = objeto(x)
      return { icono: esIcono(g.icono) ? g.icono : '📊', etiqueta: corto(g.etiqueta), valor: corto(g.valor) }
    }),
    flujo: {
      inicio: typeof f.inicio === 'string' ? corto(f.inicio) : 'Inicio',
      actividades: lista(f.actividades, TOPES.flujo, x => {
        const a = objeto(x)
        // esUuid acepta mayúsculas y Postgres emite minúsculas: comparar contra el Set en minúsculas.
        const kpiId = esUuid(a.kpiId) && (!op.kpiIds || op.kpiIds.has(a.kpiId.toLowerCase())) ? a.kpiId.toLowerCase() : null
        return { etiqueta: corto(a.etiqueta), kpiId }
      }),
      fin: typeof f.fin === 'string' ? corto(f.fin) : 'Fin',
    },
  }
}

export function normalizarActual(raw: unknown): Actual {
  const o = objeto(raw)
  return {
    metricas: lista(o.metricas, TOPES.metricas, x => {
      const m = objeto(x)
      return { etiqueta: corto(m.etiqueta), valor: corto(m.valor), unidad: corto(m.unidad), dolor: largo(m.dolor) }
    }),
    flujo: lista(o.flujo, TOPES.flujo, x => {
      const a = objeto(x)
      return { etiqueta: corto(a.etiqueta), problema: booleano(a.problema) }
    }),
  }
}

export function normalizarMeta(raw: unknown): Meta {
  const o = objeto(raw)
  return { objetivo: largo(o.objetivo), fecha: fechaONull(o.fecha) }
}

export function normalizarContramedidas(raw: unknown): Contramedidas {
  const o = objeto(raw)
  const t = objeto(o.titulos)
  const titulos: Contramedidas['titulos'] = {}
  for (const cm of CMS) if (typeof t[cm] === 'string') titulos[cm] = corto(t[cm])
  return {
    titulos,
    propuestas: lista(o.propuestas, TOPES.propuestas, x => {
      const p = objeto(x)
      return {
        id: texto(p.id, 20),
        nombre: corto(p.nombre),
        resultado: corto(p.resultado),
        dificultad: enumerado(p.dificultad, DIFICULTADES, 'Media'),
        impacto: enumerado(p.impacto, IMPACTOS, 'Medio'),
        cm: enumerado(p.cm, CMS, 'C1'),
        alPlan: booleano(p.alPlan),
      }
    }),
    flujoFuturo: lista(o.flujoFuturo, TOPES.flujo, x => {
      const a = objeto(x)
      return { etiqueta: corto(a.etiqueta), cambio: enumerado(a.cambio, TIPOS_CAMBIO, 'igual') }
    }),
  }
}

export function normalizarPaso<P extends PasoContenido>(paso: P, raw: unknown, op: OpcionesNormalizar = {}): ContenidoPorPaso[P] {
  const porPaso: { [K in PasoContenido]: () => ContenidoPorPaso[K] } = {
    1: () => normalizarContexto(raw, op),
    2: () => normalizarActual(raw),
    3: () => normalizarMeta(raw),
    4: () => normalizarAnalisis(raw),
    5: () => normalizarContramedidas(raw),
  }
  return porPaso[paso]()
}

export function contenidoVacio<P extends PasoContenido>(paso: P): ContenidoPorPaso[P] {
  return normalizarPaso(paso, {})
}

const lleno = (s: string) => s.trim() !== ''

/** ¿Hay algo escrito? Decide el paso de `todo` a `wip` (decisión 6). Los KPIs (tabla) no cuentan aquí. */
export function tieneContenido<P extends PasoContenido>(paso: P, contenido: ContenidoPorPaso[P]): boolean {
  const c = contenido as ContenidoPorPaso[PasoContenido]
  switch (paso) {
    case 1: { const x = c as Contexto; return lleno(x.descripcion) || x.generales.length > 0 || x.flujo.actividades.length > 0 }
    case 2: { const x = c as Actual; return x.metricas.length > 0 || x.flujo.length > 0 }
    case 3: { const x = c as Meta; return lleno(x.objetivo) || x.fecha !== null }
    case 4: return (c as Analisis).herramientas.length > 0
    default: { const x = c as Contramedidas; return x.propuestas.length > 0 || x.flujoFuturo.length > 0 || Object.values(x.titulos).some(t => !!t && lleno(t)) }
  }
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/normalizar.test.ts` → PASS. Run `npx tsc --noEmit` → sin errores.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/normalizar.ts tests/a3/normalizar.test.ts
git commit -m "feat(editor-a3): normalizadores de los pasos 1, 2, 3 y 5

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.6: Matriz PICK y Pareto (`pick.ts`, `pareto.ts`)

**Files:** Create `lib/a3/pick.ts`, `lib/a3/pareto.ts` · Test `tests/a3/pick-pareto.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { agruparPorContramedida, categoriaPick, contramedidasAgregadas, contramedidasAlPlan, contramedidasRetiradas, posicionPick, tituloContramedida } from '@/lib/a3/pick'
import { calcularPareto } from '@/lib/a3/pareto'
import type { Propuesta } from '@/lib/a3/tipos'

const p = (id: string, cm: Propuesta['cm'], alPlan: boolean): Propuesta =>
  ({ id, nombre: id, resultado: '', dificultad: 'Baja', impacto: 'Alto', cm, alPlan })

describe('PICK (proto:1473)', () => {
  it.each([
    ['Baja', 'Alto', 'Implementar'], ['Media', 'Medio', 'Implementar'], ['Alta', 'Alto', 'Considerar'],
    ['Alta', 'Medio', 'Considerar'], ['Baja', 'Bajo', 'Posible'], ['Media', 'Bajo', 'Posible'], ['Alta', 'Bajo', 'Kill'],
  ] as const)('dificultad %s + impacto %s → %s', (dificultad, impacto, esperado) => {
    expect(categoriaPick({ dificultad, impacto })).toBe(esperado)
  })
  it('posición en %', () => {
    expect(posicionPick({ dificultad: 'Alta', impacto: 'Alto' })).toEqual({ x: 80, y: 20 })
  })
  it('contramedidas al plan (misma regla que el SQL)', () => {
    expect(contramedidasAlPlan([p('P1', 'C3', true), p('M1', 'C1', true), p('T1', 'C2', false), p('P2', 'C1', true)])).toEqual(['C1', 'C3'])
  })
  it('contramedidas que un cambio retira del plan', () => {
    expect(contramedidasRetiradas([p('P1', 'C1', true), p('T1', 'C2', true)], [p('P1', 'C1', false), p('T1', 'C2', true)])).toEqual(['C1'])
    expect(contramedidasRetiradas([p('P1', 'C1', true), p('M1', 'C1', true)], [p('P1', 'C1', false), p('M1', 'C1', true)])).toEqual([])
    expect(contramedidasRetiradas([p('P1', 'C1', true)], [p('P1', 'C4', true)])).toEqual(['C1'])
  })
  it('contramedidas que un cambio mete al plan', () => {
    expect(contramedidasAgregadas([p('P1', 'C1', false)], [p('P1', 'C1', true)])).toEqual(['C1'])
    expect(contramedidasAgregadas([p('P1', 'C1', true)], [p('P1', 'C1', true), p('T1', 'C2', true)])).toEqual(['C2'])
    expect(contramedidasAgregadas([p('P1', 'C1', true)], [p('P1', 'C4', true)])).toEqual(['C4'])
    expect(contramedidasAgregadas([p('P1', 'C1', true), p('M1', 'C1', true)], [p('P1', 'C1', false), p('M1', 'C1', true)])).toEqual([])
  })
  it('título por defecto (mismo recorte que el SQL) y agrupado por contramedida', () => {
    expect(tituloContramedida({ C1: '  ' }, 'C1')).toBe('Contramedida C1')
    expect(tituloContramedida({ C1: '\u00a0\t' }, 'C1')).toBe('Contramedida C1')
    expect(tituloContramedida({ C2: '  Poka-yoke\n' }, 'C2')).toBe('Poka-yoke')
    expect(tituloContramedida({ C1: '\u00a0' }, 'C1')).toBe('Contramedida C1')
    expect(tituloContramedida({ C3: '\u00a0Kanban\u00a0' }, 'C3')).toBe('Kanban')
    expect(tituloContramedida({ C4: '\u2003Andon' }, 'C4')).toBe('\u2003Andon') // como btrim: solo esos cinco
    const g = agruparPorContramedida({ titulos: { C1: 'Estandarizar' }, propuestas: [p('P1', 'C1', true), p('T1', 'C3', false), p('M1', 'C1', true)], flujoFuturo: [] })
    expect(g.map(x => [x.cm, x.titulo, x.propuestas.map(y => y.indice)])).toEqual([['C1', 'Estandarizar', [0, 2]], ['C3', 'Contramedida C3', [1]]])
  })
})

describe('Pareto (proto:1760-1771)', () => {
  const filas = [
    { causa: 'Criterio de captura', n: 54 }, { causa: 'Fecha / referencia errónea', n: 38 }, { causa: 'Tipo de cambio', n: 22 },
    { causa: 'Duplicados', n: 18 }, { causa: 'Otros', n: 14 },
  ]
  it('ordena, acumula y marca vitales (acumulado previo < 80 %)', () => {
    const r = calcularPareto([...filas].reverse())
    expect(r.total).toBe(146)
    expect(r.barras.map(b => b.causa)).toEqual(filas.map(f => f.causa))
    expect(r.barras.map(b => b.vital)).toEqual([true, true, true, true, false])
    expect(r.barras[4].acumulado).toBeCloseTo(100)
    expect(r.resumen).toBe('4 causas (Criterio de captura y Fecha / referencia errónea) explican el 90% de los casos. Concentra ahí las contramedidas.')
  })
  it('sin frecuencias', () => {
    const r = calcularPareto([{ causa: 'A', n: null }, { causa: 'B', n: 0 }])
    expect(r).toEqual({ total: 0, barras: [], resumen: 'Captura las frecuencias para ver las pocas causas vitales.' })
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/pick-pareto.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/pick.ts`:

```ts
// Matriz PICK del paso 5 (spec §7.1) y agrupación por contramedida.
import { CMS, type Cm, type Contramedidas, type Dificultad, type Impacto, type Propuesta } from './tipos'

export type CategoriaPick = 'Implementar' | 'Considerar' | 'Posible' | 'Kill'

/** Regla del prototipo (pickCat, proto:1473). */
export function categoriaPick(p: { dificultad: Dificultad; impacto: Impacto }): CategoriaPick {
  const alto = p.impacto === 'Alto' || p.impacto === 'Medio'
  const facil = p.dificultad === 'Baja' || p.dificultad === 'Media'
  if (alto && facil) return 'Implementar'
  if (alto) return 'Considerar'
  if (facil) return 'Posible'
  return 'Kill'
}

const X: Record<Dificultad, number> = { Baja: 20, Media: 50, Alta: 80 }
const Y: Record<Impacto, number> = { Alto: 20, Medio: 50, Bajo: 80 }
/** Posición en la matriz, en % (x = dificultad, y = impacto; arriba = impacto alto). */
export function posicionPick(p: { dificultad: Dificultad; impacto: Impacto }): { x: number; y: number } {
  return { x: X[p.dificultad], y: Y[p.impacto] }
}

export const COLOR_PICK: Record<CategoriaPick, string> = {
  Implementar: 'var(--color-estado-bien)',
  Considerar: 'var(--color-estado-alerta-texto)',
  Posible: 'var(--color-sugerencia-ia)',
  Kill: 'var(--color-estado-mal)',
}

/** Contramedidas que pasan al plan: la misma regla que a3_guardar_paso en SQL (§4.3). */
export function contramedidasAlPlan(propuestas: readonly Propuesta[]): Cm[] {
  return CMS.filter(cm => propuestas.some(p => p.alPlan && p.cm === cm))
}

/** Contramedidas que un cambio de propuestas sacaría del plan (para pedir confirmación, spec §5.5). */
export function contramedidasRetiradas(antes: readonly Propuesta[], despues: readonly Propuesta[]): Cm[] {
  const quedan = new Set(contramedidasAlPlan(despues))
  return contramedidasAlPlan(antes).filter(cm => !quedan.has(cm))
}

/** Las que ENTRARÍAN al plan: con línea base hay que justificarlas (§4.3). */
export function contramedidasAgregadas(antes: readonly Propuesta[], despues: readonly Propuesta[]): Cm[] {
  const habia = new Set(contramedidasAlPlan(antes))
  return contramedidasAlPlan(despues).filter(cm => !habia.has(cm))
}

/** MISMO recorte que a3_guardar_paso en SQL: btrim(x, E' \t\n\r\u00A0'). No usar .trim() (quita más). */
const RECORTE = /^[ \t\n\r\u00a0]+|[ \t\n\r\u00a0]+$/g

export function tituloContramedida(titulos: Contramedidas['titulos'], cm: Cm): string {
  return (titulos[cm] ?? '').replace(RECORTE, '') || `Contramedida ${cm}`
}

export type GrupoContramedida = { cm: Cm; titulo: string; propuestas: { propuesta: Propuesta; indice: number }[] }

export function agruparPorContramedida(c: Contramedidas): GrupoContramedida[] {
  return CMS.map(cm => ({
    cm,
    titulo: tituloContramedida(c.titulos, cm),
    propuestas: c.propuestas.map((propuesta, indice) => ({ propuesta, indice })).filter(x => x.propuesta.cm === cm),
  })).filter(g => g.propuestas.length > 0)
}
```

- [ ] **Step 4: Implementar** `lib/a3/pareto.ts`:

```ts
// Pareto del paso 4 (spec §7.2), portado de proto:1760-1771.
import type { DatosPareto } from './tipos'

export type BarraPareto = { causa: string; n: number; pct: number; acumulado: number; vital: boolean }
export type ResultadoPareto = { total: number; barras: BarraPareto[]; resumen: string }

export function calcularPareto(filas: DatosPareto['filas']): ResultadoPareto {
  const validas = filas.map(f => ({ causa: f.causa.trim(), n: f.n ?? 0 })).filter(f => f.n > 0)
  const total = validas.reduce((a, f) => a + f.n, 0)
  const orden = [...validas].sort((a, b) => b.n - a.n) // sort estable: los empates conservan el orden de entrada
  let acum = 0
  const barras = orden.map(f => {
    const previo = acum
    acum += f.n
    return {
      causa: f.causa || '—',
      n: f.n,
      pct: total ? (f.n / total) * 100 : 0,
      acumulado: total ? (acum / total) * 100 : 0,
      vital: total > 0 && previo / total < 0.8,
    }
  })
  const vitales = barras.filter(b => b.vital)
  const resumen = vitales.length
    ? `${vitales.length} causa${vitales.length > 1 ? 's' : ''} (${vitales.slice(0, 2).map(b => b.causa).join(' y ')}) explican el ${Math.round(vitales[vitales.length - 1].acumulado)}% de los casos. Concentra ahí las contramedidas.`
    : 'Captura las frecuencias para ver las pocas causas vitales.'
  return { total, barras, resumen }
}
```

- [ ] **Step 5:** Run `npx vitest run tests/a3/pick-pareto.test.ts` → PASS.
- [ ] **Step 6: Commit**

```bash
git add lib/a3/pick.ts lib/a3/pareto.ts tests/a3/pick-pareto.test.ts
git commit -m "feat(editor-a3): matriz PICK y Pareto

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.7: Métricas del VSM (`vsm.ts`)

**Files:** Create `lib/a3/vsm.ts` · Test `tests/a3/vsm.test.ts`

- [ ] **Step 1: Test que falla** (datos del estado actual y futuro de proto:1247-1262):

```ts
import { describe, it, expect } from 'vitest'
import { compararVsm, metricasVsm, tieneDatosVsm, umbralCa, umbralDisp } from '@/lib/a3/vsm'
import type { EtapaVsm } from '@/lib/a3/tipos'

const e = (nombre: string, ct: number, espera: number): EtapaVsm => ({ nombre, ct, co: null, disp: null, espera, ca: null, cuello: false })
const ACTUAL = [e('Descarga', 15, 0.5), e('Captura', 40, 1), e('Cuadre', 55, 1.5), e('Ajuste', 35, 0.5), e('Cierre', 20, 0)]
const FUTURO = [e('Descarga', 10, 0.2), e('Captura', 30, 0.5), e('Cuadre', 15, 0.3), e('Cierre', 18, 0)]

describe('VSM (vsmMetrics, proto:1689; jornada de 8 h)', () => {
  it('estado actual del prototipo', () => {
    const m = metricasVsm(ACTUAL)
    expect(m.procMin).toBe(165)
    expect(m.esperaD).toBeCloseTo(3.5)
    expect(m.procH).toBeCloseTo(2.75)
    expect(m.leadD).toBeCloseTo(3.84375)
    expect(m.flujo).toBeCloseTo(8.943, 2)
  })
  it('compara actual contra futuro', () => {
    const c = compararVsm(metricasVsm(ACTUAL), metricasVsm(FUTURO))
    expect(c.dLead).toBeCloseTo(1.152083 - 3.84375, 4)
    expect(c.dFlujo).toBeGreaterThan(0)
    expect(c.dProc).toBeCloseTo(73 / 60 - 2.75, 4)
  })
  it('sin etapas: todo en cero', () => {
    expect(metricasVsm([])).toEqual({ procMin: 0, esperaD: 0, procH: 0, leadD: 0, flujo: 0 })
  })
  it('tieneDatosVsm', () => {
    expect(tieneDatosVsm([{ ...e('', 0, 0), ct: null, espera: null }])).toBe(false)
    expect(tieneDatosVsm([{ ...e('Cuadre', 0, 0), ct: null, espera: null }])).toBe(true)
  })
  it('umbrales de color del prototipo', () => {
    expect([90, 80, 50, null, 0].map(umbralCa)).toEqual(['bien', 'alerta', 'mal', 'sin_dato', 'sin_dato'])
    expect([96, 90, 70, null].map(umbralDisp)).toEqual(['bien', 'alerta', 'mal', 'sin_dato'])
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/vsm.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/vsm.ts`:

```ts
// Métricas del Value Stream Map (spec §7.2), portadas de vsmMetrics (proto:1689).
import type { EtapaVsm } from './tipos'

export const HORAS_JORNADA = 8
export const MINUTOS_DIA = 60 * HORAS_JORNADA

export type MetricasVsm = { procMin: number; esperaD: number; procH: number; leadD: number; flujo: number }

export function metricasVsm(etapas: readonly EtapaVsm[]): MetricasVsm {
  const procMin = etapas.reduce((a, e) => a + (e.ct ?? 0), 0)
  const esperaD = etapas.reduce((a, e) => a + (e.espera ?? 0), 0)
  const procH = procMin / 60
  const leadD = esperaD + procMin / MINUTOS_DIA
  const flujo = leadD > 0 ? (procH / (leadD * HORAS_JORNADA)) * 100 : 0
  return { procMin, esperaD, procH, leadD, flujo }
}

/** vsmHasData (proto:1690). */
export function tieneDatosVsm(etapas: readonly EtapaVsm[]): boolean {
  return etapas.some(e => (e.ct ?? 0) > 0 || (e.espera ?? 0) > 0 || e.nombre.trim() !== '')
}

export type Umbral = 'bien' | 'alerta' | 'mal' | 'sin_dato'

export function umbralCa(v: number | null): Umbral {
  if (v === null || !(v > 0)) return 'sin_dato'
  return v >= 85 ? 'bien' : v >= 75 ? 'alerta' : 'mal'
}
export function umbralDisp(v: number | null): Umbral {
  if (v === null || !(v > 0)) return 'sin_dato'
  return v >= 95 ? 'bien' : v >= 85 ? 'alerta' : 'mal'
}

export const COLOR_UMBRAL: Record<Umbral, string> = {
  bien: 'var(--color-estado-bien)',
  alerta: 'var(--color-estado-alerta-texto)',
  mal: 'var(--color-estado-mal)',
  sin_dato: 'var(--color-apagado)',
}

export type ComparacionVsm = { dLead: number; dFlujo: number; dProc: number }
export function compararVsm(actual: MetricasVsm, futuro: MetricasVsm): ComparacionVsm {
  return { dLead: futuro.leadD - actual.leadD, dFlujo: futuro.flujo - actual.flujo, dProc: futuro.procH - actual.procH }
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/vsm.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/vsm.ts tests/a3/vsm.test.ts
git commit -m "feat(editor-a3): métricas del VSM

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.8: Gantt, semáforo y pesos (`plan.ts`)

**Files:** Create `lib/a3/plan.ts` · Test `tests/a3/plan.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { barraGantt, diasEntre, marcasGantt, rangoGantt, semaforoAccion, sumaPesos, sumarDias } from '@/lib/a3/plan'

describe('fechas', () => {
  it('sumarDias y diasEntre en días de calendario', () => {
    expect(sumarDias('2026-06-30', 2)).toBe('2026-07-02')
    expect(diasEntre('2026-06-04', '2026-06-30')).toBe(26)
  })
})

describe('Gantt (spec §7.4)', () => {
  it('rango: menor − 2 días a mayor + 4; sin fechas, hoy a hoy + 30', () => {
    expect(rangoGantt(['2026-06-06', null, '2026-06-26', '2026-06-10'], '2026-06-20')).toEqual({ desde: '2026-06-04', hasta: '2026-06-30', dias: 26 })
    expect(rangoGantt([], '2026-06-20')).toEqual({ desde: '2026-06-20', hasta: '2026-07-20', dias: 30 })
  })
  it('barra en px según zoom; ancho mínimo 0,6 días; sin fechas, null', () => {
    const r = { desde: '2026-06-04', hasta: '2026-06-30', dias: 26 }
    expect(barraGantt('2026-06-06', '2026-06-16', r, 'sem')).toEqual({ left: 24, width: 120 })
    expect(barraGantt('2026-06-06', '2026-06-06', r, 'dias')).toEqual({ left: 68, width: 34 * 0.6 })
    expect(barraGantt(null, '2026-06-06', r, 'mes')).toBeNull()
  })
  it('marcas del eje', () => {
    expect(marcasGantt({ desde: '2026-06-04', hasta: '2026-07-10', dias: 36 }, 'mes').map(m => m.etiqueta)).toEqual(["jul '26"])
    expect(marcasGantt({ desde: '2026-06-04', hasta: '2026-06-20', dias: 16 }, 'sem')).toEqual([
      { left: 0, etiqueta: '4 jun' }, { left: 84, etiqueta: '11 jun' }, { left: 168, etiqueta: '18 jun' },
    ])
    expect(marcasGantt({ desde: '2026-06-04', hasta: '2026-06-06', dias: 2 }, 'dias').map(m => m.etiqueta)).toEqual(['4', '5', '6'])
  })
})

describe('semáforo (spec §7.5)', () => {
  const hoy = '2026-06-20'
  it.each([
    [{ estado: 'todo', inicio: '2026-06-20' }, 'verde', 0],
    [{ estado: 'todo', inicio: '2026-06-19' }, 'amarillo', 1],
    [{ estado: null, inicio: '2026-06-18' }, 'amarillo', 2],
    [{ estado: 'todo', inicio: '2026-06-17' }, 'rojo', 3],
    [{ estado: 'doing', inicio: '2026-06-01' }, 'verde', 0],
    [{ estado: 'todo', inicio: null }, 'verde', 0],
    [{ estado: 'todo', inicio: '2026-06-25' }, 'verde', 0],
  ] as const)('%o → %s', (accion, color, diasAtraso) => {
    expect(semaforoAccion(accion, hoy)).toEqual({ color, diasAtraso })
  })
  it('sumaPesos: los nulos cuentan 0', () => {
    expect(sumaPesos([30, null, 40])).toBe(70)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/plan.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/plan.ts`:

```ts
// Gantt y semáforo del paso 6 (spec §7.4–§7.5). Fechas = días de calendario 'YYYY-MM-DD'; "hoy" lo
// resuelve quien llama con diaDelNegocio (America/Bogota).

const DIA = 86_400_000
const ms = (f: string) => Date.parse(`${f}T00:00:00Z`)
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export function sumarDias(f: string, n: number): string {
  return new Date(ms(f) + n * DIA).toISOString().slice(0, 10)
}
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((ms(hasta) - ms(desde)) / DIA)
}
export function etiquetaDia(f: string): string {
  const d = new Date(ms(f))
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`
}

export type Zoom = 'mes' | 'sem' | 'dias'
export const PX_POR_DIA: Record<Zoom, number> = { mes: 4, sem: 12, dias: 34 }
export type RangoGantt = { desde: string; hasta: string; dias: number }

export function rangoGantt(fechas: readonly (string | null)[], hoy: string): RangoGantt {
  const f = fechas.filter((x): x is string => !!x).sort()
  const desde = f.length ? sumarDias(f[0], -2) : hoy
  const hasta = f.length ? sumarDias(f[f.length - 1], 4) : sumarDias(hoy, 30)
  return { desde, hasta, dias: diasEntre(desde, hasta) }
}

export function xGantt(f: string, r: RangoGantt, zoom: Zoom): number {
  return diasEntre(r.desde, f) * PX_POR_DIA[zoom]
}
export function anchoGantt(r: RangoGantt, zoom: Zoom): number {
  return r.dias * PX_POR_DIA[zoom]
}
export function barraGantt(inicio: string | null, fin: string | null, r: RangoGantt, zoom: Zoom): { left: number; width: number } | null {
  if (!inicio || !fin) return null
  return { left: xGantt(inicio, r, zoom), width: Math.max(diasEntre(inicio, fin), 0.6) * PX_POR_DIA[zoom] }
}

/** Marcas del eje (buildTicks, proto:1431): meses, lunes cada 7 días desde el inicio, o días. */
export function marcasGantt(r: RangoGantt, zoom: Zoom): { left: number; etiqueta: string }[] {
  const out: { left: number; etiqueta: string }[] = []
  if (zoom === 'mes') {
    const d0 = new Date(ms(r.desde))
    let y = d0.getUTCFullYear()
    let m = d0.getUTCMonth()
    for (;;) {
      const f = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
      if (f > r.hasta) break
      if (f >= r.desde) out.push({ left: xGantt(f, r, zoom), etiqueta: `${MESES[m]} '${String(y).slice(2)}` })
      m++
      if (m === 12) { m = 0; y++ }
    }
    return out
  }
  const salto = zoom === 'sem' ? 7 : 1
  for (let f = r.desde; f <= r.hasta; f = sumarDias(f, salto)) {
    out.push({ left: xGantt(f, r, zoom), etiqueta: zoom === 'sem' ? etiquetaDia(f) : String(new Date(ms(f)).getUTCDate()) })
  }
  return out
}

export type Semaforo = 'verde' | 'amarillo' | 'rojo'

/** Acción no iniciada (estado todo o nulo) cuyo inicio ya pasó: 1–2 días amarillo, 3+ rojo. */
export function semaforoAccion(a: { estado: string | null; inicio: string | null }, hoy: string): { color: Semaforo; diasAtraso: number } {
  const noIniciada = a.estado === null || a.estado === 'todo'
  if (!noIniciada || !a.inicio || a.inicio > hoy) return { color: 'verde', diasAtraso: 0 }
  const d = diasEntre(a.inicio, hoy)
  return { color: d >= 3 ? 'rojo' : d >= 1 ? 'amarillo' : 'verde', diasAtraso: d }
}

export const COLOR_SEMAFORO: Record<Semaforo, string> = {
  verde: 'var(--color-estado-bien)',
  amarillo: 'var(--color-estado-alerta)',
  rojo: 'var(--color-estado-mal)',
}

export function sumaPesos(pesos: readonly (number | null)[]): number {
  return pesos.reduce<number>((a, p) => a + (p ?? 0), 0)
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/plan.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/plan.ts tests/a3/plan.test.ts
git commit -m "feat(editor-a3): Gantt, semáforo y pesos del plan

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.9: Estado de un KPI (`kpi.ts`)

**Files:** Create `lib/a3/kpi.ts` · Test `tests/a3/kpi.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { estadoKpi } from '@/lib/a3/kpi'

describe('estadoKpi (spec §7.6)', () => {
  it.each([
    [[5], 8, true, 'sin_datos'],
    [[11, 10.6, 9.8, 8.2], 11, true, 'mejora'],
    [[11, 8, 9], 11, true, 'alerta'],          // mejor que la base pero retrocede
    [[11, 9, 9], 11, true, 'alerta'],          // estancada
    [[11, 11], 11, true, 'alerta'],            // igual a la base
    [[84, 80], 84, false, 'deterioro'],        // mejor alta y baja
    [[0, 20, 38, 72], 0, false, 'mejora'],
    [[10, 12], null, true, 'deterioro'],       // sin base: referencia = primera medición
  ] as const)('%o base %s mejorBaja %s → %s', (serie, base, mejorBaja, esperado) => {
    expect(estadoKpi([...serie], base, mejorBaja)).toBe(esperado)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/kpi.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/kpi.ts`:

```ts
// Estado de un KPI en el paso 7 (spec §7.6).
import { deltaFavorable } from '../data/metrics'

export type EstadoKpi = 'mejora' | 'alerta' | 'deterioro' | 'sin_datos'

export function estadoKpi(serie: readonly number[], base: number | null, mejorBaja: boolean): EstadoKpi {
  if (serie.length < 2) return 'sin_datos'
  const ref = base ?? serie[0]
  const ultimo = serie[serie.length - 1]
  const mejor = (a: number, b: number) => (mejorBaja ? a < b : a > b)
  if (mejor(ref, ultimo)) return 'deterioro'
  if (mejor(ultimo, ref) && deltaFavorable(serie.slice(-2), mejorBaja)) return 'mejora'
  return 'alerta'
}

export const ESTADO_KPI: Record<EstadoKpi, { etiqueta: string; color: string }> = {
  mejora: { etiqueta: 'Mejora', color: 'var(--color-estado-bien)' },
  alerta: { etiqueta: 'Alerta', color: 'var(--color-estado-alerta-texto)' },
  deterioro: { etiqueta: 'Deterioro', color: 'var(--color-estado-mal)' },
  sin_datos: { etiqueta: 'Sin datos', color: 'var(--color-apagado)' },
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/kpi.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/kpi.ts tests/a3/kpi.test.ts
git commit -m "feat(editor-a3): estado de KPI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.10: Geometrías de los diagramas (`geometria.ts`)

**Files:** Create `lib/a3/geometria.ts` · Test `tests/a3/geometria.test.ts`

Portadas del prototipo: `geom` (proto:1474), `paretoGeom` (proto:1705), `fishGeom` (proto:1714),
`vsmTimeline` (proto:1722). Los `viewBox` de los componentes que las pintan son los del prototipo:
serie `0 0 300 84` (proto:1159), Pareto `0 0 680 198` (proto:249), Ishikawa `0 0 600 300` (proto:303),
línea VSM `0 0 720 78` (proto:450).

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { geometriaIshikawa, geometriaLineaVsm, geometriaPareto, geometriaSerie } from '@/lib/a3/geometria'
import { calcularPareto } from '@/lib/a3/pareto'
import { CATEGORIAS_6M } from '@/lib/a3/catalogo'
import type { EtapaVsm } from '@/lib/a3/tipos'

describe('geometrías', () => {
  it('serie de KPI: puntos dentro del área y línea de meta', () => {
    const g = geometriaSerie([8.6, 8.2, 7.4, 6.5, 5.8, 5.1], 3)!
    const pts = g.puntos.split(' ').map(p => p.split(',').map(Number))
    expect(pts).toHaveLength(6)
    expect(pts[0][0]).toBe(8)
    expect(pts[5][0]).toBe(292)
    for (const [, y] of pts) { expect(y).toBeGreaterThanOrEqual(12); expect(y).toBeLessThanOrEqual(70) }
    expect(g.metaY!).toBeGreaterThan(pts[5][1])  // la meta (3) está por debajo del último valor (5,1)
    expect(g.area.endsWith('L292,82 L8,82 Z')).toBe(true)
    expect(g.ultimo).toEqual({ x: 292, y: pts[5][1] })
    expect(geometriaSerie([], 3)).toBeNull()
    expect(geometriaSerie([4, 4], null)!.metaY).toBeNull()
  })

  it('Pareto: una barra por causa, curva acumulada creciente, línea del 80 %', () => {
    const { barras } = calcularPareto([
      { causa: 'Criterio de captura', n: 54 }, { causa: 'Fecha / referencia errónea', n: 38 }, { causa: 'Tipo de cambio', n: 22 },
      { causa: 'Duplicados', n: 18 }, { causa: 'Otros', n: 14 },
    ])
    const g = geometriaPareto(barras)
    expect(g.rects).toHaveLength(5)
    expect(g.rects[0].h).toBeCloseTo(158)
    expect(g.rects[1].etiqueta).toBe('Fecha / refer…')
    const cumY = g.rects.map(r => r.cumY)
    for (let i = 1; i < cumY.length; i++) expect(cumY[i]).toBeLessThan(cumY[i - 1])
    expect(g.y80).toBeCloseTo(45.6)
  })

  it('Ishikawa: 6 espinas, 3 arriba y 3 abajo, hasta 3 causas no vacías', () => {
    const g = geometriaIshikawa({
      efecto: 'E', conclusion: '',
      categorias: CATEGORIAS_6M.map((nombre, i) => ({ nombre, causas: i === 0 ? ['a', '', 'b', 'c', 'd'] : [''] })),
    })
    expect(g.espinas).toHaveLength(6)
    expect(g.espinas.slice(0, 3).every(e => e.y2 === 64)).toBe(true)
    expect(g.espinas.slice(3).every(e => e.y2 === 236)).toBe(true)
    expect(g.espinas[0].causas.map(c => c.texto)).toEqual(['a', 'b', 'c'])
    expect(g.espinas[1].causas).toEqual([])
  })

  it('línea del VSM: alterna proceso (abajo) y espera (arriba)', () => {
    const e = (ct: number, espera: number): EtapaVsm => ({ nombre: 'x', ct, co: null, disp: null, espera, ca: null, cuello: false })
    const g = geometriaLineaVsm([e(15, 0.5), e(40, 1), e(55, 1.5)])
    expect(g.segmentos.map(s => [s.tipo, s.etiqueta])).toEqual([
      ['proceso', '15m'], ['espera', '1 d'], ['proceso', '40m'], ['espera', '1,5 d'], ['proceso', '55m'],
    ])
    expect(g.trazo.startsWith('M14.0,52')).toBe(true)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/geometria.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/geometria.ts`:

```ts
// Geometría de los diagramas (spec §7.3), portada del prototipo. Los componentes solo pintan SVG.
import type { BarraPareto } from './pareto'
import type { DatosIshikawa, EtapaVsm } from './tipos'
import { formatoDecimal } from './texto'
import { MINUTOS_DIA } from './vsm'

export type GeometriaSerie = { puntos: string; area: string; metaY: number | null; ultimo: { x: number; y: number } }

/** Tarjeta de KPI (geom, proto:1474). viewBox 0 0 300 84. */
export function geometriaSerie(serie: readonly number[], meta: number | null): GeometriaSerie | null {
  if (serie.length === 0) return null
  const todos = meta === null ? [...serie] : [...serie, meta]
  const lo = Math.min(...todos)
  const hi = Math.max(...todos)
  const pad = (hi - lo) * 0.18 || 1
  const min = lo - pad
  const max = hi + pad
  const x0 = 8, x1 = 292, y0 = 12, y1 = 70, H = 82
  const xs = serie.map((_, i) => x0 + (x1 - x0) * (serie.length < 2 ? 0 : i / (serie.length - 1)))
  const y = (v: number) => y1 - (y1 - y0) * ((v - min) / (max - min))
  const ys = serie.map(y)
  const puntos = xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  let area = `M${xs[0].toFixed(1)},${ys[0].toFixed(1)}`
  for (let i = 1; i < xs.length; i++) area += ` L${xs[i].toFixed(1)},${ys[i].toFixed(1)}`
  area += ` L${x1},${H} L${x0},${H} Z`
  const u = xs.length - 1
  return {
    puntos,
    area,
    metaY: meta === null ? null : Number(y(meta).toFixed(1)),
    ultimo: { x: Number(xs[u].toFixed(1)), y: Number(ys[u].toFixed(1)) },
  }
}

export type RectPareto = { x: number; y: number; w: number; h: number; cx: number; cumY: number; etiqueta: string; vital: boolean; n: number; acumulado: number }

/** Pareto (paretoGeom, proto:1705). viewBox 0 0 680 198. */
export function geometriaPareto(barras: readonly BarraPareto[]) {
  const x0 = 44, x1 = 648, y0 = 14, y1 = 172, H = y1 - y0
  const paso = (x1 - x0) / (barras.length || 1)
  const maxN = barras.reduce((a, b) => Math.max(a, b.n), 0) || 1
  const bw = Math.min(46, paso * 0.6)
  const rects: RectPareto[] = barras.map((b, i) => {
    const cx = x0 + paso * (i + 0.5)
    const h = (b.n / maxN) * H
    return {
      x: cx - bw / 2, y: y1 - h, w: bw, h, cx,
      cumY: y1 - (b.acumulado / 100) * H,
      etiqueta: b.causa.length > 14 ? `${b.causa.slice(0, 13)}…` : b.causa,
      vital: b.vital, n: b.n, acumulado: Math.round(b.acumulado),
    }
  })
  return { rects, curva: rects.map(r => `${r.cx.toFixed(1)},${r.cumY.toFixed(1)}`).join(' '), y80: y1 - 0.8 * H, x0, x1, y0, y1 }
}

/** Ishikawa (fishGeom, proto:1714). viewBox 0 0 600 300: espinas 1–3 arriba, 4–6 abajo, 3 causas cada una. */
export function geometriaIshikawa(d: DatosIshikawa) {
  const espinaY = 150
  const cols = [210, 360, 510]
  const espinas = d.categorias.slice(0, 6).map((cat, ci) => {
    const arriba = ci < 3
    const mx = cols[ci % 3]
    const finX = mx - 66
    const finY = arriba ? 64 : 236
    const causas = cat.causas.filter(c => c.trim()).slice(0, 3).map((c, j) => ({
      x: finX - 4, y: arriba ? 86 + j * 15 : 196 + j * 15, texto: c.length > 22 ? `${c.slice(0, 21)}…` : c,
    }))
    return { x1: mx, y1: espinaY, x2: finX, y2: finY, etiquetaX: finX - 6, etiquetaY: arriba ? 54 : 252, nombre: cat.nombre, causas }
  })
  return { espinaY, espinas }
}

export type SegmentoVsm = { tipo: 'proceso' | 'espera'; etiqueta: string; medioX: number; etiquetaY: number }

/** Línea de tiempo del VSM (vsmTimeline, proto:1722). viewBox 0 0 720 78. */
export function geometriaLineaVsm(etapas: readonly EtapaVsm[]): { trazo: string; segmentos: SegmentoVsm[] } {
  const items: { tipo: 'proceso' | 'espera'; min: number; etiqueta: string }[] = []
  etapas.forEach((e, i) => {
    if (i > 0) items.push({ tipo: 'espera', min: (e.espera ?? 0) * MINUTOS_DIA, etiqueta: `${formatoDecimal(e.espera ?? 0)} d` })
    items.push({ tipo: 'proceso', min: e.ct ?? 0, etiqueta: `${formatoDecimal(e.ct ?? 0)}m` })
  })
  const total = items.reduce((a, b) => a + b.min, 0) || 1
  const x0 = 14, x1 = 706, W = x1 - x0, yBajo = 52, yAlto = 18
  let x = x0
  let trazo = ''
  const segmentos: SegmentoVsm[] = []
  items.forEach((it, k) => {
    let w = Math.max(24, (it.min / total) * W)
    if (x + w > x1) w = Math.max(18, x1 - x)
    const y = it.tipo === 'proceso' ? yBajo : yAlto
    trazo += `${k === 0 ? 'M' : ' L'}${x.toFixed(1)},${y} L${(x + w).toFixed(1)},${y}`
    segmentos.push({ tipo: it.tipo, etiqueta: it.etiqueta, medioX: Number((x + w / 2).toFixed(1)), etiquetaY: it.tipo === 'proceso' ? 64 : 12 })
    x += w
  })
  return { trazo, segmentos }
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/geometria.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/geometria.ts tests/a3/geometria.test.ts
git commit -m "feat(editor-a3): geometrías de serie, Pareto, Ishikawa y VSM

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.11: Cola de autoguardado de los pasos 1–5 (`cola-guardado.ts`)

**Files:** Create `lib/a3/cola-guardado.ts` · Test `tests/a3/cola-guardado.test.ts`

Reglas (spec §4.1–§4.2): un guardado en vuelo; lo que llega mientras tanto sale después con el `rev`
nuevo; sin conexión se reintenta **el mismo documento con el mismo id** (así el servidor reconoce un
guardado que ya había entrado) y solo después sale lo más nuevo; en conflicto o bloqueo manda el
servidor y lo pendiente se descarta.

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ColaGuardado, type EstadoGuardado, type OpcionesCola } from '@/lib/a3/cola-guardado'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const ok = (rev: number) => ({ ok: true as const, rev: rev + 1, estado: 'wip' as const })

function armar(enviar: OpcionesCola<string>['enviar']) {
  const estados: EstadoGuardado[] = []
  const reemplazos: [string, number, string][] = []
  let n = 0
  const c = new ColaGuardado<string>(0, {
    enviar, demora: 1000, nuevoId: () => `g${++n}`,
    alCambiarEstado: e => estados.push(e),
    alReemplazar: (d, r, m) => reemplazos.push([d, r, m]),
  })
  return { c, estados, reemplazos }
}

describe('ColaGuardado', () => {
  it('espera la demora y agrupa cambios seguidos en un solo guardado', async () => {
    const enviar = vi.fn(async (_d: string, rev: number) => ok(rev))
    const { c, estados } = armar(enviar)
    c.programar('a'); await tick(500); c.programar('b'); await tick(999)
    expect(enviar).not.toHaveBeenCalled()
    await tick(1)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(enviar).toHaveBeenCalledWith('b', 0, 'g1')
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
    expect(c.rev).toBe(1)
  })

  it('un guardado en vuelo: lo que llega mientras tanto sale después con el rev nuevo', async () => {
    let soltar!: () => void
    const enviar = vi.fn((_d: string, rev: number) => new Promise<ReturnType<typeof ok>>(r => { soltar = () => r(ok(rev)) }))
    const { c } = armar(enviar)
    c.programar('a'); await tick(1000)
    c.programar('b'); await tick(1000)
    expect(enviar).toHaveBeenCalledTimes(1)
    soltar(); await tick(0)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(enviar).toHaveBeenLastCalledWith('b', 1, 'g2')
  })

  it('sin conexión: reintenta el MISMO documento con el MISMO id, luego lo nuevo', async () => {
    let falla = 2
    const enviar = vi.fn(async (_d: string, rev: number) => {
      if (falla-- > 0) throw new TypeError('fetch failed')
      return ok(rev)
    })
    const { c, estados } = armar(enviar)
    c.programar('a'); await tick(1000)
    expect(estados.at(-1)).toEqual({ estado: 'sin_conexion' })
    c.programar('b')
    await tick(1000); await tick(2000)
    expect(enviar.mock.calls.map(x => [x[0], x[2]])).toEqual([['a', 'g1'], ['a', 'g1'], ['a', 'g1'], ['b', 'g2']])
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('conflicto: descarta lo pendiente y entrega el documento del servidor', async () => {
    const enviar = vi.fn(async () => ({ ok: false as const, motivo: 'conflicto' as const, rev: 9, documento: 'servidor', mensaje: 'M' }))
    const { c, reemplazos, estados } = armar(enviar)
    c.programar('a'); await tick(1000)
    expect(reemplazos).toEqual([['servidor', 9, 'M']])
    expect(c.rev).toBe(9)
    expect(c.hayPendientes()).toBe(false)
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('bloqueado se trata igual que conflicto', async () => {
    const enviar = vi.fn(async () => ({ ok: false as const, motivo: 'bloqueado' as const, rev: 3, documento: 'srv', mensaje: 'C1 ya tiene trabajo' }))
    const { c, reemplazos } = armar(enviar)
    await c.ahoraMismo('a')
    expect(reemplazos).toEqual([['srv', 3, 'C1 ya tiene trabajo']])
  })

  it('error del servidor: estado de error; reintentar() reenvía el último documento', async () => {
    let n = 0
    const enviar = vi.fn(async (_d: string, rev: number) =>
      ++n === 1 ? { ok: false as const, motivo: 'error' as const, mensaje: 'x' } : ok(rev))
    const { c, estados } = armar(enviar)
    c.programar('a'); await tick(1000)
    expect(estados.at(-1)).toEqual({ estado: 'error', mensaje: 'x' })
    await c.reintentar()
    expect(enviar).toHaveBeenLastCalledWith('a', 0, 'g2')
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('ahoraMismo no espera la demora y resuelve cuando terminó', async () => {
    const enviar = vi.fn(async (_d: string, rev: number) => ok(rev))
    const { c } = armar(enviar)
    c.programar('a')
    await c.ahoraMismo()
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(c.hayPendientes()).toBe(false)
    await c.ahoraMismo('z')
    expect(enviar).toHaveBeenLastCalledWith('z', 1, 'g2')
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/cola-guardado.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/cola-guardado.ts`:

```ts
// Cola de autoguardado de un paso con contenido jsonb (spec §4.1–§4.2). Lógica pura: el hook
// use-autoguardado la conecta con la server action. Misma idea que la cola de Captura, sin importarla.
import type { EstadoPaso } from './pasos'

export type ResultadoEnvio<D> =
  | { ok: true; rev: number; estado: EstadoPaso }
  | { ok: false; motivo: 'conflicto' | 'bloqueado'; rev: number; documento: D; mensaje: string }
  | { ok: false; motivo: 'error'; mensaje: string }

export type EstadoGuardado =
  | { estado: 'guardado' }
  | { estado: 'pendiente' }
  | { estado: 'guardando' }
  | { estado: 'sin_conexion' }
  | { estado: 'error'; mensaje: string }

export interface OpcionesCola<D> {
  enviar(doc: D, rev: number, guardadoId: string): Promise<ResultadoEnvio<D>>
  alCambiarEstado(e: EstadoGuardado): void
  /** Conflicto o bloqueo: el servidor manda; el editor reemplaza su copia y muestra el mensaje. */
  alReemplazar(doc: D, rev: number, mensaje: string): void
  alGuardar?(r: { rev: number; estado: EstadoPaso }): void
  demora?: number
  nuevoId?: () => string
  esperaMaxima?: number
}

export class ColaGuardado<D> {
  private _rev: number
  private pendiente: { doc: D } | null = null
  private vuelo: { doc: D; id: string } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private reintento: ReturnType<typeof setTimeout> | null = null
  private espera = 1000
  private ultimoFallido: { doc: D } | null = null
  private esperando: (() => void)[] = []

  constructor(rev: number, private readonly op: OpcionesCola<D>) {
    this._rev = rev
  }

  get rev() {
    return this._rev
  }

  hayPendientes() {
    return this.pendiente !== null || this.vuelo !== null
  }

  /** Cambio de texto: sale tras `demora` ms sin más cambios. */
  programar(doc: D) {
    this.pendiente = { doc }
    this.op.alCambiarEstado({ estado: 'pendiente' })
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.disparar()
    }, this.op.demora ?? 1000)
  }

  /** Cambio estructural o salida del paso: envía ya (con `doc`, si se pasa) y resuelve al terminar. */
  ahoraMismo(doc?: D): Promise<void> {
    if (doc !== undefined) this.pendiente = { doc }
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    const p = new Promise<void>(res => this.esperando.push(res))
    void this.disparar()
    return p
  }

  /** Tras un error del servidor, vuelve a enviar el último documento que falló. */
  reintentar(): Promise<void> {
    if (!this.pendiente && this.ultimoFallido) this.pendiente = this.ultimoFallido
    return this.ahoraMismo()
  }

  destruir() {
    if (this.timer) clearTimeout(this.timer)
    if (this.reintento) clearTimeout(this.reintento)
  }

  private async disparar(): Promise<void> {
    if (this.vuelo) return // al aterrizar el vuelo actual se envía lo pendiente
    if (!this.pendiente) { this.resolver(); return }
    const id = (this.op.nuevoId ?? (() => crypto.randomUUID()))()
    this.vuelo = { doc: this.pendiente.doc, id }
    this.pendiente = null
    await this.volar()
  }

  private async volar(): Promise<void> {
    const v = this.vuelo!
    this.op.alCambiarEstado({ estado: 'guardando' })
    let r: ResultadoEnvio<D>
    try {
      r = await this.op.enviar(v.doc, this._rev, v.id)
    } catch {
      // Sin conexión: mismo documento y mismo id, para que el servidor reconozca un guardado que ya entró.
      this.op.alCambiarEstado({ estado: 'sin_conexion' })
      this.reintento = setTimeout(() => { this.reintento = null; void this.volar() }, this.espera)
      this.espera = Math.min(this.espera * 2, this.op.esperaMaxima ?? 30_000)
      return
    }
    this.espera = 1000
    this.vuelo = null
    if (r.ok) {
      this._rev = r.rev
      this.ultimoFallido = null
      this.op.alGuardar?.({ rev: r.rev, estado: r.estado })
    } else if (r.motivo === 'error') {
      this.ultimoFallido = { doc: v.doc }
      this.op.alCambiarEstado({ estado: 'error', mensaje: r.mensaje })
      if (!this.pendiente) { this.resolver(); return }
    } else {
      // Conflicto o bloqueo: lo pendiente se escribió sobre una copia vieja y se descarta.
      this._rev = r.rev
      this.pendiente = null
      this.op.alReemplazar(r.documento, r.rev, r.mensaje)
    }
    if (this.pendiente) { await this.disparar(); return }
    this.op.alCambiarEstado({ estado: 'guardado' })
    this.resolver()
  }

  private resolver() {
    const e = this.esperando
    this.esperando = []
    e.forEach(f => f())
  }
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/cola-guardado.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/cola-guardado.ts tests/a3/cola-guardado.test.ts
git commit -m "feat(editor-a3): cola de autoguardado con rev y reintentos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.12: Guardado diferido de filas (`guardado-filas.ts`)

**Files:** Create `lib/a3/guardado-filas.ts` · Test `tests/a3/guardado-filas.test.ts`

Para los pasos 6–7 y los KPIs (spec §4.4): cada campo es una escritura propia (`clave` =
`'<tabla>:<id>:<campo>'`), diferida mientras se escribe, en serie, con reintento si se cae la conexión.

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { GuardadoFilas } from '@/lib/a3/guardado-filas'
import type { EstadoGuardado } from '@/lib/a3/cola-guardado'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const bien = () => vi.fn(async () => ({ ok: true as const }))

function armar() {
  const estados: EstadoGuardado[] = []
  const g = new GuardadoFilas({ demora: 1000, alCambiarEstado: e => estados.push(e) })
  return { g, estados }
}

describe('GuardadoFilas', () => {
  it('difiere por campo y solo envía la última escritura', async () => {
    const { g, estados } = armar()
    const f1 = bien(), f2 = bien()
    g.programar('kpis:1:nombre', f1); await tick(500)
    g.programar('kpis:1:nombre', f2); await tick(1000)
    expect(f1).not.toHaveBeenCalled()
    expect(f2).toHaveBeenCalledTimes(1)
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('campos distintos no se pisan', async () => {
    const { g } = armar()
    const a = bien(), b = bien()
    g.programar('kpis:1:nombre', a); g.programar('kpis:1:unidad', b); await tick(1000)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
  })

  it('ahoraMismo sale ya y en serie', async () => {
    const { g } = armar()
    const orden: string[] = []
    const lenta = vi.fn(async () => { await new Promise(r => setTimeout(r, 50)); orden.push('a'); return { ok: true as const } })
    const rapida = vi.fn(async () => { orden.push('b'); return { ok: true as const } })
    const p1 = g.ahoraMismo('x', lenta)
    const p2 = g.ahoraMismo('y', rapida)
    await tick(50); await p1; await p2
    expect(orden).toEqual(['a', 'b'])
  })

  it('sin conexión: reintenta hasta guardar', async () => {
    const { g, estados } = armar()
    let falla = 1
    const f = vi.fn(async () => { if (falla-- > 0) throw new TypeError('fetch failed'); return { ok: true as const } })
    await g.ahoraMismo('x', f)
    expect(estados.at(-1)).toEqual({ estado: 'sin_conexion' })
    await tick(1000)
    expect(f).toHaveBeenCalledTimes(2)
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('error del servidor: estado de error hasta el siguiente éxito', async () => {
    const { g, estados } = armar()
    await g.ahoraMismo('x', async () => ({ ok: false as const, mensaje: 'No se puede borrar un KPI con mediciones' }))
    expect(estados.at(-1)).toEqual({ estado: 'error', mensaje: 'No se puede borrar un KPI con mediciones' })
    await g.ahoraMismo('y', async () => ({ ok: true as const }))
    expect(estados.at(-1)).toEqual({ estado: 'guardado' })
  })

  it('vaciar envía lo diferido sin esperar la demora', async () => {
    const { g } = armar()
    const f = bien()
    g.programar('x', f)
    await g.vaciar()
    expect(f).toHaveBeenCalledTimes(1)
    expect(g.hayPendientes()).toBe(false)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/guardado-filas.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/guardado-filas.ts`:

```ts
// Escrituras de fila de los pasos 6–7 y de los KPIs (spec §4.4): una por campo, diferida mientras se
// escribe, en serie, con reintento si se cae la conexión. Lógica pura; la conecta use-guardado-filas.
import type { EstadoGuardado } from './cola-guardado'

export type ResultadoFila = { ok: true } | { ok: false; mensaje: string }
export type TareaFila = () => Promise<ResultadoFila>

export class GuardadoFilas {
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private reintentos = new Set<ReturnType<typeof setTimeout>>()
  private tareas = new Map<string, TareaFila>()
  private enCurso = 0
  private error: string | null = null
  private sinConexion = false
  private espera = 1000
  private cadena: Promise<void> = Promise.resolve()

  constructor(private readonly op: { alCambiarEstado(e: EstadoGuardado): void; demora?: number; esperaMaxima?: number }) {}

  /** Campo de texto: la última escritura de `clave` sale tras `demora` ms sin cambios. */
  programar(clave: string, tarea: TareaFila) {
    this.tareas.set(clave, tarea)
    const t = this.timers.get(clave)
    if (t) clearTimeout(t)
    this.timers.set(clave, setTimeout(() => { this.timers.delete(clave); void this.encolar(clave) }, this.op.demora ?? 1000))
    this.emitir()
  }

  /** Cambio inmediato (casilla, alta, borrado): sale ya, en orden tras lo que esté en curso. */
  ahoraMismo(clave: string, tarea: TareaFila): Promise<void> {
    this.tareas.set(clave, tarea)
    const t = this.timers.get(clave)
    if (t) { clearTimeout(t); this.timers.delete(clave) }
    return this.encolar(clave)
  }

  /** Envía todo lo diferido (al salir del paso) y resuelve cuando la cola termina. */
  vaciar(): Promise<void> {
    for (const [clave, t] of [...this.timers]) {
      clearTimeout(t)
      this.timers.delete(clave)
      void this.encolar(clave)
    }
    return this.cadena
  }

  hayPendientes() {
    return this.tareas.size > 0 || this.enCurso > 0
  }

  destruir() {
    this.timers.forEach(t => clearTimeout(t))
    this.reintentos.forEach(t => clearTimeout(t))
  }

  private encolar(clave: string): Promise<void> {
    // En serie: dos escrituras de la misma fila nunca se adelantan una a otra.
    this.cadena = this.cadena.then(() => this.ejecutar(clave))
    return this.cadena
  }

  private async ejecutar(clave: string): Promise<void> {
    const tarea = this.tareas.get(clave)
    if (!tarea) return
    this.tareas.delete(clave)
    this.enCurso++
    this.emitir()
    try {
      const r = await tarea()
      this.sinConexion = false
      this.espera = 1000
      this.error = r.ok ? null : r.mensaje
    } catch {
      // Sin conexión: se reintenta, salvo que ya haya llegado una escritura más nueva de esa clave.
      this.sinConexion = true
      if (!this.tareas.has(clave)) this.tareas.set(clave, tarea)
      const espera = this.espera
      this.espera = Math.min(this.espera * 2, this.op.esperaMaxima ?? 30_000)
      const t = setTimeout(() => { this.reintentos.delete(t); void this.encolar(clave) }, espera)
      this.reintentos.add(t)
    } finally {
      this.enCurso--
      this.emitir()
    }
  }

  private emitir() {
    const e: EstadoGuardado =
      this.sinConexion ? { estado: 'sin_conexion' }
      : this.error ? { estado: 'error', mensaje: this.error }
      : this.enCurso > 0 ? { estado: 'guardando' }
      : this.tareas.size > 0 ? { estado: 'pendiente' }
      : { estado: 'guardado' }
    this.op.alCambiarEstado(e)
  }
}
```

- [ ] **Step 4:** Run `npx vitest run tests/a3/guardado-filas.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/a3/guardado-filas.ts tests/a3/guardado-filas.test.ts
git commit -m "feat(editor-a3): guardado diferido de filas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1.13: Cierre de F1

- [ ] **Step 1:** Run `npm test` → todo en verde. Run `npx tsc --noEmit` → sin errores.
- [ ] **Step 2:** Comprobar que `lib/a3/` no importa nada de React, Supabase ni `server-only`:

Run: `grep -rnE "from '(react|@supabase|server-only|next)" lib/a3/ || echo limpio`
Expected: `limpio`

- [ ] **Step 3:** Estado en §3 de este plan y en START-HERE (F1 → ✅ `<hash>`; siguiente: Task 2.1). Commit:

```bash
git add docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "docs(editor-a3): F1 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
# F2 · Datos (`lib/data/a3/`) y server actions

Las funciones reciben el cliente (`DB`) como `lib/data/projects.ts`: el servidor pasa el de sesión y los
tests el suyo. Tests de integración contra el stack local seedeado; cada test que escribe crea su
proyecto con `proyectoDePrueba()` y lo borra en `finally`.

### Task 2.1: Utilidades comunes y lecturas de cabecera y contenido

**Files:**
- Create: `lib/data/a3/comun.ts`, `lib/data/a3/lectura.ts`
- Test: `tests/data/a3-lectura.test.ts`

- [ ] **Step 1: Test que falla** — crear `tests/data/a3-lectura.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, guardar, type DB } from './_a3'
import { getCabeceraA3, getContenidoPaso } from '@/lib/data/a3/lectura'
import { ErrorA3, mensajeDeError } from '@/lib/data/a3/comun'
import { contenidoVacio } from '@/lib/a3/normalizar'

let carmen: DB
let ajeno: DB
beforeAll(async () => {
  carmen = await sesion('carmen@cota.test')
  ajeno = await sesion('ajeno@cota.test')
})

describe('getCabeceraA3', () => {
  it('A3-014: datos, equipo y estados (1–4 done por el relleno)', async () => {
    const c = await getCabeceraA3(carmen, 'A3-014')
    expect(c).toMatchObject({ code: 'A3-014', cliente: 'Despacho Andrade & Vega', estado: 'progreso', equipo: ['CV', 'DL'] })
    expect(c!.titulo).toMatch(/conciliaciones/i)
    expect(c!.pasos).toEqual({ 1: 'done', 2: 'done', 3: 'done', 4: 'done', 5: 'todo', 6: 'todo', 7: 'todo' })
  })
  it('código inexistente o no-miembro → null', async () => {
    expect(await getCabeceraA3(carmen, 'A3-999')).toBeNull()
    expect(await getCabeceraA3(ajeno, 'A3-014')).toBeNull()
  })
})

describe('getContenidoPaso', () => {
  it('sin guardar: contenido vacío y rev 0', async () => {
    const p = await proyectoDePrueba()
    try {
      expect(await getContenidoPaso(carmen, p.id, 5)).toEqual({ contenido: contenidoVacio(5), rev: 0 })
    } finally { await p.borrar() }
  })
  it('lee su clave normalizada y el rev', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 3, { objetivo: 'Bajar', fecha: 'mala', basura: 1 }, 0)
      expect(await getContenidoPaso(carmen, p.id, 3)).toEqual({ contenido: { objetivo: 'Bajar', fecha: null }, rev: 1 })
    } finally { await p.borrar() }
  })
  it('con kpiIds, anula actividades que apuntan a un KPI borrado', async () => {
    const p = await proyectoDePrueba()
    try {
      const huerfano = '11111111-1111-4111-8111-111111111111'
      await guardar(carmen, p.id, 1, { flujo: { actividades: [{ etiqueta: 'A', kpiId: huerfano }] } }, 0)
      const { contenido } = await getContenidoPaso(carmen, p.id, 1, { kpiIds: new Set() })
      expect(contenido.flujo.actividades[0].kpiId).toBeNull()
    } finally { await p.borrar() }
  })
})

describe('mensajeDeError', () => {
  it('traduce los códigos que ve el usuario', () => {
    expect(mensajeDeError(new ErrorA3('Regla'))).toBe('Regla')
    expect(mensajeDeError({ code: 'P0002', message: 'x' })).toBe('No tienes acceso a este proyecto.')
    for (const code of ['KZ001', '23503', 'PGRST116']) {
      expect(mensajeDeError({ code, message: 'x' })).toBe('Ese elemento ya no existe (otra persona lo quitó): recarga la página.')
    }
    expect(mensajeDeError({ code: '99999', message: 'raro' })).toBe('No se pudo guardar: raro')
  })
})

void admin
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-lectura.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** `lib/data/a3/comun.ts`:

```ts
// Piezas comunes de lib/data/a3/.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

export type DB = SupabaseClient<Database>
export type Tablas = Database['kaze']['Tables']

/** Error de regla de negocio: su mensaje se enseña tal cual al usuario. */
export class ErrorA3 extends Error {}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; mensaje: string }

export function mensajeDeError(e: unknown): string {
  if (e instanceof ErrorA3) return e.message
  const x = e as { code?: string; message?: string } | null
  if (x?.code === 'P0002' || x?.code === '42501') return 'No tienes acceso a este proyecto.'
  // Otra persona borró o retiró el elemento mientras tanto (KZ001 de plan_cambiar_cierre, FK rota al
  // insertar, o un .single() que ya no encuentra la fila; spec §4.5).
  if (x?.code === 'KZ001' || x?.code === '23503' || x?.code === 'PGRST116') return 'Ese elemento ya no existe (otra persona lo quitó): recarga la página.'
  return x?.message ? `No se pudo guardar: ${x.message}` : 'No se pudo guardar.'
}

export async function intentar<T>(f: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, valor: await f() }
  } catch (e) {
    return { ok: false, mensaje: mensajeDeError(e) }
  }
}
```

- [ ] **Step 4: Implementar** `lib/data/a3/lectura.ts` (cabecera y contenido; el resto de lecturas llega en la Task 2.2):

```ts
// Lecturas del Editor A3 (spec §4.9). selectAllRows en toda lista; .order() con desempate.
import { selectAllRows } from '@/lib/data/query'
import { iniciales as inicialesDeNombre } from '@/lib/data/users'
import { PASOS, estadosDesdeFilas, type EstadosPasos, type PasoContenido } from '@/lib/a3/pasos'
import { normalizarPaso, type OpcionesNormalizar } from '@/lib/a3/normalizar'
import type { ContenidoPorPaso } from '@/lib/a3/tipos'
import type { DB } from './comun'

export type CabeceraA3 = {
  id: string
  code: string
  titulo: string
  cliente: string | null
  estado: string | null
  equipo: string[]
  pasos: EstadosPasos
}

export async function getCabeceraA3(db: DB, code: string): Promise<CabeceraA3 | null> {
  const { data: p, error } = await db
    .from('projects')
    .select('id, code, titulo, estado, consultor_id, lider_id, miembros, client:clients(nombre)')
    .eq('code', code)
    .maybeSingle()
  if (error) throw error
  if (!p) return null

  // (project_id, paso) es la PK: el orden por paso no tiene empates.
  const filas = await selectAllRows('a3_pasos', db
    .from('a3_pasos').select('paso, estado', { count: 'exact' }).eq('project_id', p.id).order('paso'))

  const ids = [p.consultor_id, p.lider_id, ...(p.miembros ?? [])]
    .filter((id): id is string => !!id)
    .filter((id, i, a) => a.indexOf(id) === i)
  const perfiles = ids.length
    ? await selectAllRows('profiles', db.from('profiles').select('id, nombre, iniciales', { count: 'exact' }).in('id', ids))
    : []
  // Mismo criterio que getProjectsList: iniciales vacías se derivan del nombre, y nadie desaparece.
  const ini = new Map(perfiles.map(x => [x.id, x.iniciales?.trim() || inicialesDeNombre(x.nombre) || '?']))

  return {
    id: p.id,
    code: p.code,
    titulo: p.titulo,
    cliente: p.client?.nombre ?? null,
    estado: p.estado,
    equipo: ids.map(id => ini.get(id) ?? '?'),
    pasos: estadosDesdeFilas(filas),
  }
}

export async function getContenidoPaso<P extends PasoContenido>(
  db: DB, projectId: string, paso: P, op: OpcionesNormalizar = {},
): Promise<{ contenido: ContenidoPorPaso[P]; rev: number }> {
  // Contenido y rev en UNA consulta (una sola instantánea). Leídos por separado, un guardado ajeno entre
  // ambas daría contenido viejo con rev nuevo, y el siguiente guardado pisaría ese cambio sin conflicto.
  const { data, error } = await db
    .from('projects')
    .select('a3_content, a3_pasos(paso, rev)')
    .eq('id', projectId)
    .eq('a3_pasos.paso', paso)
    .single()
  if (error) throw error
  const a3 = data.a3_content as Record<string, unknown> | null
  return { contenido: normalizarPaso(paso, a3?.[PASOS[paso - 1].clave], op), rev: data.a3_pasos[0]?.rev ?? 0 }
}
```

- [ ] **Step 5:** Run `npx vitest run tests/data/a3-lectura.test.ts` → PASS.
- [ ] **Step 6: Commit**

```bash
git add lib/data/a3/comun.ts lib/data/a3/lectura.ts tests/data/a3-lectura.test.ts
git commit -m "feat(editor-a3): lectura de cabecera y contenido por paso

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.2: Lecturas de KPIs, plan, reuniones y perfiles

**Files:** Modify `lib/data/a3/lectura.ts` · Modify `tests/data/a3-lectura.test.ts`

- [ ] **Step 1: Test que falla** — añadir a `tests/data/a3-lectura.test.ts` (y ampliar el import de
`@/lib/data/a3/lectura` con `getKpisA3, getPlanA3, getReunionesA3, getPerfilesA3`):

```ts
describe('getKpisA3', () => {
  it('A3-014: 3 KPIs con 6 mediciones cada uno, en orden de fecha', async () => {
    const c = await getCabeceraA3(carmen, 'A3-014')
    const kpis = await getKpisA3(carmen, c!.id)
    expect(kpis.map(k => k.nombre).sort()).toEqual(['Declaraciones sin reproceso', 'Lead time de cierre', 'Tiempo de respuesta'])
    for (const k of kpis) {
      expect(k.mediciones).toHaveLength(6)
      const fechas = k.mediciones.map(m => m.fecha)
      expect([...fechas].sort()).toEqual(fechas)
    }
    const lead = kpis.find(k => k.nombre === 'Lead time de cierre')!
    expect(lead).toMatchObject({ unidad: 'd', base: 11, meta: 5, mejorBaja: true })
  })
})

describe('getPlanA3', () => {
  it('acciones con contramedida, sus actividades en orden y los cambios (más reciente primero)', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, { titulos: {}, flujoFuturo: [], propuestas: [
        { id: 'P1', nombre: 'x', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C2', alPlan: true },
        { id: 'P2', nombre: 'y', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C1', alPlan: true },
      ] }, 0)
      const { error: eSuelta } = await admin.from('actions').insert({ code: `T-AC-${Date.now()}`, project_id: p.id, titulo: 'Suelta', estado: 'todo' })
      if (eSuelta) throw eSuelta
      const { data: c1 } = await admin.from('actions').select('id').eq('project_id', p.id).eq('contramedida', 'C1').single()
      await admin.from('actividades').insert([
        { action_id: c1!.id, orden: 2, nombre: 'Segunda' }, { action_id: c1!.id, orden: 1, nombre: 'Primera', fin: '2026-06-10' },
      ])
      await admin.from('cambios_plan').insert({ action_id: c1!.id, fin_anterior: '2026-06-20', fin_nuevo: '2026-06-25', motivo: 'M', autorizo: 'A' })

      const plan = await getPlanA3(carmen, p.id)
      expect(plan.acciones.map(a => a.contramedida)).toEqual(['C1', 'C2'])
      expect(plan.acciones[0].actividades.map(a => a.nombre)).toEqual(['Primera', 'Segunda'])
      expect(plan.cambios).toHaveLength(1)
      expect(plan.cambios[0]).toMatchObject({ accion: 'Contramedida C1', finAnterior: '2026-06-20', finNuevo: '2026-06-25', motivo: 'M', autorizo: 'A' })
    } finally { await p.borrar() }
  })
})

describe('getReunionesA3 y getPerfilesA3', () => {
  it('reuniones más recientes primero, compromisos en orden', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data: rs } = await admin.from('reuniones').insert([
        { project_id: p.id, fecha: '2026-06-01', tema: 'Kickoff' }, { project_id: p.id, fecha: '2026-06-08', tema: 'Revisión' },
      ]).select('id, tema')
      const rev = rs!.find(r => r.tema === 'Revisión')!
      await admin.from('compromisos').insert([
        { reunion_id: rev.id, orden: 2, texto: 'B' }, { reunion_id: rev.id, orden: 1, texto: 'A', hecho: true },
      ])
      const r = await getReunionesA3(carmen, p.id)
      expect(r.map(x => x.tema)).toEqual(['Revisión', 'Kickoff'])
      expect(r[0].compromisos.map(c => [c.texto, c.hecho])).toEqual([['A', true], ['B', false]])
    } finally { await p.borrar() }
  })
  it('perfiles de los miembros', async () => {
    expect((await getPerfilesA3(carmen)).map(x => x.nombre)).toContain('Carmen Vidal')
  })
})
```

Quitar la línea `void admin` del final del archivo (ya se usa `admin`).

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-lectura.test.ts` → FAIL.
- [ ] **Step 3: Implementar** — añadir a `lib/data/a3/lectura.ts`:

```ts
import type { Cm } from '@/lib/a3/tipos'

export type MedicionA3 = { id: string; fecha: string; valor: number }
export type KpiA3 = {
  id: string
  nombre: string
  descripcion: string
  unidad: string
  base: number | null
  meta: number | null
  mejorBaja: boolean
  mediciones: MedicionA3[]
}

const num = (v: number | null) => (v === null ? null : Number(v))

export async function getKpisA3(db: DB, projectId: string): Promise<KpiA3[]> {
  const kpis = await selectAllRows('kpis', db
    .from('kpis').select('id, nombre, descripcion, unidad, base, meta, mejor_baja', { count: 'exact' })
    .eq('project_id', projectId).order('created_at').order('id'))
  if (kpis.length === 0) return []
  const meds = await selectAllRows('measurements', db
    .from('measurements').select('id, kpi_id, fecha, valor', { count: 'exact' })
    .in('kpi_id', kpis.map(k => k.id)).order('fecha').order('created_at').order('id'))
  const porKpi = new Map<string, MedicionA3[]>()
  for (const m of meds) {
    const a = porKpi.get(m.kpi_id) ?? []
    a.push({ id: m.id, fecha: m.fecha, valor: Number(m.valor) })
    porKpi.set(m.kpi_id, a)
  }
  return kpis.map(k => ({
    id: k.id,
    nombre: k.nombre,
    descripcion: k.descripcion ?? '',
    unidad: k.unidad ?? '',
    base: num(k.base),
    meta: num(k.meta),
    mejorBaja: k.mejor_baja,
    mediciones: porKpi.get(k.id) ?? [],
  }))
}

export type ActividadA3 = { id: string; orden: number; nombre: string; responsable: string; inicio: string | null; fin: string | null; peso: number | null }
export type AccionA3 = {
  id: string
  code: string
  titulo: string
  contramedida: Cm
  estado: string | null
  ownerId: string | null
  inicio: string | null
  vence: string | null
  peso: number | null
  actividades: ActividadA3[]
}
export type CambioA3 = {
  id: string
  /** 'fecha': cambio de cierre (§4.5). 'alta': contramedida que entró al plan con línea base (§4.3). */
  tipo: 'fecha' | 'alta'
  accion: string
  contramedida: string | null
  actividad: string | null
  finAnterior: string | null
  finNuevo: string | null
  motivo: string
  autorizo: string
  autor: string | null
  cuando: string
}
export type PlanA3 = { acciones: AccionA3[]; cambios: CambioA3[] }

export async function getPlanA3(db: DB, projectId: string): Promise<PlanA3> {
  const acc = await selectAllRows('actions', db
    .from('actions').select('id, code, titulo, contramedida, estado, owner_id, inicio, vence, peso', { count: 'exact' })
    .eq('project_id', projectId).not('contramedida', 'is', null).order('contramedida').order('id'))
  if (acc.length === 0) return { acciones: [], cambios: [] }
  const ids = acc.map(a => a.id)
  const acts = await selectAllRows('actividades', db
    .from('actividades').select('id, action_id, orden, nombre, responsable, inicio, fin, peso', { count: 'exact' })
    .in('action_id', ids).order('orden').order('id'))
  const cambios = await selectAllRows('cambios_plan', db
    .from('cambios_plan')
    .select('id, action_id, actividad_id, tipo, fin_anterior, fin_nuevo, motivo, autorizo, created_at, autor:profiles(nombre)', { count: 'exact' })
    .in('action_id', ids).order('created_at', { ascending: false }).order('id'))

  const porAccion = new Map<string, ActividadA3[]>()
  const nombreActividad = new Map<string, string>()
  for (const t of acts) {
    const a = porAccion.get(t.action_id) ?? []
    a.push({ id: t.id, orden: t.orden, nombre: t.nombre, responsable: t.responsable ?? '', inicio: t.inicio, fin: t.fin, peso: t.peso })
    porAccion.set(t.action_id, a)
    nombreActividad.set(t.id, t.nombre)
  }
  const accionPorId = new Map(acc.map(a => [a.id, a]))

  return {
    acciones: acc.map(a => ({
      id: a.id,
      code: a.code,
      titulo: a.titulo,
      contramedida: a.contramedida as Cm,
      estado: a.estado,
      ownerId: a.owner_id,
      inicio: a.inicio,
      vence: a.vence,
      peso: a.peso,
      actividades: porAccion.get(a.id) ?? [],
    })),
    cambios: cambios.map(c => ({
      id: c.id,
      accion: accionPorId.get(c.action_id)?.titulo ?? '—',
      contramedida: accionPorId.get(c.action_id)?.contramedida ?? null,
      actividad: c.actividad_id ? nombreActividad.get(c.actividad_id) ?? null : null,
      tipo: c.tipo === 'alta' ? 'alta' : 'fecha',
      finAnterior: c.fin_anterior,
      finNuevo: c.fin_nuevo,
      motivo: c.motivo,
      autorizo: c.autorizo,
      autor: c.autor?.nombre ?? null,
      cuando: c.created_at,
    })),
  }
}

export type CompromisoA3 = { id: string; orden: number; texto: string; responsable: string; hecho: boolean }
export type ReunionA3 = { id: string; fecha: string; tema: string; notas: string; compromisos: CompromisoA3[] }

export async function getReunionesA3(db: DB, projectId: string): Promise<ReunionA3[]> {
  const rs = await selectAllRows('reuniones', db
    .from('reuniones').select('id, fecha, tema, notas', { count: 'exact' })
    .eq('project_id', projectId).order('fecha', { ascending: false }).order('id'))
  if (rs.length === 0) return []
  const cs = await selectAllRows('compromisos', db
    .from('compromisos').select('id, reunion_id, orden, texto, responsable, hecho', { count: 'exact' })
    .in('reunion_id', rs.map(r => r.id)).order('orden').order('id'))
  const porReunion = new Map<string, CompromisoA3[]>()
  for (const c of cs) {
    const a = porReunion.get(c.reunion_id) ?? []
    a.push({ id: c.id, orden: c.orden, texto: c.texto, responsable: c.responsable ?? '', hecho: c.hecho })
    porReunion.set(c.reunion_id, a)
  }
  return rs.map(r => ({ id: r.id, fecha: r.fecha, tema: r.tema, notas: r.notas ?? '', compromisos: porReunion.get(r.id) ?? [] }))
}

export type PerfilA3 = { id: string; nombre: string; iniciales: string }

export async function getPerfilesA3(db: DB): Promise<PerfilA3[]> {
  const ps = await selectAllRows('profiles', db
    .from('profiles').select('id, nombre, iniciales', { count: 'exact' }).order('nombre').order('id'))
  return ps.map(p => ({ id: p.id, nombre: p.nombre, iniciales: p.iniciales?.trim() || inicialesDeNombre(p.nombre) || '?' }))
}
```

(Mover el `import type { Cm }` junto a los demás imports del archivo.)

- [ ] **Step 4:** Run `npx vitest run tests/data/a3-lectura.test.ts` → PASS. Run `npx tsc --noEmit` → sin errores.
- [ ] **Step 5: Commit**

```bash
git add lib/data/a3/lectura.ts tests/data/a3-lectura.test.ts
git commit -m "feat(editor-a3): lecturas de KPIs, plan, reuniones y perfiles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.3: Guardar, marcar y tocar pasos (`lib/data/a3/pasos.ts`)

**Files:** Create `lib/data/a3/pasos.ts` · Test `tests/data/a3-pasos-datos.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, contenidoA3, accionesPlan, type DB } from './_a3'
import { guardarPaso, marcarPaso, tocarPaso, MENSAJE_CONFLICTO } from '@/lib/data/a3/pasos'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })
const id = () => crypto.randomUUID()

describe('guardarPaso', () => {
  it('normaliza antes de guardar y calcula tieneContenido', async () => {
    const p = await proyectoDePrueba()
    try {
      const r = await guardarPaso(carmen, { projectId: p.id, paso: 3, contenido: { objetivo: 'Bajar', fecha: 'x', raro: 1 }, revEsperado: 0, guardadoId: id() })
      expect(r).toEqual({ ok: true, rev: 1, estado: 'wip' })
      expect(await contenidoA3(p.id)).toEqual({ meta: { objetivo: 'Bajar', fecha: null } })
      const vacio = await guardarPaso(carmen, { projectId: p.id, paso: 2, contenido: {}, revEsperado: 0, guardadoId: id() })
      expect(vacio).toEqual({ ok: true, rev: 1, estado: 'todo' })
    } finally { await p.borrar() }
  })

  it('conflicto: devuelve el documento del servidor normalizado y el mensaje', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardarPaso(carmen, { projectId: p.id, paso: 3, contenido: { objetivo: 'A' }, revEsperado: 0, guardadoId: id() })
      const r = await guardarPaso(carmen, { projectId: p.id, paso: 3, contenido: { objetivo: 'B' }, revEsperado: 0, guardadoId: id() })
      expect(r).toEqual({ ok: false, motivo: 'conflicto', rev: 1, documento: { objetivo: 'A', fecha: null }, mensaje: MENSAJE_CONFLICTO })
    } finally { await p.borrar() }
  })

  it('bloqueado: relee el paso 5 guardado para que el editor vuelva atrás', async () => {
    const p = await proyectoDePrueba()
    try {
      const prop = (alPlan: boolean) => ({ titulos: {}, flujoFuturo: [], propuestas: [{ id: 'P1', cm: 'C1', alPlan }] })
      await guardarPaso(carmen, { projectId: p.id, paso: 5, contenido: prop(true), revEsperado: 0, guardadoId: id() })
      const [accion] = await accionesPlan(p.id)
      await admin.from('actions').update({ estado: 'doing' }).eq('id', accion.id)
      const r = await guardarPaso(carmen, { projectId: p.id, paso: 5, contenido: prop(false), revEsperado: 1, guardadoId: id() })
      expect(r).toMatchObject({ ok: false, motivo: 'bloqueado', rev: 1, mensaje: 'C1 ya tiene trabajo; no se puede retirar del plan' })
      if (r.ok || r.motivo !== 'bloqueado') throw new Error('tipo')
      expect(r.documento.propuestas[0].alPlan).toBe(true)
    } finally { await p.borrar() }
  })

  it('error de servidor (no-miembro) → motivo error, no lanza', async () => {
    const p = await proyectoDePrueba()
    try {
      const ajeno = await sesion('ajeno@cota.test')
      const r = await guardarPaso(ajeno, { projectId: p.id, paso: 1, contenido: {}, revEsperado: 0, guardadoId: id() })
      expect(r).toEqual({ ok: false, motivo: 'error', mensaje: 'No tienes acceso a este proyecto.' })
    } finally { await p.borrar() }
  })
})

describe('marcarPaso y tocarPaso', () => {
  it('marcan y devuelven el estado y el avance', async () => {
    const p = await proyectoDePrueba()
    try {
      expect(await tocarPaso(carmen, p.id, 6)).toBe('wip')
      expect(await marcarPaso(carmen, p.id, 6, true)).toEqual({ estado: 'done', avance: 1 })
      expect(await marcarPaso(carmen, p.id, 6, false)).toEqual({ estado: 'wip', avance: 0 })
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-pasos-datos.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/data/a3/pasos.ts`:

```ts
// Guardado de los pasos 1–5 y estado de los 7 (spec §4.2, §4.6). Llaman a las funciones SQL con el
// cliente que reciben (el de sesión en el servidor): el RLS decide.
import type { Json } from '@/lib/database.types'
import type { ResultadoEnvio } from '@/lib/a3/cola-guardado'
import { normalizarPaso, tieneContenido } from '@/lib/a3/normalizar'
import { corto, largo } from '@/lib/a3/texto'
import { esEstadoPaso, type EstadoPaso, type NumeroPaso, type PasoContenido } from '@/lib/a3/pasos'
import type { ContenidoPorPaso } from '@/lib/a3/tipos'
import { mensajeDeError, type DB } from './comun'

export const MENSAJE_CONFLICTO = 'Alguien más actualizó este paso: ves la versión más reciente.'

type RespuestaGuardar = {
  resultado: 'ok' | 'conflicto' | 'bloqueado' | 'falta_motivo'
  rev: number; estado?: string; contenido?: unknown; motivo?: string; contramedidas?: string[]
}

/** Justificación de un alta con línea base (§4.3): viaja con el guardado que la provoca. */
export type Justificacion = { motivo: string; autorizo: string }

export async function guardarPaso<P extends PasoContenido>(
  db: DB,
  a: { projectId: string; paso: P; contenido: unknown; revEsperado: number; guardadoId: string; justificacion?: Justificacion },
): Promise<ResultadoEnvio<ContenidoPorPaso[P]>> {
  // Nada del navegador llega al jsonb sin pasar por el normalizador (§4.7).
  const limpio = normalizarPaso(a.paso, a.contenido)
  const { data, error } = await db.rpc('a3_guardar_paso', {
    p_project_id: a.projectId,
    p_paso: a.paso,
    p_contenido: limpio as unknown as Json,
    p_rev_esperado: a.revEsperado,
    p_guardado_id: a.guardadoId,
    p_tiene_contenido: tieneContenido(a.paso, limpio),
    // Acotados y recortados aquí (§4.7); la función recorta además con su conjunto.
    p_motivo: a.justificacion && largo(a.justificacion.motivo).trim(),
    p_autorizo: a.justificacion && corto(a.justificacion.autorizo).trim(),
  })
  if (error) {
    // Sin código = fallo de transporte (Next ↔ PostgREST): se lanza para que la cola del editor reintente
    // el MISMO documento con el MISMO id; si el guardado ya había entrado, el servidor lo reconoce.
    if (!error.code) throw error
    return { ok: false, motivo: 'error', mensaje: mensajeDeError(error) }
  }

  const r = data as unknown as RespuestaGuardar
  if (r.resultado === 'ok') return { ok: true, rev: r.rev, estado: esEstadoPaso(r.estado) ? r.estado : 'wip' }
  // Conflicto y bloqueo traen el contenido y el rev leídos bajo el bloqueo del proyecto (§4.2).
  const documento = normalizarPaso(a.paso, r.contenido ?? null)
  if (r.resultado === 'conflicto') return { ok: false, motivo: 'conflicto', rev: r.rev, documento, mensaje: MENSAJE_CONFLICTO }
  if (r.resultado === 'falta_motivo') {
    // El editor pide motivo y quién autorizó y reenvía; para la cola es un guardado que no entró.
    const cms = (r.contramedidas ?? []).join(', ')
    return { ok: false, motivo: 'bloqueado', rev: r.rev, documento,
      mensaje: `El plan está completo (línea base): para meter ${cms} hay que decir por qué. Vuelve a marcarla.` }
  }
  return { ok: false, motivo: 'bloqueado', rev: r.rev, documento, mensaje: r.motivo ?? 'No se pudo retirar del plan.' }
}

export async function marcarPaso(db: DB, projectId: string, paso: NumeroPaso, completo: boolean): Promise<{ estado: EstadoPaso; avance: number }> {
  const { data, error } = await db.rpc('a3_marcar_paso', { p_project_id: projectId, p_paso: paso, p_completo: completo })
  if (error) throw error
  const r = data as unknown as { estado: EstadoPaso; avance_pasos: number }
  return { estado: r.estado, avance: r.avance_pasos }
}

export async function tocarPaso(db: DB, projectId: string, paso: NumeroPaso): Promise<EstadoPaso> {
  const { data, error } = await db.rpc('a3_tocar_paso', { p_project_id: projectId, p_paso: paso })
  if (error) throw error
  return esEstadoPaso(data) ? data : 'wip'
}
```

- [ ] **Step 4:** Run `npx vitest run tests/data/a3-pasos-datos.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/a3/pasos.ts tests/data/a3-pasos-datos.test.ts
git commit -m "feat(editor-a3): guardar, marcar y tocar pasos desde lib/data

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.4: Escrituras de KPIs y mediciones (`lib/data/a3/kpis.ts`)

**Files:** Create `lib/data/a3/kpis.ts` · Test `tests/data/a3-kpis.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, type DB } from './_a3'
import { actualizarKpi, borrarKpi, borrarMedicion, crearKpi, crearMedicion, MAX_KPIS } from '@/lib/data/a3/kpis'
import { getKpisA3 } from '@/lib/data/a3/lectura'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })

describe('KPIs del paso 1 (spec §4.4, decisión K)', () => {
  it('crea, actualiza campo a campo y lee', async () => {
    const p = await proyectoDePrueba()
    try {
      const k = await crearKpi(carmen, p.id)
      expect(k).toMatchObject({ nombre: 'Nuevo KPI', mejorBaja: true, mediciones: [] })
      await actualizarKpi(carmen, k.id, { nombre: 'Lead time', unidad: 'd', base: 11, meta: 5 })
      await actualizarKpi(carmen, k.id, { descripcion: 'El cierre se entrega tarde', mejorBaja: true })
      const [leido] = await getKpisA3(carmen, p.id)
      expect(leido).toMatchObject({ nombre: 'Lead time', unidad: 'd', base: 11, meta: 5, descripcion: 'El cierre se entrega tarde' })
    } finally { await p.borrar() }
  })

  it(`tope de ${MAX_KPIS} por proyecto`, async () => {
    const p = await proyectoDePrueba()
    try {
      for (let i = 0; i < MAX_KPIS; i++) await crearKpi(carmen, p.id)
      await expect(crearKpi(carmen, p.id)).rejects.toThrow(`Máximo ${MAX_KPIS} KPIs por proyecto.`)
    } finally { await p.borrar() }
  })

  it('no borra un KPI con mediciones; sí uno sin ellas', async () => {
    const p = await proyectoDePrueba()
    try {
      const k = await crearKpi(carmen, p.id)
      const m = await crearMedicion(carmen, k.id, '2026-06-20', '8,2')
      expect(m).toMatchObject({ fecha: '2026-06-20', valor: 8.2 })
      await expect(borrarKpi(carmen, k.id)).rejects.toThrow('No se puede borrar un KPI con mediciones: se perdería su historial.')
      await borrarMedicion(carmen, m.id)
      await borrarKpi(carmen, k.id)
      const { count } = await admin.from('kpis').select('*', { count: 'exact', head: true }).eq('project_id', p.id)
      expect(count).toBe(0)
    } finally { await p.borrar() }
  })

  it('valida fecha y valor de la medición', async () => {
    const p = await proyectoDePrueba()
    try {
      const k = await crearKpi(carmen, p.id)
      await expect(crearMedicion(carmen, k.id, '2026-02-30', '1')).rejects.toThrow('Fecha inválida.')
      await expect(crearMedicion(carmen, k.id, '2026-06-20', 'abc')).rejects.toThrow('Valor inválido.')
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-kpis.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/data/a3/kpis.ts`:

```ts
// KPIs: el paso 1 los crea y edita, el 3 fija su meta, el 7 registra mediciones (decisión K, §4.4).
import { corto, decimal, esFecha, largo, texto } from '@/lib/a3/texto'
import { ErrorA3, type DB, type Tablas } from './comun'
import type { KpiA3, MedicionA3 } from './lectura'

export const MAX_KPIS = 5

export type CambioKpi = Partial<{ nombre: string; descripcion: string; unidad: string; base: unknown; meta: unknown; mejorBaja: boolean }>

export async function crearKpi(db: DB, projectId: string): Promise<KpiA3> {
  const { count, error } = await db.from('kpis').select('*', { count: 'exact', head: true }).eq('project_id', projectId)
  if (error) throw error
  if ((count ?? 0) >= MAX_KPIS) throw new ErrorA3(`Máximo ${MAX_KPIS} KPIs por proyecto.`)
  const { data, error: e } = await db.from('kpis')
    .insert({ project_id: projectId, nombre: 'Nuevo KPI', mejor_baja: true })
    .select('id, nombre, mejor_baja').single()
  if (e) throw e
  return { id: data.id, nombre: data.nombre, descripcion: '', unidad: '', base: null, meta: null, mejorBaja: data.mejor_baja, mediciones: [] }
}

export async function actualizarKpi(db: DB, kpiId: string, c: CambioKpi): Promise<void> {
  const fila: Tablas['kpis']['Update'] = {}
  if (c.nombre !== undefined) fila.nombre = corto(c.nombre)
  if (c.descripcion !== undefined) fila.descripcion = largo(c.descripcion)
  if (c.unidad !== undefined) fila.unidad = texto(c.unidad, 20)
  if (c.base !== undefined) fila.base = decimal(c.base)
  if (c.meta !== undefined) fila.meta = decimal(c.meta)
  if (c.mejorBaja !== undefined) fila.mejor_baja = c.mejorBaja === true
  if (Object.keys(fila).length === 0) return
  const { error } = await db.from('kpis').update(fila).eq('id', kpiId)
  if (error) throw error
}

export async function borrarKpi(db: DB, kpiId: string): Promise<void> {
  // measurements se borra en cascada: borrar un KPI con mediciones perdería su historial (§4.4).
  const { count, error } = await db.from('measurements').select('*', { count: 'exact', head: true }).eq('kpi_id', kpiId)
  if (error) throw error
  if ((count ?? 0) > 0) throw new ErrorA3('No se puede borrar un KPI con mediciones: se perdería su historial.')
  const { error: e } = await db.from('kpis').delete().eq('id', kpiId)
  if (e) throw e
}

export async function crearMedicion(db: DB, kpiId: string, fecha: unknown, valor: unknown): Promise<MedicionA3> {
  if (!esFecha(fecha)) throw new ErrorA3('Fecha inválida.')
  const v = decimal(valor)
  if (v === null) throw new ErrorA3('Valor inválido.')
  const { data, error } = await db.from('measurements').insert({ kpi_id: kpiId, fecha, valor: v }).select('id, fecha, valor').single()
  if (error) throw error
  return { id: data.id, fecha: data.fecha, valor: Number(data.valor) }
}

export async function borrarMedicion(db: DB, medicionId: string): Promise<void> {
  const { error } = await db.from('measurements').delete().eq('id', medicionId)
  if (error) throw error
}
```

- [ ] **Step 4:** Run `npx vitest run tests/data/a3-kpis.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/a3/kpis.ts tests/data/a3-kpis.test.ts
git commit -m "feat(editor-a3): escrituras de KPIs y mediciones

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.5: Escrituras del plan (`lib/data/a3/plan.ts`)

**Files:** Create `lib/data/a3/plan.ts` · Test `tests/data/a3-plan-datos.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, guardar, accionesPlan, type DB } from './_a3'
import {
  actualizarAccion, actualizarActividad, borrarActividad, cambiarCierre, crearActividad, moverActividad,
} from '@/lib/data/a3/plan'
import { getPlanA3 } from '@/lib/data/a3/lectura'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })

async function conAccion(projectId: string) {
  await guardar(carmen, projectId, 5, { titulos: {}, flujoFuturo: [], propuestas: [
    { id: 'P1', nombre: 'x', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C1', alPlan: true },
  ] }, 0)
  return (await accionesPlan(projectId))[0].id
}

describe('acciones del plan', () => {
  it('responsable, inicio y peso; «Iniciada» es el estado del Kanban', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      const { data: yo } = await carmen.auth.getUser()
      await actualizarAccion(carmen, a, { ownerId: yo.user!.id, inicio: '2026-06-06', peso: '30' })
      expect(await actualizarAccion(carmen, a, { iniciada: true })).toEqual({ estado: 'doing' })
      const { data } = await admin.from('actions').select('owner_id, inicio, peso, estado').eq('id', a).single()
      expect(data).toEqual({ owner_id: yo.user!.id, inicio: '2026-06-06', peso: 30, estado: 'doing' })
      expect(await actualizarAccion(carmen, a, { iniciada: false })).toEqual({ estado: 'todo' })
    } finally { await p.borrar() }
  })

  it('en check o done, «Iniciada» no se cambia desde el editor', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      await admin.from('actions').update({ estado: 'check' }).eq('id', a)
      await expect(actualizarAccion(carmen, a, { iniciada: false }))
        .rejects.toThrow('La acción está en revisión o hecha: cámbiala desde el Kanban.')
    } finally { await p.borrar() }
  })

  it('valida fechas y responsable', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      await expect(actualizarAccion(carmen, a, { inicio: '2026-13-01' })).rejects.toThrow('Fecha inválida.')
      await expect(actualizarAccion(carmen, a, { ownerId: 'x' })).rejects.toThrow('Responsable inválido.')
    } finally { await p.borrar() }
  })
})

describe('actividades', () => {
  it('crea al final, actualiza, reordena y borra', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      const t1 = await crearActividad(carmen, a)
      const t2 = await crearActividad(carmen, a)
      expect([t1.orden, t2.orden]).toEqual([1, 2])
      await actualizarActividad(carmen, t1.id, { nombre: 'Levantar criterios', responsable: 'Soporte TI', inicio: '2026-06-02', peso: 40 })
      await moverActividad(carmen, t2.id, -1)
      let plan = await getPlanA3(carmen, p.id)
      expect(plan.acciones[0].actividades.map(x => x.nombre)).toEqual(['Nueva actividad', 'Levantar criterios'])
      expect(plan.acciones[0].actividades[1]).toMatchObject({ responsable: 'Soporte TI', inicio: '2026-06-02', peso: 40 })
      await borrarActividad(carmen, t2.id)
      plan = await getPlanA3(carmen, p.id)
      expect(plan.acciones[0].actividades).toHaveLength(1)
    } finally { await p.borrar() }
  })
})

describe('borrarActividad con cambios registrados', () => {
  it('no se borra, con un mensaje claro', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      const t = await crearActividad(carmen, a)
      await admin.from('cambios_plan').insert({ action_id: a, actividad_id: t.id, fin_anterior: '2026-06-10', fin_nuevo: '2026-06-12', motivo: 'M', autorizo: 'A' })
      await expect(borrarActividad(carmen, t.id)).rejects.toThrow('Esta actividad tiene cambios de fecha registrados: no se puede borrar.')
    } finally { await p.borrar() }
  })
})

describe('cambiarCierre', () => {
  it('pasa por plan_cambiar_cierre y valida la fecha', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await conAccion(p.id)
      expect(await cambiarCierre(carmen, { actionId: a, fin: '2026-06-22' })).toEqual({ resultado: 'ok', fin: '2026-06-22', registrado: false, anterior: null })
      await admin.from('a3_pasos').upsert({ project_id: p.id, paso: 6, estado: 'done' })
      expect(await cambiarCierre(carmen, { actionId: a, fin: '2026-06-29' })).toEqual({ resultado: 'falta_motivo', fin: '2026-06-22' })
      expect(await cambiarCierre(carmen, { actionId: a, fin: '2026-06-29', motivo: 'Proveedor', autorizo: 'R. Andrade' }))
        .toEqual({ resultado: 'ok', fin: '2026-06-29', registrado: true, anterior: '2026-06-22' })
      await expect(cambiarCierre(carmen, { actionId: a, fin: 'mañana' })).rejects.toThrow('Fecha inválida.')
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-plan-datos.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/data/a3/plan.ts`:

```ts
// Escrituras del paso 6 (spec §4.4–§4.5, §5.6).
import { selectAllRows } from '@/lib/data/query'
import { corto, esFecha, esUuid, largo, peso } from '@/lib/a3/texto'
import { ErrorA3, type DB, type Tablas } from './comun'
import type { ActividadA3 } from './lectura'

export const MAX_ACTIVIDADES = 20

function fechaOError(v: string | null): string | null {
  if (v === null) return null
  if (!esFecha(v)) throw new ErrorA3('Fecha inválida.')
  return v
}

export type CambioAccion = Partial<{ ownerId: string | null; inicio: string | null; peso: unknown; iniciada: boolean }>

/** «Iniciada» es el estado del Kanban: todo ↔ doing; en check o done no se toca desde aquí (§5.6). */
export async function actualizarAccion(db: DB, actionId: string, c: CambioAccion): Promise<{ estado: string | null }> {
  const fila: Tablas['actions']['Update'] = {}
  if (c.ownerId !== undefined) {
    if (c.ownerId !== null && !esUuid(c.ownerId)) throw new ErrorA3('Responsable inválido.')
    fila.owner_id = c.ownerId
  }
  if (c.inicio !== undefined) fila.inicio = fechaOError(c.inicio)
  if (c.peso !== undefined) fila.peso = peso(c.peso)
  if (c.iniciada !== undefined) {
    const { data, error } = await db.from('actions').select('estado').eq('id', actionId).single()
    if (error) throw error
    if (data.estado === 'check' || data.estado === 'done') {
      throw new ErrorA3('La acción está en revisión o hecha: cámbiala desde el Kanban.')
    }
    fila.estado = c.iniciada ? 'doing' : 'todo'
  }
  if (Object.keys(fila).length === 0) return { estado: null }
  const { data, error } = await db.from('actions').update(fila).eq('id', actionId).select('estado').single()
  if (error) throw error
  return { estado: data.estado }
}

export async function crearActividad(db: DB, actionId: string): Promise<ActividadA3> {
  const actuales = await selectAllRows('actividades', db
    .from('actividades').select('id, orden', { count: 'exact' }).eq('action_id', actionId).order('orden').order('id'))
  if (actuales.length >= MAX_ACTIVIDADES) throw new ErrorA3(`Máximo ${MAX_ACTIVIDADES} actividades por acción.`)
  const orden = actuales.reduce((m, a) => Math.max(m, a.orden), 0) + 1
  const { data, error } = await db.from('actividades')
    .insert({ action_id: actionId, orden, nombre: 'Nueva actividad' })
    .select('id, orden, nombre, responsable, inicio, fin, peso').single()
  if (error) throw error
  return { id: data.id, orden: data.orden, nombre: data.nombre, responsable: data.responsable ?? '', inicio: data.inicio, fin: data.fin, peso: data.peso }
}

export type CambioActividad = Partial<{ nombre: string; responsable: string; inicio: string | null; peso: unknown }>

/** El cierre (fin) NO se cambia aquí: va por cambiarCierre (§4.5). */
export async function actualizarActividad(db: DB, id: string, c: CambioActividad): Promise<void> {
  const fila: Tablas['actividades']['Update'] = {}
  if (c.nombre !== undefined) fila.nombre = corto(c.nombre)
  if (c.responsable !== undefined) fila.responsable = corto(c.responsable)
  if (c.inicio !== undefined) fila.inicio = fechaOError(c.inicio)
  if (c.peso !== undefined) fila.peso = peso(c.peso)
  if (Object.keys(fila).length === 0) return
  const { error } = await db.from('actividades').update(fila).eq('id', id)
  if (error) throw error
}

/** Una actividad con cambios de cierre registrados no se borra (la FK lo impide; spec §3.3). */
export async function borrarActividad(db: DB, id: string): Promise<void> {
  const { count, error: e1 } = await db.from('cambios_plan').select('*', { count: 'exact', head: true }).eq('actividad_id', id)
  if (e1) throw e1
  if ((count ?? 0) > 0) throw new ErrorA3('Esta actividad tiene cambios de fecha registrados: no se puede borrar.')
  const { error } = await db.from('actividades').delete().eq('id', id)
  if (error) throw error
}

export async function moverActividad(db: DB, id: string, dir: -1 | 1): Promise<void> {
  const { data: a, error } = await db.from('actividades').select('action_id').eq('id', id).single()
  if (error) throw error
  const hermanas = await selectAllRows('actividades', db
    .from('actividades').select('id, orden', { count: 'exact' }).eq('action_id', a.action_id).order('orden').order('id'))
  const i = hermanas.findIndex(x => x.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= hermanas.length) return
  // Se renumera 1..n con el par intercambiado: así también se arreglan órdenes repetidos.
  const nuevo = hermanas.map(x => x.id)
  ;[nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]]
  for (const [k, actividadId] of nuevo.entries()) {
    if (hermanas.find(x => x.id === actividadId)!.orden === k + 1) continue
    const { error: e } = await db.from('actividades').update({ orden: k + 1 }).eq('id', actividadId)
    if (e) throw e
  }
}

export type ResultadoCierre =
  | { resultado: 'ok'; fin: string | null; registrado: boolean; anterior: string | null }
  | { resultado: 'falta_motivo' | 'fecha_requerida'; fin: string | null }

export async function cambiarCierre(
  db: DB,
  a: { actionId: string; actividadId?: string | null; fin: string | null; motivo?: string; autorizo?: string },
): Promise<ResultadoCierre> {
  if (a.fin !== null && !esFecha(a.fin)) throw new ErrorA3('Fecha inválida.')
  const { data, error } = await db.rpc('plan_cambiar_cierre', {
    p_action_id: a.actionId,
    p_fin: a.fin ?? undefined,
    p_actividad_id: a.actividadId ?? undefined,
    // Del navegador: acotados y recortados aquí (§4.7); la función recorta además con su conjunto.
    p_motivo: typeof a.motivo === 'string' ? largo(a.motivo).trim() : undefined,
    p_autorizo: typeof a.autorizo === 'string' ? corto(a.autorizo).trim() : undefined,
  })
  if (error) throw error
  return data as unknown as ResultadoCierre
}
```

- [ ] **Step 4:** Run `npx vitest run tests/data/a3-plan-datos.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/a3/plan.ts tests/data/a3-plan-datos.test.ts
git commit -m "feat(editor-a3): escrituras del plan (acciones, actividades, cierres)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.6: Escrituras de reuniones y compromisos (`lib/data/a3/seguimiento.ts`)

**Files:** Create `lib/data/a3/seguimiento.ts` · Test `tests/data/a3-seguimiento.test.ts`

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { sesion, proyectoDePrueba, type DB } from './_a3'
import {
  actualizarCompromiso, actualizarReunion, borrarCompromiso, borrarReunion, crearCompromiso, crearReunion,
} from '@/lib/data/a3/seguimiento'
import { getReunionesA3 } from '@/lib/data/a3/lectura'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })

describe('reuniones y compromisos', () => {
  it('ciclo completo', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data: yo } = await carmen.auth.getUser()
      const r = await crearReunion(carmen, p.id, '2026-06-20', yo.user!.id)
      expect(r).toMatchObject({ fecha: '2026-06-20', tema: 'Nueva reunión', notas: '', compromisos: [] })
      await actualizarReunion(carmen, r.id, { tema: 'Revisión semanal', notas: 'Checklist v1 listo' })
      const c = await crearCompromiso(carmen, r.id)
      await actualizarCompromiso(carmen, c.id, { texto: 'Validar checklist', responsable: 'R. Andrade', hecho: true })
      const [leida] = await getReunionesA3(carmen, p.id)
      expect(leida).toMatchObject({ tema: 'Revisión semanal', notas: 'Checklist v1 listo' })
      expect(leida.compromisos[0]).toMatchObject({ texto: 'Validar checklist', responsable: 'R. Andrade', hecho: true })
      await borrarCompromiso(carmen, c.id)
      await borrarReunion(carmen, r.id)
      expect(await getReunionesA3(carmen, p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('valida la fecha', async () => {
    const p = await proyectoDePrueba()
    try {
      const r = await crearReunion(carmen, p.id, '2026-06-20', null)
      await expect(actualizarReunion(carmen, r.id, { fecha: '2026-02-30' })).rejects.toThrow('Fecha inválida.')
    } finally { await p.borrar() }
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-seguimiento.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/data/a3/seguimiento.ts`:

```ts
// Reuniones y compromisos del paso 7 (spec §5.7). Van en tablas porque varias personas añaden filas.
import { selectAllRows } from '@/lib/data/query'
import { corto, esFecha, largo } from '@/lib/a3/texto'
import { ErrorA3, type DB, type Tablas } from './comun'
import type { CompromisoA3, ReunionA3 } from './lectura'

export const MAX_COMPROMISOS = 20

export async function crearReunion(db: DB, projectId: string, hoy: string, creadoPor: string | null): Promise<ReunionA3> {
  const { data, error } = await db.from('reuniones')
    .insert({ project_id: projectId, fecha: hoy, tema: 'Nueva reunión', created_by: creadoPor })
    .select('id, fecha, tema, notas').single()
  if (error) throw error
  return { id: data.id, fecha: data.fecha, tema: data.tema, notas: data.notas ?? '', compromisos: [] }
}

export type CambioReunion = Partial<{ fecha: string; tema: string; notas: string }>

export async function actualizarReunion(db: DB, id: string, c: CambioReunion): Promise<void> {
  const fila: Tablas['reuniones']['Update'] = {}
  if (c.fecha !== undefined) {
    if (!esFecha(c.fecha)) throw new ErrorA3('Fecha inválida.')
    fila.fecha = c.fecha
  }
  if (c.tema !== undefined) fila.tema = corto(c.tema)
  if (c.notas !== undefined) fila.notas = largo(c.notas)
  if (Object.keys(fila).length === 0) return
  const { error } = await db.from('reuniones').update(fila).eq('id', id)
  if (error) throw error
}

export async function borrarReunion(db: DB, id: string): Promise<void> {
  const { error } = await db.from('reuniones').delete().eq('id', id)
  if (error) throw error
}

export async function crearCompromiso(db: DB, reunionId: string): Promise<CompromisoA3> {
  const actuales = await selectAllRows('compromisos', db
    .from('compromisos').select('id, orden', { count: 'exact' }).eq('reunion_id', reunionId).order('orden').order('id'))
  if (actuales.length >= MAX_COMPROMISOS) throw new ErrorA3(`Máximo ${MAX_COMPROMISOS} compromisos por reunión.`)
  const orden = actuales.reduce((m, a) => Math.max(m, a.orden), 0) + 1
  const { data, error } = await db.from('compromisos')
    .insert({ reunion_id: reunionId, orden, texto: 'Nuevo compromiso' })
    .select('id, orden, texto, responsable, hecho').single()
  if (error) throw error
  return { id: data.id, orden: data.orden, texto: data.texto, responsable: data.responsable ?? '', hecho: data.hecho }
}

export type CambioCompromiso = Partial<{ texto: string; responsable: string; hecho: boolean }>

export async function actualizarCompromiso(db: DB, id: string, c: CambioCompromiso): Promise<void> {
  const fila: Tablas['compromisos']['Update'] = {}
  if (c.texto !== undefined) fila.texto = corto(c.texto)
  if (c.responsable !== undefined) fila.responsable = corto(c.responsable)
  if (c.hecho !== undefined) fila.hecho = c.hecho === true
  if (Object.keys(fila).length === 0) return
  const { error } = await db.from('compromisos').update(fila).eq('id', id)
  if (error) throw error
}

export async function borrarCompromiso(db: DB, id: string): Promise<void> {
  const { error } = await db.from('compromisos').delete().eq('id', id)
  if (error) throw error
}
```

- [ ] **Step 4:** Run `npx vitest run tests/data/a3-seguimiento.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/a3/seguimiento.ts tests/data/a3-seguimiento.test.ts
git commit -m "feat(editor-a3): escrituras de reuniones y compromisos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2.7: Server actions del editor y cierre de F2

**Files:** Create `app/(app)/proyectos/[code]/actions.ts`

Leer antes: `node_modules/next/dist/docs/01-app/02-guides/server-actions.md` y
`node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-server.md` (en un archivo
`'use server'` solo se exportan funciones `async`; los argumentos llegan del navegador y hay que
validarlos).

Las server actions son **delgadas**: sesión → validar ids → `lib/data/a3` → `tocarPaso` del paso desde
el que se escribe (§4.4) → devolver un resultado serializable. Las probadas son las funciones de
`lib/data/a3/` (F2); estas se ejercitan en los E2E.

- [ ] **Step 1: Implementar** `app/(app)/proyectos/[code]/actions.ts`:

```ts
'use server'
// Server actions del Editor A3 (spec §4). Públicas por naturaleza: TODO argumento se valida aquí.
// El RLS de es_miembro() protege los datos; la sesión se exige para no llamar a Supabase sin usuario.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { diaDelNegocio } from '@/lib/data/metrics'
import { esNumeroPaso, esPasoContenido, type EstadoPaso, type NumeroPaso, type PasoContenido } from '@/lib/a3/pasos'
import type { ResultadoEnvio } from '@/lib/a3/cola-guardado'
import type { ContenidoPorPaso } from '@/lib/a3/tipos'
import { esUuid } from '@/lib/a3/texto'
import { intentar, type DB, type Resultado } from '@/lib/data/a3/comun'
import { guardarPaso, marcarPaso, tocarPaso } from '@/lib/data/a3/pasos'
import { actualizarKpi, borrarKpi, borrarMedicion, crearKpi, crearMedicion, type CambioKpi } from '@/lib/data/a3/kpis'
import {
  actualizarAccion, actualizarActividad, borrarActividad, cambiarCierre, crearActividad, moverActividad,
  type CambioAccion, type CambioActividad,
} from '@/lib/data/a3/plan'
import {
  actualizarCompromiso, actualizarReunion, borrarCompromiso, borrarReunion, crearCompromiso, crearReunion,
  type CambioCompromiso, type CambioReunion,
} from '@/lib/data/a3/seguimiento'

export type ResultadoPaso<T> = Resultado<T> & { estadoPaso?: EstadoPaso }

async function sesion(): Promise<{ db: DB; userId: string }> {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login')
  return { db, userId: user.id }
}

function exigirIds(...ids: unknown[]) {
  for (const id of ids) if (!esUuid(id)) throw new Error('Identificador inválido.')
}

function exigirPaso(paso: unknown): asserts paso is NumeroPaso {
  if (!esNumeroPaso(paso)) throw new Error('Paso inválido.')
}

/** Escritura de fila hecha desde `paso`: si sale bien, el paso pasa a wip (§4.4). */
async function desdePaso<T>(projectId: string, paso: NumeroPaso, f: (db: DB, userId: string) => Promise<T>): Promise<ResultadoPaso<T>> {
  exigirIds(projectId)
  exigirPaso(paso)
  const { db, userId } = await sesion()
  const r = await intentar(() => f(db, userId))
  if (!r.ok) return r
  const estadoPaso = await tocarPaso(db, projectId, paso).catch(() => undefined)
  return { ...r, estadoPaso }
}

// ── Pasos 1–5 y estado ────────────────────────────────────────────────────────────────────────

export async function guardarPasoAction<P extends PasoContenido>(
  projectId: string, paso: P, contenido: unknown, revEsperado: number, guardadoId: string,
  justificacion?: Justificacion,
): Promise<ResultadoEnvio<ContenidoPorPaso[P]>> {
  exigirIds(projectId, guardadoId)
  if (!esPasoContenido(paso)) throw new Error('Paso inválido.')
  if (!Number.isInteger(revEsperado) || revEsperado < 0) throw new Error('Revisión inválida.')
  const { db } = await sesion()
  return guardarPaso(db, { projectId, paso, contenido, revEsperado, guardadoId })
}

export async function marcarPasoAction(projectId: string, paso: number, completo: boolean) {
  exigirIds(projectId)
  exigirPaso(paso)
  const { db } = await sesion()
  const r = await intentar(() => marcarPaso(db, projectId, paso, completo === true))
  if (r.ok) revalidatePath('/proyectos')
  return r
}

// ── KPIs (pasos 1, 3 y 7) ─────────────────────────────────────────────────────────────────────

export async function crearKpiAction(projectId: string, paso: NumeroPaso) {
  return desdePaso(projectId, paso, db => crearKpi(db, projectId))
}
export async function actualizarKpiAction(projectId: string, paso: NumeroPaso, kpiId: string, cambio: CambioKpi) {
  exigirIds(kpiId)
  return desdePaso(projectId, paso, db => actualizarKpi(db, kpiId, cambio))
}
export async function borrarKpiAction(projectId: string, paso: NumeroPaso, kpiId: string) {
  exigirIds(kpiId)
  return desdePaso(projectId, paso, db => borrarKpi(db, kpiId))
}
export async function crearMedicionAction(projectId: string, kpiId: string, fecha: string, valor: string) {
  exigirIds(kpiId)
  return desdePaso(projectId, 7, db => crearMedicion(db, kpiId, fecha, valor))
}
export async function borrarMedicionAction(projectId: string, medicionId: string) {
  exigirIds(medicionId)
  return desdePaso(projectId, 7, db => borrarMedicion(db, medicionId))
}

// ── Plan (paso 6) ─────────────────────────────────────────────────────────────────────────────

export async function actualizarAccionAction(projectId: string, actionId: string, cambio: CambioAccion) {
  exigirIds(actionId)
  return desdePaso(projectId, 6, db => actualizarAccion(db, actionId, cambio))
}
export async function crearActividadAction(projectId: string, actionId: string) {
  exigirIds(actionId)
  return desdePaso(projectId, 6, db => crearActividad(db, actionId))
}
export async function actualizarActividadAction(projectId: string, actividadId: string, cambio: CambioActividad) {
  exigirIds(actividadId)
  return desdePaso(projectId, 6, db => actualizarActividad(db, actividadId, cambio))
}
export async function borrarActividadAction(projectId: string, actividadId: string) {
  exigirIds(actividadId)
  return desdePaso(projectId, 6, db => borrarActividad(db, actividadId))
}
export async function moverActividadAction(projectId: string, actividadId: string, dir: -1 | 1) {
  exigirIds(actividadId)
  if (dir !== -1 && dir !== 1) throw new Error('Dirección inválida.')
  return desdePaso(projectId, 6, db => moverActividad(db, actividadId, dir))
}
export async function cambiarCierreAction(
  projectId: string,
  a: { actionId: string; actividadId: string | null; fin: string | null; motivo?: string; autorizo?: string },
) {
  exigirIds(a.actionId)
  if (a.actividadId !== null) exigirIds(a.actividadId)
  return desdePaso(projectId, 6, db => cambiarCierre(db, a))
}

// ── Seguimiento (paso 7) ──────────────────────────────────────────────────────────────────────

export async function crearReunionAction(projectId: string) {
  return desdePaso(projectId, 7, (db, userId) => crearReunion(db, projectId, diaDelNegocio(new Date()), userId))
}
export async function actualizarReunionAction(projectId: string, reunionId: string, cambio: CambioReunion) {
  exigirIds(reunionId)
  return desdePaso(projectId, 7, db => actualizarReunion(db, reunionId, cambio))
}
export async function borrarReunionAction(projectId: string, reunionId: string) {
  exigirIds(reunionId)
  return desdePaso(projectId, 7, db => borrarReunion(db, reunionId))
}
export async function crearCompromisoAction(projectId: string, reunionId: string) {
  exigirIds(reunionId)
  return desdePaso(projectId, 7, db => crearCompromiso(db, reunionId))
}
export async function actualizarCompromisoAction(projectId: string, compromisoId: string, cambio: CambioCompromiso) {
  exigirIds(compromisoId)
  return desdePaso(projectId, 7, db => actualizarCompromiso(db, compromisoId, cambio))
}
export async function borrarCompromisoAction(projectId: string, compromisoId: string) {
  exigirIds(compromisoId)
  return desdePaso(projectId, 7, db => borrarCompromiso(db, compromisoId))
}
```

- [ ] **Step 2:** Run `npx tsc --noEmit` → sin errores. Run `npm run build` → compila (la ruta aún no
tiene páginas; el archivo de acciones solo tiene que compilar).
- [ ] **Step 3:** Run `npm test` → todo en verde.
- [ ] **Step 4: Commit y estado** (F2 → ✅ `<hash>` en §3 y START-HERE; siguiente: Task 3.1):

```bash
git add "app/(app)/proyectos/[code]/actions.ts" docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "feat(editor-a3): server actions del editor; F2 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
# F3 · Esqueleto (rutas, layout, pestañas, autoguardado)

Leer antes de esta fase: `node_modules/next/dist/docs/01-app/01-getting-started/03-layouts-and-pages.md`,
`…/03-api-reference/03-file-conventions/dynamic-routes.md`, `…/03-file-conventions/layout.md`,
`…/04-functions/redirect.md`, `…/04-functions/not-found.md`,
`…/04-functions/use-selected-layout-segment.md`.

**Tipado de `params`:** se escribe explícito (`{ params: Promise<{ code: string }> }`), **no** con
`PageProps`/`LayoutProps`: esos helpers los genera `next dev`/`next build` en `.next/types`, y con rutas
nuevas `npx tsc --noEmit` fallaría antes de la primera compilación.

**Estilo:** el de `/proyectos` — tarjetas `rounded-lg border border-borde bg-white`, rótulos
`text-[10.5px] font-semibold uppercase tracking-wider text-apagado`, títulos `font-display`. Si
`components/kaze/` ya existe en `main` (lo crea Captura), reutilizar sus piezas equivalentes en vez de
las de `campos.tsx`; si no, **no** crearlo (spec §11).

### Task 3.1: Estado de guardado combinado (lógica pura)

**Files:** Create `lib/a3/estado-guardado.ts` · Test `tests/a3/estado-guardado.test.ts`

Un paso puede tener dos fuentes de guardado (el `jsonb` y filas de tabla, p. ej. el paso 1 con sus
KPIs): el indicador muestra la peor.

- [ ] **Step 1: Test que falla:**

```ts
import { describe, it, expect } from 'vitest'
import { combinarEstados, textoEstado } from '@/lib/a3/estado-guardado'

describe('estado de guardado', () => {
  it('combina mostrando el peor', () => {
    expect(combinarEstados({ estado: 'guardado' }, { estado: 'pendiente' })).toEqual({ estado: 'pendiente' })
    expect(combinarEstados({ estado: 'guardando' }, { estado: 'sin_conexion' })).toEqual({ estado: 'sin_conexion' })
    expect(combinarEstados({ estado: 'error', mensaje: 'x' }, { estado: 'sin_conexion' })).toEqual({ estado: 'error', mensaje: 'x' })
    expect(combinarEstados()).toEqual({ estado: 'guardado' })
  })
  it('textos del indicador', () => {
    expect(textoEstado({ estado: 'guardado' })).toBe('Guardado')
    expect(textoEstado({ estado: 'guardando' })).toBe('Guardando…')
    expect(textoEstado({ estado: 'pendiente' })).toBe('Cambios sin guardar')
    expect(textoEstado({ estado: 'sin_conexion' })).toBe('Sin conexión, reintentando')
    expect(textoEstado({ estado: 'error', mensaje: 'No se pudo guardar.' })).toBe('No se pudo guardar.')
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/a3/estado-guardado.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/a3/estado-guardado.ts`:

```ts
// Indicador de guardado (spec §4.1).
import type { EstadoGuardado } from './cola-guardado'

const GRAVEDAD: Record<EstadoGuardado['estado'], number> = { guardado: 0, pendiente: 1, guardando: 2, sin_conexion: 3, error: 4 }

export function combinarEstados(...estados: EstadoGuardado[]): EstadoGuardado {
  return estados.reduce<EstadoGuardado>((a, b) => (GRAVEDAD[b.estado] > GRAVEDAD[a.estado] ? b : a), { estado: 'guardado' })
}

export function textoEstado(e: EstadoGuardado): string {
  switch (e.estado) {
    case 'guardado': return 'Guardado'
    case 'pendiente': return 'Cambios sin guardar'
    case 'guardando': return 'Guardando…'
    case 'sin_conexion': return 'Sin conexión, reintentando'
    case 'error': return e.mensaje
  }
}
```

- [ ] **Step 4:** Run → PASS. **Commit:**

```bash
git add lib/a3/estado-guardado.ts tests/a3/estado-guardado.test.ts
git commit -m "feat(editor-a3): estado de guardado combinado

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3.2: Rutas, layout, cabecera y pestañas

**Files:**
- Create: `app/(app)/proyectos/[code]/_datos.ts`, `layout.tsx`, `page.tsx`, `[paso]/page.tsx`
- Create: `app/(app)/proyectos/[code]/_components/proveedor-a3.tsx`, `cabecera-a3.tsx`, `pestanas-a3.tsx`,
  `paso-pendiente.tsx`

- [ ] **Step 1:** `_datos.ts` — la cabecera se pide en layout y página de la misma petición:

```ts
import 'server-only'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getCabeceraA3 } from '@/lib/data/a3/lectura'

/** cache() de React: layout y página comparten UNA consulta por petición. */
export const cabeceraDe = cache(async (code: string) => getCabeceraA3(await createClient(), code))
```

- [ ] **Step 2:** `_components/proveedor-a3.tsx` — estado de las pestañas en el cliente (el layout no se
vuelve a pintar al cambiar de paso, así que los guardados lo actualizan aquí):

```tsx
'use client'
import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { EstadoPaso, EstadosPasos, NumeroPaso } from '@/lib/a3/pasos'

type ContextoA3 = {
  projectId: string
  code: string
  pasos: EstadosPasos
  fijarEstado(paso: NumeroPaso, estado: EstadoPaso | undefined): void
}

const Ctx = createContext<ContextoA3 | null>(null)

export function ProveedorA3({ projectId, code, pasos: inicial, children }: {
  projectId: string; code: string; pasos: EstadosPasos; children: React.ReactNode
}) {
  const [pasos, setPasos] = useState(inicial)
  const fijarEstado = useCallback((paso: NumeroPaso, estado: EstadoPaso | undefined) => {
    if (estado) setPasos(p => (p[paso] === estado ? p : { ...p, [paso]: estado }))
  }, [])
  const valor = useMemo(() => ({ projectId, code, pasos, fijarEstado }), [projectId, code, pasos, fijarEstado])
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useA3(): ContextoA3 {
  const c = useContext(Ctx)
  if (!c) throw new Error('useA3 se usa dentro de ProveedorA3')
  return c
}
```

- [ ] **Step 3:** `_components/cabecera-a3.tsx` (componente de servidor; reutiliza los de `/proyectos`):

```tsx
import Link from 'next/link'
import type { CabeceraA3 as Cabecera } from '@/lib/data/a3/lectura'
import { EstadoChip } from '../../_components/estado-chip'
import { TeamAvatars } from '../../_components/team-avatars'

export function CabeceraA3({ cab }: { cab: Cabecera }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-4 max-sm:flex-col">
      <div className="min-w-0">
        <Link href="/proyectos" className="text-[11.5px] font-medium text-apagado hover:text-tinta">← Proyectos</Link>
        <h1 className="mt-1 truncate font-display text-[22px] font-bold tracking-tight">{cab.titulo}</h1>
        <p className="mt-0.5 text-[12.5px] text-apagado">
          <span className="tabular-nums">{cab.code}</span> · {cab.cliente ?? 'Sin cliente'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <EstadoChip estado={cab.estado} />
        <TeamAvatars iniciales={cab.equipo} />
      </div>
    </div>
  )
}
```

- [ ] **Step 4:** `_components/pestanas-a3.tsx`:

```tsx
'use client'
import Link from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import { PASOS, type EstadoPaso } from '@/lib/a3/pasos'
import { useA3 } from './proveedor-a3'

const PUNTO: Record<EstadoPaso, string> = { todo: 'bg-borde', wip: 'bg-estado-alerta', done: 'bg-estado-bien' }
const TEXTO: Record<EstadoPaso, string> = { todo: 'sin empezar', wip: 'en curso', done: 'completo' }

export function PestanasA3() {
  const { code, pasos } = useA3()
  const activo = useSelectedLayoutSegment()
  return (
    <nav aria-label="Pasos del A3" className="-mb-px flex gap-1 overflow-x-auto">
      {PASOS.map(p => {
        const sel = activo === String(p.n)
        return (
          <Link
            key={p.n}
            href={`/proyectos/${code}/${p.n}`}
            aria-current={sel ? 'page' : undefined}
            className={`flex shrink-0 items-center gap-2 border-b-2 px-3 pb-3 pt-1 text-[12.5px] font-semibold ${
              sel ? 'border-marca text-tinta' : 'border-transparent text-apagado hover:text-tinta'}`}
          >
            <span className="font-display tabular-nums">{p.n}</span>
            <span>{p.etiqueta}</span>
            <span className={`h-1.5 w-1.5 rounded-full ${PUNTO[pasos[p.n]]}`} />
            <span className="sr-only">({TEXTO[pasos[p.n]]})</span>
          </Link>
        )
      })}
    </nav>
  )
}
```

- [ ] **Step 5:** `layout.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { cabeceraDe } from './_datos'
import { ProveedorA3 } from './_components/proveedor-a3'
import { CabeceraA3 } from './_components/cabecera-a3'
import { PestanasA3 } from './_components/pestanas-a3'

export default async function EditorA3Layout({ children, params }: {
  children: React.ReactNode
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  const cab = await cabeceraDe(code)
  if (!cab) notFound()
  return (
    <ProveedorA3 projectId={cab.id} code={cab.code} pasos={cab.pasos}>
      {/* h-full, no h-screen: mismo motivo que /proyectos (el header móvil ya ocupa viewport). */}
      <div className="flex h-full flex-col">
        <header className="shrink-0 border-b border-borde bg-white px-7 pt-5 max-sm:px-4">
          <CabeceraA3 cab={cab} />
          <PestanasA3 />
        </header>
        <div className="min-h-0 flex-1 overflow-auto px-7 py-5 max-sm:px-4">{children}</div>
      </div>
    </ProveedorA3>
  )
}
```

- [ ] **Step 6:** `page.tsx` (redirige al primer paso no completado, spec §2):

```tsx
import { notFound, redirect } from 'next/navigation'
import { primerPasoPendiente } from '@/lib/a3/pasos'
import { cabeceraDe } from './_datos'

export default async function EditorA3({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const cab = await cabeceraDe(code)
  if (!cab) notFound()
  redirect(`/proyectos/${cab.code}/${primerPasoPendiente(cab.pasos)}`)
}
```

- [ ] **Step 7:** `_components/paso-pendiente.tsx` (provisional: cada fase lo sustituye en su paso):

```tsx
import { PASOS, type NumeroPaso } from '@/lib/a3/pasos'

export function PasoPendiente({ paso }: { paso: NumeroPaso }) {
  return (
    <div className="rounded-lg border border-dashed border-borde bg-white p-8 text-center text-[13px] text-apagado">
      Paso {paso} · {PASOS[paso - 1].etiqueta}: en construcción.
    </div>
  )
}
```

- [ ] **Step 8:** `[paso]/page.tsx` (despachador; F4–F8 añaden un `case` por paso):

```tsx
import { notFound } from 'next/navigation'
import { parsearPaso } from '@/lib/a3/pasos'
import { cabeceraDe } from '../_datos'
import { PasoPendiente } from '../_components/paso-pendiente'

export default async function PasoA3({ params }: { params: Promise<{ code: string; paso: string }> }) {
  const { code, paso: texto } = await params
  const paso = parsearPaso(texto)
  if (!paso) notFound()
  const cab = await cabeceraDe(code)
  if (!cab) notFound()
  switch (paso) {
    default:
      return <PasoPendiente paso={paso} />
  }
}
```

- [ ] **Step 9: Verificar en el navegador** (flujo de verificación de la app; `.claude/launch.json` si
no existe: `{"version":"0.0.1","configurations":[{"name":"kaze","runtimeExecutable":"npm","runtimeArgs":["run","dev"],"port":3000}]}`).
Con sesión de `carmen@cota.test`:
- `/proyectos/A3-014` → redirige a `/proyectos/A3-014/5` (1–4 están `done` por el relleno).
- Las 7 pestañas se ven; la 5 está marcada; los puntos de 1–4 en verde.
- `/proyectos/A3-999` y `/proyectos/A3-014/8` → 404.
- Sin errores en la consola ni en `preview_logs`.

- [ ] **Step 10:** Run `npx tsc --noEmit` y `npm run build` → sin errores. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_datos.ts" "app/(app)/proyectos/[code]/layout.tsx" "app/(app)/proyectos/[code]/page.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx" "app/(app)/proyectos/[code]/_components/proveedor-a3.tsx" "app/(app)/proyectos/[code]/_components/cabecera-a3.tsx" "app/(app)/proyectos/[code]/_components/pestanas-a3.tsx" "app/(app)/proyectos/[code]/_components/paso-pendiente.tsx"
git commit -m "feat(editor-a3): rutas por paso, cabecera y pestañas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3.3: Autoguardado, indicador, marcar completo y piezas de formulario

**Files** (todos en `app/(app)/proyectos/[code]/_components/`):
- Create: `use-autoguardado.ts`, `use-guardado-filas.ts`, `indicador-guardado.tsx`, `boton-completo.tsx`,
  `marco-paso.tsx`, `campos.tsx`, `diagrama-flujo.tsx`

- [ ] **Step 1:** `use-autoguardado.ts` (pasos 1–5, spec §4.1–§4.2):

```ts
'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ColaGuardado, type EstadoGuardado } from '@/lib/a3/cola-guardado'
import type { PasoContenido } from '@/lib/a3/pasos'
import type { ContenidoPorPaso } from '@/lib/a3/tipos'
import { guardarPasoAction } from '../actions'
import { useA3 } from './proveedor-a3'

export function useAutoguardado<P extends PasoContenido>(paso: P, inicial: ContenidoPorPaso[P], revInicial: number) {
  const { projectId, fijarEstado } = useA3()
  const [valor, setValor] = useState(inicial)
  const [estado, setEstado] = useState<EstadoGuardado>({ estado: 'guardado' })
  const [aviso, setAviso] = useState<string | null>(null)
  // Sube cada vez que el servidor impone su versión (conflicto o bloqueo).
  const reemplazos = useRef(0)
  // Justificación del alta de una contramedida con línea base (§4.3): solo viaja con el guardado que
  // la provoca, nunca con los de texto que puedan quedar pendientes.
  const justificacion = useRef<Justificacion | null>(null)

  const [cola] = useState(() => new ColaGuardado<ContenidoPorPaso[P]>(revInicial, {
    enviar: (doc, rev, id) => guardarPasoAction(projectId, paso, doc, rev, id, justificacion.current ?? undefined),
    alCambiarEstado: setEstado,
    alReemplazar: (doc, _rev, mensaje) => {
      reemplazos.current++
      setValor(doc)
      setAviso(mensaje)
    },
    alGuardar: r => fijarEstado(paso, r.estado),
  }))

  // Al salir del paso se envía lo pendiente (§4.1); luego se sueltan los temporizadores.
  useEffect(() => () => { void cola.ahoraMismo().finally(() => cola.destruir()) }, [cola])

  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => { if (cola.hayPendientes()) e.preventDefault() }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [cola])

  /** Cambio de texto: diferido. */
  const cambiar = useCallback((nuevo: ContenidoPorPaso[P]) => {
    setValor(nuevo)
    setAviso(null)
    cola.programar(nuevo)
  }, [cola])

  /** Cambio estructural: primero sale el texto pendiente en su propio guardado, luego el cambio (§4.1).
   *  `con` es la justificación del alta con línea base y solo acompaña a ese segundo guardado. */
  const cambiarYa = useCallback(async (nuevo: ContenidoPorPaso[P], con?: Justificacion) => {
    setValor(nuevo)
    setAviso(null)
    const antes = reemplazos.current
    await cola.ahoraMismo()
    if (reemplazos.current !== antes) return // el servidor impuso otra versión: este cambio se descarta
    justificacion.current = con ?? null
    try { await cola.ahoraMismo(nuevo) } finally { justificacion.current = null }
  }, [cola])

  const reintentar = useCallback(() => { void cola.reintentar() }, [cola])

  return { valor, cambiar, cambiarYa, estado, aviso, reintentar }
}
```

- [ ] **Step 2:** `use-guardado-filas.ts` (pasos 6–7 y KPIs, spec §4.4):

```ts
'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EstadoGuardado } from '@/lib/a3/cola-guardado'
import { GuardadoFilas } from '@/lib/a3/guardado-filas'
import type { NumeroPaso } from '@/lib/a3/pasos'
import type { ResultadoPaso } from '../actions'
import { useA3 } from './proveedor-a3'

type Accion<T> = () => Promise<ResultadoPaso<T>>

export function useGuardadoFilas(paso: NumeroPaso) {
  const { fijarEstado } = useA3()
  const [estado, setEstado] = useState<EstadoGuardado>({ estado: 'guardado' })
  const [g] = useState(() => new GuardadoFilas({ alCambiarEstado: setEstado }))
  const secuencia = useRef(0)

  useEffect(() => () => { void g.vaciar().finally(() => g.destruir()) }, [g])
  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => { if (g.hayPendientes()) e.preventDefault() }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [g])

  const conEstado = useCallback(<T,>(f: Accion<T>) => async () => {
    const r = await f()
    if (r.ok) fijarEstado(paso, r.estadoPaso)
    return r
  }, [paso, fijarEstado])

  return useMemo(() => ({
    estado,
    /** Campo de texto: la última escritura de `clave` sale tras 1 s sin cambios. */
    diferir: <T,>(clave: string, f: Accion<T>) => g.programar(clave, conEstado(f)),
    /** Alta, baja o casilla: sale ya y devuelve el valor (o null si falló; el indicador dice por qué). */
    ahora: async <T,>(f: Accion<T>): Promise<T | null> => {
      let valor: T | null = null
      await g.ahoraMismo(`ya:${++secuencia.current}`, async () => {
        const r = await conEstado(f)()
        if (r.ok) valor = r.valor
        return r
      })
      return valor
    },
  }), [estado, g, conEstado])
}
```

- [ ] **Step 3:** `indicador-guardado.tsx`:

```tsx
'use client'
import type { EstadoGuardado } from '@/lib/a3/cola-guardado'
import { textoEstado } from '@/lib/a3/estado-guardado'

export function IndicadorGuardado({ estado, onReintentar }: { estado: EstadoGuardado; onReintentar?: () => void }) {
  const color =
    estado.estado === 'error' ? 'text-estado-mal'
    : estado.estado === 'sin_conexion' ? 'text-estado-alerta-texto'
    : 'text-apagado'
  return (
    <span role="status" aria-live="polite" className={`text-[11.5px] font-medium ${color}`}>
      {estado.estado === 'guardado' && '✓ '}
      {textoEstado(estado)}
      {estado.estado === 'error' && onReintentar && (
        <button type="button" onClick={onReintentar} className="ml-2 font-semibold underline">Reintentar</button>
      )}
    </span>
  )
}
```

- [ ] **Step 4:** `boton-completo.tsx` (decisión 6: «completo» solo cuando el consultor lo marca):

```tsx
'use client'
import { useState } from 'react'
import type { NumeroPaso } from '@/lib/a3/pasos'
import { marcarPasoAction } from '../actions'
import { useA3 } from './proveedor-a3'

export function BotonCompleto({ paso }: { paso: NumeroPaso }) {
  const { projectId, pasos, fijarEstado } = useA3()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const completo = pasos[paso] === 'done'

  async function alternar() {
    setOcupado(true)
    setError(null)
    const r = await marcarPasoAction(projectId, paso, !completo)
    setOcupado(false)
    if (r.ok) fijarEstado(paso, r.valor.estado)
    else setError(r.mensaje)
  }

  return (
    <div className="flex items-center gap-2">
      {error && <span role="alert" className="text-[11.5px] font-semibold text-estado-mal">{error}</span>}
      <button
        type="button"
        onClick={alternar}
        disabled={ocupado}
        aria-pressed={completo}
        className={`rounded-md border px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50 ${
          completo ? 'border-estado-bien/30 bg-estado-bien/10 text-estado-bien' : 'border-borde bg-white text-tinta hover:border-tinta'}`}
      >
        {completo ? '✓ Paso completo · Reabrir' : 'Marcar paso como completo'}
      </button>
    </div>
  )
}
```

- [ ] **Step 5:** `marco-paso.tsx` (título, subtítulo, indicador, botón y aviso de conflicto):

```tsx
'use client'
import type { EstadoGuardado } from '@/lib/a3/cola-guardado'
import { PASOS, type NumeroPaso } from '@/lib/a3/pasos'
import { BotonCompleto } from './boton-completo'
import { IndicadorGuardado } from './indicador-guardado'

export function MarcoPaso({ paso, subtitulo, estado, onReintentar, aviso, children }: {
  paso: NumeroPaso
  subtitulo: string
  estado: EstadoGuardado
  onReintentar?: () => void
  aviso?: string | null
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby="titulo-paso" className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="titulo-paso" className="font-display text-lg font-bold tracking-tight">
            Paso {paso} · {PASOS[paso - 1].etiqueta}
          </h2>
          <p className="mt-1 max-w-2xl text-[12.5px] text-apagado">{subtitulo}</p>
        </div>
        <div className="flex items-center gap-3">
          <IndicadorGuardado estado={estado} onReintentar={onReintentar} />
          <BotonCompleto paso={paso} />
        </div>
      </div>
      {aviso && (
        <div role="alert" className="mb-4 rounded-md border border-estado-alerta/40 bg-white px-3 py-2 text-[12.5px] font-medium text-estado-alerta-texto">
          {aviso}
        </div>
      )}
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}
```

- [ ] **Step 6:** `campos.tsx` (piezas de formulario; etiqueta siempre asociada, visible u `sr-only`):

```tsx
'use client'
import { useId, useState } from 'react'
import { MAX_CORTO, MAX_LARGO, decimal, formatoDecimal } from '@/lib/a3/texto'

export const claseInput =
  'w-full rounded-md border border-borde bg-white px-2.5 py-1.5 text-[13px] text-tinta outline-none focus:border-tinta focus-visible:ring-2 focus-visible:ring-marca/30 disabled:bg-panel'

function Etiqueta({ htmlFor, texto, oculta }: { htmlFor: string; texto: string; oculta?: boolean }) {
  return <label htmlFor={htmlFor} className={oculta ? 'sr-only' : 'mb-1 block text-[11px] font-semibold text-apagado'}>{texto}</label>
}

export function Tarjeta({ titulo, accion, children, className = '' }: {
  titulo?: string; accion?: React.ReactNode; children: React.ReactNode; className?: string
}) {
  return (
    <div className={`rounded-lg border border-borde bg-white p-5 max-sm:p-4 ${className}`}>
      {(titulo || accion) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {titulo && <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">{titulo}</h3>}
          {accion}
        </div>
      )}
      {children}
    </div>
  )
}

type Base = { etiqueta: string; ocultarEtiqueta?: boolean; className?: string; placeholder?: string }

export function CampoTexto({ etiqueta, ocultarEtiqueta, className = '', placeholder, valor, onCambio }: Base & {
  valor: string; onCambio(v: string): void
}) {
  const id = useId()
  return (
    <div className={className}>
      <Etiqueta htmlFor={id} texto={etiqueta} oculta={ocultarEtiqueta} />
      {/* maxLength = el tope del normalizador: si no, el servidor recorta en silencio y se pierde al recargar. */}
      <input id={id} className={claseInput} maxLength={MAX_CORTO} value={valor} placeholder={placeholder} onChange={e => onCambio(e.target.value)} />
    </div>
  )
}

export function AreaTexto({ etiqueta, ocultarEtiqueta, className = '', placeholder, valor, onCambio, filas = 3 }: Base & {
  valor: string; onCambio(v: string): void; filas?: number
}) {
  const id = useId()
  return (
    <div className={className}>
      <Etiqueta htmlFor={id} texto={etiqueta} oculta={ocultarEtiqueta} />
      <textarea id={id} rows={filas} className={`${claseInput} resize-y`} maxLength={MAX_LARGO} value={valor} placeholder={placeholder} onChange={e => onCambio(e.target.value)} />
    </div>
  )
}

/** Número con coma o punto. Mientras tiene el foco conserva lo tecleado; sin foco muestra el valor. */
export function CampoNumero({ etiqueta, ocultarEtiqueta, className = '', placeholder, valor, onCambio, sufijo }: Base & {
  valor: number | null; onCambio(v: number | null): void; sufijo?: string
}) {
  const id = useId()
  const [foco, setFoco] = useState(false)
  const [texto, setTexto] = useState('')
  return (
    <div className={className}>
      <Etiqueta htmlFor={id} texto={etiqueta} oculta={ocultarEtiqueta} />
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          inputMode="decimal"
          className={`${claseInput} tabular-nums`}
          placeholder={placeholder}
          value={foco ? texto : formatoDecimal(valor, 2)}
          onFocus={() => { setTexto(formatoDecimal(valor, 2)); setFoco(true) }}
          onBlur={() => setFoco(false)}
          onChange={e => { setTexto(e.target.value); onCambio(decimal(e.target.value)) }}
        />
        {sufijo && <span className="shrink-0 text-[11.5px] text-apagado">{sufijo}</span>}
      </div>
    </div>
  )
}

export function CampoFecha({ etiqueta, ocultarEtiqueta, className = '', valor, onCambio }: Base & {
  valor: string | null; onCambio(v: string | null): void
}) {
  const id = useId()
  return (
    <div className={className}>
      <Etiqueta htmlFor={id} texto={etiqueta} oculta={ocultarEtiqueta} />
      <input id={id} type="date" className={`${claseInput} tabular-nums`} value={valor ?? ''} onChange={e => onCambio(e.target.value || null)} />
    </div>
  )
}

export function Selector<T extends string>({ etiqueta, ocultarEtiqueta, className = '', valor, opciones, onCambio }: Base & {
  valor: T; opciones: readonly { valor: T; texto: string }[]; onCambio(v: T): void
}) {
  const id = useId()
  return (
    <div className={className}>
      <Etiqueta htmlFor={id} texto={etiqueta} oculta={ocultarEtiqueta} />
      <select id={id} className={claseInput} value={valor} onChange={e => onCambio(e.target.value as T)}>
        {opciones.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
    </div>
  )
}

export function Casilla({ etiqueta, marcado, onCambio, deshabilitado, className = '' }: {
  etiqueta: string; marcado: boolean; onCambio(v: boolean): void; deshabilitado?: boolean; className?: string
}) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-semibold text-tinta ${deshabilitado ? 'opacity-60' : ''} ${className}`}>
      <input type="checkbox" className="h-4 w-4 accent-[var(--color-marca)]" checked={marcado} disabled={deshabilitado} onChange={e => onCambio(e.target.checked)} />
      {etiqueta}
    </label>
  )
}

export function BotonAgregar({ children, onClick, deshabilitado }: { children: React.ReactNode; onClick(): void; deshabilitado?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={deshabilitado}
      className="self-start rounded-md border border-dashed border-marca/50 bg-marca/10 px-3 py-1.5 text-[12px] font-semibold text-tinta hover:bg-marca/15 disabled:opacity-50">
      <span className="text-marca">+</span> {children}
    </button>
  )
}

export function BotonIcono({ etiqueta, onClick, children, deshabilitado }: {
  etiqueta: string; onClick(): void; children: React.ReactNode; deshabilitado?: boolean
}) {
  return (
    <button type="button" aria-label={etiqueta} title={etiqueta} onClick={onClick} disabled={deshabilitado}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-borde bg-white text-[12px] text-apagado hover:border-tinta hover:text-tinta disabled:opacity-40">
      {children}
    </button>
  )
}
```

- [ ] **Step 7:** `diagrama-flujo.tsx` (cadena de actividades de los pasos 1, 2 y 5; HTML, se reordena
en móvil):

```tsx
export type NodoFlujo = {
  etiqueta: string
  variante?: 'normal' | 'extremo' | 'problema' | 'nuevo' | 'modificado' | 'eliminado'
  nota?: string
}

const CLASE: Record<NonNullable<NodoFlujo['variante']>, string> = {
  normal: 'border-borde bg-white text-tinta',
  extremo: 'border-tinta bg-tinta text-white',
  problema: 'border-estado-mal/40 bg-estado-mal/10 text-estado-mal',
  nuevo: 'border-estado-bien/40 bg-estado-bien/10 text-estado-bien',
  modificado: 'border-estado-alerta/40 bg-estado-alerta/10 text-estado-alerta-texto',
  eliminado: 'border-borde bg-panel text-apagado line-through',
}

export function DiagramaFlujo({ nodos, etiqueta }: { nodos: NodoFlujo[]; etiqueta: string }) {
  return (
    <ol aria-label={etiqueta} className="flex flex-wrap items-start gap-y-3">
      {nodos.map((n, i) => (
        <li key={i} className="flex items-start">
          {i > 0 && <span aria-hidden className="mx-1.5 mt-2 text-apagado">→</span>}
          <div className="flex max-w-[160px] flex-col items-center gap-1">
            <span className={`rounded-md border px-2.5 py-1.5 text-center text-[12px] font-semibold ${CLASE[n.variante ?? 'normal']}`}>
              {n.etiqueta || '—'}
            </span>
            {n.nota && <span className="text-center text-[10.5px] font-medium text-apagado">{n.nota}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}
```

- [ ] **Step 8:** Run `npx tsc --noEmit` → sin errores. Run `npm run lint -- "app/(app)/proyectos/[code]"` →
sin errores en estos archivos (los 111 errores preexistentes de `reference/` no cuentan).
- [ ] **Step 9: Commit**

```bash
git add "app/(app)/proyectos/[code]/_components/use-autoguardado.ts" "app/(app)/proyectos/[code]/_components/use-guardado-filas.ts" "app/(app)/proyectos/[code]/_components/indicador-guardado.tsx" "app/(app)/proyectos/[code]/_components/boton-completo.tsx" "app/(app)/proyectos/[code]/_components/marco-paso.tsx" "app/(app)/proyectos/[code]/_components/campos.tsx" "app/(app)/proyectos/[code]/_components/diagrama-flujo.tsx"
git commit -m "feat(editor-a3): autoguardado, indicador, marcar completo y campos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3.4: E2E del esqueleto y cierre de F3

**Files:** Create `e2e/editor-a3.spec.ts`

- [ ] **Step 1: Test** — crear `e2e/editor-a3.spec.ts`:

```ts
import { test, expect } from '@playwright/test'

// Requiere el stack local seedeado (npm run seed): A3-014 tiene los pasos 1–4 en done.
test.describe('Editor A3 · esqueleto', () => {
  test('/proyectos/A3-014 lleva al primer paso no completado', async ({ page }) => {
    await page.goto('/proyectos/A3-014')
    await expect(page).toHaveURL(/\/proyectos\/A3-014\/5$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/conciliaciones/i)
    await expect(page.getByRole('navigation', { name: 'Pasos del A3' }).getByRole('link')).toHaveCount(7)
  })

  test('código o paso inexistente → 404', async ({ page }) => {
    expect((await page.goto('/proyectos/A3-999'))?.status()).toBe(404)
    expect((await page.goto('/proyectos/A3-014/8'))?.status()).toBe(404)
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS en `escritorio` y `movil`.
- [ ] **Step 3:** Run `npm test` y `npx tsc --noEmit` → verde.
- [ ] **Step 4: Commit y estado** (F3 → ✅; siguiente: Task 4.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): E2E del esqueleto; F3 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

# F4 · Pasos 1–3 (primer punto usable)

Cada paso = un componente de cliente en `_components/paso-N/` que recibe lo que carga
`[paso]/page.tsx`. Patrón: `useAutoguardado` para el `jsonb` (texto → `cambiar`, estructura →
`cambiarYa`) y `useGuardadoFilas` para las filas (texto → `diferir`, altas/bajas/casillas → `ahora`).

### Task 4.1: Paso 1 · Contexto (descripción, datos generales, KPIs, flujo)

**Files:**
- Create: `app/(app)/proyectos/[code]/_components/paso-1/paso-contexto.tsx`
- Create: `app/(app)/proyectos/[code]/_components/paso-1/kpis-proyecto.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 1)

Referencia visual: proto:592-640 (Paso 1) y `vmContexto` (proto:1486-1520).

- [ ] **Step 1:** `paso-1/kpis-proyecto.tsx` — los KPIs son filas de `kpis` (decisión K):

```tsx
'use client'
import type { KpiA3 } from '@/lib/data/a3/lectura'
import { MAX_KPIS } from '@/lib/data/a3/kpis'
import { actualizarKpiAction, borrarKpiAction, crearKpiAction } from '../../actions'
import { useA3 } from '../proveedor-a3'
import { AreaTexto, BotonAgregar, BotonIcono, CampoNumero, CampoTexto, Casilla, Tarjeta } from '../campos'
import type { useGuardadoFilas } from '../use-guardado-filas'

type Filas = ReturnType<typeof useGuardadoFilas>

export function KpisProyecto({ kpis, setKpis, filas }: { kpis: KpiA3[]; setKpis(k: KpiA3[]): void; filas: Filas }) {
  const { projectId } = useA3()

  function editar(id: string, cambio: Partial<KpiA3>) {
    setKpis(kpis.map(k => (k.id === id ? { ...k, ...cambio } : k)))
    for (const [campo, v] of Object.entries(cambio)) {
      filas.diferir(`kpis:${id}:${campo}`, () => actualizarKpiAction(projectId, 1, id, { [campo]: v }))
    }
  }

  async function crear() {
    const k = await filas.ahora(() => crearKpiAction(projectId, 1))
    if (k) setKpis([...kpis, k])
  }

  async function borrar(id: string) {
    const ok = await filas.ahora(() => borrarKpiAction(projectId, 1, id))
    if (ok !== null) setKpis(kpis.filter(k => k.id !== id))
  }

  return (
    <Tarjeta titulo={`KPIs del proyecto · ${kpis.length}/${MAX_KPIS}`}>
      <p className="mb-3 text-[12px] text-apagado">Los mismos indicadores que se fijan en la Meta (Paso 3) y se miden en el Seguimiento (Paso 7).</p>
      <div className="flex flex-col gap-3">
        {kpis.map((k, i) => (
          <div key={k.id} className="grid grid-cols-[1.4fr_2fr_110px_90px_auto_auto] items-end gap-2 rounded-md border border-borde p-3 max-md:grid-cols-2">
            <CampoTexto etiqueta={`KPI ${i + 1}`} valor={k.nombre} onCambio={v => editar(k.id, { nombre: v })} />
            <AreaTexto etiqueta="Dolor" filas={1} valor={k.descripcion} onCambio={v => editar(k.id, { descripcion: v })} />
            <CampoNumero etiqueta="Línea base" valor={k.base} onCambio={v => editar(k.id, { base: v })} />
            <CampoTexto etiqueta="Unidad" valor={k.unidad} onCambio={v => editar(k.id, { unidad: v })} />
            <Casilla etiqueta="Mejor si baja" marcado={k.mejorBaja} onCambio={v => editar(k.id, { mejorBaja: v })} className="pb-2" />
            <BotonIcono
              etiqueta={k.mediciones.length ? 'Tiene mediciones: no se puede borrar' : `Quitar KPI ${i + 1}`}
              deshabilitado={k.mediciones.length > 0}
              onClick={() => void borrar(k.id)}
            >✕</BotonIcono>
          </div>
        ))}
        <BotonAgregar onClick={() => void crear()} deshabilitado={kpis.length >= MAX_KPIS}>Agregar KPI</BotonAgregar>
      </div>
    </Tarjeta>
  )
}
```

`actualizarKpiAction` recibe `{ [campo]: v }` con las claves de `CambioKpi` (`nombre`, `descripcion`,
`unidad`, `base`, `mejorBaja`): coinciden con las de `KpiA3`. Si `tsc` protesta por el índice
dinámico, tipar `campo as keyof CambioKpi`.

- [ ] **Step 2:** `paso-1/paso-contexto.tsx`:

```tsx
'use client'
import { useState } from 'react'
import { ICONOS } from '@/lib/a3/catalogo'
import { combinarEstados } from '@/lib/a3/estado-guardado'
import { agregar, actualizar, mover, quitar } from '@/lib/a3/listas'
import { TOPES } from '@/lib/a3/normalizar'
import type { Contexto } from '@/lib/a3/tipos'
import type { KpiA3 } from '@/lib/data/a3/lectura'
import { AreaTexto, BotonAgregar, BotonIcono, CampoTexto, Selector, Tarjeta } from '../campos'
import { DiagramaFlujo } from '../diagrama-flujo'
import { MarcoPaso } from '../marco-paso'
import { useAutoguardado } from '../use-autoguardado'
import { useGuardadoFilas } from '../use-guardado-filas'
import { KpisProyecto } from './kpis-proyecto'

export function PasoContexto({ contenido, rev, kpis: kpisIniciales }: { contenido: Contexto; rev: number; kpis: KpiA3[] }) {
  const a = useAutoguardado(1, contenido, rev)
  const filas = useGuardadoFilas(1)
  const [kpis, setKpis] = useState(kpisIniciales)
  const c = a.valor
  const set = (cambio: Partial<Contexto>) => a.cambiar({ ...c, ...cambio })
  const setYa = (cambio: Partial<Contexto>) => void a.cambiarYa({ ...c, ...cambio })
  const flujo = c.flujo
  const nombreKpi = (id: string | null) => kpis.find(k => k.id === id)?.nombre

  return (
    <MarcoPaso paso={1} subtitulo="Retrato del cliente, el área y el proceso — la fotografía de dónde arranca el A3."
      estado={combinarEstados(a.estado, filas.estado)} onReintentar={a.reintentar} aviso={a.aviso}>
      <Tarjeta titulo="Descripción">
        <AreaTexto etiqueta="Descripción del contexto" ocultarEtiqueta filas={4} valor={c.descripcion} onCambio={v => set({ descripcion: v })} />
      </Tarjeta>

      <Tarjeta titulo="Datos generales">
        <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
          {c.generales.map((g, i) => (
            <div key={i} className="grid grid-cols-[64px_1fr_1fr_auto] items-end gap-2">
              <Selector etiqueta="Icono" valor={g.icono} opciones={ICONOS.map(x => ({ valor: x, texto: x }))}
                onCambio={v => setYa({ generales: actualizar(c.generales, i, { icono: v }) })} />
              <CampoTexto etiqueta="Dato" valor={g.etiqueta} onCambio={v => set({ generales: actualizar(c.generales, i, { etiqueta: v }) })} />
              <CampoTexto etiqueta="Valor" valor={g.valor} onCambio={v => set({ generales: actualizar(c.generales, i, { valor: v }) })} />
              <BotonIcono etiqueta={`Quitar dato ${i + 1}`} onClick={() => setYa({ generales: quitar(c.generales, i) })}>✕</BotonIcono>
            </div>
          ))}
        </div>
        <div className="mt-3">
          <BotonAgregar deshabilitado={c.generales.length >= TOPES.generales}
            onClick={() => setYa({ generales: agregar(c.generales, { icono: '📊', etiqueta: 'Nuevo dato', valor: '' }, TOPES.generales) })}>
            Agregar dato
          </BotonAgregar>
        </div>
      </Tarjeta>

      <KpisProyecto kpis={kpis} setKpis={setKpis} filas={filas} />

      <Tarjeta titulo="Flujo del proceso">
        <div className="mb-4">
          <DiagramaFlujo etiqueta="Flujo del proceso" nodos={[
            { etiqueta: flujo.inicio, variante: 'extremo' },
            ...flujo.actividades.map(x => ({ etiqueta: x.etiqueta, nota: nombreKpi(x.kpiId) ? `KPI · ${nombreKpi(x.kpiId)}` : undefined })),
            { etiqueta: flujo.fin, variante: 'extremo' },
          ]} />
        </div>
        <div className="flex flex-col gap-2">
          <CampoTexto etiqueta="Inicio" valor={flujo.inicio} onCambio={v => set({ flujo: { ...flujo, inicio: v } })} className="max-w-xs" />
          {flujo.actividades.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_220px_auto_auto_auto] items-end gap-2 max-md:grid-cols-[1fr_auto_auto_auto]">
              <CampoTexto etiqueta={`Actividad ${i + 1}`} valor={x.etiqueta}
                onCambio={v => set({ flujo: { ...flujo, actividades: actualizar(flujo.actividades, i, { etiqueta: v }) } })} />
              <Selector etiqueta="KPI que se mide aquí" className="max-md:col-span-4"
                valor={x.kpiId ?? ''}
                opciones={[{ valor: '', texto: '—' }, ...kpis.map(k => ({ valor: k.id, texto: k.nombre || 'KPI sin nombre' }))]}
                onCambio={v => setYa({ flujo: { ...flujo, actividades: actualizar(flujo.actividades, i, { kpiId: v || null }) } })} />
              <BotonIcono etiqueta="Subir" deshabilitado={i === 0} onClick={() => setYa({ flujo: { ...flujo, actividades: mover(flujo.actividades, i, -1) } })}>↑</BotonIcono>
              <BotonIcono etiqueta="Bajar" deshabilitado={i === flujo.actividades.length - 1} onClick={() => setYa({ flujo: { ...flujo, actividades: mover(flujo.actividades, i, 1) } })}>↓</BotonIcono>
              <BotonIcono etiqueta={`Quitar actividad ${i + 1}`} onClick={() => setYa({ flujo: { ...flujo, actividades: quitar(flujo.actividades, i) } })}>✕</BotonIcono>
            </div>
          ))}
          <BotonAgregar deshabilitado={flujo.actividades.length >= TOPES.flujo}
            onClick={() => setYa({ flujo: { ...flujo, actividades: agregar(flujo.actividades, { etiqueta: 'Nueva actividad', kpiId: null }, TOPES.flujo) } })}>
            Agregar actividad
          </BotonAgregar>
          <CampoTexto etiqueta="Fin" valor={flujo.fin} onCambio={v => set({ flujo: { ...flujo, fin: v } })} className="max-w-xs" />
        </div>
      </Tarjeta>
    </MarcoPaso>
  )
}
```

- [ ] **Step 3:** `[paso]/page.tsx` — añadir la carga y el `case 1` (imports arriba):

```tsx
import { createClient } from '@/lib/supabase/server'
import { getContenidoPaso, getKpisA3 } from '@/lib/data/a3/lectura'
import { PasoContexto } from '../_components/paso-1/paso-contexto'
```

```tsx
  const db = await createClient()
  switch (paso) {
    case 1: {
      const kpis = await getKpisA3(db, cab.id)
      const { contenido, rev } = await getContenidoPaso(db, cab.id, 1, { kpiIds: new Set(kpis.map(k => k.id)) })
      return <PasoContexto key={cab.id} contenido={contenido} rev={rev} kpis={kpis} />
    }
    default:
      return <PasoPendiente paso={paso} />
  }
```

**`key={cab.id}` en cada paso:** así el estado local (y la cola de guardado) no se hereda al cambiar
de proyecto. Todos los `case` lo llevan.

- [ ] **Step 4: Verificar en el navegador** (`/proyectos/A3-014/1`, sesión de Carmen):
- escribir en la descripción → el indicador pasa por «Cambios sin guardar» → «Guardando…» → «✓ Guardado»;
- recargar → el texto sigue ahí; la pestaña 1 conserva su punto verde (ya era `done`);
- en A3-030 (paso 1 `done` por el relleno) o en un proyecto con el paso en `todo`: escribir pasa la
  pestaña a ámbar (`wip`) sin recargar;
- agregar un KPI, ponerle nombre y línea base, recargar → persiste; el botón de quitar está
  deshabilitado en los KPIs de A3-014 (tienen mediciones);
- agregar una actividad al flujo y asignarle un KPI → el diagrama muestra «KPI · …».
- consola sin errores. Captura de pantalla como prueba.

- [ ] **Step 5:** Run `npx tsc --noEmit` → sin errores. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-1/paso-contexto.tsx" "app/(app)/proyectos/[code]/_components/paso-1/kpis-proyecto.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 1 · contexto con KPIs y flujo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4.2: Paso 2 · Condición actual

**Files:**
- Create: `app/(app)/proyectos/[code]/_components/paso-2/paso-actual.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 2)

Referencia visual: proto:641-700 y `vmActual` (proto:1521-1535).

- [ ] **Step 1:** `paso-2/paso-actual.tsx`:

```tsx
'use client'
import { actualizar, agregar, mover, quitar } from '@/lib/a3/listas'
import { TOPES } from '@/lib/a3/normalizar'
import type { Actual } from '@/lib/a3/tipos'
import { AreaTexto, BotonAgregar, BotonIcono, Casilla, CampoTexto, Tarjeta } from '../campos'
import { DiagramaFlujo } from '../diagrama-flujo'
import { MarcoPaso } from '../marco-paso'
import { useAutoguardado } from '../use-autoguardado'

export function PasoActual({ contenido, rev, procesos }: { contenido: Actual; rev: number; procesos?: React.ReactNode }) {
  const a = useAutoguardado(2, contenido, rev)
  const c = a.valor
  const set = (cambio: Partial<Actual>) => a.cambiar({ ...c, ...cambio })
  const setYa = (cambio: Partial<Actual>) => void a.cambiarYa({ ...c, ...cambio })
  const problemas = c.flujo.filter(x => x.problema).length

  return (
    <MarcoPaso paso={2} subtitulo="Los hechos, medidos. El punto de partida contra el que compararemos."
      estado={a.estado} onReintentar={a.reintentar} aviso={a.aviso}>
      <Tarjeta titulo="Métricas de la situación actual">
        <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
          {c.metricas.map((m, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-md border border-borde p-3">
              <div className="grid grid-cols-[1fr_90px_70px_auto] items-end gap-2">
                <CampoTexto etiqueta="Métrica" valor={m.etiqueta} onCambio={v => set({ metricas: actualizar(c.metricas, i, { etiqueta: v }) })} />
                <CampoTexto etiqueta="Valor" valor={m.valor} onCambio={v => set({ metricas: actualizar(c.metricas, i, { valor: v }) })} />
                <CampoTexto etiqueta="Unidad" valor={m.unidad} onCambio={v => set({ metricas: actualizar(c.metricas, i, { unidad: v }) })} />
                <BotonIcono etiqueta={`Quitar métrica ${i + 1}`} onClick={() => setYa({ metricas: quitar(c.metricas, i) })}>✕</BotonIcono>
              </div>
              <AreaTexto etiqueta="Dolor" filas={2} valor={m.dolor} onCambio={v => set({ metricas: actualizar(c.metricas, i, { dolor: v }) })} />
            </div>
          ))}
        </div>
        <div className="mt-3">
          <BotonAgregar deshabilitado={c.metricas.length >= TOPES.metricas}
            onClick={() => setYa({ metricas: agregar(c.metricas, { etiqueta: 'Nueva métrica', valor: '', unidad: '', dolor: '' }, TOPES.metricas) })}>
            Agregar métrica
          </BotonAgregar>
        </div>
      </Tarjeta>

      <Tarjeta titulo={`Flujo actual · ${problemas} con problema`}>
        <div className="mb-4">
          <DiagramaFlujo etiqueta="Flujo actual" nodos={c.flujo.map(x => ({ etiqueta: x.etiqueta, variante: x.problema ? 'problema' : 'normal' }))} />
        </div>
        <div className="flex flex-col gap-2">
          {c.flujo.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_auto_auto_auto] items-end gap-2">
              <CampoTexto etiqueta={`Actividad ${i + 1}`} valor={x.etiqueta} onCambio={v => set({ flujo: actualizar(c.flujo, i, { etiqueta: v }) })} />
              <Casilla etiqueta="Problema" marcado={x.problema} onCambio={v => setYa({ flujo: actualizar(c.flujo, i, { problema: v }) })} className="pb-2" />
              <BotonIcono etiqueta="Subir" deshabilitado={i === 0} onClick={() => setYa({ flujo: mover(c.flujo, i, -1) })}>↑</BotonIcono>
              <BotonIcono etiqueta="Bajar" deshabilitado={i === c.flujo.length - 1} onClick={() => setYa({ flujo: mover(c.flujo, i, 1) })}>↓</BotonIcono>
              <BotonIcono etiqueta={`Quitar actividad ${i + 1}`} onClick={() => setYa({ flujo: quitar(c.flujo, i) })}>✕</BotonIcono>
            </div>
          ))}
          <BotonAgregar deshabilitado={c.flujo.length >= TOPES.flujo}
            onClick={() => setYa({ flujo: agregar(c.flujo, { etiqueta: 'Nueva actividad', problema: false }, TOPES.flujo) })}>
            Agregar actividad
          </BotonAgregar>
        </div>
      </Tarjeta>

      {procesos}
    </MarcoPaso>
  )
}
```

`procesos` es el hueco de la tarjeta «Procesos vinculados» (Tarea 9.3); hasta entonces no se pasa.

- [ ] **Step 2:** `[paso]/page.tsx` — `case 2`:

```tsx
    case 2: {
      const { contenido, rev } = await getContenidoPaso(db, cab.id, 2)
      return <PasoActual key={cab.id} contenido={contenido} rev={rev} />
    }
```

(import `PasoActual` de `../_components/paso-2/paso-actual`.)

- [ ] **Step 3: Verificar en el navegador** (`/proyectos/A3-014/2`): métricas y flujo se editan,
persisten al recargar, marcar «Problema» resalta la actividad en rojo y actualiza el recuento. Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-2/paso-actual.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 2 · condición actual

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4.3: Paso 3 · Meta (objetivo, fecha y meta de cada KPI)

**Files:**
- Create: `app/(app)/proyectos/[code]/_components/paso-3/paso-meta.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 3)

Referencia visual: proto:702-735. El «de → a» del prototipo se generaliza a una fila por KPI:
`base → meta` (decisión K).

- [ ] **Step 1:** `paso-3/paso-meta.tsx`:

```tsx
'use client'
import Link from 'next/link'
import { useState } from 'react'
import { combinarEstados } from '@/lib/a3/estado-guardado'
import { formatoDecimal } from '@/lib/a3/texto'
import type { Meta } from '@/lib/a3/tipos'
import type { KpiA3 } from '@/lib/data/a3/lectura'
import { actualizarKpiAction } from '../../actions'
import { useA3 } from '../proveedor-a3'
import { AreaTexto, CampoFecha, CampoNumero, Tarjeta } from '../campos'
import { MarcoPaso } from '../marco-paso'
import { useAutoguardado } from '../use-autoguardado'
import { useGuardadoFilas } from '../use-guardado-filas'

export function PasoMeta({ contenido, rev, kpis: kpisIniciales }: { contenido: Meta; rev: number; kpis: KpiA3[] }) {
  const { projectId, code } = useA3()
  const a = useAutoguardado(3, contenido, rev)
  const filas = useGuardadoFilas(3)
  const [kpis, setKpis] = useState(kpisIniciales)
  const c = a.valor

  function fijarMeta(id: string, meta: number | null) {
    setKpis(kpis.map(k => (k.id === id ? { ...k, meta } : k)))
    filas.diferir(`kpis:${id}:meta`, () => actualizarKpiAction(projectId, 3, id, { meta }))
  }

  return (
    <MarcoPaso paso={3} subtitulo="Adónde queremos llegar, medible y con fecha."
      estado={combinarEstados(a.estado, filas.estado)} onReintentar={a.reintentar} aviso={a.aviso}>
      <Tarjeta titulo="Objetivo">
        <AreaTexto etiqueta="Objetivo" ocultarEtiqueta filas={3} valor={c.objetivo} onCambio={v => a.cambiar({ ...c, objetivo: v })} />
        <CampoFecha etiqueta="Fecha objetivo" className="mt-3 max-w-[200px]" valor={c.fecha} onCambio={v => void a.cambiarYa({ ...c, fecha: v })} />
      </Tarjeta>

      <Tarjeta titulo="Meta por KPI">
        {kpis.length === 0 ? (
          <p className="text-[12.5px] text-apagado">
            Aún no hay KPIs. <Link href={`/proyectos/${code}/1`} className="font-semibold text-tinta underline">Créalos en el Paso 1</Link>.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {kpis.map(k => (
              <div key={k.id} className="grid grid-cols-[1.6fr_auto_auto_160px] items-end gap-3 max-md:grid-cols-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-apagado">KPI</div>
                  <div className="truncate text-[13px] font-semibold">{k.nombre || 'KPI sin nombre'}</div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-apagado">Línea base</div>
                  <div className="font-display text-lg font-bold tabular-nums">{k.base === null ? '—' : formatoDecimal(k.base, 2)} <span className="text-[11px] text-apagado">{k.unidad}</span></div>
                </div>
                <span aria-hidden className="pb-1.5 text-apagado">→</span>
                <CampoNumero etiqueta={`Meta · ${k.nombre || 'KPI'}`} valor={k.meta} sufijo={k.unidad} onCambio={v => fijarMeta(k.id, v)} />
              </div>
            ))}
          </div>
        )}
      </Tarjeta>
    </MarcoPaso>
  )
}
```

- [ ] **Step 2:** `[paso]/page.tsx` — `case 3`:

```tsx
    case 3: {
      const [{ contenido, rev }, kpis] = await Promise.all([getContenidoPaso(db, cab.id, 3), getKpisA3(db, cab.id)])
      return <PasoMeta key={cab.id} contenido={contenido} rev={rev} kpis={kpis} />
    }
```

- [ ] **Step 3: Verificar en el navegador** (`/proyectos/A3-014/3`): los 3 KPIs de A3-014 aparecen con
su base y su meta de la tabla (p. ej. Lead time de cierre 11 → 5 d); cambiar una meta persiste al
recargar y se ve igual en `/proyectos/A3-014/1`… (la meta no se muestra en el paso 1; comprobar con la
tabla: `docker exec supabase_db_cota psql -U postgres -d postgres -c "select nombre, meta from kaze.kpis k join kaze.projects p on p.id = k.project_id where p.code = 'A3-014'"`).
Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-3/paso-meta.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 3 · meta con la meta de cada KPI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4.4: E2E de persistencia y cierre de F4

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir a `e2e/editor-a3.spec.ts`:

```ts
test.describe('Editor A3 · pasos 1–3', () => {
  test('lo escrito en el paso 2 persiste al recargar', async ({ page }) => {
    const marca = `Métrica E2E ${Date.now()}`
    await page.goto('/proyectos/A3-014/2')
    await page.getByRole('button', { name: /Agregar métrica/ }).click()
    const campo = page.getByLabel('Métrica', { exact: true }).last()
    await campo.fill(marca)
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.reload()
    await expect(page.getByLabel('Métrica', { exact: true }).last()).toHaveValue(marca)
    // Limpieza: quitar la métrica creada.
    await page.getByRole('button', { name: /Quitar métrica/ }).last().click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS (escritorio y móvil).
- [ ] **Step 3:** Run `npm test`, `npx tsc --noEmit`, `npm run build` → verde.
- [ ] **Step 4: Commit y estado** (F4 → ✅ «primer punto usable»; siguiente: Task 5.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): persistencia de los pasos 1–3; F4 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
# F5 · Paso 4 · Análisis (caja de herramientas)

Referencia visual: proto:122-590 (plantillas del paso 4) y `vmAnalisis`/`artView` (proto:1732-1865).
Todo el cálculo ya está en `lib/a3/` (F1): estos componentes solo editan y pintan.

Cada editor de herramienta recibe `datos` y `onCambio(datos, ya?)`: `ya = true` para cambios
estructurales (añadir/quitar/reordenar filas, casillas, alternar vista), que el paso envía con
`cambiarYa`; el texto va con `cambiar`.

### Task 5.1: Caja de herramientas, selector y tarjeta genérica

**Files** (en `app/(app)/proyectos/[code]/_components/paso-4/`):
- Create: `paso-analisis.tsx`, `selector-herramientas.tsx`, `editor-generica.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 4)

- [ ] **Step 1:** `editor-generica.tsx` (las 19 genéricas, decisión 4):

```tsx
'use client'
import { actualizar, agregar, quitar } from '@/lib/a3/listas'
import { TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import type { DatosGenerica } from '@/lib/a3/tipos'
import { AreaTexto, BotonAgregar, BotonIcono, CampoTexto } from '../campos'

export function EditorGenerica({ datos: d, onCambio }: { datos: DatosGenerica; onCambio(d: DatosGenerica, ya?: boolean): void }) {
  return (
    <div className="flex flex-col gap-3">
      <AreaTexto etiqueta="Objetivo" filas={2} valor={d.objetivo} onCambio={v => onCambio({ ...d, objetivo: v })} />
      <div className="flex flex-col gap-2">
        {d.filas.map((f, i) => (
          <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
            <CampoTexto etiqueta="Campo" ocultarEtiqueta={i > 0} valor={f.campo} onCambio={v => onCambio({ ...d, filas: actualizar(d.filas, i, { campo: v }) })} />
            <CampoTexto etiqueta="Dato" ocultarEtiqueta={i > 0} valor={f.dato} onCambio={v => onCambio({ ...d, filas: actualizar(d.filas, i, { dato: v }) })} />
            <BotonIcono etiqueta={`Quitar fila ${i + 1}`} deshabilitado={d.filas.length <= 1} onClick={() => onCambio({ ...d, filas: quitar(d.filas, i) }, true)}>✕</BotonIcono>
          </div>
        ))}
        <BotonAgregar deshabilitado={d.filas.length >= TOPES_ANALISIS.filasGenerica}
          onClick={() => onCambio({ ...d, filas: agregar(d.filas, { campo: '', dato: '' }, TOPES_ANALISIS.filasGenerica) }, true)}>
          Agregar fila
        </BotonAgregar>
      </div>
      <AreaTexto etiqueta="Hallazgos" filas={3} valor={d.hallazgos} onCambio={v => onCambio({ ...d, hallazgos: v })} />
      <AreaTexto etiqueta="Conclusión" filas={2} valor={d.conclusion} onCambio={v => onCambio({ ...d, conclusion: v })} />
    </div>
  )
}
```

- [ ] **Step 2:** `selector-herramientas.tsx` (buscador por categoría, proto `vmAnalisis`):

```tsx
'use client'
import { useId, useState } from 'react'
import { CATALOGO, CAT_ORDER, type IdHerramienta } from '@/lib/a3/catalogo'
import { claseInput } from '../campos'

export function SelectorHerramientas({ onElegir, onCerrar }: { onElegir(id: IdHerramienta): void; onCerrar(): void }) {
  const id = useId()
  const [q, setQ] = useState('')
  const t = q.trim().toLowerCase()
  const visibles = CATALOGO.filter(c => !t || `${c.nombre} ${c.desc} ${c.cat}`.toLowerCase().includes(t))
  const grupos = CAT_ORDER.map(cat => ({ cat, items: visibles.filter(c => c.cat === cat) })).filter(g => g.items.length > 0)
  return (
    <div role="dialog" aria-label="Añadir herramienta" className="rounded-lg border border-borde bg-white p-4 shadow-lg">
      <div className="mb-3 flex items-center gap-2">
        <label htmlFor={id} className="sr-only">Buscar herramienta</label>
        <input id={id} autoFocus className={claseInput} placeholder="Buscar herramienta…" value={q}
          onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onCerrar() }} />
        <button type="button" onClick={onCerrar} className="text-[12px] font-semibold text-apagado hover:text-tinta">Cerrar</button>
      </div>
      {grupos.length === 0 && <p className="text-[12.5px] text-apagado">Ninguna herramienta coincide.</p>}
      <div className="grid max-h-[360px] grid-cols-2 gap-4 overflow-auto max-md:grid-cols-1">
        {grupos.map(g => (
          <div key={g.cat}>
            <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-apagado">{g.cat}</div>
            <ul className="flex flex-col gap-1">
              {g.items.map(c => (
                <li key={c.id}>
                  <button type="button" onClick={() => onElegir(c.id)}
                    className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-panel">
                    <span className="w-8 shrink-0 font-display text-[11px] font-bold text-marca">{c.icono}</span>
                    <span>
                      <span className="block text-[12.5px] font-semibold text-tinta">{c.nombre}{c.kind !== 'generic' && <span className="ml-1.5 text-[10px] font-semibold text-estado-bien">con diagrama</span>}</span>
                      <span className="block text-[11.5px] text-apagado">{c.desc}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 3:** `paso-analisis.tsx` (las 4 ricas muestran un marcador hasta las Tareas 5.2–5.5):

```tsx
'use client'
import { useState } from 'react'
import { itemCatalogo, type IdHerramienta } from '@/lib/a3/catalogo'
import { claveNueva, herramientaNueva, TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import type { Analisis, Herramienta } from '@/lib/a3/tipos'
import { BotonAgregar, BotonIcono, Tarjeta } from '../campos'
import { MarcoPaso } from '../marco-paso'
import { useAutoguardado } from '../use-autoguardado'
import { EditorGenerica } from './editor-generica'
import { SelectorHerramientas } from './selector-herramientas'

type Cambio = (d: Herramienta['datos'], ya?: boolean) => void

function Cuerpo({ h, onCambio }: { h: Herramienta; onCambio: Cambio }) {
  switch (h.toolId) {
    case 'cincoporques':
    case 'ishikawa':
    case 'pareto':
    case 'vsm':
      return <p className="text-[12.5px] text-apagado">Editor en construcción.</p>
    default:
      return <EditorGenerica datos={h.datos} onCambio={onCambio} />
  }
}

export function PasoAnalisis({ contenido, rev }: { contenido: Analisis; rev: number }) {
  const a = useAutoguardado(4, contenido, rev)
  const [eligiendo, setEligiendo] = useState(false)
  const hs = a.valor.herramientas

  function cambiarHerramienta(i: number, datos: Herramienta['datos'], ya = false) {
    const nuevo: Analisis = { herramientas: hs.map((x, j) => (j === i ? ({ ...x, datos } as Herramienta) : x)) }
    if (ya) void a.cambiarYa(nuevo)
    else a.cambiar(nuevo)
  }

  function anadir(id: IdHerramienta) {
    setEligiendo(false)
    void a.cambiarYa({ herramientas: [...hs, herramientaNueva(id, claveNueva(hs.map(h => h.clave)))] })
  }

  function quitarHerramienta(i: number) {
    const nombre = itemCatalogo(hs[i].toolId)?.nombre ?? 'la herramienta'
    if (!window.confirm(`¿Quitar «${nombre}»? Se pierde lo escrito en ella.`)) return
    void a.cambiarYa({ herramientas: hs.filter((_, j) => j !== i) })
  }

  return (
    <MarcoPaso paso={4} subtitulo="Por qué ocurre el problema. Profundiza hasta la causa raíz antes de proponer contramedidas."
      estado={a.estado} onReintentar={a.reintentar} aviso={a.aviso}>
      <div className="relative flex items-center gap-3">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Herramientas de análisis · {hs.length}</span>
        <BotonAgregar deshabilitado={hs.length >= TOPES_ANALISIS.herramientas} onClick={() => setEligiendo(v => !v)}>Añadir herramienta</BotonAgregar>
        {eligiendo && (
          <div className="absolute left-0 top-full z-10 mt-2 w-full max-w-3xl">
            <SelectorHerramientas onElegir={anadir} onCerrar={() => setEligiendo(false)} />
          </div>
        )}
      </div>

      {hs.length === 0 && (
        <div className="rounded-lg border border-dashed border-borde bg-white p-8 text-center text-[13px] text-apagado">
          Aún no hay herramientas. Añade las que apliquen: 5 porqués, Ishikawa, Pareto, VSM u otras del catálogo.
        </div>
      )}

      {hs.map((h, i) => {
        const c = itemCatalogo(h.toolId)
        return (
          <Tarjeta key={h.clave}
            titulo={`${c.cat} · ${c.nombre}`}
            accion={<BotonIcono etiqueta={`Quitar ${c.nombre}`} onClick={() => quitarHerramienta(i)}>✕</BotonIcono>}>
            <p className="-mt-1 mb-3 text-[12px] text-apagado"><span className="mr-1.5 font-display font-bold text-marca">{c.icono}</span>{c.desc}</p>
            <Cuerpo h={h} onCambio={(d, ya) => cambiarHerramienta(i, d, ya)} />
          </Tarjeta>
        )
      })}
    </MarcoPaso>
  )
}
```

- [ ] **Step 4:** `[paso]/page.tsx` — `case 4`:

```tsx
    case 4: {
      const { contenido, rev } = await getContenidoPaso(db, cab.id, 4)
      return <PasoAnalisis key={cab.id} contenido={contenido} rev={rev} />
    }
```

- [ ] **Step 5: Verificar en el navegador** (`/proyectos/A3-014/4`): el buscador filtra («kan» deja
Kanban), añadir «Kanban» crea su tarjeta con 2 filas, escribir y recargar persiste, quitar pide
confirmación. Captura.
- [ ] **Step 6:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-4/paso-analisis.tsx" "app/(app)/proyectos/[code]/_components/paso-4/selector-herramientas.tsx" "app/(app)/proyectos/[code]/_components/paso-4/editor-generica.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 4 · caja de herramientas y tarjeta genérica

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5.2: 5 porqués

**Files:** Create `paso-4/editor-porques.tsx` · Modify `paso-4/paso-analisis.tsx`

- [ ] **Step 1:** `editor-porques.tsx` (la cadena sangrada es el diagrama, proto `artView` whys):

```tsx
'use client'
import { agregar, quitar, reemplazar } from '@/lib/a3/listas'
import { TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import type { DatosPorques } from '@/lib/a3/tipos'
import { AreaTexto, BotonAgregar, BotonIcono, CampoTexto } from '../campos'

export function EditorPorques({ datos: d, onCambio }: { datos: DatosPorques; onCambio(d: DatosPorques, ya?: boolean): void }) {
  return (
    <div className="flex flex-col gap-2">
      <AreaTexto etiqueta="Problema" filas={2} valor={d.problema} onCambio={v => onCambio({ ...d, problema: v })} />
      <ol className="flex flex-col gap-2">
        {d.porques.map((p, i) => (
          <li key={i} className="flex items-end gap-2" style={{ paddingLeft: `${(i + 1) * 20}px` }}>
            <span aria-hidden className="pb-2 font-display text-[12px] font-bold text-marca">↳</span>
            <CampoTexto className="flex-1" etiqueta={`¿Por qué? ${i + 1}`} valor={p} onCambio={v => onCambio({ ...d, porques: reemplazar(d.porques, i, v) })} />
            <BotonIcono etiqueta={`Quitar porqué ${i + 1}`} deshabilitado={d.porques.length <= 1} onClick={() => onCambio({ ...d, porques: quitar(d.porques, i) }, true)}>✕</BotonIcono>
          </li>
        ))}
      </ol>
      <div style={{ paddingLeft: '20px' }}>
        <BotonAgregar deshabilitado={d.porques.length >= TOPES_ANALISIS.porques}
          onClick={() => onCambio({ ...d, porques: agregar(d.porques, '', TOPES_ANALISIS.porques) }, true)}>Agregar porqué</BotonAgregar>
      </div>
      <div style={{ paddingLeft: `${(d.porques.length + 1) * 20}px` }}>
        <div className="rounded-md border border-marca/40 bg-marca/5 p-3">
          <AreaTexto etiqueta="Causa raíz" filas={2} valor={d.causaRaiz} onCambio={v => onCambio({ ...d, causaRaiz: v })} />
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-analisis.tsx`, sacar `'cincoporques'` del grupo de marcadores y añadir:

```tsx
    case 'cincoporques':
      return <EditorPorques datos={h.datos} onCambio={onCambio} />
```

(import `EditorPorques` de `./editor-porques`.)

- [ ] **Step 3: Verificar en el navegador:** añadir «5 Por qués» → 3 porqués vacíos; añadir hasta 5 (el
botón se deshabilita); la causa raíz queda sangrada al final. Persiste al recargar.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-4/editor-porques.tsx" "app/(app)/proyectos/[code]/_components/paso-4/paso-analisis.tsx"
git commit -m "feat(editor-a3): paso 4 · 5 porqués

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5.3: Ishikawa

**Files:** Create `paso-4/editor-ishikawa.tsx` · Modify `paso-4/paso-analisis.tsx`

- [ ] **Step 1:** `editor-ishikawa.tsx` (SVG de proto:303-322 con `geometriaIshikawa`):

```tsx
'use client'
import { geometriaIshikawa } from '@/lib/a3/geometria'
import { actualizar, agregar, quitar, reemplazar } from '@/lib/a3/listas'
import { TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import type { DatosIshikawa } from '@/lib/a3/tipos'
import { AreaTexto, BotonIcono, CampoTexto } from '../campos'

function Espina({ d }: { d: DatosIshikawa }) {
  const g = geometriaIshikawa(d)
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 600 300" role="img" aria-label={`Diagrama de Ishikawa del efecto: ${d.efecto || 'sin definir'}`} className="block h-auto w-full min-w-[520px]">
        <line x1="32" y1={g.espinaY} x2="498" y2={g.espinaY} stroke="var(--color-tinta)" strokeWidth="2" />
        <polygon points="498,142 516,150 498,158" fill="var(--color-tinta)" />
        <rect x="516" y="124" width="80" height="52" rx="8" fill="var(--color-tinta)" />
        <text x="556" y="147" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" className="font-display">Efecto</text>
        <text x="556" y="162" textAnchor="middle" fontSize="9" fill="var(--color-marca)" className="font-display">causa raíz</text>
        {g.espinas.map(e => (
          <g key={e.nombre}>
            <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="var(--color-borde)" strokeWidth="1.5" />
            <text x={e.etiquetaX} y={e.etiquetaY} textAnchor="end" fontSize="11" fontWeight="700" fill="var(--color-tinta)" className="font-display">{e.nombre}</text>
            {e.causas.map((c, j) => (
              <text key={j} x={c.x} y={c.y} textAnchor="end" fontSize="9.5" fill="var(--color-apagado)">{c.texto}</text>
            ))}
          </g>
        ))}
      </svg>
    </div>
  )
}

export function EditorIshikawa({ datos: d, onCambio }: { datos: DatosIshikawa; onCambio(d: DatosIshikawa, ya?: boolean): void }) {
  const causas = (ci: number) => d.categorias[ci].causas
  const setCausas = (ci: number, cs: string[], ya = false) =>
    onCambio({ ...d, categorias: actualizar(d.categorias, ci, { causas: cs }) }, ya)
  return (
    <div className="flex flex-col gap-4">
      <CampoTexto etiqueta="Efecto (el problema)" valor={d.efecto} onCambio={v => onCambio({ ...d, efecto: v })} />
      <Espina d={d} />
      <div className="grid grid-cols-3 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
        {d.categorias.map((cat, ci) => (
          <fieldset key={cat.nombre} className="rounded-md border border-borde p-3">
            <legend className="px-1 text-[11px] font-semibold text-tinta">{cat.nombre}</legend>
            <div className="flex flex-col gap-1.5">
              {cat.causas.map((c, j) => (
                <div key={j} className="flex items-end gap-1.5">
                  <CampoTexto className="flex-1" etiqueta={`${cat.nombre}: causa ${j + 1}`} ocultarEtiqueta valor={c}
                    onCambio={v => setCausas(ci, reemplazar(causas(ci), j, v))} />
                  <BotonIcono etiqueta={`Quitar causa ${j + 1} de ${cat.nombre}`} deshabilitado={cat.causas.length <= 1}
                    onClick={() => setCausas(ci, quitar(causas(ci), j), true)}>✕</BotonIcono>
                </div>
              ))}
              <button type="button" disabled={cat.causas.length >= TOPES_ANALISIS.causas}
                onClick={() => setCausas(ci, agregar(causas(ci), '', TOPES_ANALISIS.causas), true)}
                className="self-start text-[11.5px] font-semibold text-apagado hover:text-tinta disabled:opacity-40">+ Causa</button>
            </div>
          </fieldset>
        ))}
      </div>
      <AreaTexto etiqueta="Conclusión" filas={2} valor={d.conclusion} onCambio={v => onCambio({ ...d, conclusion: v })} />
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-analisis.tsx`: `case 'ishikawa': return <EditorIshikawa datos={h.datos} onCambio={onCambio} />`.
- [ ] **Step 3: Verificar en el navegador:** las causas escritas aparecen en la espina (hasta 3 por
categoría, recortadas a 22 caracteres); 6 categorías fijas. Persiste al recargar. Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-4/editor-ishikawa.tsx" "app/(app)/proyectos/[code]/_components/paso-4/paso-analisis.tsx"
git commit -m "feat(editor-a3): paso 4 · Ishikawa

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5.4: Pareto

**Files:** Create `paso-4/editor-pareto.tsx` · Modify `paso-4/paso-analisis.tsx`

- [ ] **Step 1:** `editor-pareto.tsx` (SVG de proto:249-262 con `calcularPareto` + `geometriaPareto`):

```tsx
'use client'
import { geometriaPareto } from '@/lib/a3/geometria'
import { actualizar, agregar, quitar } from '@/lib/a3/listas'
import { TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import { calcularPareto } from '@/lib/a3/pareto'
import type { DatosPareto } from '@/lib/a3/tipos'
import { BotonAgregar, BotonIcono, CampoNumero, CampoTexto } from '../campos'

export function EditorPareto({ datos: d, onCambio }: { datos: DatosPareto; onCambio(d: DatosPareto, ya?: boolean): void }) {
  const r = calcularPareto(d.filas)
  const g = geometriaPareto(r.barras)
  return (
    <div className="grid grid-cols-[minmax(260px,1fr)_1.6fr] gap-5 max-lg:grid-cols-1">
      <div className="flex flex-col gap-2">
        {d.filas.map((f, i) => (
          <div key={i} className="grid grid-cols-[1fr_90px_auto] items-end gap-2">
            <CampoTexto etiqueta="Causa" ocultarEtiqueta={i > 0} valor={f.causa} onCambio={v => onCambio({ ...d, filas: actualizar(d.filas, i, { causa: v }) })} />
            <CampoNumero etiqueta="Frecuencia" ocultarEtiqueta={i > 0} valor={f.n} onCambio={v => onCambio({ ...d, filas: actualizar(d.filas, i, { n: v }) })} />
            <BotonIcono etiqueta={`Quitar causa ${i + 1}`} deshabilitado={d.filas.length <= 1} onClick={() => onCambio({ ...d, filas: quitar(d.filas, i) }, true)}>✕</BotonIcono>
          </div>
        ))}
        <BotonAgregar deshabilitado={d.filas.length >= TOPES_ANALISIS.filasPareto}
          onClick={() => onCambio({ ...d, filas: agregar(d.filas, { causa: '', n: null }, TOPES_ANALISIS.filasPareto) }, true)}>Agregar causa</BotonAgregar>
        <p className="text-[11.5px] text-apagado">Total: <span className="font-semibold tabular-nums text-tinta">{r.total}</span></p>
      </div>
      <div>
        {r.barras.length > 0 ? (
          <svg viewBox="0 0 680 198" role="img" aria-label={`Pareto: ${r.resumen}`} className="block h-auto w-full">
            <line x1={g.x0} y1={g.y1} x2={g.x1} y2={g.y1} stroke="var(--color-borde)" />
            <line x1={g.x0} y1={g.y80} x2={g.x1} y2={g.y80} stroke="var(--color-estado-alerta)" strokeDasharray="4 4" />
            <text x={g.x1} y={g.y80} dx="5" dy="3" fontSize="9" fontWeight="700" fill="var(--color-estado-alerta-texto)">80%</text>
            {g.rects.map((b, i) => (
              <g key={i}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="2" fill={b.vital ? 'var(--color-marca)' : 'var(--color-borde)'} />
                <text x={b.cx} y={b.y} dy="-4" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-tinta)">{b.n}</text>
                <text x={b.cx} y="190" textAnchor="middle" fontSize="9" fill="var(--color-apagado)">{b.etiqueta}</text>
              </g>
            ))}
            <polyline points={g.curva} fill="none" stroke="var(--color-tinta)" strokeWidth="2" strokeLinejoin="round" />
            {g.rects.map((b, i) => (
              <g key={`c${i}`}>
                <circle cx={b.cx} cy={b.cumY} r="3" fill="var(--color-tinta)" />
                <text x={b.cx} y={b.cumY} dy="-6" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--color-tinta)">{b.acumulado}%</text>
              </g>
            ))}
          </svg>
        ) : (
          <div className="flex h-full min-h-[120px] items-center justify-center rounded-md border border-dashed border-borde text-[12.5px] text-apagado">Sin frecuencias todavía.</div>
        )}
        <p className="mt-2 text-[12.5px] text-tinta">{r.resumen}</p>
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-analisis.tsx`: `case 'pareto': return <EditorPareto datos={h.datos} onCambio={onCambio} />`.
- [ ] **Step 3: Verificar en el navegador** con los datos del prototipo (54, 38, 22, 18, 14): 4 barras
naranjas (vitales) y una gris, curva acumulada hasta 100 %, resumen «4 causas (…) explican el 90% de
los casos…». Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-4/editor-pareto.tsx" "app/(app)/proyectos/[code]/_components/paso-4/paso-analisis.tsx"
git commit -m "feat(editor-a3): paso 4 · Pareto

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5.5: Value Stream Map

**Files:** Create `paso-4/editor-vsm.tsx` · Modify `paso-4/paso-analisis.tsx`

Referencia: proto:380-470 (franja de etapas, línea de tiempo y convenciones) y `artView` vsm
(proto:1776-1860). La métrica y la comparación salen de `metricasVsm`/`compararVsm`; la línea, de
`geometriaLineaVsm`.

- [ ] **Step 1:** `editor-vsm.tsx`:

```tsx
'use client'
import { geometriaLineaVsm } from '@/lib/a3/geometria'
import { actualizar, agregar, mover, quitar } from '@/lib/a3/listas'
import { etapaVsmVacia, TOPES_ANALISIS } from '@/lib/a3/normalizar-analisis'
import { formatoDecimal } from '@/lib/a3/texto'
import type { DatosVsm, EstadoVsm, EtapaVsm } from '@/lib/a3/tipos'
import { COLOR_UMBRAL, compararVsm, metricasVsm, tieneDatosVsm, umbralCa, umbralDisp } from '@/lib/a3/vsm'
import { BotonAgregar, BotonIcono, CampoNumero, CampoTexto, Casilla } from '../campos'

function Linea({ etapas }: { etapas: EtapaVsm[] }) {
  const g = geometriaLineaVsm(etapas)
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 720 78" role="img" aria-label="Línea de tiempo: proceso abajo, espera arriba" className="block h-auto w-full min-w-[640px]">
        <path d={g.trazo} fill="none" stroke="var(--color-borde)" strokeWidth="2" strokeLinejoin="round" />
        {g.segmentos.map((s, i) => (
          <text key={i} x={s.medioX} y={s.etiquetaY} textAnchor="middle" fontSize="9.5" fontWeight="700"
            fill={s.tipo === 'proceso' ? 'var(--color-estado-bien)' : 'var(--color-estado-mal)'}>{s.etiqueta}</text>
        ))}
      </svg>
    </div>
  )
}

function Metrica({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-md border border-borde px-3 py-2">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">{etiqueta}</div>
      <div className="font-display text-lg font-bold tabular-nums">{valor}</div>
    </div>
  )
}

export function EditorVsm({ datos: d, onCambio }: { datos: DatosVsm; onCambio(d: DatosVsm, ya?: boolean): void }) {
  const vista = d.vista
  const e = d[vista]
  // Sin clave calculada ([vista]): TS la ensancharía a un índice y el objeto dejaría de ser DatosVsm.
  const setEstado = (cambio: Partial<EstadoVsm>, ya = false) =>
    onCambio(vista === 'actual' ? { ...d, actual: { ...e, ...cambio } } : { ...d, futuro: { ...e, ...cambio } }, ya)
  const setEtapa = (i: number, cambio: Partial<EtapaVsm>, ya = false) => setEstado({ etapas: actualizar(e.etapas, i, cambio) }, ya)
  const m = metricasVsm(e.etapas)
  const comparable = tieneDatosVsm(d.actual.etapas) && tieneDatosVsm(d.futuro.etapas)
  const cmp = comparable ? compararVsm(metricasVsm(d.actual.etapas), metricasVsm(d.futuro.etapas)) : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Estado del VSM" className="inline-flex rounded-md bg-panel p-1">
          {(['actual', 'futuro'] as const).map(v => (
            <button key={v} role="tab" type="button" aria-selected={vista === v} onClick={() => onCambio({ ...d, vista: v }, true)}
              className={`rounded px-3 py-1 text-[12px] font-semibold ${vista === v ? 'bg-white text-tinta shadow-sm' : 'text-apagado'}`}>
              {v === 'actual' ? 'Estado actual' : 'Estado futuro'}
            </button>
          ))}
        </div>
        <span className="text-[12px] text-apagado">
          {vista === 'actual' ? 'Cómo fluye el proceso hoy, tal como se observó en el gemba.' : 'Cómo debería fluir el proceso tras las contramedidas — la imagen objetivo.'}
        </span>
        {vista === 'futuro' && tieneDatosVsm(d.actual.etapas) && (
          <button type="button" onClick={() => onCambio({ ...d, futuro: structuredClone(d.actual) }, true)}
            className="text-[12px] font-semibold text-tinta underline">Copiar el estado actual</button>
        )}
      </div>

      <div className="grid grid-cols-5 gap-2 max-lg:grid-cols-2">
        <CampoTexto etiqueta="Proveedor" valor={e.proveedor} onCambio={v => setEstado({ proveedor: v })} />
        <CampoTexto etiqueta="Cliente" valor={e.cliente} onCambio={v => setEstado({ cliente: v })} />
        <CampoTexto etiqueta="Control de producción" valor={e.control} onCambio={v => setEstado({ control: v })} />
        <CampoNumero etiqueta="Takt" sufijo="min" valor={e.takt} onCambio={v => setEstado({ takt: v })} />
        <Casilla etiqueta="Información electrónica" marcado={e.infoElectronica} onCambio={v => setEstado({ infoElectronica: v }, true)} className="self-end pb-2" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Etapas del flujo">
        {e.etapas.map((s, i) => (
          <div key={i} className={`w-[150px] shrink-0 rounded-md border p-2 text-[11.5px] ${s.cuello ? 'border-estado-mal/40 bg-estado-mal/5' : 'border-borde'}`}>
            <div className={`mb-1 truncate font-display font-bold ${s.cuello ? 'text-estado-mal' : 'text-tinta'}`}>{s.nombre || `Etapa ${i + 1}`}</div>
            <div>CT <b className="tabular-nums">{formatoDecimal(s.ct ?? 0)}m</b> · CO <b className="tabular-nums">{s.co === null ? '—' : `${formatoDecimal(s.co)}m`}</b></div>
            <div>Disp <b className="tabular-nums" style={{ color: COLOR_UMBRAL[umbralDisp(s.disp)] }}>{s.disp === null ? '—' : `${formatoDecimal(s.disp)}%`}</b></div>
            <div>C/A <b className="tabular-nums" style={{ color: COLOR_UMBRAL[umbralCa(s.ca)] }}>{s.ca === null ? '—' : `${formatoDecimal(s.ca)}%`}</b></div>
          </div>
        ))}
      </div>

      <Linea etapas={e.etapas} />

      <div className="grid grid-cols-4 gap-2 max-md:grid-cols-2">
        <Metrica etiqueta="Lead time" valor={`${formatoDecimal(m.leadD)} d`} />
        <Metrica etiqueta="Tiempo de proceso" valor={`${formatoDecimal(m.procH)} h`} />
        <Metrica etiqueta="Eficiencia de flujo" valor={`≈ ${Math.round(m.flujo)}%`} />
        <Metrica etiqueta="Takt" valor={e.takt === null ? '—' : `≈ ${formatoDecimal(e.takt)} min`} />
      </div>

      {cmp && (
        <div className="rounded-md border border-borde p-3 text-[12.5px]">
          <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Actual → futuro</div>
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            <li>Lead time <b style={{ color: cmp.dLead <= 0 ? 'var(--color-estado-bien)' : 'var(--color-estado-mal)' }}>{cmp.dLead <= 0 ? '▼' : '▲'} {formatoDecimal(Math.abs(cmp.dLead))} d</b></li>
            <li>Eficiencia <b style={{ color: cmp.dFlujo >= 0 ? 'var(--color-estado-bien)' : 'var(--color-estado-mal)' }}>{cmp.dFlujo >= 0 ? '▲' : '▼'} {Math.abs(Math.round(cmp.dFlujo))} pts</b></li>
            <li>Proceso <b style={{ color: cmp.dProc <= 0 ? 'var(--color-estado-bien)' : 'var(--color-estado-mal)' }}>{cmp.dProc <= 0 ? '▼' : '▲'} {formatoDecimal(Math.abs(cmp.dProc))} h</b></li>
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[12px]">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wider text-apagado">
              <th className="pb-1 font-semibold">Etapa</th><th className="pb-1 font-semibold">CT (min)</th><th className="pb-1 font-semibold">CO (min)</th>
              <th className="pb-1 font-semibold">Disp (%)</th><th className="pb-1 font-semibold">Espera (d)</th><th className="pb-1 font-semibold">C/A (%)</th>
              <th className="pb-1 font-semibold">Cuello</th><th />
            </tr>
          </thead>
          <tbody>
            {e.etapas.map((s, i) => (
              <tr key={i}>
                <td className="py-1 pr-2"><CampoTexto etiqueta={`Etapa ${i + 1}`} ocultarEtiqueta valor={s.nombre} onCambio={v => setEtapa(i, { nombre: v })} /></td>
                <td className="py-1 pr-2"><CampoNumero etiqueta={`CT etapa ${i + 1}`} ocultarEtiqueta valor={s.ct} onCambio={v => setEtapa(i, { ct: v })} /></td>
                <td className="py-1 pr-2"><CampoNumero etiqueta={`CO etapa ${i + 1}`} ocultarEtiqueta valor={s.co} onCambio={v => setEtapa(i, { co: v })} /></td>
                <td className="py-1 pr-2"><CampoNumero etiqueta={`Disponibilidad etapa ${i + 1}`} ocultarEtiqueta valor={s.disp} onCambio={v => setEtapa(i, { disp: v })} /></td>
                <td className="py-1 pr-2"><CampoNumero etiqueta={`Espera etapa ${i + 1}`} ocultarEtiqueta valor={s.espera} onCambio={v => setEtapa(i, { espera: v })} /></td>
                <td className="py-1 pr-2"><CampoNumero etiqueta={`C/A etapa ${i + 1}`} ocultarEtiqueta valor={s.ca} onCambio={v => setEtapa(i, { ca: v })} /></td>
                <td className="py-1 pr-2"><Casilla etiqueta="Sí" marcado={s.cuello} onCambio={v => setEtapa(i, { cuello: v }, true)} /></td>
                <td className="py-1">
                  <div className="flex gap-1">
                    <BotonIcono etiqueta="Subir" deshabilitado={i === 0} onClick={() => setEstado({ etapas: mover(e.etapas, i, -1) }, true)}>↑</BotonIcono>
                    <BotonIcono etiqueta="Bajar" deshabilitado={i === e.etapas.length - 1} onClick={() => setEstado({ etapas: mover(e.etapas, i, 1) }, true)}>↓</BotonIcono>
                    <BotonIcono etiqueta={`Quitar etapa ${i + 1}`} onClick={() => setEstado({ etapas: quitar(e.etapas, i) }, true)}>✕</BotonIcono>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <BotonAgregar deshabilitado={e.etapas.length >= TOPES_ANALISIS.etapas}
        onClick={() => setEstado({ etapas: agregar(e.etapas, etapaVsmVacia(), TOPES_ANALISIS.etapas) }, true)}>Agregar etapa</BotonAgregar>
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-analisis.tsx`: `case 'vsm': return <EditorVsm datos={h.datos} onCambio={onCambio} />`
y quitar el marcador «Editor en construcción» (ya no queda ningún caso que lo use).
- [ ] **Step 3: Verificar en el navegador** con el estado actual del prototipo (proto:1248-1253; CT y
espera por etapa: 15 / 0,5 · 40 / 1 · 55 / 1,5 · 35 / 0,5 · 20 / 0): lead time **3,8 d**, tiempo de
proceso **2,8 h**, eficiencia **≈ 9 %**; «Cuadre manual» marcado como cuello sale en rojo. Pasar a «Estado futuro», «Copiar el estado
actual», cambiar etapas: aparece la comparación con ▼ en verde. Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-4/editor-vsm.tsx" "app/(app)/proyectos/[code]/_components/paso-4/paso-analisis.tsx"
git commit -m "feat(editor-a3): paso 4 · Value Stream Map

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5.6: E2E del paso 4 y cierre de F5

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir:

```ts
test.describe('Editor A3 · paso 4', () => {
  test('añadir una herramienta genérica, escribir y recargar', async ({ page }) => {
    const texto = `Hallazgo E2E ${Date.now()}`
    await page.goto('/proyectos/A3-014/4')
    await page.getByRole('button', { name: /Añadir herramienta/ }).click()
    await page.getByPlaceholder('Buscar herramienta…').fill('kanban')
    await page.getByRole('dialog', { name: 'Añadir herramienta' }).getByRole('button', { name: /Kanban/ }).click()
    await page.getByLabel('Hallazgos', { exact: true }).last().fill(texto)
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.reload()
    await expect(page.getByLabel('Hallazgos', { exact: true }).last()).toHaveValue(texto)
    // Limpieza
    page.once('dialog', d => void d.accept())
    await page.getByRole('button', { name: 'Quitar Kanban' }).last().click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit`, `npm run build` → verde.
- [ ] **Step 4: Commit y estado** (F5 → ✅; siguiente: Task 6.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): paso 4 de punta a punta; F5 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

# F6 · Paso 5 · Contramedidas

Referencia visual: proto:736-950 y `vmContramedidas` (proto:1545-1574).

**Diferencia deliberada con el prototipo:** una propuesta nueva nace **sin** «Al plan» (el prototipo la
crea seleccionada). Aquí marcar «Al plan» crea una acción real en el plan (decisión 5), así que añadir
una fila no debe tener ese efecto de rebote.

### Task 6.1: Propuestas, contramedidas, PICK y flujo futuro

**Files** (en `app/(app)/proyectos/[code]/_components/paso-5/`):
- Create: `paso-contramedidas.tsx`, `matriz-pick.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 5)

- [ ] **Step 1:** `matriz-pick.tsx` (cuadrantes de 2×2; eje x = dificultad, eje y = impacto):

```tsx
import { COLOR_PICK, categoriaPick, posicionPick, type CategoriaPick } from '@/lib/a3/pick'
import type { Propuesta } from '@/lib/a3/tipos'

const CUADRANTES: { cat: CategoriaPick; clase: string }[] = [
  { cat: 'Implementar', clase: 'left-0 top-0' },
  { cat: 'Considerar', clase: 'right-0 top-0' },
  { cat: 'Posible', clase: 'left-0 bottom-0' },
  { cat: 'Kill', clase: 'right-0 bottom-0' },
]

export function MatrizPick({ propuestas }: { propuestas: Propuesta[] }) {
  // Varias propuestas en la misma celda se separan un poco en horizontal.
  const vistas = new Map<string, number>()
  return (
    <figure className="flex flex-col gap-2">
      <div role="img" aria-label="Matriz PICK: dificultad en el eje horizontal, impacto en el vertical"
        className="relative aspect-[4/3] w-full max-w-[420px] rounded-md border border-borde bg-white">
        {CUADRANTES.map(q => (
          <div key={q.cat} className={`absolute h-1/2 w-1/2 border-borde p-2 ${q.clase}`}>
            <span className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: COLOR_PICK[q.cat] }}>{q.cat}</span>
          </div>
        ))}
        <div aria-hidden className="absolute left-1/2 top-0 h-full w-px bg-borde" />
        <div aria-hidden className="absolute left-0 top-1/2 h-px w-full bg-borde" />
        {propuestas.map((p, i) => {
          const { x, y } = posicionPick(p)
          const clave = `${x}:${y}`
          const n = vistas.get(clave) ?? 0
          vistas.set(clave, n + 1)
          const cat = categoriaPick(p)
          return (
            <span key={i} title={`${p.id} · ${p.nombre} · ${cat}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 font-display text-[10.5px] font-bold text-white"
              style={{ left: `${x + n * 6}%`, top: `${y}%`, background: COLOR_PICK[cat] }}>
              {p.id || '·'}
            </span>
          )
        })}
      </div>
      <figcaption className="flex justify-between text-[10.5px] text-apagado"><span>← Dificultad baja</span><span>Dificultad alta →</span></figcaption>
    </figure>
  )
}
```

- [ ] **Step 2:** `paso-contramedidas.tsx`:

```tsx
'use client'
import Link from 'next/link'
import { useState } from 'react'
import { actualizar, agregar, mover, quitar } from '@/lib/a3/listas'
import { TOPES } from '@/lib/a3/normalizar'
import { agruparPorContramedida, categoriaPick, COLOR_PICK, contramedidasAgregadas, contramedidasRetiradas } from '@/lib/a3/pick'
import { CMS, DIFICULTADES, IMPACTOS, type Cm, type Contramedidas, type Propuesta, type TipoCambio } from '@/lib/a3/tipos'
import { useA3 } from '../proveedor-a3'
import { BotonAgregar, BotonIcono, CampoTexto, Casilla, Selector, Tarjeta } from '../campos'
import { DiagramaFlujo } from '../diagrama-flujo'
import { MarcoPaso } from '../marco-paso'
import { DialogoCambio, type CambioPendiente } from '../dialogo-cambio'
import { useAutoguardado } from '../use-autoguardado'
import { MatrizPick } from './matriz-pick'

const CAMBIOS: { valor: TipoCambio; texto: string }[] = [
  { valor: 'igual', texto: 'Sin cambio' }, { valor: 'nuevo', texto: 'Inclusión' },
  { valor: 'modificado', texto: 'Modificación' }, { valor: 'eliminado', texto: 'Eliminación' },
]

export function PasoContramedidas({ contenido, rev, planificadas, enElPlan }: {
  contenido: Contramedidas; rev: number
  /** Contramedidas cuya acción ya tiene responsable, inicio, cierre o peso (spec §5.5). */
  planificadas: Cm[]
  /** Las que YA tienen acción: con línea base, el alta de las demás se registra (§4.3). */
  enElPlan: Cm[]
}) {
  const { code, pasos } = useA3()
  const a = useAutoguardado(5, contenido, rev)
  const c = a.valor
  const lineaBase = pasos[6] === 'done'
  const [alta, setAlta] = useState<{ nuevo: Contramedidas; contramedidas: string[] } | null>(null)
  const set = (cambio: Partial<Contramedidas>) => a.cambiar({ ...c, ...cambio })
  // Cambio estructural: si retira una contramedida ya planificada en el paso 6, se confirma antes.
  // (Con el paso 6 completo el servidor lo impide igualmente: línea base, §4.3.)
  const setYa = (cambio: Partial<Contramedidas>) => {
    const nuevo = { ...c, ...cambio }
    const perdidas = contramedidasRetiradas(c.propuestas, nuevo.propuestas).filter(cm => planificadas.includes(cm))
    if (perdidas.length > 0 && !window.confirm(
      `Se retirará ${perdidas.join(', ')} del plan y se perderán su responsable, fechas y peso. ¿Continuar?`)) return
    // Con línea base, meter una contramedida al plan se permite pero se registra (§4.3): se pide antes
    // el motivo, y el servidor lo exige igualmente (falta_motivo) si alguien se lo salta.
    // Contra el plan real, no contra el documento anterior: si el jsonb y actions divergieran, el
    // servidor pediría el motivo igual y la UI no lo habría preguntado.
    const agregadas = lineaBase
      ? contramedidasAgregadas(c.propuestas, nuevo.propuestas).filter(cm => !enElPlan.includes(cm))
      : []
    if (agregadas.length > 0) { setAlta({ nuevo, contramedidas: agregadas }); return }
    void a.cambiarYa(nuevo)
  }
  const setProp = (i: number, cambio: Partial<Propuesta>, ya = false) =>
    (ya ? setYa : set)({ propuestas: actualizar(c.propuestas, i, cambio) })
  const grupos = agruparPorContramedida(c)

  return (
    <MarcoPaso paso={5}
      subtitulo="Cada propuesta nace de una causa del Ishikawa (M = mano de obra, P = proceso, T = tecnología). Se agrupan bajo una contramedida (C1, C2…) y se priorizan con la matriz PICK."
      estado={a.estado} onReintentar={a.reintentar} aviso={a.aviso}>
      <p className="rounded-md border border-borde bg-white px-3 py-2 text-[12.5px] text-tinta">
        Marca <b>Al plan</b> las propuestas que avanzan al <Link href={`/proyectos/${code}/6`} className="font-semibold underline">Paso 6 · Plan</Link>.
        Cada contramedida con al menos una propuesta al plan se convierte en una acción.
      </p>

      <Tarjeta titulo="Propuestas">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-apagado">
                {['ID', 'Propuesta', 'Resultado esperado', 'Dificultad', 'Impacto', 'CM', 'PICK', 'Al plan', ''].map(h => <th key={h} className="pb-1 pr-2 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {c.propuestas.map((p, i) => {
                const cat = categoriaPick(p)
                return (
                  <tr key={i} className={p.alPlan ? '' : 'opacity-70'}>
                    <td className="w-[70px] py-1 pr-2"><CampoTexto etiqueta={`ID propuesta ${i + 1}`} ocultarEtiqueta valor={p.id} onCambio={v => setProp(i, { id: v })} /></td>
                    <td className="py-1 pr-2"><CampoTexto etiqueta={`Propuesta ${i + 1}`} ocultarEtiqueta valor={p.nombre} onCambio={v => setProp(i, { nombre: v })} /></td>
                    <td className="py-1 pr-2"><CampoTexto etiqueta={`Resultado esperado ${i + 1}`} ocultarEtiqueta valor={p.resultado} onCambio={v => setProp(i, { resultado: v })} /></td>
                    <td className="w-[100px] py-1 pr-2"><Selector etiqueta={`Dificultad ${i + 1}`} ocultarEtiqueta valor={p.dificultad} opciones={DIFICULTADES.map(x => ({ valor: x, texto: x }))} onCambio={v => setProp(i, { dificultad: v }, true)} /></td>
                    <td className="w-[100px] py-1 pr-2"><Selector etiqueta={`Impacto ${i + 1}`} ocultarEtiqueta valor={p.impacto} opciones={IMPACTOS.map(x => ({ valor: x, texto: x }))} onCambio={v => setProp(i, { impacto: v }, true)} /></td>
                    <td className="w-[80px] py-1 pr-2"><Selector etiqueta={`Contramedida ${i + 1}`} ocultarEtiqueta valor={p.cm} opciones={CMS.map(x => ({ valor: x, texto: x }))} onCambio={v => setProp(i, { cm: v }, true)} /></td>
                    <td className="py-1 pr-2 text-[11px] font-bold" style={{ color: COLOR_PICK[cat] }}>{cat}</td>
                    <td className="py-1 pr-2"><Casilla etiqueta="Al plan" marcado={p.alPlan} onCambio={v => setProp(i, { alPlan: v }, true)} /></td>
                    <td className="py-1"><BotonIcono etiqueta={`Quitar propuesta ${i + 1}`} onClick={() => setYa({ propuestas: quitar(c.propuestas, i) })}>✕</BotonIcono></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3">
          <BotonAgregar deshabilitado={c.propuestas.length >= TOPES.propuestas}
            onClick={() => setYa({ propuestas: agregar(c.propuestas, {
              id: `P${c.propuestas.length + 1}`, nombre: 'Nueva propuesta', resultado: '', dificultad: 'Media', impacto: 'Medio', cm: 'C1', alPlan: false,
            }, TOPES.propuestas) })}>
            Agregar propuesta
          </BotonAgregar>
        </div>
      </Tarjeta>

      <div className="grid grid-cols-[1.4fr_1fr] gap-4 max-lg:grid-cols-1">
        <Tarjeta titulo="Contramedidas">
          {grupos.length === 0 && <p className="text-[12.5px] text-apagado">Asigna una contramedida (C1–C5) a cada propuesta.</p>}
          <div className="flex flex-col gap-3">
            {grupos.map(g => (
              <div key={g.cm} className="rounded-md border border-borde p-3">
                <div className="mb-2 flex items-end gap-2">
                  <span className="rounded-md bg-marca px-2 py-1 font-display text-[12px] font-bold text-tinta">{g.cm}</span>
                  <CampoTexto className="flex-1" etiqueta={`Título de ${g.cm}`} ocultarEtiqueta placeholder={`Contramedida ${g.cm}`}
                    valor={c.titulos[g.cm] ?? ''} onCambio={v => set({ titulos: { ...c.titulos, [g.cm]: v } })} />
                  <span className="shrink-0 text-[11px] text-apagado">{g.propuestas.length} propuesta(s) convergen aquí</span>
                </div>
                <ul className="flex flex-col gap-1 text-[12px]">
                  {g.propuestas.map(({ propuesta: p, indice }) => (
                    <li key={indice} className="flex items-center gap-2">
                      <span className="font-display font-bold">{p.id}</span>
                      <span className="truncate">{p.nombre}</span>
                      {!p.alPlan && <span className="shrink-0 rounded bg-panel px-1.5 text-[10.5px] font-semibold text-apagado">No migra al plan</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Tarjeta>
        <Tarjeta titulo="Matriz PICK">
          <MatrizPick propuestas={c.propuestas} />
        </Tarjeta>
      </div>

      <Tarjeta titulo="Flujo futuro">
        <div className="mb-4">
          <DiagramaFlujo etiqueta="Flujo futuro" nodos={c.flujoFuturo.map(x => ({
            etiqueta: x.etiqueta,
            variante: x.cambio === 'igual' ? 'normal' : x.cambio,
            nota: x.cambio === 'igual' ? undefined : CAMBIOS.find(k => k.valor === x.cambio)!.texto,
          }))} />
        </div>
        <div className="flex flex-col gap-2">
          {c.flujoFuturo.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_160px_auto_auto_auto] items-end gap-2">
              <CampoTexto etiqueta={`Actividad ${i + 1}`} valor={x.etiqueta} onCambio={v => set({ flujoFuturo: actualizar(c.flujoFuturo, i, { etiqueta: v }) })} />
              <Selector etiqueta="Cambio" valor={x.cambio} opciones={CAMBIOS} onCambio={v => setYa({ flujoFuturo: actualizar(c.flujoFuturo, i, { cambio: v }) })} />
              <BotonIcono etiqueta="Subir" deshabilitado={i === 0} onClick={() => setYa({ flujoFuturo: mover(c.flujoFuturo, i, -1) })}>↑</BotonIcono>
              <BotonIcono etiqueta="Bajar" deshabilitado={i === c.flujoFuturo.length - 1} onClick={() => setYa({ flujoFuturo: mover(c.flujoFuturo, i, 1) })}>↓</BotonIcono>
              <BotonIcono etiqueta={`Quitar actividad ${i + 1}`} onClick={() => setYa({ flujoFuturo: quitar(c.flujoFuturo, i) })}>✕</BotonIcono>
            </div>
          ))}
          <BotonAgregar deshabilitado={c.flujoFuturo.length >= TOPES.flujo}
            onClick={() => setYa({ flujoFuturo: agregar(c.flujoFuturo, { etiqueta: 'Nueva actividad', cambio: 'nuevo' }, TOPES.flujo) })}>
            Agregar actividad
          </BotonAgregar>
        </div>
      </Tarjeta>

      {alta && (
        <DialogoCambio cambio={{ clase: 'alta', contramedidas: alta.contramedidas }}
          onDescartar={() => setAlta(null)}
          onRegistrar={(motivo, autorizo) => { const x = alta; setAlta(null); void a.cambiarYa(x.nuevo, { motivo, autorizo }) }} />
      )}
    </MarcoPaso>
  )
}
```

(El título de una contramedida es texto → `set` diferido; la sincronización lo aplica a la acción en el
siguiente guardado, §4.3.)

- [ ] **Step 3:** `[paso]/page.tsx` — `case 5` (importar `getPlanA3` de `@/lib/data/a3/lectura` y `PasoContramedidas`):

```tsx
    case 5: {
      const [{ contenido, rev }, plan] = await Promise.all([getContenidoPaso(db, cab.id, 5), getPlanA3(db, cab.id)])
      const planificadas = plan.acciones
        .filter(x => x.ownerId !== null || x.inicio !== null || x.vence !== null || x.peso !== null)
        .map(x => x.contramedida)
      const enElPlan = plan.acciones.map(x => x.contramedida)
      return <PasoContramedidas key={cab.id} contenido={contenido} rev={rev} planificadas={planificadas} enElPlan={enElPlan} />
    }
```

- [ ] **Step 4: Verificar en el navegador** (`/proyectos/A3-014/5`):
- agregar dos propuestas en C1 y una en C2; marcar «Al plan» la de C2 → consultar
  `select code, titulo, contramedida from kaze.actions a join kaze.projects p on p.id = a.project_id where p.code = 'A3-014' and contramedida is not null`
  (vía `docker exec supabase_db_cota psql …`) → aparece la acción de C2;
- escribir un título a C2 → al guardarse, la acción se renombra;
- la matriz coloca cada propuesta en su cuadrante con el color de su categoría;
- **guardia:** con `docker exec … psql -c "update kaze.actions set estado='doing' where contramedida='C2' and project_id=(select id from kaze.projects where code='A3-014')"`,
  desmarcar «Al plan» de la propuesta de C2 → la casilla vuelve a marcarse y aparece el aviso
  «C2 ya tiene trabajo; no se puede retirar del plan». Devolver la acción a `todo` después.
- **Confirmación:** poner un responsable a la acción de C2 (psql: `update kaze.actions set owner_id = …`),
  recargar el paso 5 y desmarcar su última propuesta → aparece el `confirm` «Se retirará C2 del plan y
  se perderán su responsable, fechas y peso»; «Cancelar» no cambia nada.
- **Línea base:** con el paso 6 marcado completo, desmarcar → la casilla vuelve y aparece «El plan está
  completo (línea base): reabre el Paso 6 para retirar C2.». Reabrir el paso 6 después.
- Limpiar: desmarcar y quitar las propuestas de prueba. Captura.
- [ ] **Step 5:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-5/paso-contramedidas.tsx" "app/(app)/proyectos/[code]/_components/paso-5/matriz-pick.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 5 · contramedidas, PICK y flujo futuro

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6.2: E2E del paso 5 y cierre de F6

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir:

```ts
test.describe('Editor A3 · paso 5', () => {
  test('«Al plan» persiste y se puede deshacer', async ({ page }) => {
    await page.goto('/proyectos/A3-014/5')
    await page.getByRole('button', { name: /Agregar propuesta/ }).click()
    const i = await page.getByRole('checkbox', { name: 'Al plan' }).count()
    await page.getByLabel(`Contramedida ${i}`, { exact: true }).selectOption('C5')
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('checkbox', { name: 'Al plan' }).nth(i - 1).check()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.reload()
    await expect(page.getByRole('checkbox', { name: 'Al plan' }).nth(i - 1)).toBeChecked()
    // Limpieza: la acción C5 está intacta, así que se puede retirar.
    await page.getByRole('checkbox', { name: 'Al plan' }).nth(i - 1).uncheck()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: `Quitar propuesta ${i}`, exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit`, `npm run build` → verde.
- [ ] **Step 4: Commit y estado** (F6 → ✅; siguiente: Task 7.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): paso 5 de punta a punta; F6 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
# F7 · Paso 6 · Plan

Referencia visual: proto:952-1135 y `vmPlan` (proto:1575-1625). El plan muestra **solo** las acciones
con `contramedida` no nula (las crea el paso 5).

### Task 7.1: Acciones, actividades, cambio de fecha de cierre y control de cambios

**Files** (en `app/(app)/proyectos/[code]/_components/paso-6/`):
- Create: `paso-plan.tsx`, `accion-plan.tsx`, `control-cambios.tsx` (en `_components/paso-6/`) y
  `_components/dialogo-cambio.tsx` (compartido: lo usa también el paso 5, §4.3)
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 6)

- [ ] **Step 1:** `_components/dialogo-cambio.tsx` (modal del prototipo, con las dos clases de cambio
que la línea base exige justificar: la fecha de cierre y el alta de una contramedida):

```tsx
'use client'
import { useState } from 'react'
import { etiquetaDia } from '@/lib/a3/plan'
import { AreaTexto, CampoTexto } from '../campos'

/** Las dos clases de cambio a un plan en línea base (§4.3, §4.5): mover una fecha de cierre o meter
 *  una contramedida nueva. Las dos piden motivo y quién autorizó, y quedan en el Control de cambios. */
export type CambioPendiente =
  | { clase: 'fecha'; etiqueta: string; nivel: 'Acción' | 'Actividad'; anterior: string; nuevo: string }
  | { clase: 'alta'; contramedidas: string[] }

const larga = (f: string) => `${etiquetaDia(f)} ${f.slice(0, 4)}`

export function DialogoCambio({ cambio, onDescartar, onRegistrar }: {
  cambio: CambioPendiente; onDescartar(): void; onRegistrar(motivo: string, autorizo: string): void
}) {
  const [motivo, setMotivo] = useState('')
  const [autorizo, setAutorizo] = useState('')
  const listo = motivo.trim() !== '' && autorizo.trim() !== ''
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-cambio" className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl"
        onKeyDown={e => { if (e.key === 'Escape') onDescartar() }}>
        {cambio.clase === 'fecha' ? (
          <>
            <h3 id="titulo-cambio" className="font-display text-base font-bold">Cambio de fecha de cierre</h3>
            <p className="mt-1 text-[12.5px] text-apagado">{cambio.nivel} · {cambio.etiqueta}</p>
            <p className="mt-2 text-[13px] font-semibold tabular-nums">{larga(cambio.anterior)} → {larga(cambio.nuevo)}</p>
          </>
        ) : (
          <>
            <h3 id="titulo-cambio" className="font-display text-base font-bold">Contramedida nueva en el plan</h3>
            <p className="mt-1 text-[12.5px] text-apagado">El plan está completo (línea base): el alta queda registrada.</p>
            <p className="mt-2 text-[13px] font-semibold">{cambio.contramedidas.join(', ')}</p>
          </>
        )}
        <div className="mt-4 flex flex-col gap-3">
          <AreaTexto etiqueta="Motivo del cambio" filas={2} valor={motivo} onCambio={setMotivo} />
          <CampoTexto etiqueta="Autorizado por" valor={autorizo} onCambio={setAutorizo} />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onDescartar} className="rounded-md border border-borde px-3 py-1.5 text-[12px] font-semibold">Descartar cambio</button>
          <button type="button" disabled={!listo} onClick={() => onRegistrar(motivo, autorizo)}
            className="rounded-md bg-tinta px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40">Registrar cambio</button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** `accion-plan.tsx` (una contramedida del plan con sus actividades):

```tsx
'use client'
import { useState } from 'react'
import { mover } from '@/lib/a3/listas'
import { COLOR_SEMAFORO, semaforoAccion, sumaPesos } from '@/lib/a3/plan'
import type { AccionA3, ActividadA3, PerfilA3 } from '@/lib/data/a3/lectura'
import { MAX_ACTIVIDADES } from '@/lib/data/a3/plan'
import {
  actualizarAccionAction, actualizarActividadAction, borrarActividadAction, crearActividadAction, moverActividadAction,
} from '../../actions'
import { useA3 } from '../proveedor-a3'
import { BotonAgregar, BotonIcono, CampoFecha, CampoNumero, CampoTexto, Casilla, Selector } from '../campos'
import type { useGuardadoFilas } from '../use-guardado-filas'

type Filas = ReturnType<typeof useGuardadoFilas>
export type PedirCierre = (a: { accion: AccionA3; actividad: ActividadA3 | null; nuevo: string | null }) => void

const ESTADO: Record<string, string> = { todo: 'Por hacer', doing: 'En curso', check: 'En revisión', done: 'Hecha' }

export function AccionPlan({ accion: a, perfiles, hoy, filas, onCambio, pedirCierre }: {
  accion: AccionA3; perfiles: PerfilA3[]; hoy: string; filas: Filas
  onCambio(a: AccionA3): void; pedirCierre: PedirCierre
}) {
  const { projectId } = useA3()
  const [abierta, setAbierta] = useState(true)
  const sem = semaforoAccion(a, hoy)
  const bloqueada = a.estado === 'check' || a.estado === 'done'
  const suma = sumaPesos(a.actividades.map(t => t.peso))

  function campoAccion(cambio: Partial<Pick<AccionA3, 'ownerId' | 'inicio' | 'peso'>>, diferido: boolean) {
    onCambio({ ...a, ...cambio })
    const f = () => actualizarAccionAction(projectId, a.id, cambio)
    if (diferido) filas.diferir(`actions:${a.id}:${Object.keys(cambio)[0]}`, f)
    else void filas.ahora(f)
  }

  async function iniciada(v: boolean) {
    const r = await filas.ahora(() => actualizarAccionAction(projectId, a.id, { iniciada: v }))
    if (r) onCambio({ ...a, estado: r.estado })
  }

  function campoActividad(t: ActividadA3, cambio: Partial<Pick<ActividadA3, 'nombre' | 'responsable' | 'inicio' | 'peso'>>, diferido: boolean) {
    onCambio({ ...a, actividades: a.actividades.map(x => (x.id === t.id ? { ...x, ...cambio } : x)) })
    const f = () => actualizarActividadAction(projectId, t.id, cambio)
    if (diferido) filas.diferir(`actividades:${t.id}:${Object.keys(cambio)[0]}`, f)
    else void filas.ahora(f)
  }

  async function nuevaActividad() {
    const t = await filas.ahora(() => crearActividadAction(projectId, a.id))
    if (t) onCambio({ ...a, actividades: [...a.actividades, t] })
  }

  async function quitarActividad(t: ActividadA3) {
    const ok = await filas.ahora(() => borrarActividadAction(projectId, t.id))
    if (ok !== null) onCambio({ ...a, actividades: a.actividades.filter(x => x.id !== t.id) })
  }

  async function moverActividad(i: number, dir: -1 | 1) {
    onCambio({ ...a, actividades: mover(a.actividades, i, dir) })
    await filas.ahora(() => moverActividadAction(projectId, a.actividades[i].id, dir))
  }

  return (
    <div className="rounded-lg border border-borde bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-borde px-4 py-3">
        <span className="rounded-md bg-marca px-2 py-1 font-display text-[12px] font-bold text-tinta">{a.contramedida}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[14px] font-bold">{a.titulo}</div>
          <div className="text-[11px] text-apagado">{a.code} · el título se edita en el Paso 5</div>
        </div>
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: COLOR_SEMAFORO[sem.color] }}>
          <span className="h-2 w-2 rounded-full" style={{ background: COLOR_SEMAFORO[sem.color] }} />
          {sem.diasAtraso > 0 ? `${sem.diasAtraso} día(s) sin arrancar` : 'En tiempo'}
        </span>
        {bloqueada
          ? <span className="text-[11.5px] font-semibold text-apagado">{ESTADO[a.estado ?? 'todo']} (Kanban)</span>
          : <Casilla etiqueta="Iniciada" marcado={a.estado === 'doing'} onCambio={v => void iniciada(v)} />}
        <button type="button" onClick={() => setAbierta(v => !v)} aria-expanded={abierta}
          className="text-[12px] font-semibold text-apagado hover:text-tinta">{abierta ? 'Plegar' : 'Desplegar'}</button>
      </div>
      {abierta && (
        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
            <Selector etiqueta="Responsable" valor={a.ownerId ?? ''}
              opciones={[{ valor: '', texto: '—' }, ...perfiles.map(p => ({ valor: p.id, texto: p.nombre }))]}
              onCambio={v => campoAccion({ ownerId: v || null }, false)} />
            <CampoFecha etiqueta="Inicio" valor={a.inicio} onCambio={v => campoAccion({ inicio: v }, false)} />
            <CampoFecha etiqueta="Cierre" valor={a.vence} onCambio={v => pedirCierre({ accion: a, actividad: null, nuevo: v })} />
            <CampoNumero etiqueta="Peso" sufijo="%" valor={a.peso} onCambio={v => campoAccion({ peso: v }, true)} />
          </div>
          <div>
            <div className="mb-1.5 flex items-center gap-3">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Actividades</span>
              {a.actividades.length > 0 && suma !== 100 && (
                <span className="text-[11px] font-semibold text-estado-alerta-texto">⚠ ponderación suma {suma}% (≠100)</span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              {a.actividades.map((t, i) => (
                <div key={t.id} className="grid grid-cols-[1.6fr_1fr_140px_140px_80px_auto_auto_auto] items-end gap-2 max-lg:grid-cols-2">
                  <CampoTexto etiqueta="Actividad" ocultarEtiqueta={i > 0} valor={t.nombre} onCambio={v => campoActividad(t, { nombre: v }, true)} />
                  <CampoTexto etiqueta="Responsable" ocultarEtiqueta={i > 0} valor={t.responsable} onCambio={v => campoActividad(t, { responsable: v }, true)} />
                  <CampoFecha etiqueta="Inicio" ocultarEtiqueta={i > 0} valor={t.inicio} onCambio={v => campoActividad(t, { inicio: v }, false)} />
                  <CampoFecha etiqueta="Cierre" ocultarEtiqueta={i > 0} valor={t.fin} onCambio={v => pedirCierre({ accion: a, actividad: t, nuevo: v })} />
                  <CampoNumero etiqueta="Peso" ocultarEtiqueta={i > 0} valor={t.peso} onCambio={v => campoActividad(t, { peso: v }, true)} />
                  <BotonIcono etiqueta="Subir" deshabilitado={i === 0} onClick={() => void moverActividad(i, -1)}>↑</BotonIcono>
                  <BotonIcono etiqueta="Bajar" deshabilitado={i === a.actividades.length - 1} onClick={() => void moverActividad(i, 1)}>↓</BotonIcono>
                  <BotonIcono etiqueta={`Quitar actividad ${t.nombre}`} onClick={() => void quitarActividad(t)}>✕</BotonIcono>
                </div>
              ))}
              <BotonAgregar deshabilitado={a.actividades.length >= MAX_ACTIVIDADES} onClick={() => void nuevaActividad()}>Actividad</BotonAgregar>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 3:** `control-cambios.tsx` (tabla del registro; se pinta desde esta misma tarea porque aquí
se registran los cambios):

```tsx
import { etiquetaDia } from '@/lib/a3/plan'
import type { CambioA3 } from '@/lib/data/a3/lectura'

const larga = (f: string) => (f ? `${etiquetaDia(f)} ${f.slice(0, 4)}` : '—')
const registro = (iso: string) => larga(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }))

export function ControlCambios({ cambios }: { cambios: CambioA3[] }) {
  return (
    <div className="rounded-lg border border-borde bg-white p-4">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Control de cambios</span>
        <span className="rounded bg-panel px-1.5 text-[10.5px] font-bold text-tinta">{cambios.length}</span>
      </div>
      <p className="mb-3 text-[12px] text-apagado">Registro de modificaciones al plan en línea base —fechas de cierre y contramedidas que entran—, con su justificación y autorización.</p>
      {cambios.length === 0 ? (
        <p className="text-[12.5px] text-apagado">Sin cambios registrados.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-apagado">
                {['Tarea', 'Cambio', 'Motivo', 'Autorizó', 'Registro'].map(h => <th key={h} className="pb-1 pr-3 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {cambios.map(c => (
                <tr key={c.id} className="border-t border-panel align-top">
                  <td className="py-1.5 pr-3"><span className="font-display font-bold">{c.contramedida}</span> {c.actividad ?? c.accion}</td>
                  <td className="py-1.5 pr-3 tabular-nums">
                    {c.tipo === 'alta' || !c.finAnterior || !c.finNuevo
                      ? <span className="not-tabular-nums">Entró al plan</span>
                      : `${larga(c.finAnterior)} → ${larga(c.finNuevo)}`}
                  </td>
                  <td className="py-1.5 pr-3">{c.motivo}</td>
                  <td className="py-1.5 pr-3">{c.autorizo}</td>
                  <td className="py-1.5 text-apagado">{c.autor ?? '—'} · {registro(c.cuando)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 4:** `paso-plan.tsx` (orquesta el cambio de cierre, §4.5):

```tsx
'use client'
import Link from 'next/link'
import { useState } from 'react'
import { sumaPesos } from '@/lib/a3/plan'
import type { AccionA3, ActividadA3, CambioA3, PerfilA3, PlanA3 } from '@/lib/data/a3/lectura'
import { cambiarCierreAction } from '../../actions'
import { useA3 } from '../proveedor-a3'
import { MarcoPaso } from '../marco-paso'
import { useGuardadoFilas } from '../use-guardado-filas'
import { AccionPlan, type PedirCierre } from './accion-plan'
import { ControlCambios } from './control-cambios'
import { DialogoCambio, type CambioPendiente } from '../dialogo-cambio'

type Pendiente = { accion: AccionA3; actividad: ActividadA3 | null; anterior: string; nuevo: string }

export function PasoPlan({ plan, perfiles, hoy }: { plan: PlanA3; perfiles: PerfilA3[]; hoy: string }) {
  const { projectId, code, pasos } = useA3()
  const filas = useGuardadoFilas(6)
  const [acciones, setAcciones] = useState(plan.acciones)
  const [cambios, setCambios] = useState<CambioA3[]>(plan.cambios)
  const [pendiente, setPendiente] = useState<Pendiente | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lineaBase = pasos[6] === 'done'

  const reemplazar = (a: AccionA3) => setAcciones(xs => xs.map(x => (x.id === a.id ? a : x)))

  function aplicarFecha(p: { accion: AccionA3; actividad: ActividadA3 | null; nuevo: string | null }) {
    const a = p.accion
    reemplazar(p.actividad
      ? { ...a, actividades: a.actividades.map(t => (t.id === p.actividad!.id ? { ...t, fin: p.nuevo } : t)) }
      : { ...a, vence: p.nuevo })
  }

  async function enviarCierre(p: { accion: AccionA3; actividad: ActividadA3 | null; nuevo: string | null }, motivo?: string, autorizo?: string) {
    setError(null)
    const r = await filas.ahora(() => cambiarCierreAction(projectId, {
      actionId: p.accion.id, actividadId: p.actividad?.id ?? null, fin: p.nuevo, motivo, autorizo,
    }))
    if (!r) return
    if (r.resultado === 'ok') {
      aplicarFecha(p)
      if (r.registrado) {
        // r.anterior: la fecha que había en la base (leída bajo bloqueo), no la copia local.
        setCambios(cs => [{
          id: crypto.randomUUID(), accion: p.accion.titulo, contramedida: p.accion.contramedida,
          actividad: p.actividad?.nombre ?? null, finAnterior: r.anterior ?? '', finNuevo: p.nuevo ?? '',
          motivo: motivo!.trim(), autorizo: autorizo!.trim(), autor: 'Tú', cuando: new Date().toISOString(),
        }, ...cs])
      }
    } else if (r.resultado === 'falta_motivo' && p.nuevo && r.fin) {
      // El plan pasó a línea base mientras tanto: se pide el motivo.
      setPendiente({ accion: p.accion, actividad: p.actividad, anterior: r.fin, nuevo: p.nuevo })
    } else {
      setError('Con el plan completo (línea base), la fecha de cierre no se puede vaciar.')
    }
  }

  const pedirCierre: PedirCierre = p => {
    const anterior = p.actividad ? p.actividad.fin : p.accion.vence
    if (lineaBase && anterior && p.nuevo && p.nuevo !== anterior) {
      setPendiente({ accion: p.accion, actividad: p.actividad, anterior, nuevo: p.nuevo })
      return
    }
    void enviarCierre(p)
  }

  const dialogo: CambioPendiente | null = pendiente && {
    clase: 'fecha',
    etiqueta: pendiente.actividad?.nombre ?? pendiente.accion.titulo,
    nivel: pendiente.actividad ? 'Actividad' : 'Acción',
    anterior: pendiente.anterior,
    nuevo: pendiente.nuevo,
  }
  const sumaPlan = sumaPesos(acciones.map(a => a.peso))

  return (
    <MarcoPaso paso={6} subtitulo="Cronograma por contramedida. Despliega cada acción para ver sus actividades, responsables y ponderación."
      estado={filas.estado} aviso={error}>
      {acciones.length === 0 ? (
        <div className="rounded-lg border border-dashed border-borde bg-white p-8 text-center text-[13px] text-apagado">
          Ninguna propuesta está seleccionada en el Paso 5.<br />
          Marca al menos una con <b>Al plan</b> en el <Link href={`/proyectos/${code}/5`} className="font-semibold text-tinta underline">Paso 5</Link>.
        </div>
      ) : (
        <>
          <p className="rounded-md border border-borde bg-white px-3 py-2 text-[12.5px] text-tinta">
            {lineaBase
              ? 'El plan está completo (línea base): cambiar una fecha de cierre pide el motivo y quién lo autorizó, y queda en el Control de cambios.'
              : 'Al marcar el plan como completo se vuelve línea base: desde entonces cada cambio de fecha de cierre pide motivo y autorización.'}
            {sumaPlan !== 100 && <span className="ml-2 font-semibold text-estado-alerta-texto">⚠ Los pesos de las acciones suman {sumaPlan}% (≠100).</span>}
          </p>
          {/* Task 7.2: aquí va el Gantt. */}
          <div className="flex flex-col gap-3">
            {acciones.map(a => (
              <AccionPlan key={a.id} accion={a} perfiles={perfiles} hoy={hoy} filas={filas} onCambio={reemplazar} pedirCierre={pedirCierre} />
            ))}
          </div>
          <ControlCambios cambios={cambios} />
        </>
      )}
      {dialogo && pendiente && (
        <DialogoCambio cambio={dialogo} onDescartar={() => setPendiente(null)}
          onRegistrar={(m, au) => { const p = pendiente; setPendiente(null); void enviarCierre({ accion: p.accion, actividad: p.actividad, nuevo: p.nuevo }, m, au) }} />
      )}
    </MarcoPaso>
  )
}
```

> Al descartar el diálogo, el `<input type="date">` vuelve a mostrar la fecha guardada porque el valor
> controlado (`a.vence` / `t.fin`) no cambió.

- [ ] **Step 5:** `[paso]/page.tsx` — `case 6` (imports: `getPlanA3`, `getPerfilesA3`, `diaDelNegocio` de
`@/lib/data/metrics`, `PasoPlan`):

```tsx
    case 6: {
      const [plan, perfiles] = await Promise.all([getPlanA3(db, cab.id), getPerfilesA3(db)])
      return <PasoPlan key={cab.id} plan={plan} perfiles={perfiles} hoy={diaDelNegocio(new Date())} />
    }
```

- [ ] **Step 6: Verificar en el navegador** (con una propuesta de A3-014 «Al plan» en el paso 5):
- `/proyectos/A3-014/6` muestra la acción; responsable, inicio y peso persisten al recargar;
- «Iniciada» la pasa a `doing` (ver en psql) y desmarcarla la devuelve a `todo`;
- agregar dos actividades con pesos 40/40 → aviso «ponderación suma 80%»; reordenar y quitar funcionan;
- con el paso 6 **sin** completar, cambiar el cierre no pide motivo; marcar el paso 6 completo y
  cambiarlo de nuevo → aparece el diálogo; «Descartar» no cambia nada; «Registrar» guarda;
- el cambio registrado aparece arriba del Control de cambios («Tú · <hoy>»); tras recargar, con el
  nombre de quien lo hizo.
- Captura.
- [ ] **Step 7:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-6/paso-plan.tsx" "app/(app)/proyectos/[code]/_components/paso-6/accion-plan.tsx" "app/(app)/proyectos/[code]/_components/dialogo-cambio.tsx" "app/(app)/proyectos/[code]/_components/paso-6/control-cambios.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): paso 6 · acciones, actividades, cierre y control de cambios

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7.2: Gantt con zoom y semáforo

**Files:** Create `paso-6/gantt.tsx` · Modify `paso-6/paso-plan.tsx`

- [ ] **Step 1:** `gantt.tsx` (HTML posicionado; geometría de `lib/a3/plan.ts`):

```tsx
'use client'
import { anchoGantt, barraGantt, COLOR_SEMAFORO, marcasGantt, rangoGantt, semaforoAccion, xGantt, type Zoom } from '@/lib/a3/plan'
import type { AccionA3 } from '@/lib/data/a3/lectura'

const ZOOMS: { valor: Zoom; texto: string }[] = [{ valor: 'mes', texto: 'Mes' }, { valor: 'sem', texto: 'Semana' }, { valor: 'dias', texto: 'Día' }]

export function Gantt({ acciones, zoom, onZoom, hoy }: { acciones: AccionA3[]; zoom: Zoom; onZoom(z: Zoom): void; hoy: string }) {
  const fechas = acciones.flatMap(a => [a.inicio, a.vence, ...a.actividades.flatMap(t => [t.inicio, t.fin])])
  const r = rangoGantt(fechas, hoy)
  const ancho = anchoGantt(r, zoom)
  const xHoy = hoy >= r.desde && hoy <= r.hasta ? xGantt(hoy, r, zoom) : null
  const filas = acciones.flatMap(a => [
    { clave: a.id, etiqueta: `${a.contramedida} · ${a.titulo}`, barra: barraGantt(a.inicio, a.vence, r, zoom), color: COLOR_SEMAFORO[semaforoAccion(a, hoy).color], principal: true },
    ...a.actividades.map(t => ({ clave: t.id, etiqueta: t.nombre, barra: barraGantt(t.inicio, t.fin, r, zoom), color: 'var(--color-apagado)', principal: false })),
  ])

  return (
    <div className="rounded-lg border border-borde bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Cronograma</span>
        <div role="group" aria-label="Zoom del cronograma" className="inline-flex rounded-md bg-panel p-1">
          {ZOOMS.map(z => (
            <button key={z.valor} type="button" aria-pressed={zoom === z.valor} onClick={() => onZoom(z.valor)}
              className={`rounded px-2.5 py-1 text-[11.5px] font-semibold ${zoom === z.valor ? 'bg-white text-tinta shadow-sm' : 'text-apagado'}`}>{z.texto}</button>
          ))}
        </div>
      </div>
      <div className="flex">
        <div className="w-[240px] shrink-0 pt-6 max-md:w-[140px]">
          {filas.map(f => (
            <div key={f.clave} className={`flex h-7 items-center truncate text-[12px] ${f.principal ? 'font-semibold' : 'pl-3 text-apagado'}`}>{f.etiqueta}</div>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative" style={{ width: `${ancho}px` }}>
            <div className="relative h-6 border-b border-borde">
              {marcasGantt(r, zoom).map((m, i) => (
                <span key={i} className="absolute top-0 whitespace-nowrap text-[10px] text-apagado" style={{ left: `${m.left}px` }}>{m.etiqueta}</span>
              ))}
            </div>
            {filas.map(f => (
              <div key={f.clave} className="relative h-7 border-b border-panel">
                {f.barra && (
                  <div title={f.etiqueta} className={`absolute top-1/2 -translate-y-1/2 rounded ${f.principal ? 'h-3.5' : 'h-2 opacity-60'}`}
                    style={{ left: `${f.barra.left}px`, width: `${f.barra.width}px`, background: f.color }} />
                )}
              </div>
            ))}
            {xHoy !== null && (
              <div aria-hidden className="absolute bottom-0 top-0 w-px bg-marca" style={{ left: `${xHoy}px` }}>
                <span className="absolute -top-0.5 left-1 text-[9.5px] font-bold text-marca">hoy</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-plan.tsx`:
  - añadir el estado del zoom junto a los demás: `const [zoom, setZoom] = useState<Zoom>('sem')`, y
    ampliar el import a `import { sumaPesos, type Zoom } from '@/lib/a3/plan'`;
  - sustituir el comentario `{/* Task 7.2: aquí va el Gantt. */}` por
    `<Gantt acciones={acciones} zoom={zoom} onZoom={setZoom} hoy={hoy} />`;
  - import `Gantt` de `./gantt`.
- [ ] **Step 3: Verificar en el navegador:** barras de acción coloreadas por semáforo (una acción `todo`
con inicio hace 3+ días sale roja), actividades en gris debajo, marca «hoy», el zoom cambia la escala.
Captura en los tres zooms.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-6/gantt.tsx" "app/(app)/proyectos/[code]/_components/paso-6/paso-plan.tsx"
git commit -m "feat(editor-a3): paso 6 · Gantt con zoom y semáforo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7.3: E2E «Al plan → Gantt» y cierre de F7

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir:

```ts
test.describe('Editor A3 · paso 5 → paso 6', () => {
  test('una propuesta al plan aparece como acción en el plan', async ({ page }) => {
    const titulo = `Contramedida E2E ${Date.now()}`
    await page.goto('/proyectos/A3-014/5')
    await page.getByRole('button', { name: /Agregar propuesta/ }).click()
    const i = await page.getByRole('checkbox', { name: 'Al plan' }).count()
    await page.getByLabel(`Contramedida ${i}`, { exact: true }).selectOption('C5')
    await page.getByLabel('Título de C5', { exact: true }).fill(titulo)
    await page.getByRole('checkbox', { name: 'Al plan' }).nth(i - 1).check()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })

    await page.goto('/proyectos/A3-014/6')
    await expect(page.getByText(titulo).first()).toBeVisible()

    // Limpieza (la acción está intacta): volver al paso 5, desmarcar y quitar.
    await page.goto('/proyectos/A3-014/5')
    await page.getByRole('checkbox', { name: 'Al plan' }).nth(i - 1).uncheck()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: `Quitar propuesta ${i}`, exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit`, `npm run build` → verde.
- [ ] **Step 4: Commit y estado** (F7 → ✅; siguiente: Task 8.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): del paso 5 al Gantt; F7 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

# F8 · Paso 7 · Seguimiento

Referencia visual: proto:1136-1216 y `vmSeguimiento` (proto:1626-1636).

### Task 8.1: Tarjetas de KPI y mediciones

**Files** (en `app/(app)/proyectos/[code]/_components/paso-7/`):
- Create: `paso-seguimiento.tsx`, `tarjeta-kpi.tsx`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 7)

- [ ] **Step 1:** `tarjeta-kpi.tsx` (gráfica de proto:1159-1168 con `geometriaSerie`; estado §7.6):

```tsx
'use client'
import { useState } from 'react'
import { geometriaSerie } from '@/lib/a3/geometria'
import { ESTADO_KPI, estadoKpi } from '@/lib/a3/kpi'
import { formatoDecimal } from '@/lib/a3/texto'
import type { KpiA3 } from '@/lib/data/a3/lectura'
import { borrarMedicionAction, crearMedicionAction } from '../../actions'
import { useA3 } from '../proveedor-a3'
import { BotonIcono, CampoFecha, CampoNumero } from '../campos'
import type { useGuardadoFilas } from '../use-guardado-filas'

type Filas = ReturnType<typeof useGuardadoFilas>

export function TarjetaKpi({ kpi, hoy, filas, onCambio }: { kpi: KpiA3; hoy: string; filas: Filas; onCambio(k: KpiA3): void }) {
  const { projectId } = useA3()
  const [fecha, setFecha] = useState<string | null>(hoy)
  const [valor, setValor] = useState<number | null>(null)
  const [abierta, setAbierta] = useState(false)
  const serie = kpi.mediciones.map(m => m.valor)
  const g = geometriaSerie(serie, kpi.meta)
  const est = ESTADO_KPI[estadoKpi(serie, kpi.base, kpi.mejorBaja)]
  const actual = serie.length ? serie[serie.length - 1] : null

  async function registrar() {
    if (!fecha || valor === null) return
    const m = await filas.ahora(() => crearMedicionAction(projectId, kpi.id, fecha, String(valor)))
    if (m) {
      const mediciones = [...kpi.mediciones, m].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
      onCambio({ ...kpi, mediciones })
      setValor(null)
    }
  }

  async function borrar(id: string) {
    const ok = await filas.ahora(() => borrarMedicionAction(projectId, id))
    if (ok !== null) onCambio({ ...kpi, mediciones: kpi.mediciones.filter(m => m.id !== id) })
  }

  return (
    <div className="rounded-lg border border-borde bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-[13px] font-semibold">{kpi.nombre || 'KPI sin nombre'}</div>
        <span className="shrink-0 text-[11px] font-bold" style={{ color: est.color }}>{est.etiqueta}</span>
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="font-display text-2xl font-bold tabular-nums">{actual === null ? '—' : formatoDecimal(actual, 2)}</span>
        <span className="text-[11.5px] text-apagado">{kpi.unidad}</span>
        <span className="ml-auto text-[11px] text-apagado">meta {kpi.meta === null ? '—' : formatoDecimal(kpi.meta, 2)}</span>
      </div>
      {g ? (
        <svg viewBox="0 0 300 84" role="img" aria-label={`Evolución de ${kpi.nombre}: último valor ${actual === null ? 'sin datos' : formatoDecimal(actual, 2)}`} className="mt-2 block h-auto w-full">
          {g.metaY !== null && <line x1="8" y1={g.metaY} x2="292" y2={g.metaY} stroke="var(--color-apagado)" strokeWidth="1.2" strokeDasharray="5 4" />}
          <path d={g.area} fill="var(--color-marca)" fillOpacity="0.07" />
          <polyline points={g.puntos} fill="none" stroke="var(--color-marca)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={g.ultimo.x} cy={g.ultimo.y} r="4" fill="var(--color-marca)" />
        </svg>
      ) : (
        <p className="mt-2 text-[12px] text-apagado">Sin mediciones todavía.</p>
      )}
      <button type="button" onClick={() => setAbierta(v => !v)} aria-expanded={abierta} className="mt-2 text-[12px] font-semibold text-apagado hover:text-tinta">
        {abierta ? 'Ocultar mediciones' : `Mediciones (${kpi.mediciones.length})`}
      </button>
      {abierta && (
        <div className="mt-2 flex flex-col gap-1.5">
          {kpi.mediciones.map(m => (
            <div key={m.id} className="flex items-center justify-between text-[12px] tabular-nums">
              <span>{m.fecha}</span><span className="font-semibold">{formatoDecimal(m.valor, 2)} {kpi.unidad}</span>
              <BotonIcono etiqueta={`Borrar medición del ${m.fecha}`} onClick={() => void borrar(m.id)}>✕</BotonIcono>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <CampoFecha etiqueta="Fecha" valor={fecha} onCambio={setFecha} />
            <CampoNumero etiqueta="Valor" valor={valor} onCambio={setValor} sufijo={kpi.unidad} />
            <button type="button" disabled={!fecha || valor === null} onClick={() => void registrar()}
              className="rounded-md bg-tinta px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40">Registrar</button>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2:** `paso-seguimiento.tsx` (las reuniones llegan en la Tarea 8.2):

```tsx
'use client'
import Link from 'next/link'
import { useState } from 'react'
import type { KpiA3, ReunionA3 } from '@/lib/data/a3/lectura'
import { useA3 } from '../proveedor-a3'
import { MarcoPaso } from '../marco-paso'
import { useGuardadoFilas } from '../use-guardado-filas'
import { TarjetaKpi } from './tarjeta-kpi'

export function PasoSeguimiento({ kpis: iniciales, reuniones, hoy }: { kpis: KpiA3[]; reuniones: ReunionA3[]; hoy: string }) {
  const { code } = useA3()
  const filas = useGuardadoFilas(7)
  const [kpis, setKpis] = useState(iniciales)
  void reuniones // se usan en la Tarea 8.2
  return (
    <MarcoPaso paso={7} subtitulo="Cada KPI con la misma gráfica que ve el cliente. Abajo, la bitácora de reuniones y sus compromisos." estado={filas.estado}>
      {kpis.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-white p-6 text-center text-[13px] text-apagado">
          Sin KPIs: créalos en el <Link href={`/proyectos/${code}/1`} className="font-semibold text-tinta underline">Paso 1</Link>.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
          {kpis.map(k => (
            <TarjetaKpi key={k.id} kpi={k} hoy={hoy} filas={filas} onCambio={n => setKpis(ks => ks.map(x => (x.id === n.id ? n : x)))} />
          ))}
        </div>
      )}
    </MarcoPaso>
  )
}
```

- [ ] **Step 3:** `[paso]/page.tsx` — `case 7` (import `getReunionesA3`, `PasoSeguimiento`):

```tsx
    case 7: {
      const [kpis, reuniones] = await Promise.all([getKpisA3(db, cab.id), getReunionesA3(db, cab.id)])
      return <PasoSeguimiento key={cab.id} kpis={kpis} reuniones={reuniones} hoy={diaDelNegocio(new Date())} />
    }
```

Tras este `case`, el `default` con `PasoPendiente` ya no se alcanza: borrar `paso-pendiente.tsx` y el
`default` (el `switch` queda exhaustivo sobre `NumeroPaso`).

- [ ] **Step 4: Verificar en el navegador** (`/proyectos/A3-014/7`): 3 tarjetas con 6 puntos cada una y
la línea de meta; «Lead time de cierre» sale «Mejora»; registrar una medición la añade a la serie
(borrarla después). Captura.
- [ ] **Step 5:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-7/paso-seguimiento.tsx" "app/(app)/proyectos/[code]/_components/paso-7/tarjeta-kpi.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git rm "app/(app)/proyectos/[code]/_components/paso-pendiente.tsx"
git commit -m "feat(editor-a3): paso 7 · KPIs y mediciones

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8.2: Reuniones y compromisos

**Files:** Create `paso-7/reuniones.tsx` · Modify `paso-7/paso-seguimiento.tsx`

- [ ] **Step 1:** `reuniones.tsx`:

```tsx
'use client'
import { useState } from 'react'
import type { CompromisoA3, ReunionA3 } from '@/lib/data/a3/lectura'
import { MAX_COMPROMISOS } from '@/lib/data/a3/seguimiento'
import {
  actualizarCompromisoAction, actualizarReunionAction, borrarCompromisoAction, borrarReunionAction, crearCompromisoAction, crearReunionAction,
} from '../../actions'
import { useA3 } from '../proveedor-a3'
import { AreaTexto, BotonAgregar, BotonIcono, CampoFecha, CampoTexto, Casilla } from '../campos'
import type { useGuardadoFilas } from '../use-guardado-filas'

type Filas = ReturnType<typeof useGuardadoFilas>

export function Reuniones({ iniciales, filas }: { iniciales: ReunionA3[]; filas: Filas }) {
  const { projectId } = useA3()
  const [rs, setRs] = useState(iniciales)
  const cambiarR = (id: string, f: (r: ReunionA3) => ReunionA3) => setRs(xs => xs.map(r => (r.id === id ? f(r) : r)))

  async function nueva() {
    const r = await filas.ahora(() => crearReunionAction(projectId))
    if (r) setRs(xs => [r, ...xs])
  }
  async function quitarReunion(r: ReunionA3) {
    if (!window.confirm(`¿Borrar la reunión «${r.tema}» y sus compromisos?`)) return
    const ok = await filas.ahora(() => borrarReunionAction(projectId, r.id))
    if (ok !== null) setRs(xs => xs.filter(x => x.id !== r.id))
  }
  function campoR(r: ReunionA3, cambio: Partial<Pick<ReunionA3, 'tema' | 'notas' | 'fecha'>>, diferido: boolean) {
    cambiarR(r.id, x => ({ ...x, ...cambio }))
    const f = () => actualizarReunionAction(projectId, r.id, cambio)
    if (diferido) filas.diferir(`reuniones:${r.id}:${Object.keys(cambio)[0]}`, f)
    else void filas.ahora(f)
  }
  async function nuevoCompromiso(r: ReunionA3) {
    const c = await filas.ahora(() => crearCompromisoAction(projectId, r.id))
    if (c) cambiarR(r.id, x => ({ ...x, compromisos: [...x.compromisos, c] }))
  }
  function campoC(r: ReunionA3, c: CompromisoA3, cambio: Partial<Pick<CompromisoA3, 'texto' | 'responsable' | 'hecho'>>, diferido: boolean) {
    cambiarR(r.id, x => ({ ...x, compromisos: x.compromisos.map(y => (y.id === c.id ? { ...y, ...cambio } : y)) }))
    const f = () => actualizarCompromisoAction(projectId, c.id, cambio)
    if (diferido) filas.diferir(`compromisos:${c.id}:${Object.keys(cambio)[0]}`, f)
    else void filas.ahora(f)
  }
  async function quitarCompromiso(r: ReunionA3, c: CompromisoA3) {
    const ok = await filas.ahora(() => borrarCompromisoAction(projectId, c.id))
    if (ok !== null) cambiarR(r.id, x => ({ ...x, compromisos: x.compromisos.filter(y => y.id !== c.id) }))
  }

  return (
    <div className="rounded-lg border border-borde bg-white p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Bitácora de reuniones y compromisos</span>
        <BotonAgregar onClick={() => void nueva()}>Agregar reunión</BotonAgregar>
      </div>
      <p className="mb-3 text-[12px] text-apagado">Los compromisos pueden derivar en nuevas acciones del Plan.</p>
      {rs.length === 0 && <p className="text-[12.5px] text-apagado">Sin reuniones registradas.</p>}
      <div className="flex flex-col gap-3">
        {rs.map(r => (
          <div key={r.id} className="rounded-md border border-borde p-3">
            <div className="grid grid-cols-[150px_1fr_auto] items-end gap-2 max-md:grid-cols-[1fr_auto]">
              <CampoFecha etiqueta="Fecha" valor={r.fecha} onCambio={v => { if (v) campoR(r, { fecha: v }, false) }} />
              <CampoTexto etiqueta="Tema" valor={r.tema} onCambio={v => campoR(r, { tema: v }, true)} />
              <BotonIcono etiqueta={`Borrar reunión ${r.tema}`} onClick={() => void quitarReunion(r)}>✕</BotonIcono>
            </div>
            <AreaTexto className="mt-2" etiqueta="Notas" filas={2} valor={r.notas} onCambio={v => campoR(r, { notas: v }, true)} />
            <div className="mt-2 text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Compromisos</div>
            <ul className="mt-1 flex flex-col gap-1.5">
              {r.compromisos.map(c => (
                <li key={c.id} className="grid grid-cols-[auto_1fr_180px_auto] items-center gap-2 max-md:grid-cols-[auto_1fr_auto]">
                  <Casilla etiqueta="Hecho" marcado={c.hecho} onCambio={v => campoC(r, c, { hecho: v }, false)} />
                  <CampoTexto etiqueta={`Compromiso: ${c.texto}`} ocultarEtiqueta valor={c.texto} onCambio={v => campoC(r, c, { texto: v }, true)} />
                  <CampoTexto etiqueta="Responsable" ocultarEtiqueta placeholder="Responsable" valor={c.responsable} onCambio={v => campoC(r, c, { responsable: v }, true)} />
                  <BotonIcono etiqueta={`Quitar compromiso ${c.texto}`} onClick={() => void quitarCompromiso(r, c)}>✕</BotonIcono>
                </li>
              ))}
            </ul>
            <button type="button" disabled={r.compromisos.length >= MAX_COMPROMISOS} onClick={() => void nuevoCompromiso(r)}
              className="mt-1.5 text-[11.5px] font-semibold text-apagado hover:text-tinta disabled:opacity-40">+ Compromiso</button>
          </div>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** En `paso-seguimiento.tsx`: quitar `void reuniones` y, tras las tarjetas de KPI, añadir
`<Reuniones iniciales={reuniones} filas={filas} />` (import de `./reuniones`).
- [ ] **Step 3: Verificar en el navegador:** agregar reunión (fecha de hoy, «Nueva reunión»), editar tema
y notas, agregar un compromiso, marcarlo hecho, recargar → persiste; borrar pide confirmación. Captura.
- [ ] **Step 4:** `npx tsc --noEmit` → OK. **Commit:**

```bash
git add "app/(app)/proyectos/[code]/_components/paso-7/reuniones.tsx" "app/(app)/proyectos/[code]/_components/paso-7/paso-seguimiento.tsx"
git commit -m "feat(editor-a3): paso 7 · reuniones y compromisos

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8.3: E2E del paso 7 y cierre de F8

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir:

```ts
test.describe('Editor A3 · paso 7', () => {
  test('una reunión con un compromiso persiste', async ({ page }) => {
    const tema = `Reunión E2E ${Date.now()}`
    await page.goto('/proyectos/A3-014/7')
    await page.getByRole('button', { name: /Agregar reunión/ }).click()
    await page.getByLabel('Tema', { exact: true }).first().fill(tema)
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
    await page.reload()
    await expect(page.getByLabel('Tema', { exact: true }).first()).toHaveValue(tema)
    page.once('dialog', d => void d.accept())
    await page.getByRole('button', { name: `Borrar reunión ${tema}` }).click()
    await expect(page.getByLabel('Tema', { exact: true }).first()).not.toHaveValue(tema)
  })
})
```

- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit`, `npm run build` → verde.
- [ ] **Step 4: Commit y estado** (F8 → ✅; siguiente: Task 9.1):

```bash
git add e2e/editor-a3.spec.ts docs/superpowers/plans/2026-09-26-kaze-editor-a3.md docs/superpowers/START-HERE.md
git commit -m "test(editor-a3): paso 7 de punta a punta; F8 cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

# F9 · Cierre

### Task 9.1: Semilla de A3-014 (`sembrarA3`)

**Files:**
- Create: `scripts/a3-semilla.ts`, `scripts/seed-a3.ts`, `tests/data/a3-semilla.test.ts`
- Modify: `scripts/seed.ts` (llamada al final), `tests/data/a3-lectura.test.ts`, `e2e/editor-a3.spec.ts`

Datos: proto:1239-1365, con las fechas **+4 días** (spec §8). No se tocan las filas de `kpis`.

- [ ] **Step 1: Test que falla** — crear `tests/data/a3-semilla.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { admin } from './_a3'
import { sembrarA3 } from '../../scripts/a3-semilla'
import { normalizarPaso } from '@/lib/a3/normalizar'
import { PASOS, type PasoContenido } from '@/lib/a3/pasos'

async function a3014() {
  const { data, error } = await admin.from('projects').select('id, avance_pasos, a3_content').eq('code', 'A3-014').single()
  if (error) throw error
  return data
}

describe('sembrarA3 (spec §8)', () => {
  it('A3-014 queda con el contenido del prototipo, ya normalizado', async () => {
    const p = await a3014()
    const a3 = p.a3_content as Record<string, unknown>
    for (const n of [1, 2, 3, 4, 5] as PasoContenido[]) {
      const clave = PASOS[n - 1].clave
      expect(a3[clave], clave).toBeDefined()
      expect(normalizarPaso(n, a3[clave]), clave).toEqual(a3[clave])
    }
    const analisis = a3.analisis as { herramientas: { toolId: string }[] }
    expect(analisis.herramientas.map(h => h.toolId)).toEqual(['cincoporques', 'pareto', 'vsm'])
    const cm = a3.contramedidas as { propuestas: { id: string }[] }
    expect(cm.propuestas.map(x => x.id)).toEqual(['P1', 'T1', 'T2', 'M1', 'P2'])
  })

  it('estados del prototipo y avance 4', async () => {
    const p = await a3014()
    expect(p.avance_pasos).toBe(4)
    const { data } = await admin.from('a3_pasos').select('paso, estado').eq('project_id', p.id).order('paso')
    expect(data?.map(f => f.estado)).toEqual(['done', 'done', 'done', 'wip', 'done', 'wip', 'todo'])
  })

  it('plan: AC-41 → C1, AC-39 → C2, C3 nueva; AC-44 sin contramedida', async () => {
    const p = await a3014()
    const { data } = await admin.from('actions').select('code, contramedida, titulo').eq('project_id', p.id).order('code')
    const por = new Map(data!.map(a => [a.code, a]))
    expect(por.get('AC-41')?.contramedida).toBe('C1')
    expect(por.get('AC-39')?.contramedida).toBe('C2')
    expect(por.get('AC-44')?.contramedida).toBeNull()
    expect(data!.find(a => a.contramedida === 'C3')?.titulo).toBe('Automatizar el cuadre de bancos')
    const { count } = await admin.from('reuniones').select('*', { count: 'exact', head: true }).eq('project_id', p.id)
    expect(count).toBe(2)
  })

  it('es idempotente: una segunda corrida no toca nada', async () => {
    const antes = await a3014()
    expect(await sembrarA3(admin)).toBe('ya_tenia_contenido')
    expect(await a3014()).toEqual(antes)
  })
})
```

- [ ] **Step 2:** Run `npx vitest run tests/data/a3-semilla.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `scripts/a3-semilla.ts`:

```ts
// Semilla del Editor A3 para A3-014 (spec §8). La usan scripts/seed.ts (local) y scripts/seed-a3.ts
// (producción). Idempotente: si a3_content de A3-014 ya no es {}, no toca nada. Imports relativos: lo
// ejecuta tsx.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../lib/database.types'
import { selectAllRows } from '../lib/data/query'
import { sumarDias } from '../lib/a3/plan'
import type { Actual, Analisis, Contexto, Contramedidas, Meta } from '../lib/a3/tipos'

type DB = SupabaseClient<Database>
const CODE = 'A3-014'
/** proto «hoy» 2026-06-16 → HOY del seed 2026-06-20. */
const f = (fechaPrototipo: string) => sumarDias(fechaPrototipo, 4)

const TITULOS = {
  C1: 'Estandarizar el checklist de conciliación', // = título de AC-41
  C2: 'Validación poka-yoke al cargar asientos',   // = título de AC-39
  C3: 'Automatizar el cuadre de bancos',
} as const

function contenido(kpi: (nombre: string) => string | null): { contexto: Contexto; actual: Actual; meta: Meta; analisis: Analisis; contramedidas: Contramedidas } {
  return {
    contexto: {
      descripcion: 'Despacho contable que opera el cierre mensual de la cartera BPO de 12 clientes. El A3 ataca el cuello de botella de las conciliaciones bancarias, que hoy concentra el retraso del cierre y dispara las horas extra del equipo de Operaciones.',
      generales: [
        { icono: '🏢', etiqueta: 'Área dueña del proceso', valor: 'Operaciones · BPO Contable' },
        { icono: '👥', etiqueta: 'Miembros del equipo', valor: '8 personas' },
        { icono: '🔁', etiqueta: 'Operaciones / mes', valor: '≈ 1.240 conciliaciones' },
        { icono: '🏦', etiqueta: 'Clientes en la cartera', valor: '12' },
      ],
      flujo: {
        inicio: 'Inicio',
        actividades: [
          { etiqueta: 'Descarga de extracto', kpiId: null },
          { etiqueta: 'Captura de movimientos', kpiId: kpi('Declaraciones sin reproceso') },
          { etiqueta: 'Cuadre manual', kpiId: kpi('Lead time de cierre') },
          { etiqueta: 'Ajuste / reproceso', kpiId: kpi('Declaraciones sin reproceso') },
        ],
        fin: 'Cierre',
      },
    },
    actual: {
      metricas: [
        { etiqueta: 'Lead time de cierre', valor: '11,0', unidad: 'd', dolor: 'El cierre se entrega tarde y dispara las horas extra de fin de mes.' },
        { etiqueta: 'Conciliaciones con reproceso', valor: '8,6', unidad: '%', dolor: 'Se rehace trabajo ya cargado por diferencias que no cuadran.' },
        { etiqueta: 'Horas extra / cierre', valor: '42', unidad: 'h', dolor: 'Sobrecarga al equipo justo en el pico del cierre.' },
        { etiqueta: 'Asientos rehechos / mes', valor: '146', unidad: '', dolor: 'Volumen de retrabajo que no agrega valor al cliente.' },
      ],
      flujo: [
        { etiqueta: 'Descarga extracto', problema: false },
        { etiqueta: 'Captura manual', problema: false },
        { etiqueta: 'Cuadre manual', problema: true },
        { etiqueta: 'Reproceso', problema: true },
        { etiqueta: 'Cierre', problema: false },
      ],
    },
    meta: {
      // Reescrito para cuadrar con los KPIs de la tabla (spec §8); la fecha va en su campo.
      objetivo: 'Subir las declaraciones sin reproceso del 84 % al 97 % y bajar el lead time de cierre de 11 a 5 días.',
      fecha: f('2026-09-30'),
    },
    analisis: {
      herramientas: [
        { clave: 'h1', toolId: 'cincoporques', datos: {
          problema: 'Las conciliaciones bancarias se rehacen tras el cierre.',
          porques: [
            'Aparecen diferencias entre el extracto y el mayor que no cuadran.',
            'Movimientos cargados con fecha o referencia distinta a la del banco.',
            'Cada analista captura siguiendo su propio criterio, sin checklist único.',
          ],
          causaRaiz: 'No existe trabajo estandarizado para la conciliación; la validación es manual y tardía.',
        } },
        { clave: 'h2', toolId: 'pareto', datos: { filas: [
          { causa: 'Criterio de captura', n: 54 }, { causa: 'Fecha / referencia errónea', n: 38 }, { causa: 'Tipo de cambio', n: 22 },
          { causa: 'Duplicados', n: 18 }, { causa: 'Otros', n: 14 },
        ] } },
        { clave: 'h3', toolId: 'vsm', datos: {
          vista: 'actual',
          actual: { proveedor: 'Bancos · 12 cuentas', cliente: 'Cliente BPO', control: 'Planeación de cierre', infoElectronica: false, takt: 6.5, etapas: [
            { nombre: 'Descarga de extracto', ct: 15, co: 5, disp: 95, espera: 0.5, ca: 92, cuello: false },
            { nombre: 'Captura de movimientos', ct: 40, co: 0, disp: 98, espera: 1, ca: 82, cuello: false },
            { nombre: 'Cuadre manual', ct: 55, co: 0, disp: 90, espera: 1.5, ca: 68, cuello: true },
            { nombre: 'Ajuste / reproceso', ct: 35, co: 0, disp: 85, espera: 0.5, ca: 75, cuello: false },
            { nombre: 'Cierre', ct: 20, co: 0, disp: 99, espera: 0, ca: 95, cuello: false },
          ] },
          futuro: { proveedor: 'Bancos · 12 cuentas', cliente: 'Cliente BPO', control: 'Planeación de cierre', infoElectronica: true, takt: 6.5, etapas: [
            { nombre: 'Descarga automática de extracto', ct: 10, co: 0, disp: 99, espera: 0.2, ca: 98, cuello: false },
            { nombre: 'Captura con checklist + poka-yoke', ct: 30, co: 0, disp: 99, espera: 0.5, ca: 96, cuello: false },
            { nombre: 'Cuadre automático de bancos', ct: 15, co: 0, disp: 97, espera: 0.3, ca: 94, cuello: false },
            { nombre: 'Cierre', ct: 18, co: 0, disp: 99, espera: 0, ca: 99, cuello: false },
          ] },
        } },
      ],
    },
    contramedidas: {
      titulos: { ...TITULOS },
      propuestas: [
        { id: 'P1', nombre: 'Checklist único de conciliación', resultado: 'Mismo criterio de captura en todo el equipo', dificultad: 'Baja', impacto: 'Alto', cm: 'C1', alPlan: true },
        { id: 'T1', nombre: 'Poka-yoke de fecha / referencia', resultado: 'Bloquea asientos descuadrados al cargar', dificultad: 'Media', impacto: 'Alto', cm: 'C2', alPlan: true },
        { id: 'T2', nombre: 'Automatizar el cuadre de bancos', resultado: 'Detección diaria de diferencias', dificultad: 'Alta', impacto: 'Alto', cm: 'C3', alPlan: true },
        { id: 'M1', nombre: 'Capacitación NIIF a juniors', resultado: 'Menos errores de criterio contable', dificultad: 'Media', impacto: 'Medio', cm: 'C1', alPlan: true },
        { id: 'P2', nombre: 'Calendario de cierre compartido', resultado: 'Visibilidad de los hitos del cierre', dificultad: 'Baja', impacto: 'Medio', cm: 'C3', alPlan: true },
      ],
      flujoFuturo: [
        { etiqueta: 'Descarga extracto', cambio: 'igual' },
        { etiqueta: 'Captura con checklist', cambio: 'modificado' },
        { etiqueta: 'Validación poka-yoke', cambio: 'nuevo' },
        { etiqueta: 'Cuadre automático de bancos', cambio: 'modificado' },
        { etiqueta: 'Reproceso manual', cambio: 'eliminado' },
        { etiqueta: 'Cierre', cambio: 'igual' },
      ],
    },
  }
}

type Act = { nombre: string; responsable: string; inicio: string; fin: string; peso: number }
const ACTIVIDADES: Record<'C1' | 'C2' | 'C3', Act[]> = {
  C1: [
    { nombre: 'Levantar criterios actuales', responsable: 'R. Andrade', inicio: '2026-06-02', fin: '2026-06-08', peso: 40 },
    { nombre: 'Redactar checklist v1', responsable: 'J. Marín', inicio: '2026-06-09', fin: '2026-06-16', peso: 35 },
    { nombre: 'Validar con el equipo', responsable: 'R. Andrade', inicio: '2026-06-17', fin: '2026-06-22', peso: 25 },
  ],
  C2: [
    { nombre: 'Definir reglas de validación', responsable: 'D. López', inicio: '2026-06-10', fin: '2026-06-18', peso: 50 },
    { nombre: 'Configurar en el ERP', responsable: 'Soporte TI', inicio: '2026-06-19', fin: '2026-07-05', peso: 50 },
  ],
  C3: [
    { nombre: 'Regla de matching banco X', responsable: 'D. López', inicio: '2026-06-15', fin: '2026-06-30', peso: 60 },
    { nombre: 'Extender a bancos restantes', responsable: 'D. López', inicio: '2026-07-01', fin: '2026-07-20', peso: 40 },
  ],
}
/** inicio y peso de cada acción (el vence de AC-41/AC-39 se conserva, spec §8). */
const ACCIONES = {
  C1: { inicio: '2026-06-02', peso: 30 },
  C2: { inicio: '2026-06-10', peso: 40 },
  C3: { inicio: '2026-06-15', fin: '2026-07-20', peso: 30 },
} as const

const REUNIONES = [
  { fecha: '2026-06-08', tema: 'Revisión semanal', notas: 'Checklist v1 listo para validar. Falta confirmar el matching del banco X antes del próximo cierre.', compromisos: [
    { texto: 'Validar checklist con el equipo', responsable: 'R. Andrade', hecho: true },
    { texto: 'Probar regla de matching banco X', responsable: 'D. López', hecho: false },
  ] },
  { fecha: '2026-06-01', tema: 'Kickoff de contramedidas', notas: 'Priorizadas C1–C3 con la matriz PICK. C1 arranca esta semana.', compromisos: [
    { texto: 'Armar calendario de cierre compartido', responsable: 'D. López', hecho: true },
  ] },
]

/** Pasos 1, 2, 3 y 5 completos; 4 y 6 en curso; 7 sin empezar (TABS del prototipo). */
const ESTADOS = ['done', 'done', 'done', 'wip', 'done', 'wip', 'todo'] as const

function ok<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error
  return r.data
}

export async function sembrarA3(db: DB): Promise<'sembrado' | 'ya_tenia_contenido' | 'sin_proyecto'> {
  const p = ok(await db.from('projects').select('id, a3_content').eq('code', CODE).maybeSingle())
  if (!p) return 'sin_proyecto'
  if (p.a3_content && Object.keys(p.a3_content as object).length > 0) return 'ya_tenia_contenido'

  const kpis = await selectAllRows('kpis', db.from('kpis').select('id, nombre', { count: 'exact' }).eq('project_id', p.id))
  const kpi = (nombre: string) => kpis.find(k => k.nombre === nombre)?.id ?? null
  const perfiles = await selectAllRows('profiles', db.from('profiles').select('id, iniciales', { count: 'exact' }))
  const dl = perfiles.find(x => x.iniciales === 'DL')?.id ?? null

  // Acciones: AC-41 → C1, AC-39 → C2, y C3 nueva. Cada bloque comprueba antes de escribir (reentrante).
  for (const [code, cm] of [['AC-41', 'C1'], ['AC-39', 'C2']] as const) {
    ok(await db.from('actions').update({ contramedida: cm, inicio: f(ACCIONES[cm].inicio), peso: ACCIONES[cm].peso })
      .eq('project_id', p.id).eq('code', code))
  }
  const c3 = ok(await db.from('actions').select('id').eq('project_id', p.id).eq('contramedida', 'C3').maybeSingle())
  if (!c3) {
    const codigos = await selectAllRows('actions', db.from('actions').select('code', { count: 'exact' }).like('code', 'AC-%'))
    const siguiente = codigos.reduce((m, a) => Math.max(m, Number(a.code.slice(3)) || 0), 0) + 1
    ok(await db.from('actions').insert({
      code: `AC-${siguiente}`, project_id: p.id, titulo: TITULOS.C3, estado: 'todo', prioridad: 'alta', owner_id: dl,
      contramedida: 'C3', inicio: f(ACCIONES.C3.inicio), vence: f(ACCIONES.C3.fin), peso: ACCIONES.C3.peso,
    }))
  }
  const acciones = ok(await db.from('actions').select('id, contramedida').eq('project_id', p.id).not('contramedida', 'is', null))
  for (const a of acciones) {
    const cm = a.contramedida as 'C1' | 'C2' | 'C3'
    const { count } = await db.from('actividades').select('*', { count: 'exact', head: true }).eq('action_id', a.id)
    if ((count ?? 0) > 0) continue
    ok(await db.from('actividades').insert(ACTIVIDADES[cm].map((t, i) => ({
      action_id: a.id, orden: i + 1, nombre: t.nombre, responsable: t.responsable, inicio: f(t.inicio), fin: f(t.fin), peso: t.peso,
    }))))
  }

  const { count: nReuniones } = await db.from('reuniones').select('*', { count: 'exact', head: true }).eq('project_id', p.id)
  if ((nReuniones ?? 0) === 0) {
    for (const r of REUNIONES) {
      const fila = ok(await db.from('reuniones').insert({ project_id: p.id, fecha: f(r.fecha), tema: r.tema, notas: r.notas }).select('id').single())
      ok(await db.from('compromisos').insert(r.compromisos.map((c, i) => ({ reunion_id: fila.id, orden: i + 1, ...c }))))
    }
  }

  ok(await db.from('a3_pasos').upsert(ESTADOS.map((estado, i) => ({ project_id: p.id, paso: i + 1, estado, rev: i < 5 ? 1 : 0 }))))
  ok(await db.from('projects').update({ avance_pasos: ESTADOS.filter(e => e === 'done').length }).eq('id', p.id))

  // Al final: a3_content no vacío es la marca de «ya sembrado».
  ok(await db.from('projects').update({ a3_content: contenido(kpi) as unknown as Json }).eq('id', p.id))
  return 'sembrado'
}
```

- [ ] **Step 4:** `scripts/seed.ts` — al final de `main()`, antes del log de cierre (releer el archivo
antes de editar; Captura también lo toca):

```ts
  // Editor A3: contenido del prototipo en A3-014 (scripts/a3-semilla.ts). Respeta SEED_ONLY.
  if (selectedCodesA3.has('A3-014')) {
    console.log(`Editor A3 · A3-014: ${await sembrarA3(db)}`)
  }
```

y el import arriba: `import { sembrarA3 } from './a3-semilla'`.

- [ ] **Step 5:** `scripts/seed-a3.ts` (semilla dirigida; **la corre el usuario** contra producción):

```ts
// Semilla dirigida del Editor A3 (spec §8). Nunca scripts/seed.ts contra el proyecto compartido.
// Uso local:       npx tsx scripts/seed-a3.ts
// Uso producción:  ENV_FILE=<archivo con NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY> npx tsx scripts/seed-a3.ts --confirmar
import { config } from 'dotenv'
config({ path: process.env.ENV_FILE ?? '.env.local' })
import { createClient } from '@supabase/supabase-js'
import type { Database } from '../lib/database.types'
import { sembrarA3 } from './a3-semilla'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY!
const host = new URL(url).hostname
if (host !== '127.0.0.1' && host !== 'localhost' && !process.argv.includes('--confirmar')) {
  console.error(`Destino ${host} no es local. Repite con --confirmar si de verdad quieres sembrar ahí.`)
  process.exit(1)
}
const db = createClient<Database>(url, clave, { db: { schema: 'kaze' }, auth: { autoRefreshToken: false, persistSession: false } })
sembrarA3(db).then(r => console.log(`A3-014 en ${host}: ${r}`)).catch(e => { console.error(e); process.exit(1) })
```

- [ ] **Step 6: Actualizar pruebas que dependían de A3-014 sin sembrar** (los estados pasan a los del
prototipo):
  - `tests/data/a3-lectura.test.ts`: la expectativa de `getCabeceraA3(…'A3-014').pasos` pasa a
    `{ 1: 'done', 2: 'done', 3: 'done', 4: 'wip', 5: 'done', 6: 'wip', 7: 'todo' }` (y el título del test
    a «estados del prototipo»).
  - `e2e/editor-a3.spec.ts`: `/proyectos/A3-014` ahora lleva a `/4` (primer paso no completado):
    `await expect(page).toHaveURL(/\/proyectos\/A3-014\/4$/)`.

- [ ] **Step 7:** Run `npm run db:reset && npm run seed` → el log incluye `Editor A3 · A3-014: sembrado`.
Run `npx vitest run tests/data/a3-semilla.test.ts tests/data/a3-lectura.test.ts` → PASS.
Run `npx tsx scripts/seed-a3.ts` → `A3-014 en 127.0.0.1: ya_tenia_contenido`.
- [ ] **Step 8:** `npm test`, `npx tsc --noEmit` → verde. **Commit:**

```bash
git add scripts/a3-semilla.ts scripts/seed-a3.ts scripts/seed.ts tests/data/a3-semilla.test.ts tests/data/a3-lectura.test.ts e2e/editor-a3.spec.ts
git commit -m "feat(editor-a3): semilla de A3-014 con el contenido del prototipo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9.2: E2E de conflicto y de la barra de `/proyectos`

**Files:** Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1:** Añadir:

```ts
test.describe('Editor A3 · concurrencia y avance', () => {
  // Solo en escritorio: en `movil` repetiría los mismos cambios sobre el mismo dato.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 768, 'solo escritorio')

  test('dos pestañas en el mismo paso: la segunda recibe la versión más reciente', async ({ browser }) => {
    const estado = 'e2e/.auth/carmen.json'
    const ca = await browser.newContext({ storageState: estado })
    const cb = await browser.newContext({ storageState: estado })
    const a = await ca.newPage()
    const b = await cb.newPage()
    await a.goto('/proyectos/A3-014/3')
    await b.goto('/proyectos/A3-014/3')
    const original = await a.getByLabel('Objetivo', { exact: true }).inputValue()
    try {
      await a.getByLabel('Objetivo', { exact: true }).fill(`${original} (A)`)
      await expect(a.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
      await b.getByLabel('Objetivo', { exact: true }).fill(`${original} (B)`)
      await expect(b.getByRole('alert')).toHaveText('Alguien más actualizó este paso: ves la versión más reciente.', { timeout: 10_000 })
      await expect(b.getByLabel('Objetivo', { exact: true })).toHaveValue(`${original} (A)`)
    } finally {
      await a.reload()
      await a.getByLabel('Objetivo', { exact: true }).fill(original)
      await expect(a.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible({ timeout: 10_000 })
      await ca.close()
      await cb.close()
    }
  })

  test('marcar un paso completo mueve la barra de /proyectos', async ({ page }) => {
    // El ancestro más cercano del código que contiene «N/7» es la fila, sea <div> (antes de la 9.4) o <a>.
    const fila = () => page.getByText('A3-014', { exact: true })
      .locator('xpath=ancestor::*[contains(normalize-space(.), "/7")][1]')
    await page.goto('/proyectos')
    const antes = Number((await fila().innerText()).match(/(\d)\/7/)![1])
    await page.goto('/proyectos/A3-014/7')
    await page.getByRole('button', { name: 'Marcar paso como completo' }).click()
    await expect(page.getByRole('button', { name: /Paso completo/ })).toBeVisible()
    await page.goto('/proyectos')
    await expect(fila()).toContainText(`${antes + 1}/7`)
    // Limpieza
    await page.goto('/proyectos/A3-014/7')
    await page.getByRole('button', { name: /Paso completo/ }).click()
    await expect(page.getByRole('button', { name: 'Marcar paso como completo' })).toBeVisible()
  })
})
```


- [ ] **Step 2:** Run `npm run e2e -- e2e/editor-a3.spec.ts` → PASS.
- [ ] **Step 3: Commit:**

```bash
git add e2e/editor-a3.spec.ts
git commit -m "test(editor-a3): conflicto entre pestañas y avance en la lista

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9.3: Tarjeta «Procesos vinculados» (condicional)

**Condición:** solo si la migración de Captura con `create table kaze.procesos` ya está en `main`:

Run: `grep -l "create table kaze.procesos" supabase/migrations/*.sql`
- **Sin resultado →** no hacer esta tarea: anotar en START-HERE «Procesos vinculados: pendiente hasta
  que Captura aplique su migración (spec §5.2)» y pasar a la 9.4.
- **Con resultado →** seguir.

**Files:**
- Create: `lib/data/a3/procesos.ts`, `app/(app)/proyectos/[code]/_components/paso-2/procesos-vinculados.tsx`
- Test: `tests/data/a3-procesos.test.ts`
- Modify: `app/(app)/proyectos/[code]/[paso]/page.tsx` (case 2)

- [ ] **Step 1: Leer Captura (sin tocarla):** su spec §4 y `lib/data/procesos.ts` para saber de qué
columnas salen el **nombre** y el **código** de un proceso. Si `lib/data/procesos.ts` ya exporta una
lectura de procesos por proyecto, reutilizarla (importarla) en vez de escribir otra; si no, la de abajo.
- [ ] **Step 2: Test que falla** — `tests/data/a3-procesos.test.ts`: con `admin`, crear un proceso
vinculado a un `proyectoDePrueba()` (insert mínimo según las columnas `not null` de `kaze.procesos`) y
otro sin vínculo; `getProcesosVinculados(carmen, p.id)` devuelve solo el primero con `{ id, nombre,
codigo }`; un no-miembro recibe `[]`. Run → FAIL.
- [ ] **Step 3: Implementar** `lib/data/a3/procesos.ts`:

```ts
// Procesos de Captura vinculados a un A3 (spec §5.2). Solo lectura: el vínculo lo crea Captura.
import { selectAllRows } from '@/lib/data/query'
import type { DB } from './comun'

export type ProcesoVinculado = { id: string; nombre: string; codigo: string }

export async function getProcesosVinculados(db: DB, projectId: string): Promise<ProcesoVinculado[]> {
  // Columnas según el esquema de Captura (Step 1): ajustar el select y el mapeo a lo que exista.
  const filas = await selectAllRows('procesos', db
    .from('procesos').select('id, prefijo, documento', { count: 'exact' })
    .eq('project_id', projectId).order('prefijo').order('id'))
  return filas.map(p => {
    const doc = (p.documento ?? {}) as { nombre?: string }
    return { id: p.id, nombre: doc.nombre ?? 'Proceso sin nombre', codigo: p.prefijo ?? '' }
  })
}
```

(Si el Step 1 muestra que el nombre o el código viven en otras columnas, o que Captura ya tiene un
helper para derivarlos — p. ej. en `lib/captura/` —, **importarlo** y usarlo aquí; no duplicar la regla.)
- [ ] **Step 4:** `procesos-vinculados.tsx`:

```tsx
import Link from 'next/link'
import type { ProcesoVinculado } from '@/lib/data/a3/procesos'

export function ProcesosVinculados({ procesos }: { procesos: ProcesoVinculado[] }) {
  return (
    <div className="rounded-lg border border-borde bg-white p-5">
      <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-apagado">Procesos vinculados</h3>
      {procesos.length === 0 ? (
        <p className="text-[12.5px] text-apagado">Ningún proceso de Captura está vinculado a este A3. El vínculo se crea desde el proceso.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {procesos.map(p => (
            <li key={p.id}>
              <Link href={`/procesos/${p.id}`} className="text-[13px] font-semibold text-tinta hover:underline">
                <span className="mr-2 font-display tabular-nums text-apagado">{p.codigo}</span>{p.nombre} ↗
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

- [ ] **Step 5:** `case 2` de `[paso]/page.tsx`:

```tsx
    case 2: {
      const [{ contenido, rev }, procesos] = await Promise.all([getContenidoPaso(db, cab.id, 2), getProcesosVinculados(db, cab.id)])
      return <PasoActual key={cab.id} contenido={contenido} rev={rev} procesos={<ProcesosVinculados procesos={procesos} />} />
    }
```

- [ ] **Step 6:** Tests → PASS; verificar en el navegador que el proceso sembrado por Captura ligado a
A3-014 aparece en el paso 2 y su enlace abre `/procesos/<id>`. **Commit:**

```bash
git add lib/data/a3/procesos.ts tests/data/a3-procesos.test.ts "app/(app)/proyectos/[code]/_components/paso-2/procesos-vinculados.tsx" "app/(app)/proyectos/[code]/[paso]/page.tsx"
git commit -m "feat(editor-a3): procesos de Captura vinculados en el paso 2

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9.4: Las filas de `/proyectos` pasan a ser enlaces

**Files:** Modify `app/(app)/proyectos/_components/projects-table.tsx` · Modify `e2e/editor-a3.spec.ts`

- [ ] **Step 1: Test que falla** — añadir al E2E:

```ts
test('clic en la fila de A3-014 abre el editor', async ({ page }) => {
  await page.goto('/proyectos')
  await page.getByRole('link', { name: /Reducir reprocesos en conciliaciones/ }).click()
  await expect(page).toHaveURL(/\/proyectos\/A3-014\/\d$/)
})
```

Run `npm run e2e -- e2e/editor-a3.spec.ts -g "clic en la fila"` → FAIL.
- [ ] **Step 2:** En `projects-table.tsx`, cambiar el contenedor de cada fila de `<div key={p.id} className={…}>`
a `<Link key={p.id} href={`/proyectos/${p.code}`} className={…}>` (import `Link` de `next/link`),
añadiendo a su clase `transition-colors hover:border-tinta focus-visible:outline-2 focus-visible:outline-marca`.
Cerrar con `</Link>`. Nada más cambia en la fila.
- [ ] **Step 3:** Run el E2E → PASS. Run `npx vitest run tests/data/projects-list.test.ts` → sigue en verde.
- [ ] **Step 4:** En `START-HERE.md` → «Decisiones ya tomadas», sustituir «Filas de la tabla no navegables
hasta que exista el Editor A3 — por diseño, no un bug.» por «Las filas de `/proyectos` abren el Editor A3
(`/proyectos/[code]`).» **Commit:**

```bash
git add "app/(app)/proyectos/_components/projects-table.tsx" e2e/editor-a3.spec.ts docs/superpowers/START-HERE.md
git commit -m "feat(proyectos): las filas abren el Editor A3

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9.5: Verificación completa y documentación

**Files:** Modify `docs/superpowers/START-HERE.md`, `AGENTS.md`, este plan (§3)

- [ ] **Step 1: Verificación** (con `superpowers:verification-before-completion`):

```bash
npm run db:reset && npm run seed
npm test
npx tsc --noEmit
npm run build
npm run e2e
npm run lint -- "app/(app)/proyectos" lib/a3 lib/data/a3 scripts/a3-semilla.ts scripts/seed-a3.ts
```

Expected: todo en verde (el lint, sin errores en esas rutas).

- [ ] **Step 2: Revisión de código** con `superpowers:requesting-code-review` sobre el rango de commits
del plan (`git log --oneline` desde el primer `feat(editor-a3)`). Atender lo crítico antes de seguir.
- [ ] **Step 3: `AGENTS.md`** — en «Peculiaridades del entorno», añadir:

```markdown
- **Editor A3: `a3_pasos` respalda `avance_pasos`.** El estado de cada paso vive en `kaze.a3_pasos`
  (fila ausente = `todo`, rev 0) y `avance_pasos` = número de pasos `done`; solo lo recalcula
  `kaze.a3_marcar_paso`. Los pasos 1–5 se escriben **solo** con `kaze.a3_guardar_paso` (una clave de
  `a3_content` por llamada, control por `rev`); el paso 5 sincroniza `actions` en la misma transacción.
  Las funciones son `security invoker` y se llaman con `.rpc()` desde el cliente de sesión.
- **Semilla del Editor A3:** `scripts/a3-semilla.ts` (idempotente; no toca un A3 con contenido). En
  producción se usa `scripts/seed-a3.ts --confirmar`, nunca `scripts/seed.ts`.
- **`alter default privileges in schema kaze revoke execute on functions from public` NO hace nada**
  (un default por esquema solo añade a los globales, no los quita): toda función nueva de `kaze` necesita
  su `revoke execute … from public, anon` explícito, o queda ejecutable por cualquiera con USAGE.
```

- [ ] **Step 4: `START-HERE.md`** — sección «Plan en ejecución: Editor A3»: todas las fases ✅ salvo el
despliegue (Tarea 9.6, con el usuario); actualizar su «Prompt para retomar» para que apunte a la 9.6.
- [ ] **Step 5: Commit:**

```bash
git add AGENTS.md docs/superpowers/START-HERE.md docs/superpowers/plans/2026-09-26-kaze-editor-a3.md
git commit -m "docs(editor-a3): verificación completa y guía actualizada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9.6: Despliegue — **coordinado con el usuario, paso a paso**

Push a `main` = deploy en Vercel **y arrastra los commits de Captura**. Nada de esta tarea se hace sin un
«sí» explícito del usuario en el chat, paso por paso.

- [ ] **Step 1: Preguntar** si se despliega ya o se espera a Captura, mostrando `git log origin/main..main --oneline`
(qué commits de ambas sesiones saldrían).
- [ ] **Step 2: Orden de migraciones.** Run `npx supabase migration list` (lee el proyecto enlazado; no
escribe). Si hay migraciones de Captura con timestamp **anterior** a las nuestras que aún no están en
producción, se aplican **juntas y en orden** en el mismo `db push`; si Captura aún no quiere aplicar las
suyas, `db push` se negará a aplicar solo las nuestras (orden) — decidirlo con el usuario.
- [ ] **Step 3: [USUARIO]** `npx supabase db push`. Verificar después, en solo lectura, que el relleno
respetó la lista: en el SQL editor del dashboard,
`select p.code, p.avance_pasos, count(*) filter (where a.estado = 'done') from kaze.projects p left join kaze.a3_pasos a on a.project_id = p.id group by 1, 2 order by 1;`
→ las dos columnas coinciden en A3-012 (7), A3-014 (4) y A3-030 (1).
- [ ] **Step 4: [USUARIO]** semilla: `ENV_FILE=<su archivo con las claves de producción> npx tsx scripts/seed-a3.ts --confirmar`
→ `A3-014 en nrysdnavawyhaqgruunl.supabase.co: sembrado`. (El agente no escribe ni pega claves.)
- [ ] **Step 5: [USUARIO o agente con su OK]** `git push origin main`; esperar el deploy (`npx vercel ls`
→ `● Ready`) y comprobar el alias (`npx vercel alias ls`).
- [ ] **Step 6:** El usuario abre `https://kaze.ventosolutions.ca/proyectos`, entra a A3-014 y recorre los
7 pasos. Anotar el resultado en START-HERE y cerrar el plan (§3: F9 → ✅).

---

## Autorrevisión del plan (hecha al escribirlo)

**Cobertura del spec:**

| Spec | Tareas |
|---|---|
| §1 decisiones (1–6, E, K, V) | 0.3 (5), 0.2/0.3 (3, 6), 4.1–4.3 (K), 5.1 (4), 9.3 (V), F3 (E) |
| §2 rutas y pantalla | 3.2, 3.3, 3.4 |
| §3.2 forma de `a3_content` | 1.2, 1.4, 1.5 |
| §3.3 esquema, secuencia | 0.1 |
| §3.4 RLS y permisos | 0.1, 0.2, 0.4 (pruebas de no-miembro y `anon`) |
| §3.5 relleno | 0.1 (función + seed.ts), 9.6 Step 3 |
| §4.1 autoguardado | 1.11, 3.3 |
| §4.2 `a3_guardar_paso` | 0.2, 0.3, 2.3 |
| §4.3 sincronización del paso 5 | 0.3, 6.1 |
| §4.4 escrituras de fila, `a3_tocar_paso` | 0.2, 1.12, 2.4–2.7, 3.3 |
| §4.5 `plan_cambiar_cierre` | 0.4, 2.5, 7.1 |
| §4.6 `a3_marcar_paso` | 0.2, 2.3, 3.3 |
| §4.7 validación | 1.3–1.5, 2.3–2.6 |
| §4.8 permisos de funciones | 0.2–0.4, 2.7 |
| §4.9 lecturas | 2.1, 2.2 |
| §5.1–5.7 pasos | 4.1, 4.2 (+9.3), 4.3, F5, F6, F7, F8 |
| §6 caja de herramientas | 1.2, 1.4, 5.1–5.5 |
| §7 cálculos | 1.6–1.10 |
| §8 semilla | 9.1 |
| §9 pruebas | tests/a3 (F1), tests/data (F0, F2, 9.1, 9.3), e2e (3.4, 4.4, 5.6, 6.2, 7.3, 8.3, 9.2, 9.4) |
| §10 fases | estructura del plan |
| §11 riesgos y coordinación | §1 de este plan, 9.4 (enlaces al final), 9.6 |
| §12 fuera de alcance | no hay tareas (a propósito) |
| §13 criterios | 9.5, 9.6 |

**Consistencia de nombres revisada:** `ResultadoEnvio` (1.11) lo devuelve `guardarPaso` (2.3) y lo consume
`useAutoguardado` (3.3); `ResultadoPaso` (2.7) lo consumen `useGuardadoFilas` y los componentes;
`KpiA3`/`AccionA3`/`ActividadA3`/`CambioA3`/`ReunionA3`/`PerfilA3` salen de `lectura.ts` (2.1–2.2);
`MAX_KPIS`, `MAX_ACTIVIDADES`, `MAX_COMPROMISOS`, `TOPES`, `TOPES_ANALISIS` se definen antes de usarse.

**Dependencias entre fases que hay que respetar:** la 9.1 cambia los estados de A3-014 y por eso
actualiza la expectativa de `a3-lectura.test.ts` y del E2E del esqueleto (su Step 6).
