import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

/* Task 4.6b · Toda server action exportada empieza por su guardia.

   Por qué hace falta: una server action es un endpoint POST que cualquiera puede llamar (el gate de la
   página no la protege), y el proxy (lib/supabase/middleware.ts) YA NO redirige a /login un POST con
   `next-action` sin sesión: lo deja pasar para que la propia acción redirija con el protocolo de acciones
   (si no, `fetch` seguía el 307, recibía HTML y el cliente se quedaba en «An unexpected response…»). Así
   que la única barrera de una acción es su primera línea. Y ni siquiera antes del cambio bastaba el proxy:
   auth.users se comparte con el CMS y el HUB, y un usuario de esas apps pasa el proxy sin ser de Kaze.

   La regla: la PRIMERA instrucción del cuerpo es `await requireMiembro()` o `await requireAdmin()`
   (suelta o como inicializador: `const { supabase } = await requireMiembro()`), importadas de
   `@/lib/auth/guards`. Primera y no «alguna»: una guardia detrás de otra instrucción deja correr esa
   instrucción sin sesión, y una dentro de un `if` o un `try` puede no ejecutarse o tragarse el
   NEXT_REDIRECT. Lo que no cumple va en EXCEPCIONES, con su porqué. */

const RAIZ = path.resolve(__dirname, '../..')
const GUARDIAS_DE_MIEMBRO = ['requireMiembro', 'requireAdmin']
const MODULO_GUARDIAS = '@/lib/auth/guards'

type Excepcion = {
  /** La guardia que SÍ tiene que ir primero, o `null` si la acción es pública a propósito. */
  guardia: string | null
  porque: string
}

/** Clave: `<ruta relativa a la raíz, con />#<nombre exportado>`. */
const EXCEPCIONES: Record<string, Excepcion> = {
  'app/(auth)/login/actions.ts#login': {
    guardia: null,
    porque: 'Pública por definición: es la que crea la sesión. Sin sesión es justo cuando se usa.',
  },
  'app/(app)/actions.ts#signOut': {
    guardia: null,
    porque: 'Solo actúa sobre la sesión propia (signOut scope local). Sin sesión es inocua: supabase-js '
      + 'devuelve sin error y la acción acaba en redirect(/login), que es lo mismo que haría la guardia. '
      + 'Exigir miembro impediría cerrar sesión a quien no lo es y está dentro por el SSO.',
  },
  'app/(app)/cuenta/contrasena/actions.ts#updatePassword': {
    guardia: 'requireSesion',
    porque: 'Cambia la contraseña de la cuenta propia del ecosistema (auth.updateUser), no datos de Kaze: '
      + 'basta con la sesión, y quien no es miembro podría hacerlo igual contra la API de Auth con su JWT. '
      + 'La guardia de sesión es para que, sin sesión, acabe en /login y no en «Auth session missing!».',
  },
  // Task 7.6 · Las acciones de `app/aprobar/` son públicas a propósito: las usa el aprobador externo, sin
  // cuenta, con el token de la solicitud. Cuando existan van aquí, una a una, con `guardia: null` y su
  // porqué (qué valida el token y qué puede hacer con él). Ejemplo de la forma:
  // 'app/aprobar/[token]/actions.ts#responderAprobacion': { guardia: null, porque: '…' },
}

/* ---------------- análisis ---------------- */

type Hallazgo = { nombre: string; problema: string }

const tieneDirectiva = (nodos: ts.NodeArray<ts.Statement>) => {
  for (const s of nodos) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return false
    if (s.expression.text === 'use server') return true
  }
  return false
}

/** Nombres que el archivo importa de `@/lib/auth/guards` (con su alias local → nombre importado). */
function importadosDeGuardias(sf: ts.SourceFile): Map<string, string> {
  const m = new Map<string, string>()
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue
    if (s.moduleSpecifier.text !== MODULO_GUARDIAS) continue
    const nb = s.importClause?.namedBindings
    if (s.importClause?.isTypeOnly || !nb || !ts.isNamedImports(nb)) continue
    for (const e of nb.elements) if (!e.isTypeOnly) m.set(e.name.text, (e.propertyName ?? e.name).text)
  }
  return m
}

type Funcion = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction

