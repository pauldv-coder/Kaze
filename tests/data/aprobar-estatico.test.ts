import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

/* Task 7.6 · Lo que la página pública /aprobar/[token] NO debe hacer, mirado en el código (§6.5):
   - Ningún componente de cliente arrastra al navegador la capa pública, la firma de la cookie, el cliente de
     servicio ni nada de servidor (node:crypto, server-only, next/headers). Se sigue el grafo de imports de
     VALOR (los `import type` se borran al compilar) desde cada archivo 'use client' de app/aprobar, archivo a
     archivo. Un módulo 'use server' es la frontera: el cliente recibe una referencia a la acción, no su código.
   - Nunca `dangerouslySetInnerHTML`: el SVG va solo como <img src="data:…">.
   - Ninguna ruta (route.ts) bajo app/aprobar: nada que sirva el SVG como image/svg+xml.
   - Las acciones son un módulo 'use server' que además importa server-only.
   El grep del build (Task 7.8) mira lo mismo en .next/static; esto lo dice antes y con el archivo culpable. */

const RAIZ = path.resolve(__dirname, '../..')
const DIR = 'app/aprobar'
const EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs']

function archivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir)).flatMap(n => {
    const rel = `${dir}/${n}`
    return statSync(path.join(RAIZ, rel)).isDirectory() ? archivos(rel) : [rel]
  })
}
const leer = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')
const parsear = (rel: string) => ts.createSourceFile(rel, leer(rel), ts.ScriptTarget.Latest, true,
  rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
function directiva(sf: ts.SourceFile): string | null {
  for (const s of sf.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return null
    if (s.expression.text === 'use client' || s.expression.text === 'use server') return s.expression.text
  }
  return null
}

/** Los módulos que `sf` importa por su VALOR (sin `import type`, ni `import { type a }` si todos lo son). */
function importsDeValor(sf: ts.SourceFile): string[] {
  const out: string[] = []
  const visitar = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const c = n.importClause
      const soloTipos = c && (c.isTypeOnly || (!c.name && c.namedBindings && ts.isNamedImports(c.namedBindings)
        && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every(e => e.isTypeOnly)))
      if (!soloTipos) out.push(n.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && !n.isTypeOnly) {
      out.push(n.moduleSpecifier.text)
    } else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(n.expression) && n.expression.text === 'require')) && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) {
      out.push(n.arguments[0].text)
    }
    ts.forEachChild(n, visitar)
  }
  visitar(sf)
  return out
}

/** El archivo del repo al que apunta `esp` desde `desde`, o null si es un paquete. */
function resolver(desde: string, esp: string): string | null {
  let base: string
  if (esp.startsWith('@/')) base = esp.slice(2)
  else if (esp.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(desde), esp))
  else return null
  for (const c of [base, ...EXT.map(e => base + e), ...EXT.map(e => `${base}/index${e}`)]) {
    if (existsSync(path.join(RAIZ, c)) && statSync(path.join(RAIZ, c)).isFile()) return c
  }
  throw new Error(`no se resolvió ${esp} desde ${desde}`)
}

