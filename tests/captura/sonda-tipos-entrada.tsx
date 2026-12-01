/* Sonda de tipos de `Entrada` (fix round 1 de la Task 4.13): no se ejecuta, la compila `npx tsc --noEmit`.
   `Entrada` maneja su propio `onPaste` (avisa si `maxLength` recorta lo pegado): uno que se le pasara se pisaría en
   silencio, así que no se puede pasar. Si vuelve a aceptarse, el `@ts-expect-error` deja de tener error y `tsc` falla. */
import { Entrada } from '@/app/(app)/procesos/[id]/_components/ui'

export const conOnPaste = (
  // @ts-expect-error -- `onPaste` no se reenvía: lo maneja Entrada.
  <Entrada valor="" onCommit={() => undefined} onPaste={() => undefined} />
)

export const sinOnPaste = <Entrada valor="" onCommit={() => undefined} aria-label="Campo" />