/** El nombre de la guardia si `expr` es exactamente `await <guardia importada>()`; si no, null. */
function guardiaDe(expr: ts.Expression | undefined, importados: Map<string, string>): string | null {
  if (!expr) return null
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isAwaitExpression(expr)) return null
  const c = expr.expression
  if (!ts.isCallExpression(c) || !ts.isIdentifier(c.expression) || c.arguments.length > 0) return null
  return importados.get(c.expression.text) ?? null
}

/** La guardia con la que empieza el cuerpo de `f`, o null si no empieza por ninguna. */
function primeraGuardia(f: Funcion, importados: Map<string, string>): string | null {
  if (!f.body || !ts.isBlock(f.body)) return null          // arrow de expresión: no hay «primera instrucción»
  const primera = f.body.statements[0]
  if (!primera) return null
  if (ts.isExpressionStatement(primera)) return guardiaDe(primera.expression, importados)
  if (ts.isVariableStatement(primera)) {
    const ds = primera.declarationList.declarations
    return ds.length === 1 ? guardiaDe(ds[0].initializer, importados) : null
  }
  return null
}

const esExportada = (n: ts.Node) =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some(m => m.kind === ts.SyntaxKind.ExportKeyword)
const esDefault = (n: ts.Node) =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some(m => m.kind === ts.SyntaxKind.DefaultKeyword)

const comoFuncion = (e: ts.Expression | undefined): Funcion | null => {
  while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e))) e = e.expression
  return e && (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) ? e : null
}

/**
 * Las funciones exportadas de un módulo `'use server'`, con lo que encontró al principio de cada una.
 * Todo lo exportado que no sea un tipo cuenta: Next lo publica como acción (y si no es una función async,
 * el build falla igual, pero aquí sale como «no verificable» en vez de pasar).
 */
function exportadasDe(fuente: string, archivo = 'x.ts'): { nombre: string; guardia: string | null; problema?: string }[] {
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const importados = importadosDeGuardias(sf)
  const locales = new Map<string, Funcion | null>()            // para resolver `export { a, b as c }`
  const out: { nombre: string; guardia: string | null; problema?: string }[] = []

  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) locales.set(s.name.text, s)
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) locales.set(d.name.text, comoFuncion(d.initializer))
      }
    }
  }

  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && esExportada(s)) {
      const nombre = esDefault(s) ? 'default' : (s.name?.text ?? 'default')
      out.push({ nombre, guardia: primeraGuardia(s, importados) })
    } else if (ts.isVariableStatement(s) && esExportada(s)) {
      for (const d of s.declarationList.declarations) {
        const nombre = ts.isIdentifier(d.name) ? d.name.text : d.name.getText(sf)
        const f = comoFuncion(d.initializer)
        out.push(f ? { nombre, guardia: primeraGuardia(f, importados) }
                   : { nombre, guardia: null, problema: 'exportación que no es una función literal: no verificable' })
      }
    } else if (ts.isExportAssignment(s)) {                    // export default <expr>
      const f = comoFuncion(s.expression)
        ?? (ts.isIdentifier(s.expression) ? locales.get(s.expression.text) ?? null : null)
      out.push(f ? { nombre: 'default', guardia: primeraGuardia(f, importados) }
                 : { nombre: 'default', guardia: null, problema: 'export default no verificable' })
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue
      if (s.moduleSpecifier || !s.exportClause || !ts.isNamedExports(s.exportClause)) {
        out.push({ nombre: s.getText(sf), guardia: null, problema: 'reexportación desde otro módulo: no verificable' })
        continue
      }
      for (const e of s.exportClause.elements) {
        if (e.isTypeOnly) continue
        const local = (e.propertyName ?? e.name).text
        const f = locales.get(local) ?? null
        out.push(f ? { nombre: e.name.text, guardia: primeraGuardia(f, importados) }
                   : { nombre: e.name.text, guardia: null, problema: `«${local}» no es una función de este archivo: no verificable` })
      }
    }
  }
  return out
}

/** Las funciones con `'use server'` DENTRO de su cuerpo (acciones en línea), en cualquier archivo. */
function accionesEnLinea(fuente: string, archivo = 'x.tsx'): string[] {
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true,
    archivo.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: string[] = []
  const visitar = (n: ts.Node) => {
    if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n))
        && n.body && ts.isBlock(n.body) && tieneDirectiva(n.body.statements)) {
      const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf))
      out.push(`${archivo}:${line + 1}`)
    }
    ts.forEachChild(n, visitar)
  }
  visitar(sf)
  return out
}

