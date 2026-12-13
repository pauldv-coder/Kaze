import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

/* Task 4.6b · Toda server action exportada empieza por su guardia.

   Por qué hace falta: una server action es un endpoint POST que cualquiera puede llamar, y el proxy nunca
   fue su barrera. Hoy (lib/supabase/middleware.ts) deja pasar sin sesión los POST con `next-action` para que
   la acción redirija con el protocolo de acciones, pero ya antes un anónimo podía ejecutarlas mandando el
   POST a /login o a cualquier ruta que acabe en .png (fuera del matcher de proxy.ts). Y auth.users se
   comparte con el CMS y el HUB: un usuario de esas apps pasa el proxy sin ser de Kaze. Las barreras de
   verdad son la guardia de la acción y el RLS (kaze.es_miembro()); esto vigila la primera.

   La regla: la PRIMERA instrucción del cuerpo es `await requireMiembro()` o `await requireAdmin()`
   (suelta o como inicializador: `const { supabase } = await requireMiembro()`), importadas de
   `@/lib/auth/guards`. Primera y no «alguna»: una guardia detrás de otra instrucción deja correr esa
   instrucción sin sesión, y una dentro de un `if` o un `try` puede no ejecutarse o tragarse el
   NEXT_REDIRECT. Y, para que «primera» signifique algo:
   - sin valores por defecto en los parámetros (se evalúan ANTES del cuerpo);
   - las exportaciones de variables, `const` (un `let`/`var` se puede reasignar a otra función), y ningún
     binding exportado se reasigna en el módulo (las declaraciones de función también son reasignables);
   - el nombre de la guardia no se redeclara dentro de la función (un parámetro o una función local que
     se llame igual la sombrean, y una `function` local sube por hoisting por encima de la llamada).
   Lo que no cumple va en EXCEPCIONES, con su porqué.

   Lo mismo para los route handlers: Next no mira `next-action` en route.ts, así que un POST con esa
   cabecera llega a su POST sin sesión. Todo route.* que exporte POST/PUT/PATCH/DELETE empieza por su
   guardia o está en RUTAS_EXCEPCIONES. */

const RAIZ = path.resolve(__dirname, '../..')
const GUARDIAS_DE_MIEMBRO = ['requireMiembro', 'requireAdmin']
const MODULO_GUARDIAS = '@/lib/auth/guards'
const METODOS_QUE_ESCRIBEN = ['POST', 'PUT', 'PATCH', 'DELETE']

type Excepcion = {
  /** La guardia que SÍ tiene que ir primero, o `null` si es pública a propósito. */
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
  // cuenta, con el token de la solicitud. Su barrera es la capa (lib/data/aprobacion-publica.ts), que valida
  // la forma de todo lo que llega y exige el token y la cookie firmada; las prueba tests/data/aprobar-acciones.test.ts.
  'app/aprobar/[token]/actions.ts#identificarAction': {
    guardia: null,
    porque: 'Pública por definición: es la que da el acceso a quien aprueba (no tiene cuenta). Solo dice si el '
      + 'código es de una persona de la solicitud del token (aprobacion_identificar, con los intentos fallidos '
      + 'contados por IP y por proceso) y, si lo es, pone la cookie firmada de ESA solicitud y persona, de host y '
      + 'con path=/aprobar/<token>. Al navegador solo devuelve ok o el código de error.',
  },
  'app/aprobar/[token]/actions.ts#responderAction': {
    guardia: null,
    porque: 'Pública por definición: responde quien aprueba, sin cuenta. La identidad sale SOLO de la cookie '
      + 'firmada (firma, vencimiento, solicitud del token y persona de ella), que verifica la capa; '
      + 'aprobacion_registrar revalida estado, etapa y pendiente bajo bloqueo. Sin esa cookie no registra nada.',
  },
}

