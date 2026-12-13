/* Medida de tiempo de las pruebas de «en menos de 1 s» (spec §5.3, que NO se afloja).
   Lo que la spec garantiza es el TRABAJO del algoritmo (acotado y determinista), no el reloj de la pared: con la
   máquina cargada por otros procesos (otra sesión, un build, el e2e), la pared de un mismo trabajo se multiplica
   (2,3 s medidos para un caso de 0,3 s). Por eso se mide el tiempo de CPU del proceso (`process.cpuUsage`, usuario +
   sistema), que no crece porque otro proceso le quite el turno, y se toma el mejor de los intentos. Si el algoritmo
   se vuelve lento, la CPU sube igual y la prueba se pone en rojo. La CPU incluye hilos auxiliares (GC, JIT), así que
   si la pared salió menor, vale la pared: nunca se mide más de lo que ve el reloj. */
export function medirMs(f: () => unknown, intentos = 2): number {
  let mejor = Infinity
  for (let i = 0; i < intentos; i++) {
    const c0 = process.cpuUsage()
    const t0 = performance.now()
    f()
    const pared = performance.now() - t0
    const c = process.cpuUsage(c0)
    mejor = Math.min(mejor, pared, (c.user + c.system) / 1000)
  }
  return mejor
}