function esModuloDeServidor(fuente: string, archivo = 'x.ts') {
  return tieneDirectiva(ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS).statements)
}

/** Los hallazgos de un módulo `'use server'` contra las reglas y las excepciones. */
function revisarModulo(rel: string, fuente: string, excepciones = EXCEPCIONES): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  for (const x of exportadasDe(fuente, rel)) {
    const clave = `${rel}#${x.nombre}`
    if (x.problema) { hallazgos.push({ nombre: clave, problema: x.problema }); continue }
    const exc = excepciones[clave]
    if (exc) {
      if (exc.guardia !== null && x.guardia !== exc.guardia) {
        hallazgos.push({ nombre: clave, problema: `excepción con guardia: tiene que empezar por await ${exc.guardia}()` })
      }
      continue
    }
    if (!x.guardia || !GUARDIAS_DE_MIEMBRO.includes(x.guardia)) {
      hallazgos.push({ nombre: clave, problema: `no empieza por await ${GUARDIAS_DE_MIEMBRO.join('() ni await ')}()` })
    }
  }
  return hallazgos
}

/* ---------------- recorrido ---------------- */

// Se recorre app/ (donde viven las acciones) y también lib/ y components/: un 'use server' que alguien
// ponga ahí es igual de público y no debe escaparse por estar fuera de app/.
const DIRS = ['app', 'lib', 'components']
function archivos(dir: string): string[] {
  const abs = path.join(RAIZ, dir)
  let nombres: string[]
  try { nombres = readdirSync(abs) } catch { return [] }
  return nombres.flatMap(n => {
    const rel = `${dir}/${n}`
    if (statSync(path.join(RAIZ, rel)).isDirectory()) return archivos(rel)
    return /\.(ts|tsx|js|jsx|mjs)$/.test(n) && !n.endsWith('.d.ts') ? [rel] : []
  })
}
const TODOS = DIRS.flatMap(archivos)
const leer = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')
const MODULOS = TODOS.filter(rel => esModuloDeServidor(leer(rel), rel))

describe('toda server action exportada empieza por su guardia', () => {
  it('encuentra los módulos de acciones (si no, el recorrido está roto y lo demás pasa en vacío)', () => {
    expect(MODULOS).toEqual(expect.arrayContaining([
      'app/(app)/actions.ts',
      'app/(app)/admin/actions.ts',
      'app/(app)/cuenta/contrasena/actions.ts',
      'app/(app)/procesos/actions.ts',
      'app/(auth)/login/actions.ts',
    ]))
    // Y cada uno exporta algo: un parser que no viera nada daría verde siempre.
    for (const rel of MODULOS) expect(exportadasDe(leer(rel), rel).length, rel).toBeGreaterThan(0)
  })

  it.each(MODULOS)('%s', rel => {
    expect(revisarModulo(rel, leer(rel))).toEqual([])
  })

  it('no hay acciones en línea (`\'use server\'` dentro de una función): este test no las vería', () => {
    expect(TODOS.flatMap(rel => accionesEnLinea(leer(rel), rel))).toEqual([])
  })

  it('cada excepción existe todavía y tiene su porqué', () => {
    const exportadas = new Set(MODULOS.flatMap(rel => exportadasDe(leer(rel), rel).map(x => `${rel}#${x.nombre}`)))
    for (const [clave, exc] of Object.entries(EXCEPCIONES)) {
      expect(exportadas.has(clave), `excepción huérfana: ${clave}`).toBe(true)
      expect(exc.porque.length, clave).toBeGreaterThan(20)
    }
  })

  it('las guardias admitidas existen en lib/auth/guards.ts y redirigen a /login sin sesión', () => {
    const sf = ts.createSourceFile('guards.ts', leer('lib/auth/guards.ts'), ts.ScriptTarget.Latest, true)
    const usadas = [...GUARDIAS_DE_MIEMBRO, ...Object.values(EXCEPCIONES).map(e => e.guardia).filter((x): x is string => !!x)]
    for (const nombre of new Set(usadas)) {
      const decl = sf.statements.find((s): s is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(s) && s.name?.text === nombre && esExportada(s))
      expect(decl, nombre).toBeDefined()
      // El orden importa: la redirección sin sesión va antes de cualquier otra lectura.
      const texto = decl!.body!.getText(sf).replace(/\s+/g, ' ')
      expect(texto, nombre).toMatch(/const \{ data: \{ user \} \} = await supabase\.auth\.getUser\(\) if \(!user\) redirect\('\/login'\)/)
    }
  })
})