/** Igual que EXCEPCIONES, para los métodos que escriben de los route handlers (`<archivo>#POST`). Hoy no
 *  hay ninguno: el único route handler es app/auth/confirm/route.ts y solo exporta GET. */
const RUTAS_EXCEPCIONES: Record<string, Excepcion> = {}

/* ---------------- análisis ---------------- */

type Hallazgo = { nombre: string; problema: string }
type Exportada = { nombre: string; guardia: string | null; problema?: string }
type Funcion = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction

const EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/
const esDeclaracionDeTipos = (n: string) => /\.d\.(ts|mts|cts)$/.test(n)

function parsear(fuente: string, archivo: string): ts.SourceFile {
  const ext = path.extname(archivo)
  const kind = ext === '.tsx' ? ts.ScriptKind.TSX
    : ext === '.jsx' ? ts.ScriptKind.JSX
    : ['.js', '.mjs', '.cjs'].includes(ext) ? ts.ScriptKind.JS
    : ts.ScriptKind.TS
  return ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, kind)
}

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

/** La llamada de guardia si `expr` es exactamente `await <guardia importada>()`: su nombre local e importado. */
function guardiaDe(expr: ts.Expression | undefined, importados: Map<string, string>): { local: string; nombre: string } | null {
  if (!expr) return null
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isAwaitExpression(expr)) return null
  const c = expr.expression
  if (!ts.isCallExpression(c) || !ts.isIdentifier(c.expression) || c.arguments.length > 0) return null
  const nombre = importados.get(c.expression.text)
  return nombre ? { local: c.expression.text, nombre } : null
}

/** Los identificadores que declara un nombre de binding (`a`, `{ a, b: [c] }`, …). */
function nombresDe(n: ts.BindingName): string[] {
  if (ts.isIdentifier(n)) return [n.text]
  return n.elements.flatMap(e => (ts.isOmittedExpression(e) ? [] : nombresDe(e.name)))
}

/** Todo nombre que se declara dentro de `f` (incluidos sus parámetros y su propio nombre). */
function declaradosEn(f: Funcion): Set<string> {
  const s = new Set<string>()
  if (f.name && ts.isIdentifier(f.name)) s.add(f.name.text)
  const visitar = (n: ts.Node) => {
    if (ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isBindingElement(n)) nombresDe(n.name).forEach(x => s.add(x))
    else if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isFunctionExpression(n) || ts.isClassExpression(n)
      || ts.isEnumDeclaration(n)) && n.name && ts.isIdentifier(n.name)) s.add(n.name.text)
    ts.forEachChild(n, visitar)
  }
  f.parameters.forEach(visitar)
  if (f.body) visitar(f.body)
  return s
}

/** ¿Algún parámetro evalúa algo al llamar (valor por defecto o nombre calculado en una desestructuración)? */
function parametrosQueEvaluan(f: Funcion): boolean {
  let evalua = false
  const visitar = (n: ts.Node) => {
    if (evalua || ts.isTypeNode(n)) return                          // los tipos no se evalúan
    if ((ts.isParameter(n) || ts.isBindingElement(n)) && n.initializer) { evalua = true; return }
    if (ts.isComputedPropertyName(n)) { evalua = true; return }
    ts.forEachChild(n, visitar)
  }
  f.parameters.forEach(visitar)
  return evalua
}

/** La guardia con la que empieza `f`, o el problema que impide fiarse de ella. */
function revisarFuncion(f: Funcion, importados: Map<string, string>): { guardia: string | null; problema?: string } {
  if (parametrosQueEvaluan(f)) return { guardia: null, problema: 'un parámetro con valor por defecto (o nombre calculado) se evalúa antes de la guardia' }
  if (!f.body || !ts.isBlock(f.body)) return { guardia: null }     // arrow de expresión: no hay «primera instrucción»
  const primera = f.body.statements[0]
  let g: { local: string; nombre: string } | null = null
  if (primera && ts.isExpressionStatement(primera)) g = guardiaDe(primera.expression, importados)
  else if (primera && ts.isVariableStatement(primera) && primera.declarationList.declarations.length === 1) {
    g = guardiaDe(primera.declarationList.declarations[0].initializer, importados)
  }
  if (!g) return { guardia: null }
  if (declaradosEn(f).has(g.local)) return { guardia: null, problema: `«${g.local}» se redeclara dentro de la función: la llamada no es la guardia` }
  return { guardia: g.nombre }
}

