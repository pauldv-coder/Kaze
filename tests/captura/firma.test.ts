import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createHmac } from 'node:crypto'
import { hashCodigo, hashIp, nuevoToken, TOKEN_RE } from '@/lib/aprobar/hash'
import {
  firmarAcceso, leerAcceso, exigirSecreto, subclave, DURACION_ACCESO_MS, testigoDe, mismoTestigo, valoresDeAcceso,
  MAX_COOKIES_ACCESO, TESTIGO_RE,
} from '@/lib/aprobar/firma'

const S = 'secreto-de-prueba-de-32-bytes-o-mas!!'
const SOL = '11111111-1111-4111-8111-111111111111', PER = '22222222-2222-4222-8222-222222222222'
const OTRO = '33333333-3333-4333-8333-333333333333'

describe('hash', () => {
  it('el hash del código no depende de mayúsculas ni guiones', () => {
    expect(hashCodigo('cbm-01-p3gm')).toBe(hashCodigo('CBM01P3GM'))
    expect(hashCodigo('CBM-01-P3GM')).toMatch(/^[0-9a-f]{64}$/)
  })
  it('hashIp depende de la sal', () => { expect(hashIp('1.2.3.4', S)).not.toBe(hashIp('1.2.3.4', S + 'x')) })
  it('hashIp no contiene la IP en claro', () => {
    expect(hashIp('1.2.3.4', S)).not.toContain('1.2.3.4')
    expect(hashIp('190.10.20.30', S)).not.toContain('190.10.20.30')
  })
  it('hashIp: 64 hex, determinista, distinto con otra sal', () => {
    expect(hashIp('1.2.3.4', S)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashIp('1.2.3.4', S)).toBe(hashIp('1.2.3.4', S))
    expect(hashIp('1.2.3.4', S)).not.toBe(hashIp('1.2.3.4', S + 'x'))
  })
  it('token de 192 bits en base64url', () => {
    const t = nuevoToken(); expect(t).toMatch(TOKEN_RE); expect(nuevoToken()).not.toBe(t)
  })
  it('nuevoToken: 1000 llamadas, 32 caracteres base64url, todas distintas', () => {
    const tokens = Array.from({ length: 1000 }, () => nuevoToken())
    expect(tokens.every(t => TOKEN_RE.test(t) && t.length === 32)).toBe(true)
    expect(new Set(tokens).size).toBe(1000)
  })
})