/* ---------------- el detector muerde ----------------
   Las mutaciones que la tarea pide comprobar, fijadas aquí para que un cambio del parser que las deje
   pasar se vea en rojo (además se probaron a mano sobre los archivos reales: ver el informe de la 4.6b). */
describe('el detector muerde', () => {
  const cabecera = `'use server'\nimport { requireMiembro, requireAdmin } from '@/lib/auth/guards'\n`
  const rel = 'app/x/actions.ts'
  const revisar = (cuerpo: string) => revisarModulo(rel, cabecera + cuerpo, {})

  it('acepta las formas buenas', () => {
    expect(revisar(`export async function a() { await requireMiembro(); return 1 }`)).toEqual([])
    expect(revisar(`export async function a() { const { supabase } = await requireMiembro(); return supabase }`)).toEqual([])
    expect(revisar(`export const a = async () => { const me = await requireAdmin(); return me }`)).toEqual([])
    expect(revisar(`async function a() { await requireAdmin() }\nexport { a, a as b }`)).toEqual([])
    expect(revisar(`export type T = { ok: boolean }\nexport interface I { x: 1 }`)).toEqual([])
  })

  it('sin guardia', () => {
    expect(revisar(`export async function a(id: string) { return id }`)).toHaveLength(1)
  })

  it('una exportada nueva sin guardia, junto a una buena', () => {
    const h = revisar(`export async function a() { await requireMiembro() }\nexport async function b() { return 2 }`)
    expect(h.map(x => x.nombre)).toEqual([`${rel}#b`])
  })

  it('la guardia detrás de otra instrucción', () => {
    expect(revisar(`export async function a(f: FormData) { const id = String(f.get('id')); await requireAdmin(); return id }`)).toHaveLength(1)
  })

  it('la guardia dentro de un if, un try o sin await', () => {
    expect(revisar(`export async function a(x: boolean) { if (x) await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export async function a() { try { await requireMiembro() } catch {} }`)).toHaveLength(1)
    expect(revisar(`export async function a() { requireMiembro() }`)).toHaveLength(1)
  })

  it('una guardia con el mismo nombre pero que no viene de lib/auth/guards', () => {
    const fuente = `'use server'\nconst requireMiembro = async () => {}\nexport async function a() { await requireMiembro() }`
    expect(revisarModulo(rel, fuente, {})).toHaveLength(1)
  })

  it('las otras formas de exportar también se miran', () => {
    expect(revisar(`export const a = async () => { return 1 }`)).toHaveLength(1)
    expect(revisar(`export const a = async () => requireMiembro()`)).toHaveLength(1)
    expect(revisar(`export const a = async function () { return 1 }`)).toHaveLength(1)
    expect(revisar(`export default async function () { return 1 }`)).toHaveLength(1)
    expect(revisar(`async function a() { return 1 }\nexport { a as b }`)).toHaveLength(1)
    expect(revisar(`export { a } from './otro'`)).toHaveLength(1)
    expect(revisar(`export * from './otro'`)).toHaveLength(1)
    expect(revisar(`export const a = hacerAccion()`)).toHaveLength(1)
  })

  it('una excepción con guardia exige ESA guardia primero', () => {
    const fuente = `'use server'\nimport { requireSesion } from '@/lib/auth/guards'\n`
      + `export async function p(f: FormData) { const x = f.get('p'); await requireSesion(); return x }`
    expect(revisarModulo(rel, fuente, { [`${rel}#p`]: { guardia: 'requireSesion', porque: '…' } })).toHaveLength(1)
  })

  it('ve las acciones en línea de un componente', () => {
    const tsx = `export default function P() { async function f() { 'use server'; return 1 }; return <form action={f} /> }`
    expect(accionesEnLinea(tsx, 'app/p/page.tsx')).toEqual(['app/p/page.tsx:1'])
  })
})