/** Lo que nunca debe llegar al navegador desde /aprobar. */
// lib/data/metrics.ts es la excepción: helpers puros de fechas (TZ de Bogotá) que ya usa el cliente.
const PROHIBIDOS_ARCHIVO = [/^lib\/aprobar\//, /^lib\/data\/(?!metrics\.ts$)/, /^lib\/supabase\//, /^lib\/auth\//]
const PROHIBIDOS_PAQUETE = [/^server-only$/, /^node:/, /^crypto$/, /^next\/headers$/, /^@supabase\//]

/** Recorre el grafo de imports de valor desde `inicio`: lo prohibido que alcanza, con el camino. */
function alcanzados(inicio: string): string[] {
  const vistos = new Set<string>()
  const malos: string[] = []
  const pila: [string, string[]][] = [[inicio, [inicio]]]
  while (pila.length) {
    const [rel, camino] = pila.pop()!
    if (vistos.has(rel)) continue
    vistos.add(rel)
    if (!/\.(ts|tsx|js|jsx|mjs)$/.test(rel)) continue          // CSS y demás
    const sf = parsear(rel)
    if (rel !== inicio && directiva(sf) === 'use server') continue  // frontera: el cliente recibe una referencia
    for (const esp of importsDeValor(sf)) {
      const destino = resolver(rel, esp)
      if (destino === null) {
        if (PROHIBIDOS_PAQUETE.some(r => r.test(esp))) malos.push([...camino, esp].join(' → '))
        continue
      }
      if (PROHIBIDOS_ARCHIVO.some(r => r.test(destino))) { malos.push([...camino, destino].join(' → ')); continue }
      pila.push([destino, [...camino, destino]])
    }
  }
  return malos
}

/** El código de `rel` sin comentarios (los comentarios pueden nombrar lo que el código no debe usar). */
const sinComentarios = (rel: string) => ts.createPrinter({ removeComments: true }).printFile(parsear(rel))

const TODOS = archivos(DIR)
const CODIGO = TODOS.filter(f => /\.(ts|tsx)$/.test(f))
const CLIENTE = CODIGO.filter(f => directiva(parsear(f)) === 'use client')

describe('/aprobar en el código', () => {
  it('encuentra la página, las acciones y los componentes de cliente (si no, lo demás pasa en vacío)', () => {
    expect(CODIGO).toEqual(expect.arrayContaining([
      `${DIR}/[token]/page.tsx`, `${DIR}/[token]/actions.ts`,
      `${DIR}/[token]/_components/form-codigo.tsx`, `${DIR}/[token]/_components/tu-respuesta.tsx`, `${DIR}/[token]/_components/contenido.tsx`,
      `${DIR}/[token]/error.tsx`,
    ]))
    // error.tsx (fix round 1) es de cliente (los error boundaries lo son): también se recorre.
    expect(CLIENTE).toEqual(expect.arrayContaining([`${DIR}/[token]/_components/form-codigo.tsx`, `${DIR}/[token]/_components/tu-respuesta.tsx`,
      `${DIR}/[token]/error.tsx`]))
  })

  it.each(CLIENTE)('%s no arrastra al navegador nada de servidor (capa pública, firma, clientes, node:crypto…)', rel => {
    expect(alcanzados(rel)).toEqual([])
  })

  it('el recorrido sí ve lo prohibido (la página, que es de servidor, llega a la capa y al cliente de servicio)', () => {
    const malos = alcanzados(`${DIR}/[token]/page.tsx`)
    expect(malos.some(m => m.endsWith('lib/data/aprobacion-publica.ts'))).toBe(true)
    expect(malos.some(m => m.endsWith('lib/supabase/admin.ts'))).toBe(true)
  })

  it('la página y las acciones no son de cliente; las acciones son \'use server\' e importan server-only', () => {
    expect(directiva(parsear(`${DIR}/[token]/page.tsx`))).toBeNull()
    const acciones = parsear(`${DIR}/[token]/actions.ts`)
    expect(directiva(acciones)).toBe('use server')
    expect(importsDeValor(acciones)).toContain('server-only')
  })

  it('nunca dangerouslySetInnerHTML (el SVG va solo como <img src="data:…">)', () => {
    for (const f of CODIGO) expect(sinComentarios(f), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML/)
    // Y la comprobación ve lo que busca: sin quitar los comentarios, contenido.tsx sí lo nombra (para decir que no lo usa).
    expect(leer(`${DIR}/[token]/_components/contenido.tsx`)).toMatch(/dangerouslySetInnerHTML/)
  })

  it('ninguna ruta (route.ts) bajo /aprobar: nada sirve el SVG como image/svg+xml', () => {
    expect(TODOS.filter(f => /\/route\.[a-z]+$/.test(f))).toEqual([])
    for (const f of CODIGO) expect(sinComentarios(f), f).not.toMatch(/new Response\(|NextResponse|content-type/i)
  })
})