describe('exigirSecreto', () => {
  it('lanza si el secreto falta', () => {
    expect(() => exigirSecreto(undefined)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('lanza con secreto vacío', () => {
    expect(() => exigirSecreto('')).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('lanza con 31 caracteres', () => {
    expect(() => exigirSecreto('a'.repeat(31))).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('acepta 32 caracteres exactos', () => {
    expect(exigirSecreto('a'.repeat(32))).toBe('a'.repeat(32))
  })
})

describe('exigirSecreto aplicado por firmarAcceso, leerAcceso y hashIp', () => {
  it('firmarAcceso lanza con secreto vacío o de 31 caracteres', () => {
    expect(() => firmarAcceso('', { solicitud: SOL, persona: PER }, 1000)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
    expect(() => firmarAcceso('a'.repeat(31), { solicitud: SOL, persona: PER }, 1000)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('leerAcceso lanza con secreto vacío o de 31 caracteres', () => {
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(() => leerAcceso('', v, { solicitud: SOL }, 2000)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
    expect(() => leerAcceso('a'.repeat(31), v, { solicitud: SOL }, 2000)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('hashIp lanza con sal vacía o de 31 caracteres', () => {
    expect(() => hashIp('1.2.3.4', '')).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
    expect(() => hashIp('1.2.3.4', 'a'.repeat(31))).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
})

describe('subclave: separación de dominio', () => {
  it('la mac de la cookie ya no es un HMAC directo con el secreto raíz', () => {
    const ahora = 1000
    const datos = `${SOL}.${PER}.${ahora + DURACION_ACCESO_MS}`
    const macDirecto = createHmac('sha256', S).update(datos).digest('base64url')
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, ahora)
    const macReal = v.split('.')[3]
    expect(macReal).not.toBe(macDirecto)
  })
  it('subclave distinta por uso, aunque el secreto raíz sea el mismo', () => {
    expect(subclave(S, 'acceso').equals(subclave(S, 'ip'))).toBe(false)
    expect(subclave(S, 'testigo').equals(subclave(S, 'acceso'))).toBe(false)
    expect(subclave(S, 'testigo').equals(subclave(S, 'ip'))).toBe(false)
  })
})

/* Fix round 1 de la 7.6 (§6.5, «Una sola cookie de acceso por enlace»): el testigo ata «Tu respuesta» a la
   cookie con la que se pintó, y se leen TODOS los valores de la cookie (con tope). */
describe('testigo de la cookie de acceso', () => {
  const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
  it('opaco: 22 caracteres base64url (128 bits), sin ids ni partes de la cookie', () => {
    const t = testigoDe(S, v)
    expect(t).toMatch(TESTIGO_RE)
    expect(TESTIGO_RE.source).toBe('^[A-Za-z0-9_-]{22}$')
    for (const parte of v.split('.')) expect(t).not.toContain(parte)
  })
  it('determinista; distinto con otra cookie (otra persona u otro vencimiento) y con otro secreto', () => {
    expect(testigoDe(S, v)).toBe(testigoDe(S, v))
    expect(testigoDe(S, firmarAcceso(S, { solicitud: SOL, persona: OTRO }, 1000))).not.toBe(testigoDe(S, v))
    expect(testigoDe(S, firmarAcceso(S, { solicitud: SOL, persona: PER }, 1001))).not.toBe(testigoDe(S, v))
    expect(testigoDe(S + 'x', v)).not.toBe(testigoDe(S, v))
  })
  it('con su propia subclave: no es la mac de la cookie ni un HMAC con la subclave de acceso o el secreto raíz', () => {
    const t = testigoDe(S, v)
    expect(v.split('.')[3].startsWith(t)).toBe(false)
    expect(createHmac('sha256', subclave(S, 'acceso')).update(v).digest('base64url').startsWith(t)).toBe(false)
    expect(createHmac('sha256', S).update(v).digest('base64url').startsWith(t)).toBe(false)
    expect(createHmac('sha256', subclave(S, 'testigo')).update(v).digest('base64url').startsWith(t)).toBe(true)
  })
  it('exige el secreto', () => {
    expect(() => testigoDe('corto', v)).toThrow('KAZE_APROBAR_SECRETO ausente o corto')
  })
  it('mismoTestigo: igual → true; otro, de otro largo o que no es texto → false', () => {
    const t = testigoDe(S, v)
    expect(mismoTestigo(t, t)).toBe(true)
    expect(mismoTestigo(t, testigoDe(S, v + 'x'))).toBe(false)
    expect(mismoTestigo(t, t.slice(1))).toBe(false)
    expect(mismoTestigo(t, t + 'A')).toBe(false)
    for (const x of [undefined, null, 7, {}, [t]]) expect(mismoTestigo(t, x), String(x)).toBe(false)
  })
})

describe('valoresDeAcceso: todas las kz_aprobar de la cabecera cookie', () => {
  it('en el orden en que llegan, sin las demás cookies', () => {
    expect(valoresDeAcceso('kz_aprobar=a; otra=b; kz_aprobar=c')).toEqual(['a', 'c'])
    expect(valoresDeAcceso('otra=b;kz_aprobar=c;  kz_aprobar = d ')).toEqual(['c', 'd'])
  })
  it('sin cabecera o sin la cookie → []', () => {
    for (const c of [null, undefined, '', 'otra=1', 'kz_aprobar', 'xkz_aprobar=1; kz_aprobar2=2; kz_aprobarx=3']) expect(valoresDeAcceso(c), String(c)).toEqual([])
  })
  it('un «=» dentro del valor se conserva', () => {
    expect(valoresDeAcceso('kz_aprobar=a=b')).toEqual(['a=b'])
  })
  // Task 7.8 (7.6-N2): 16, no 4. En Chromium un subdominio hermano puede poner como mucho dos delante de la nuestra (la
  // normal y su gemela Partitioned); otros navegadores no están comprobados. Cada valor de más cuesta un HMAC.
  it('como mucho 16 valores: los que sobran no se miran', () => {
    expect(MAX_COOKIES_ACCESO).toBe(16)
    const n = Array.from({ length: 18 }, (_, i) => String(i + 1))
    expect(valoresDeAcceso(n.map(x => 'kz_aprobar=' + x).join('; '))).toEqual(n.slice(0, 16))
  })
})

describe('firma de acceso', () => {
  // Task 7.8 (7.6-N1): también el vencimiento firmado; la página elige, entre varias que valen, la que vence más tarde.
  it('ida y vuelta: la solicitud, la persona y el vencimiento firmado', () => {
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(leerAcceso(S, v, { solicitud: SOL }, 1000 + 60_000)).toStrictEqual({ solicitud: SOL, persona: PER, vence: 1000 + DURACION_ACCESO_MS })
  })
  it('rechaza alterada, vencida, otra clave, otra solicitud esperada y basura', () => {
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(leerAcceso(S, v.replace(PER, SOL), { solicitud: SOL }, 2000)).toBeNull()
    expect(leerAcceso(S, v, { solicitud: SOL }, 1000 + 8 * 3600_000 + 1)).toBeNull()
    expect(leerAcceso(S + 'x', v, { solicitud: SOL }, 2000)).toBeNull()
    expect(leerAcceso(S, 'a.b.c', { solicitud: SOL }, 2000)).toBeNull()
    expect(leerAcceso(S, undefined, { solicitud: SOL }, 2000)).toBeNull()
    expect(leerAcceso(S, v, { solicitud: OTRO }, 2000)).toBeNull()
  })
  it('cookie válida de la solicitud A leída con esperada B → null', () => {
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(leerAcceso(S, v, { solicitud: OTRO }, 1000 + 60_000)).toBeNull()
  })
  it('firmarAcceso es determinista para las mismas entradas y el mismo "ahora"', () => {
    const v1 = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    const v2 = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(v1).toBe(v2)
  })
  it('ahora que no es un instante (NaN, ±Infinity, null) lanza: con NaN o null la comparación de vencimiento daba false y una cookie vencida entraba', () => {
    const vencida = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)   // venció en 1000 + DURACION_ACCESO_MS
    for (const ahora of [NaN, Infinity, -Infinity, null]) {
      expect(() => leerAcceso(S, vencida, { solicitud: SOL }, ahora as number), String(ahora)).toThrow(/ahora/)
      expect(() => firmarAcceso(S, { solicitud: SOL, persona: PER }, ahora as number), String(ahora)).toThrow(/ahora/)
    }
    // Sin ahora, el de ahora mismo: la cookie de 1970 está vencida.
    expect(leerAcceso(S, vencida, { solicitud: SOL })).toBeNull()
    expect(leerAcceso(S, firmarAcceso(S, { solicitud: SOL, persona: PER }), { solicitud: SOL })).toEqual({ solicitud: SOL, persona: PER, vence: expect.any(Number) })
  })
  it('en el instante exacto de vencimiento todavía vale (Number(vence) < ahora)', () => {
    const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
    expect(leerAcceso(S, v, { solicitud: SOL }, 1000 + DURACION_ACCESO_MS)).toEqual({ solicitud: SOL, persona: PER, vence: 1000 + DURACION_ACCESO_MS })
    expect(leerAcceso(S, v, { solicitud: SOL }, 1000 + DURACION_ACCESO_MS + 1)).toBeNull()
  })

  describe('leerAcceso: formato inválido', () => {
    it('firma de longitud distinta a la esperada', () => {
      const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
      const partes = v.split('.')
      const truncado = [...partes.slice(0, 3), partes[3].slice(0, -4)].join('.')
      expect(leerAcceso(S, truncado, { solicitud: SOL }, 2000)).toBeNull()
    })
    it('vence no numérico', () => {
      expect(leerAcceso(S, `${SOL}.${PER}.abc.firmaquesea`, { solicitud: SOL }, 2000)).toBeNull()
    })
    it('vence negativo', () => {
      expect(leerAcceso(S, `${SOL}.${PER}.-1000.firmaquesea`, { solicitud: SOL }, 2000)).toBeNull()
    })
    it('UUID en mayúsculas se rechaza: la regex solo acepta minúsculas ' +
      '(crypto.randomUUID() y Postgres siempre devuelven minúsculas; es intencional, no un bug)', () => {
      // SOL/PER son solo dígitos (sin a-f), así que toUpperCase() no los cambiaría: se usa un
      // UUID con letras hex para que la prueba de mayúsculas sea real.
      const conLetras = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      const vMayus = firmarAcceso(S, { solicitud: conLetras.toUpperCase(), persona: PER }, 1000)
      expect(leerAcceso(S, vMayus, { solicitud: conLetras.toUpperCase() }, 2000)).toBeNull()
      // Y en minúsculas sí funciona (confirma que el rechazo es por el case, no por otra cosa).
      const vMinus = firmarAcceso(S, { solicitud: conLetras, persona: PER }, 1000)
      expect(leerAcceso(S, vMinus, { solicitud: conLetras }, 2000)).toEqual({ solicitud: conLetras, persona: PER, vence: 1000 + DURACION_ACCESO_MS })
    })
    it('valor con 5 partes', () => {
      const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
      expect(leerAcceso(S, `${v}.extra`, { solicitud: SOL }, 2000)).toBeNull()
    })
    it('valor con espacios', () => {
      const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
      expect(leerAcceso(S, v.replace(SOL, SOL + ' '), { solicitud: SOL }, 2000)).toBeNull()
      expect(leerAcceso(S, ' ' + v, { solicitud: SOL }, 2000)).toBeNull()
    })
    it('valor vacío', () => {
      expect(leerAcceso(S, '', { solicitud: SOL }, 2000)).toBeNull()
    })
    it('uuid que no es canónico (8-4-4-4-12 en minúsculas), aunque venga bien firmado → null', () => {
      // La regex vieja ([0-9a-f-]{36}) los dejaba pasar; el tercero, Postgres hasta lo acepta como uuid.
      for (const laxo of ['-'.repeat(36), '0'.repeat(36), 'aaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaaaaaa', '1111111-11111-4111-8111-111111111111']) {
        expect(leerAcceso(S, firmarAcceso(S, { solicitud: SOL, persona: laxo }, 1000), { solicitud: SOL }, 2000), laxo).toBeNull()
        expect(leerAcceso(S, firmarAcceso(S, { solicitud: laxo, persona: PER }, 1000), { solicitud: laxo }, 2000), laxo).toBeNull()
      }
    })
    it('firmado con otro "persona" pero con el mac del original', () => {
      const v = firmarAcceso(S, { solicitud: SOL, persona: PER }, 1000)
      const [solicitud, , vence, firma] = v.split('.')
      const tampered = [solicitud, OTRO, vence, firma].join('.')
      expect(leerAcceso(S, tampered, { solicitud: SOL }, 2000)).toBeNull()
    })
  })
})

describe('fronteras de import (§6.5: firma.ts es lógica pura, sin depender de captura)', () => {
  const leer = (rel: string) => readFileSync(path.resolve(__dirname, rel), 'utf8')
  it('firma.ts no importa nada de lib/captura', () => {
    expect(leer('../../lib/aprobar/firma.ts')).not.toMatch(/from ['"]@\/lib\/captura/)
  })
  it('hash.ts importa normalizarCodigo de @/lib/captura/aprobacion', () => {
    expect(leer('../../lib/aprobar/hash.ts')).toMatch(/import\s*\{\s*normalizarCodigo\s*\}\s*from\s*['"]@\/lib\/captura\/aprobacion['"]/)
  })
})