const tieneModificador = (n: ts.Node, k: ts.SyntaxKind) =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some(m => m.kind === k)
const esExportada = (n: ts.Node) => tieneModificador(n, ts.SyntaxKind.ExportKeyword)
const esDefault = (n: ts.Node) => tieneModificador(n, ts.SyntaxKind.DefaultKeyword)
const esConst = (l: ts.VariableDeclarationList) => (l.flags & ts.NodeFlags.Const) !== 0

const comoFuncion = (e: ts.Expression | undefined): Funcion | null => {
  while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e))) e = e.expression
  return e && (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) ? e : null
}

/** Los identificadores a los que se asigna en cualquier punto del módulo (`x = …`, `x += …`, `x++`,
 *  `[x] = …`, `for (x of …)`). Sin mirar ámbitos: un `x = …` de una variable local que se llame como una
 *  exportación también cuenta. Es conservador a propósito. */
function reasignados(sf: ts.SourceFile): Set<string> {
  const s = new Set<string>()
  const objetivo = (e: ts.Expression) => {
    if (ts.isIdentifier(e)) s.add(e.text)
    else if (ts.isParenthesizedExpression(e)) objetivo(e.expression)
    else if (ts.isArrayLiteralExpression(e)) e.elements.forEach(x => objetivo(ts.isSpreadElement(x) ? x.expression : x))
    else if (ts.isObjectLiteralExpression(e)) e.properties.forEach(p => {
      if (ts.isShorthandPropertyAssignment(p)) s.add(p.name.text)
      else if (ts.isPropertyAssignment(p)) objetivo(p.initializer)
      else if (ts.isSpreadAssignment(p)) objetivo(p.expression)
    })
    else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) objetivo(e.left)  // [x = 1] = …
  }
  const visitar = (n: ts.Node) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
        && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) objetivo(n.left)
    else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n))
        && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) objetivo(n.operand)
    else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) objetivo(n.initializer)
    ts.forEachChild(n, visitar)
  }
  visitar(sf)
  return s
}

/**
 * Lo que exporta un módulo, con lo que encontró al principio de cada función. Todo lo exportado que no sea
 * un tipo cuenta: Next lo publica como acción (y si no es una función async el build falla igual, pero
 * aquí sale como «no verificable» en vez de pasar).
 */
