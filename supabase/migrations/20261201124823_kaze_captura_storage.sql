-- 20261201124823_kaze_captura_storage.sql — Adjuntos de formatos (§4.4): bucket privado y sus policies.
--
-- Proyecto COMPARTIDO con el CMS (public) y el HUB (hub): storage.objects es una sola tabla para los
-- tres y sus policies permisivas se suman con OR. Por eso cada policy de aquí empieza por
-- `bucket_id = 'kaze-captura'` (no abre nada fuera de este bucket) y lleva el prefijo kaze_captura_
-- (no choca con las suyas). El reverso no lo controla esta migración: una policy ajena SIN filtro de
-- bucket (p. ej. `for select to authenticated using (true)`) abriría también este bucket. Revisar las
-- policies de storage.objects del proyecto alojado antes del db push.
-- Las permisivas se evalúan también para las operaciones del CMS y del HUB: por eso es_miembro() va
-- como `(select kaze.es_miembro())` (initPlan, una vez por sentencia) y el proceso se busca por PK.
--
-- Acceso: solo miembros de Kaze (kaze.es_miembro(); auth.users se comparte con el CMS y el HUB, así que
-- estar autenticado no basta) y solo `to authenticated`: anon no tiene ninguna policy aquí.
--
-- ESCRITURA ÚNICA: solo select e insert. Sin policies de update ni de delete, nadie con sesión
-- reemplaza (upsert, x-upsert, update), mueve ni borra un objeto, así que no puede cambiar el anexo de
-- una versión en revisión o aprobada (§5.4, §6.4). La app no los necesita: cada subida va a una ruta
-- nueva (uuid) y quitar un formato del documento no borra su archivo (§4.4); los huérfanos los limpia
-- el servidor con service_role. Repetir una URL de subida firmada da 409.
-- Límite que esto NO cubre: Storage firma una URL de subida CON upsert si la ruta aún no existe (para
-- una ruta nueva, el insert … on conflict do update de su comprobación no pasa por update), y el PUT
-- de esa URL corre sin RLS: quien la pida directamente a la API puede sobrescribir SU objeto hasta que
-- caduque. urlSubida nunca la pide. Ver el informe de la Task 6.1 (ronda 1).
--
-- Forma de la ruta, exigida por la BASE y no solo por lib/data/procesos-archivos.ts (PATRON_RUTA,
-- texto idéntico; un test los compara): `procesos/<uuid de un proceso que existe>/<uuid>/<base>[.<ext>]`,
-- con <base> en minúsculas ASCII y guiones (nombreArchivo, cortado a 100) y <ext> de 1 a 10 [a-z0-9].
-- El proceso se busca con un cast a uuid dentro de un CASE que primero comprueba la forma: un CASE sí
-- garantiza el orden (un `and` no), así que un nombre mal formado da null y se rechaza por RLS, sin
-- romper con un error de cast. El subselect corre con el RLS de quien escribe (miembro: ve todos).
-- Borrar un proceso NO borra sus objetos (siguen visibles para miembros).
--
-- Tipos: allowed_mime_types = TIPOS_PERMITIDOS de lib/data/procesos-archivos.ts (mismo orden; un test
-- compara las DOS listas de este archivo, la del bucket y la de la policy). Fuera todo lo que un
-- navegador ejecuta o pinta como documento activo (SVG, HTML, XHTML, XML genérico, JavaScript): el
-- `download` de una URL firmada no va en el token y se puede quitar, y entonces Storage sirve el
-- objeto con su content-type.
--
-- SIN COPIAS. /object/copy (y su equivalente S3) NO valida allowed_mime_types y deja fijar el
-- content-type del destino: copiar un text/plain con un SVG dentro lo serviría como image/svg+xml. La
-- app nunca copia, así que la policy de insert rechaza toda copia mirando `metadata`, que es lo único
-- que distingue una copia en la comprobación de RLS. DEPENDE DE INTERNOS DE STORAGE, comprobados en
-- storage-api v1.65.1 (local) con una policy temporal que registraba el metadata recibido:
--   · upload directo (POST/PUT /object) y TUS: {mimetype, contentLength} (el content-type del archivo);
--   · firmar una URL de subida: {mimetype, contentLength} de la PROPIA petición de firma (supabase-js
--     manda `{}` como application/json); el PUT posterior corre sin RLS y lo valida el bucket;
--   · copiar: el metadata COMPLETO del origen (eTag, size, cacheControl, lastModified, httpStatusCode…)
--     más el que pida el cliente.
-- Falla cerrado: si una versión nueva de Storage añade una clave al metadata de una subida, las
-- subidas de miembros empiezan a dar error de RLS (lo detectan los tests de lib/data), no se abre nada.
-- Antes del db push, comprobar la versión de Storage del proyecto alojado contra estos tests.
--
-- Sin funciones nuevas en kaze a propósito: los alter default privileges de 20260920000002 darían
-- EXECUTE a authenticated, y kaze está expuesto por la Data API.

-- Privado, con su límite y sus tipos aunque ya existiera: `do update` en vez de `do nothing`, para que
-- lo que importa no dependa de cómo se creó antes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kaze-captura', 'kaze-captura', false, 26214400,          -- 25 MiB = MAX_ARCHIVO
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.spreadsheet',
    'application/vnd.oasis.opendocument.presentation',
    'text/csv',
    'text/plain',
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'application/zip',
    'application/octet-stream'
  ])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "kaze_captura_select" on storage.objects for select to authenticated
  using (bucket_id = 'kaze-captura' and (select kaze.es_miembro()));

create policy "kaze_captura_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'kaze-captura' and (select kaze.es_miembro())
    and objects.name ~ '^procesos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?([.][a-z0-9]{1,10})?$'
    and exists (
      select 1 from kaze.procesos p
      where p.id = case
        when objects.name ~ '^procesos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?([.][a-z0-9]{1,10})?$'
        then split_part(objects.name, '/', 2)::uuid
      end
    )
    -- Sin copias: solo metadata con la forma de una subida (ver la cabecera). CASE para no aplicar `-`
    -- a un jsonb que no sea objeto (rompería con error en vez de rechazarse).
    and case
      when objects.metadata is null then true
      when jsonb_typeof(objects.metadata) = 'object' then (objects.metadata - 'mimetype' - 'contentLength') = '{}'::jsonb
      else false
    end
    -- Defensa en profundidad: el tipo, si viene, es de TIPOS_PERMITIDOS (o el application/json de la
    -- propia petición de firma, cuyo PUT valida después el bucket con su lista).
    and (
      objects.metadata->>'mimetype' is null
      or objects.metadata->>'mimetype' = 'application/json'
      or objects.metadata->>'mimetype' = any (array[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.oasis.opendocument.text',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.oasis.opendocument.presentation',
        'text/csv',
        'text/plain',
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'application/zip',
        'application/octet-stream'
      ])
    )
  );
