-- 20261201124823_kaze_captura_storage.sql — Adjuntos de formatos (§4.4): bucket privado y sus policies.
--
-- Proyecto COMPARTIDO con el CMS (public) y el HUB (hub): storage.objects es una sola tabla para los
-- tres y sus policies permisivas se suman con OR. Por eso cada policy de aquí empieza por
-- `bucket_id = 'kaze-captura'` (no abre nada fuera de este bucket) y lleva el prefijo kaze_captura_
-- (no choca con las suyas). El reverso no lo controla esta migración: una policy ajena SIN filtro de
-- bucket (p. ej. `for select to authenticated using (true)`) abriría también este bucket. Revisar las
-- policies de storage.objects del proyecto alojado antes del db push.
--
-- Acceso: solo miembros de Kaze (kaze.es_miembro(); auth.users se comparte con el CMS y el HUB, así que
-- estar autenticado no basta) y solo `to authenticated`: anon no tiene ninguna policy aquí.
--
-- Forma de la ruta, exigida por la BASE y no solo por lib/data/procesos-archivos.ts (RE_RUTA, misma
-- expresión): `procesos/<uuid de un proceso que existe>/<uuid>/<base>[.<ext>]`, con <base> en
-- minúsculas ASCII y guiones (nombreArchivo, cortado a 100) y <ext> de 1 a 10 [a-z0-9]. Se exige al
-- escribir (insert, y el with check de update, que es lo que usa un move); quien lee o borra ya solo
-- encuentra objetos con esa forma. La existencia del proceso se compara como texto: un cast a uuid de
-- un nombre mal formado rompería con un error en vez de rechazarse por RLS, y Postgres no garantiza el
-- orden de evaluación del `and`. El subselect corre con el RLS de quien escribe (miembro: ve todos).
-- Borrar un proceso NO borra sus objetos (siguen visibles para miembros y se pueden borrar).
--
-- Sin funciones nuevas en kaze a propósito: los alter default privileges de 20260920000002 darían
-- EXECUTE a authenticated, y kaze está expuesto por la Data API.

-- Privado y con su límite aunque ya existiera: `do update` en vez de `do nothing`, para que la
-- propiedad que importa (public = false) no dependa de cómo se creó antes.
insert into storage.buckets (id, name, public, file_size_limit)
values ('kaze-captura', 'kaze-captura', false, 26214400)          -- 25 MiB = MAX_ARCHIVO
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "kaze_captura_select" on storage.objects for select to authenticated
  using (bucket_id = 'kaze-captura' and kaze.es_miembro());

create policy "kaze_captura_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'kaze-captura' and kaze.es_miembro()
    and objects.name ~ '^procesos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?([.][a-z0-9]{1,10})?$'
    and exists (select 1 from kaze.procesos p where p.id::text = split_part(objects.name, '/', 2))
  );

create policy "kaze_captura_update" on storage.objects for update to authenticated
  using (bucket_id = 'kaze-captura' and kaze.es_miembro())
  with check (
    bucket_id = 'kaze-captura' and kaze.es_miembro()
    and objects.name ~ '^procesos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?([.][a-z0-9]{1,10})?$'
    and exists (select 1 from kaze.procesos p where p.id::text = split_part(objects.name, '/', 2))
  );

create policy "kaze_captura_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'kaze-captura' and kaze.es_miembro());