function exportadasDe(fuente: string, archivo = 'x.ts'): Exportada[] {
  const sf = parsear(fuente, archivo)
  const importados = importadosDeGuardias(sf)
  type Local = { f: Funcion | null; constante: boolean }
  const locales = new Map<string, Local>()            // para resolver `export { a, b as c }` y `export default a`
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) locales.set(s.name.text, { f: s, constante: false })
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) locales.set(d.name.text, { f: comoFuncion(d.initializer), constante: esConst(s.declarationList) })
      }
    }
  }
  const reasig = reasignados(sf)
  const out: Exportada[] = []
  /** `local`: el binding del módulo que se exporta (para ver si se reasigna). */
  const conFuncion = (nombre: string, local: string | null, f: Funcion): Exportada => {
    if (local && reasig.has(local)) return { nombre, guardia: null, problema: `«${local}» se reasigna en el módulo: lo publicado puede no ser esta función` }
    return { nombre, ...revisarFuncion(f, importados) }
  }
  const desdeLocal = (nombre: string, local: string): Exportada => {
    const l = locales.get(local)
    if (!l?.f) return { nombre, guardia: null, problema: `«${local}» no es una función de este archivo: no verificable` }
    if (!l.constante && !ts.isFunctionDeclaration(l.f)) return { nombre, guardia: null, problema: `«${local}» es let/var: se puede reasignar` }
    return conFuncion(nombre, local, l.f)
  }

  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && esExportada(s)) {
      const nombre = esDefault(s) || !s.name ? 'default' : s.name.text
      out.push(conFuncion(nombre, s.name?.text ?? null, s))
    } else if (ts.isVariableStatement(s) && esExportada(s)) {
      for (const d of s.declarationList.declarations) {
        const nombre = ts.isIdentifier(d.name) ? d.name.text : d.name.getText(sf)
        const f = comoFuncion(d.initializer)
        if (!esConst(s.declarationList)) out.push({ nombre, guardia: null, problema: 'export let/var: se puede reasignar, tiene que ser const' })
        else if (!f) out.push({ nombre, guardia: null, problema: 'exportación que no es una función literal: no verificable' })
        else out.push(conFuncion(nombre, nombre, f))
      }
    } else if (ts.isExportAssignment(s)) {                    // export default <expr>
      const f = comoFuncion(s.expression)
      if (f) out.push(conFuncion('default', null, f))
      else if (ts.isIdentifier(s.expression)) out.push(desdeLocal('default', s.expression.text))
      else out.push({ nombre: 'default', guardia: null, problema: 'export default no verificable' })
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue
      if (!s.exportClause || !ts.isNamedExports(s.exportClause)) {          // export * [as x] from '…'
        const nombre = s.exportClause && ts.isNamespaceExport(s.exportClause) ? s.exportClause.name.text : '*'
        out.push({ nombre, guardia: null, problema: 'reexportación desde otro módulo: no verificable' })
        continue
      }
      for (const e of s.exportClause.elements) {
        if (e.isTypeOnly) continue
        if (s.moduleSpecifier) out.push({ nombre: e.name.text, guardia: null, problema: 'reexportación desde otro módulo: no verificable' })
        else out.push(desdeLocal(e.name.text, (e.propertyName ?? e.name).text))
      }
    }
  }
  return out
}

/** Las funciones con `'use server'` DENTRO de su cuerpo (acciones en línea), en cualquier archivo. */
function accionesEnLinea(fuente: string, archivo = 'x.tsx'): string[] {
  const sf = parsear(fuente, archivo)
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

const esModuloDeServidor = (fuente: string, archivo = 'x.ts') => tieneDirectiva(parsear(fuente, archivo).statements)
const esRouteHandler = (rel: string) => /^route\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(path.posix.basename(rel))

function contraReglas(rel: string, x: Exportada, excepciones: Record<string, Excepcion>): Hallazgo | null {
  const clave = `${rel}#${x.nombre}`
  if (x.problema) return { nombre: clave, problema: x.problema }
  const exc = excepciones[clave]
  if (exc) {
    return exc.guardia !== null && x.guardia !== exc.guardia
      ? { nombre: clave, problema: `excepción con guardia: tiene que empezar por await ${exc.guardia}()` }
      : null
  }
  return !x.guardia || !GUARDIAS_DE_MIEMBRO.includes(x.guardia)
    ? { nombre: clave, problema: `no empieza por await ${GUARDIAS_DE_MIEMBRO.join('() ni await ')}()` }
    : null
}

/** Los hallazgos de un módulo `'use server'` contra las reglas y las excepciones. */
function revisarModulo(rel: string, fuente: string, excepciones = EXCEPCIONES): Hallazgo[] {
  return exportadasDe(fuente, rel).map(x => contraReglas(rel, x, excepciones)).filter((h): h is Hallazgo => h !== null)
}

/** Los hallazgos de un route handler: solo sus métodos que escriben (y lo que no se puede verificar). */
function revisarRuta(rel: string, fuente: string, excepciones = RUTAS_EXCEPCIONES): Hallazgo[] {
  return exportadasDe(fuente, rel)
    .filter(x => METODOS_QUE_ESCRIBEN.includes(x.nombre) || x.nombre === '*')
    .map(x => contraReglas(rel, x, excepciones)).filter((h): h is Hallazgo => h !== null)
}

/* ---------------- cruce con el build ----------------
   El manifiesto de server actions del build dice qué publicó Next de verdad: archivo y nombre exportado de
   cada acción. Toda entrada tiene que ser una exportación que este test revisó (o una excepción): así no se
   escapa una acción de un archivo que el recorrido no vio, ni una en línea con nombre generado. */

type Manifiesto = Record<string, unknown>
function publicadasEn(m: Manifiesto): string[] {
  const claves = new Set<string>()
  const norm = (f: string) => {
    const r = f.replace(/\\/g, '/')
    const raiz = RAIZ.replace(/\\/g, '/') + '/'
    return r.startsWith(raiz) ? r.slice(raiz.length) : r.replace(/^\.\//, '')
  }
  const anotar = (e: unknown) => {
    if (!e || typeof e !== 'object') return
    const { filename, exportedName } = e as { filename?: unknown; exportedName?: unknown }
    claves.add(typeof filename === 'string' && typeof exportedName === 'string'
      ? `${norm(filename)}#${exportedName}` : `(entrada sin filename/exportedName: ${JSON.stringify(e).slice(0, 120)})`)
  }
  for (const runtime of ['node', 'edge']) {
    const acciones = m[runtime]
    if (!acciones || typeof acciones !== 'object') continue
    for (const a of Object.values(acciones as Record<string, unknown>)) {
      anotar(a)
      const workers = (a as { workers?: Record<string, unknown> }).workers
      // Next 16.5 (Turbopack): cada worker es solo la referencia al módulo de la página ({ moduleId, async }), sin filename:
      // no es otra acción, es dónde se usa. Si un worker trae filename o exportedName (formato anterior), se mira como antes.
      if (workers && typeof workers === 'object') {
        Object.values(workers).forEach(w => { if (w && typeof w === 'object' && ('filename' in w || 'exportedName' in w)) anotar(w) })
      }
    }
  }
  return [...claves].sort()
}
/** Las publicadas que no están entre las revisadas. */
const sinRevisar = (publicadas: string[], revisadas: Set<string>) => publicadas.filter(c => !revisadas.has(c))

/* ---------------- recorrido ---------------- */

// TODO el repo: una acción en `acciones/`, `server/` o `src/` se publica igual si una página la importa.
// Fuera solo lo que nunca es código de la app: dependencias, builds, git, y en la raíz los tests y la
// referencia del prototipo.
const FUERA_EN_CUALQUIER_NIVEL = new Set(['node_modules', '.next', '.git'])
const FUERA_EN_LA_RAIZ = new Set(['tests', 'e2e', 'reference', 'test-results', 'playwright-report'])
function archivos(dir = ''): string[] {
  let nombres: string[]
  try { nombres = readdirSync(path.join(RAIZ, dir)) } catch { return [] }
  return nombres.flatMap(n => {
    if (FUERA_EN_CUALQUIER_NIVEL.has(n) || (dir === '' && FUERA_EN_LA_RAIZ.has(n))) return []
    const rel = dir ? `${dir}/${n}` : n
    if (statSync(path.join(RAIZ, rel)).isDirectory()) return archivos(rel)
    return EXT.test(n) && !esDeclaracionDeTipos(n) ? [rel] : []
  })
}
const TODOS = archivos()
const leer = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')
const MODULOS = TODOS.filter(rel => esModuloDeServidor(leer(rel), rel))
const RUTAS = TODOS.filter(esRouteHandler)
const MANIFIESTO = path.join(RAIZ, '.next/server/server-reference-manifest.json')
const HAY_MANIFIESTO = existsSync(MANIFIESTO)
const AVISO_SIN_MANIFIESTO = 'sin .next/server/server-reference-manifest.json: se salta el cruce con el build (corre `npm run build` para hacerlo)'

describe('toda server action exportada empieza por su guardia', () => {
  it('encuentra los módulos de acciones (si no, el recorrido está roto y lo demás pasa en vacío)', () => {
    expect(MODULOS).toEqual(expect.arrayContaining([
      'app/(app)/actions.ts',
      'app/(app)/admin/actions.ts',
      'app/(app)/cuenta/contrasena/actions.ts',
      'app/(app)/procesos/actions.ts',
      'app/(auth)/login/actions.ts',
    ]))
    expect(RUTAS).toEqual(expect.arrayContaining(['app/auth/confirm/route.ts']))
    expect(TODOS).toEqual(expect.arrayContaining(['proxy.ts', 'lib/auth/guards.ts']))
    // Y cada uno exporta algo: un parser que no viera nada daría verde siempre.
    for (const rel of MODULOS) expect(exportadasDe(leer(rel), rel).length, rel).toBeGreaterThan(0)
  })

  it.each(MODULOS)('%s', rel => {
    expect(revisarModulo(rel, leer(rel))).toEqual([])
  })

  it('los route handlers que escriben empiezan por su guardia o están en RUTAS_EXCEPCIONES', () => {
    expect(RUTAS.flatMap(rel => revisarRuta(rel, leer(rel)))).toEqual([])
  })

  it('no hay acciones en línea (`\'use server\'` dentro de una función): este test no las vería', () => {
    expect(TODOS.flatMap(rel => accionesEnLinea(leer(rel), rel))).toEqual([])
  })

  it('toda acción que publicó el build está revisada (cruce con server-reference-manifest.json)', ctx => {
    if (!HAY_MANIFIESTO) {
      console.warn(`[acciones-guardadas] ${AVISO_SIN_MANIFIESTO}`)
      ctx.skip(AVISO_SIN_MANIFIESTO)
    }
    const revisadas = new Set([
      ...MODULOS.flatMap(rel => exportadasDe(leer(rel), rel).map(x => `${rel}#${x.nombre}`)),
      ...Object.keys(EXCEPCIONES),
    ])
    const publicadas = publicadasEn(JSON.parse(readFileSync(MANIFIESTO, 'utf8')) as Manifiesto)
    expect(publicadas.length).toBeGreaterThan(0)
    // Si sale una que ya no existe en el árbol, el build es viejo: `npm run build` y otra vez.
    expect(sinRevisar(publicadas, revisadas).map(c => (existsSync(path.join(RAIZ, c.split('#')[0])) ? c : `${c} (el archivo ya no existe: ¿build viejo?)`))).toEqual([])
  })

  it('cada excepción existe todavía y tiene su porqué', () => {
    const exportadas = new Set(MODULOS.flatMap(rel => exportadasDe(leer(rel), rel).map(x => `${rel}#${x.nombre}`)))
    const metodos = new Set(RUTAS.flatMap(rel => exportadasDe(leer(rel), rel).map(x => `${rel}#${x.nombre}`)))
    for (const [clave, exc] of Object.entries(EXCEPCIONES)) {
      expect(exportadas.has(clave), `excepción huérfana: ${clave}`).toBe(true)
      expect(exc.porque.length, clave).toBeGreaterThan(20)
    }
    for (const [clave, exc] of Object.entries(RUTAS_EXCEPCIONES)) {
      expect(metodos.has(clave), `excepción de ruta huérfana: ${clave}`).toBe(true)
      expect(exc.porque.length, clave).toBeGreaterThan(20)
    }
  })

  it('las guardias admitidas existen en lib/auth/guards.ts y redirigen a /login sin sesión', () => {
    const sf = parsear(leer('lib/auth/guards.ts'), 'guards.ts')
    const usadas = [...GUARDIAS_DE_MIEMBRO, ...[...Object.values(EXCEPCIONES), ...Object.values(RUTAS_EXCEPCIONES)]
      .map(e => e.guardia).filter((x): x is string => !!x)]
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
   Las mutaciones de la tarea y de la revisión adversarial, fijadas aquí para que un cambio del parser que
   las deje pasar se vea en rojo (además se probaron a mano sobre los archivos reales: ver el informe). */
describe('el detector muerde', () => {
  const cabecera = `'use server'\nimport { requireMiembro, requireAdmin } from '@/lib/auth/guards'\n`
  const rel = 'app/x/actions.ts'
  const revisar = (cuerpo: string) => revisarModulo(rel, cabecera + cuerpo, {})

  it('acepta las formas buenas', () => {
    expect(revisar(`export async function a() { await requireMiembro(); return 1 }`)).toEqual([])
    expect(revisar(`export async function a() { const { supabase } = await requireMiembro(); return supabase }`)).toEqual([])
    expect(revisar(`export const a = async () => { const me = await requireAdmin(); return me }`)).toEqual([])
    expect(revisar(`async function a() { await requireAdmin() }\nexport { a, a as b }`)).toEqual([])
    expect(revisar(`const a = async (x: { id: string }) => { await requireAdmin(); return x }\nexport default a`)).toEqual([])
    expect(revisar(`export async function a(id: string, f?: FormData) { const { supabase } = await requireMiembro(); const s = 1; return [id, f, supabase, s] }`)).toEqual([])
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
    expect(revisar(`export * as todo from './otro'`)).toHaveLength(1)
    expect(revisar(`export const a = hacerAccion()`)).toHaveLength(1)
  })

  it('un parámetro con valor por defecto corre antes de la guardia', () => {
    expect(revisar(`export async function m2(id: string, _ = await borrar(id)) { await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export async function m2({ id = borrar() }: { id?: string }) { await requireMiembro(); return id }`)).toHaveLength(1)
    expect(revisar(`export const m2 = async ({ [borrar()]: x }: Record<string, string>) => { await requireMiembro(); return x }`)).toHaveLength(1)
  })

  it('export let/var, o un binding exportado que se reasigna', () => {
    expect(revisar(`export let m3 = async () => { await requireMiembro() }\nm3 = async () => 'malo'`)).toHaveLength(1)
    expect(revisar(`export let m3 = async () => { await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export var m3 = async () => { await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export { m14 }\nvar m14 = async () => { await requireMiembro() }\nm14 = async () => 'malo'`)).toHaveLength(1)
    expect(revisar(`export { m14 }\nlet m14 = async () => { await requireMiembro() }`)).toHaveLength(1)
    // Una declaración de función también es un binding reasignable.
    expect(revisar(`export async function m15() { await requireMiembro() }\nm15 = async () => 'malo'`)).toHaveLength(1)
    expect(revisar(`async function m16() { await requireMiembro() }\nexport { m16 }\n;[m16] = [async () => 'malo']`)).toHaveLength(1)
    expect(revisar(`async function m17() { await requireMiembro() }\nexport default m17\nm17 = async () => 'malo'`)).toHaveLength(1)
  })

  it('la guardia sombreada dentro de la función', () => {
    // Una function local sube por hoisting: la llamada de la primera línea ya es a ella.
    expect(revisar(`export async function m4() { await requireMiembro(); async function requireMiembro() {} }`)).toHaveLength(1)
    // Un parámetro que se llama como la guardia.
    expect(revisar(`export async function m5(requireMiembro: () => Promise<void>) { await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export const m6 = async ({ requireMiembro }: { requireMiembro: () => Promise<void> }) => { await requireMiembro() }`)).toHaveLength(1)
    expect(revisar(`export async function m7() { await requireMiembro(); { var requireMiembro = async () => {} } }`)).toHaveLength(1)
    expect(revisar(`export const m8 = async function requireMiembro() { await requireMiembro() }`)).toHaveLength(1)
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

  it('reconoce los módulos de servidor en .mts, .cts, .js y .jsx', () => {
    for (const a of ['acciones/x.mts', 'acciones/x.cts', 'acciones/x.js', 'acciones/x.jsx']) {
      expect(EXT.test(a), a).toBe(true)
      expect(esModuloDeServidor(`"use server"\nexport async function a() { return 1 }`, a), a).toBe(true)
      expect(revisarModulo(a, `'use server'\nexport async function a() { return 1 }`, {}), a).toHaveLength(1)
    }
  })

  it('route handlers: un POST/PUT/PATCH/DELETE sin guardia ni excepción', () => {
    const r = 'app/api/x/route.ts'
    const cab = `import { requireMiembro } from '@/lib/auth/guards'\n`
    expect(esRouteHandler(r)).toBe(true)
    expect(esRouteHandler('app/api/x/route.mjs')).toBe(true)
    expect(esRouteHandler('app/api/x/router.ts')).toBe(false)
    expect(revisarRuta(r, `${cab}export async function GET() { return new Response('ok') }`, {})).toEqual([])
    expect(revisarRuta(r, `${cab}export const dynamic = 'force-dynamic'`, {})).toEqual([])
    for (const m of METODOS_QUE_ESCRIBEN) {
      expect(revisarRuta(r, `${cab}export async function ${m}() { return new Response('ok') }`, {}), m).toHaveLength(1)
      expect(revisarRuta(r, `${cab}export async function ${m}() { await requireMiembro(); return new Response('ok') }`, {}), m).toEqual([])
    }
    expect(revisarRuta(r, `${cab}const h = async () => new Response('ok')\nexport { h as POST }`, {})).toHaveLength(1)
    expect(revisarRuta(r, `export { POST } from './otro'`, {})).toHaveLength(1)
    expect(revisarRuta(r, `export * from './otro'`, {})).toHaveLength(1)
    expect(revisarRuta(r, `export async function POST() { return 1 }`, { [`${r}#POST`]: { guardia: null, porque: '…' } })).toEqual([])
  })

  it('el cruce con el manifiesto ve una acción publicada que no se revisó', () => {
    const m = {
      node: {
        '00aa': { workers: { 'app/p/page': { filename: 'app/x/actions.ts', exportedName: 'a' } }, filename: 'app/x/actions.ts', exportedName: 'a' },
        '00bb': { workers: { 'app/p/page': { filename: 'acciones/x.ts', exportedName: 'borrar' } }, filename: 'acciones/x.ts', exportedName: 'borrar' },
        '00cc': { workers: {}, filename: 'app/p/page.tsx', exportedName: '$$RSC_SERVER_ACTION_0' },
      },
      edge: { '00dd': { workers: {}, filename: path.join(RAIZ, 'server', 'y.ts'), exportedName: 'z' } },
      encryptionKey: 'x',
    }
    expect(publicadasEn(m)).toEqual(['acciones/x.ts#borrar', 'app/p/page.tsx#$$RSC_SERVER_ACTION_0', 'app/x/actions.ts#a', 'server/y.ts#z'])
    expect(sinRevisar(publicadasEn(m), new Set(['app/x/actions.ts#a']))).toEqual(['acciones/x.ts#borrar', 'app/p/page.tsx#$$RSC_SERVER_ACTION_0', 'server/y.ts#z'])
    expect(publicadasEn({ node: { '00ee': { workers: {} } } })[0]).toMatch(/^\(entrada sin filename/)
    // Los workers de Next 16.5 ({ moduleId, async }) son referencias a páginas, no acciones: no cuentan como entradas sin filename.
    expect(publicadasEn({ node: { '00ff': { workers: { 'app/p/page': { moduleId: 1, async: false } }, filename: 'app/x/actions.ts', exportedName: 'a' } } })).toEqual(['app/x/actions.ts#a'])
  })
})
