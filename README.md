# Conciliación SIGEP — Facturas C-21

Sistema de conciliación entre los montos **C-21** registrados en SIGEP (`sigep_rep`) y las **facturas** cargadas desde un archivo Excel (`abefac` + descarga de PDFs).

- **Backend**: NestJS + TypeScript (puerto `3001`, contenedor `conciliacion-backend`)
- **Frontend**: React + Vite servido con Nginx (puerto `8081`, contenedor `conciliacion-frontend`)
- **Scripts Python**: carga masiva del Excel, consulta de URLs, descarga de PDFs y UPSERT a PostgreSQL
- **Bases de datos**:
  - `192.168.238.102` → `abefac` (usuario `cliente_fac`, tabla `fac.factura`)
  - `192.168.238.61` → `gestion` (usuario `sigep_user`, esquema `sigep_rep`, tabla `sigep_rep.facturas_excel`)

---

## 1. Arquitectura

```
┌──────────────────────┐      HTTP       ┌──────────────────────┐
│   Frontend (Nginx)   │ ───────────────▶ │  Backend (NestJS)    │
│   :8081              │                  │  :3001               │
└──────────────────────┘                  └──────────┬───────────┘
                                                     │ spawn("python3", ...)
                                                     ▼
                                          ┌──────────────────────┐
                                          │ 15_descargar_facturas│
                                          │ .py  (Python)        │
                                          └──────┬───────┬───────┘
                                                 │       │
                                   psycopg2      │       │   requests
                                                 ▼       ▼
                                    ┌──────────────┐   ┌───────────────┐
                                    │ .102 abefac  │   │ Servidor PDFs │
                                    │ .61 gestion  │   └───────────────┘
                                    └──────────────┘
```

Flujo de una carga desde Excel:

1. Usuario sube el `.xlsx` → `POST /sigep/conciliacion/descargar-facturas-excel` (multipart `file`).
2. Multer guarda en `/app/uploads/excel-<timestamp>-<rand>.xlsx`.
3. Nest lanza `python3 /app/python-scripts/15_descargar_facturas.py --excel <path> --workers 3`.
4. El script:
   - lee el Excel,
   - consulta `.102` para obtener `url_pdf` por factura,
   - consulta `.61` para detectar filas ya cargadas,
   - descarga PDFs a `descargas/facturas/YYYY-MM-DD/`,
   - hace `INSERT ... ON CONFLICT ... DO NOTHING` en `sigep_rep.facturas_excel`.
5. El frontend hace polling a `GET /sigep/conciliacion/descargar/estado` para saber si hay proceso en curso.

---

## 2. Requisitos

- Docker y Docker Compose (v2)
- Acceso de red a `192.168.238.102:5432`, `192.168.238.61:5432` y al servidor de PDFs
- Imagen del backend con **Python 3** + librerías: `pandas`, `psycopg2-binary`, `requests`
- Puerto `3001` (backend) y `8081` (frontend) libres en el host

---

## 3. Estructura del proyecto (contenedor backend)

```
/app
├── dist/                                  # build NestJS
├── node_modules/
├── python-scripts/
│   └── 15_descargar_facturas.py           # script principal
├── uploads/                               # Excel subidos (NO persistente por defecto)
├── descargas/
│   └── facturas/YYYY-MM-DD/*.pdf          # PDFs descargados
├── recon_salida/                          # salida auxiliar (se crea al vuelo)
├── Dockerfile
├── package.json
└── src/                                   # código NestJS
```

---

## 4. Variables de entorno

Crear `.env` en la raíz del proyecto (junto al `docker-compose.yml`):

```bash
DB_HOST=192.168.238.61
DB_PORT=5432
DB_NAME=gestion
DB_USER=sigep_user
DB_PASS=pon_aqui_la_password_de_sigep_user
```

Y en `docker-compose.yml`, el servicio `backend` debe recibirlas:

```yaml
services:
  backend:
    environment:
      - DB_HOST=${DB_HOST}
      - DB_PORT=${DB_PORT}
      - DB_NAME=${DB_NAME}
      - DB_USER=${DB_USER}
      - DB_PASS=${DB_PASS}
    volumes:
      - ./uploads:/app/uploads
      - ./descargas:/app/descargas
```

> **Nota**: el script usa `os.getenv("DB_PASS")`. **No usa `keyring`** (no funciona en contenedores headless).

> **Nota**: los volúmenes de `uploads` y `descargas` son **opcionales pero muy recomendados** para que los archivos sobrevivan a `docker compose down` / rebuild. Sin ellos, cada rebuild deja `/app/uploads` y `/app/descargas` vacíos.

---

## 5. Puesta en marcha

```bash
# 1) Levantar (con rebuild si cambiaste Dockerfile o python-scripts)
docker compose down
docker compose up -d --build

# 2) Estado de los contenedores
docker compose ps

# 3) Logs del backend (en vivo)
docker compose logs -f backend
```

Accesos:

- Frontend: `http://<IP>:8081/conciliacion-sigep`
- Backend API: `http://<IP>:3001/sigep/conciliacion/...`

> El contenedor `conciliacion-backend` puede aparecer `(unhealthy)` si el `HEALTHCHECK` del `Dockerfile` apunta a una ruta o timing incorrecto. No bloquea la aplicación, pero conviene revisar `docker inspect conciliacion-backend --format '{{json .State.Health}}'`.

---

## 6. Base de datos `sigep_rep.facturas_excel`

### 6.1 Esquema (columnas relevantes)

| Columna | Tipo | Notas |
|---|---|---|
| `id` | serial PK | auto |
| `fila_excel` | int | número de fila en el Excel original (para trazabilidad) |
| `archivo_excel` | text | nombre del `.xlsx` procesado |
| `fecha_excel` | date | **parte de la clave única** |
| `nro_factura` | text | **parte de la clave única** |
| `razon_social` | text | |
| `importe_facturado`, `importe_pagado` | numeric | del Excel |
| `nro_c21_raw` | text | **parte de la clave única** (puede ser NULL) |
| `nro_c21_devengado`, `nro_c21_percibido`, `nro_c21_sec` | text | descomposición de `nro_c21_raw` |
| `mes_excel` | int | |
| `url_pdf` | text | de `.102` `fac.factura.url_pdf` |
| `archivo_local` | text | ruta del PDF descargado |
| `hash_sha256`, `tamano_bytes` | text / int | integridad |
| `estado_descarga` | text | `ok`, `sin_url_db`, `fallo_http_404`, `error_red`, `ya_existia`, etc. |
| `motivo_fallo` | text | detalle del error |
| `equipo_origen` | text | hostname |

### 6.2 Índice único de deduplicación

```sql
CREATE UNIQUE INDEX facturas_excel_uq
  ON sigep_rep.facturas_excel
  USING btree (nro_factura, fecha_excel, COALESCE(nro_c21_raw, ''::text));
```

> ⚠️ **CRÍTICO**: este índice usa la expresión `COALESCE(nro_c21_raw, ''::text)`.
> El `ON CONFLICT` del script debe **coincidir exactamente**, con **doble paréntesis**:
>
> ```sql
> ON CONFLICT (nro_factura, fecha_excel, (COALESCE(nro_c21_raw, ''))) DO NOTHING
> ```
>
> Un `ON CONFLICT (nro_factura, fecha_excel, nro_c21_raw)` **NO** matchea este índice y produce:
>
> `InvalidColumnReference: no hay restricción única o de exclusión que coincida con la especificación ON CONFLICT`

### 6.3 Consultas útiles

```bash
docker compose exec backend python3 -c "
import psycopg2, os
conn = psycopg2.connect(
    host=os.getenv('DB_HOST','192.168.238.61'),
    port=int(os.getenv('DB_PORT','5432')),
    dbname=os.getenv('DB_NAME','gestion'),
    user=os.getenv('DB_USER','sigep_user'),
    password=os.getenv('DB_PASS'),
    sslmode='require',
    options='-c search_path=sigep_rep,public'
)
cur = conn.cursor()
cur.execute('SELECT COUNT(*) FROM sigep_rep.facturas_excel')
print('Total en DB:', cur.fetchone()[0])
cur.execute('SELECT estado_descarga, COUNT(*) FROM sigep_rep.facturas_excel GROUP BY estado_descarga ORDER BY COUNT(*) DESC')
for r in cur.fetchall(): print(f'  {r[0]:25s} {r[1]}')
conn.close()
"
```

---

## 7. Script `python-scripts/15_descargar_facturas.py`

### 7.1 Uso

```bash
docker compose exec backend python3 -u /app/python-scripts/15_descargar_facturas.py \
  --excel /app/uploads/excel-XXXX.xlsx \
  --workers 3
```

### 7.2 Flags

| Flag | Descripción |
|---|---|
| `--excel <path>` | **Requerido**. Ruta al `.xlsx` (absoluta o relativa a `/app`) |
| `--workers <n>` | Hilos paralelos para descargar PDFs (default `3`) |
| `--dry-run` | Valida Excel y conexiones pero **no descarga ni inserta** |
| `--limit <n>` | Procesa solo las primeras `n` filas (útil para pruebas) |
| `--sin-fecha` | No descarta filas con fecha inválida (usa `NULL` en `fecha_excel`) |
| `--equipo <name>` | Hostname a guardar en `equipo_origen` (default: `socket.gethostname()`) |

### 7.3 Columnas esperadas en el Excel

| Columna Excel (case-insensitive, espacios colapsados) |
|---|
| `FECHA` |
| `N° DE FACTURA` |
| `RAZON SOCIAL` |
| `Importe  Facturado` |
| `Importe Pagado por el Cliente` |
| `N° C-21` |
| `Mes` |

### 7.4 Fases del script

| Fase | Qué hace | Consultas | Tiempo aprox. (12.339 filas) |
|---|---|---|---|
| `[1/6]` | Lee el Excel con `pandas` | — | ~20 s |
| `[2/6]` | Conecta a `.102`, busca `url_pdf` **por fila** (1 query por factura) | 12.339 | 3–6 min |
| `[2.5/6]` | Conecta a `.61`, detecta filas ya cargadas | ~7.120 | 1–3 min |
| `[3/6]` | Descarga PDFs con `ThreadPoolExecutor` | — | 40–80 min (sin skip) / ~1 min (con skip) |
| `[4/6]` | `INSERT ... ON CONFLICT DO NOTHING` en lotes (commit cada 500 filas) | 11.746 | ~5 min |
| `[5/6]` | Resumen por estado (solo en dry-run) | — | — |
| `[6/6]` | Guarda `resumen_facturas.json` en `descargas/facturas/YYYY-MM-DD/` | — | — |

### 7.5 Salida esperada (corrida real)

```
[1/6] Leyendo Excel: /app/uploads/excel-XXXX.xlsx
  Filas totales: 12339
[2/6] Conectando a .102 (abefac / cliente_fac)...
  ✅ Conexión OK
  Con URL:                7120
  Sin URL en fac.factura: 4626
  Filas inválidas:        593
[2.5/6] Consultando existentes en .61...
  Ya cargadas previamente: 10
  Nuevas a descargar:      7110
[3/6] Descargando 7110 PDFs con 3 hilos...
  [1/7110] ✅ 12345: ok
  ...
[4/6] Cargando 11746 filas a sigep_rep.facturas_excel (.61)...
  ...500/11746
  ...
  Nuevos insertados: 11736
  Omitidos (ya existían): 10
  Fallidos: 0
```

---

## 8. API NestJS

Base: `/sigep/conciliacion`

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/c21?fechaInicial=&fechaFinal=&page=&limit=` | Lista maestra de C-21 |
| `GET` | `/c21/:raw/:dev/facturas` | Detalle de facturas de un C-21 |
| `POST` | `/descargar?fechaInicial=&fechaFinal=` | Descarga documentos C-21 (lógica SIGEP) |
| `POST` | `/reintentar?fechaInicial=&fechaFinal=` | Reintenta descargas fallidas |
| `GET` | `/descargar/estado` | `{ enProceso, mensaje }` — polling del frontend |
| `POST` | `/unificar?raw=&dev=&fechaInicial=&fechaFinal=` | Une PDFs de un C-21 |
| `POST` | `/descargar-facturas-excel` | Multipart `file` (`.xlsx`/`.xls`) → lanza el script 15 |

### 8.1 Controller (subida Excel)

```ts
@Post('descargar-facturas-excel')
@UseInterceptors(
  FileInterceptor('file', {
    storage: diskStorage({
      destination: (_req, _file, cb) => {
        const dir = resolve('/app/uploads');
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, `excel-${uniqueSuffix}${extname(file.originalname)}`);
      },
    }),
    limits: { fileSize: 20 * 1024 * 1024 },
  }),
)
async subirExcelYDescargar(@UploadedFile() file: Express.Multer.File) {
  if (!file) throw new BadRequestException('No se recibió ningún archivo');
  if (!file.path) throw new BadRequestException('Multer no guardó el archivo');
  if (file.size === 0) throw new BadRequestException('Archivo vacío');
  return this.service.descargarFacturasDesdeExcel(file.path);
}
```

### 8.2 Service (lanzar el script)

```ts
async descargarFacturasDesdeExcel(filePath: string) {
  if (this.descargaEstado.enProceso) {
    return { status: 'error', message: 'Ya hay un proceso de descarga en curso.' };
  }
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    return { status: 'error', message: `Archivo no existe: ${absPath}` };
  }
  this.descargaEstado = { enProceso: true, mensaje: 'Descargando facturas desde el Excel...' };

  // ✅ spawn directo (sin sh -c) para evitar problemas con espacios
  // ✅ -u para flush inmediato de stdout
  const child = spawn(
    'python3',
    ['-u', '/app/python-scripts/15_descargar_facturas.py',
     '--excel', absPath, '--workers', '3'],
    { cwd: '/app', env: { ...process.env } },
  );

  child.stdout.on('data', (d) => console.log(`[Python Facturas]: ${d.toString().trimEnd()}`));
  child.stderr.on('data', (d) => console.error(`[Python Facturas Error]: ${d.toString().trimEnd()}`));

  // ✅ CRÍTICO: sin esto, si python3 no existe o hay error de spawn, muere en silencio
  child.on('error', (err) => {
    console.error('[Python spawn error]:', err);
    this.descargaEstado = { enProceso: false, mensaje: `Error spawn: ${err.message}` };
  });

  child.on('close', (code) => {
    this.descargaEstado = {
      enProceso: false,
      mensaje: code === 0
        ? 'Facturas del Excel procesadas.'
        : `Error al procesar el Excel (exit ${code}).`,
    };
  });

  return { status: 'processing', message: 'Procesando Excel e iniciando descarga...' };
}
```

---

## 9. Frontend

Pantalla principal: `ConciliacionSigepPage` (`src/pages/...`).

- Filtros: `Desde` / `Hasta` (mes/año), paginación de C-21.
- Botones: `Descargar C-21`, `Reintentar C-21`, `Subir Excel Facturas`.
- Selector de tema claro/oscuro (`localStorage.theme`).
- Polling a `/descargar/estado` cada 3s → `isProcesandoBackend` deshabilita los tres botones mientras corre.
- Al terminar (`enProceso: false`), invalida queries `sigep-c21` y `sigep-facturas`.

> Si los tres botones muestran "Procesando..." es **comportamiento normal** mientras hay un proceso en curso. No es un bug.

---

## 10. Flujo operativo — Cargar un Excel

### 10.1 Desde el frontend (recomendado)

1. Ir a `http://<IP>:8081/conciliacion-sigep`.
2. Clic en **Subir Excel Facturas** y elegir el `.xlsx`.
3. Los botones quedan en "Procesando..." mientras el script corre.
4. Seguir el progreso por logs (ver §11).
5. Al terminar, el resumen aparece en `descargas/facturas/YYYY-MM-DD/resumen_facturas.json`.

### 10.2 Desde terminal (útil para pruebas y para lanzar en background)

**Prueba rápida (10 filas, modo real):**

```bash
docker compose exec backend python3 -u /app/python-scripts/15_descargar_facturas.py \
  --excel /app/uploads/excel-XXXX.xlsx \
  --limit 10
```

**Carga completa en background (no se corta si se cierra SSH):**

```bash
docker compose exec -T backend sh -c '
nohup python3 -u /app/python-scripts/15_descargar_facturas.py \
  --excel /app/uploads/excel-XXXX.xlsx \
  --workers 3 \
  > /tmp/carga_facturas.log 2>&1 &
echo "PID: $!"
'
```

**Monitoreo:**

```bash
docker compose exec backend tail -f /tmp/carga_facturas.log
docker compose exec backend ps aux | grep 15_descargar
docker compose exec backend sh -c 'ls /app/descargas/facturas/$(date +%Y-%m-%d)/ 2>/dev/null | wc -l'
```

---

## 11. Diagnóstico y logs

### 11.1 Logs del backend (incluye stdout/stderr del script si se lanzó desde Nest)

```bash
docker compose logs -f backend
docker compose logs backend --tail 300 | grep -E "Python Facturas|py:"
```

> Si el script se lanzó **sin `-u`** (como en el `spawn('sh', ...)` original), los `print()` de Python quedan bufferizados y **no aparecen en vivo** — recién se vacían al terminar el proceso. Con `-u` se ven en tiempo real.

### 11.2 Verificar el archivo del script dentro del contenedor

```bash
docker compose exec backend grep "ON CONFLICT" /app/python-scripts/15_descargar_facturas.py
docker compose exec backend tail -3 /app/python-scripts/15_descargar_facturas.py
```

Debe mostrar:

```
        ON CONFLICT (nro_factura, fecha_excel, (COALESCE(nro_c21_raw, ''))) DO NOTHING
```
```
if __name__ == "__main__":
    main()
```

### 11.3 Verificar entorno del contenedor

```bash
docker compose exec backend which python3
docker compose exec backend python3 --version
docker compose exec backend python3 -c "import pandas, psycopg2, requests" && echo "LIBS OK"
docker compose exec backend sh -c 'env | grep ^DB_'
docker compose exec backend ls -la /app/uploads/
```

### 11.4 Ver estado de la DB

```bash
docker compose exec backend python3 -c "
import psycopg2, os
conn = psycopg2.connect(
    host=os.getenv('DB_HOST','192.168.238.61'),
    port=int(os.getenv('DB_PORT','5432')),
    dbname=os.getenv('DB_NAME','gestion'),
    user=os.getenv('DB_USER','sigep_user'),
    password=os.getenv('DB_PASS'),
    sslmode='require',
    options='-c search_path=sigep_rep,public'
)
cur = conn.cursor()
cur.execute('SELECT COUNT(*) FROM sigep_rep.facturas_excel')
print('Total:', cur.fetchone()[0])
cur.execute('SELECT estado_descarga, COUNT(*) FROM sigep_rep.facturas_excel GROUP BY estado_descarga ORDER BY 2 DESC')
for r in cur.fetchall(): print(f'  {r[0]:25s} {r[1]}')
conn.close()
"
```

---

## 12. Troubleshooting (errores encontrados y su causa)

| Síntoma | Causa | Solución |
|---|---|---|
| Script termina con **exit 0 sin output** | Falta `if __name__ == "__main__": main()` al final del `.py` | Agregar el bloque; reconstruir imagen o `docker cp` |
| `RuntimeError: No hay password de PostgreSQL en las variables de entorno` | Falta `DB_PASS` en el contenedor | Definir `DB_PASS` en `.env` y `environment:` del `docker-compose.yml` |
| `NoKeyringError` (si quedó código viejo) | `keyring` no tiene backend en Docker | Usar `os.getenv("DB_PASS")` |
| `No existe el Excel: ...` | `filePath` relativo + cwd distinto, o Excel perdido tras rebuild (uploads no persistente) | `resolve(filePath)` en Nest; montar volumen `./uploads:/app/uploads` |
| `InvalidColumnReference: no hay restricción única o de exclusión que coincida con la especificación ON CONFLICT` | El índice único real usa `COALESCE(nro_c21_raw, '')` y el `ON CONFLICT` no | `ON CONFLICT (nro_factura, fecha_excel, (COALESCE(nro_c21_raw, ''))) DO NOTHING` (con doble paréntesis) |
| `InFailedSqlTransaction: transacción abortada…` en cascada | Un error de fila deja la transacción abortada | Usar `SAVEPOINT` por fila (ver §12.1) |
| No se ven logs de Python en `docker compose logs` | `spawn` sin `-u` (buffer de stdout) | Agregar `-u` al `spawn` |
| Los 3 botones quedan "Procesando..." eternamente | Falta `child.on('error')` o el `spawn` no dispara `close` | Agregar `child.on('error')` y loguear `close` |
| `spawn python3 ENOENT` | Python no instalado en la imagen | Instalar `python3` + libs en el `Dockerfile` |
| Rebuild borra Excel/PDFs | `/app/uploads` y `/app/descargas` no son volúmenes | Añadir `volumes:` en `docker-compose.yml` |
| Rebuild revierte fixes del `.py` | El `Dockerfile` no copia la versión actualizada de `python-scripts/` | `COPY python-scripts ./python-scripts` + editar el archivo del **host** antes de `--build` |
| `server closed the connection unexpectedly` tras descarga larga | Conexión a `.61` cerrada por idle entre fase 2.5 y 4 | Reconectar antes de la fase 4 y/o `keepalives` (ver §12.2) |
| `Address already in use` en Flask | Otro proceso ocupa el 5000 | `lsof -ti :5000 \| xargs kill -9` o usar otro puerto |
| Contenedor `unhealthy` | `HEALTHCHECK` mal configurado | Revisar `docker inspect …Health` y ajustar el check |

### 12.1 `SAVEPOINT` por fila (recomendado en el `INSERT`)

```python
nuevos = omitidos = fallos = 0
with conn_sigep.cursor() as cur:
    for i, reg in enumerate(filas):
        try:
            cur.execute("SAVEPOINT sp_fila")
            cur.execute(INSERT_SQL_SKIP, (...))
            if cur.rowcount > 0:
                nuevos += 1
            else:
                omitidos += 1
            cur.execute("RELEASE SAVEPOINT sp_fila")
        except Exception as e:
            fallos += 1
            cur.execute("ROLLBACK TO SAVEPOINT sp_fila")
            if fallos <= 5:
                print(f"  [FALLO fila {reg['fila_excel']}] {type(e).__name__}: {e}")
        if (i + 1) % 500 == 0:
            conn_sigep.commit()
    conn_sigep.commit()
```

### 12.2 Reconectar a `.61` antes de la fase 4

```python
# Antes de abrir el cursor del INSERT:
try:
    conn_sigep.close()
except Exception:
    pass
conn_sigep = psycopg2.connect(**_pg_sigep())
```

Y en `_pg_sigep()` agregar keepalive:

```python
"keepalives": 1,
"keepalives_idle": 30,
"keepalives_interval": 10,
"keepalives_count": 5,
```

### 12.3 Skip-if-exists de PDFs (evitar re-descarga de 40-80 min)

En `descargar_pdf(url, destino)`, al inicio:

```python
def descargar_pdf(url, destino):
    import hashlib
    if destino.exists() and destino.stat().st_size > 0:
        with open(destino, "rb") as f:
            sha = hashlib.sha256(f.read()).hexdigest()
        return True, "ok", None, destino.stat().st_size, sha

    ultimo_motivo = "sin intentos"
    # ... resto igual ...
```

---

## 13. Mantenimiento

### 13.1 Limpiar Excel viejos en `/app/uploads`

```bash
docker compose exec backend sh -c 'find /app/uploads -name "excel-*.xlsx" -mtime +7 -delete'
```

### 13.2 Limpiar PDFs de días anteriores (liberar disco)

```bash
docker compose exec backend sh -c 'find /app/descargas/facturas -type d -mtime +30 -exec rm -rf {} +'
```

### 13.3 Verificar espacio en disco

```bash
docker compose exec backend df -h /app
```

> Si se acerca al 90%, limpiar PDFs de días anteriores y Excel ya procesados.

### 13.4 Rebuild

```bash
docker compose down backend
docker compose build backend --no-cache
docker compose up -d backend
```

**Antes del rebuild**, verificar que el **archivo del host** tenga todos los fixes:

```bash
# Localizar el archivo real (depende de la estructura del repo)
find . -name "15_descargar_facturas.py"

# Debe contener:
grep "ON CONFLICT" <ruta>/15_descargar_facturas.py
tail -3 <ruta>/15_descargar_facturas.py
```

Resultados esperados:

- `ON CONFLICT (nro_factura, fecha_excel, (COALESCE(nro_c21_raw, ''))) DO NOTHING`
- `if __name__ == "__main__": main()`

Después del rebuild, confirmar dentro del contenedor:

```bash
docker compose exec backend grep "ON CONFLICT" /app/python-scripts/15_descargar_facturas.py
docker compose exec backend tail -3 /app/python-scripts/15_descargar_facturas.py
```

---

## 14. Checklist de verificación rápida

```bash
# 1) Entorno
docker compose exec backend which python3
docker compose exec backend python3 -c "import pandas, psycopg2, requests" && echo "LIBS OK"
docker compose exec backend sh -c 'env | grep ^DB_'

# 2) Script actualizado
docker compose exec backend grep "ON CONFLICT" /app/python-scripts/15_descargar_facturas.py
docker compose exec backend tail -3 /app/python-scripts/15_descargar_facturas.py

# 3) Índice real en la DB
docker compose exec backend python3 -c "
import psycopg2, os
conn = psycopg2.connect(
    host=os.getenv('DB_HOST','192.168.238.61'), port=int(os.getenv('DB_PORT','5432')),
    dbname=os.getenv('DB_NAME','gestion'), user=os.getenv('DB_USER','sigep_user'),
    password=os.getenv('DB_PASS'), sslmode='require',
    options='-c search_path=sigep_rep,public')
cur = conn.cursor()
cur.execute(\"SELECT indexname, indexdef FROM pg_indexes WHERE tablename='facturas_excel'\")
for r in cur.fetchall(): print(r[0], '->', r[1])
conn.close()
"
# Debe aparecer: facturas_excel_uq con COALESCE(nro_c21_raw, ''::text)

# 4) Subir Excel (frontend) y ver logs
docker compose logs -f backend | grep -E "Python Facturas|py:"

# 5) Prueba real con --limit 10
docker compose exec backend python3 -u /app/python-scripts/15_descargar_facturas.py \
  --excel /app/uploads/excel-XXXX.xlsx --limit 10

# 6) Prueba de deduplicación (repetir 5 → debe dar Omitidos: 10, Nuevos: 0)

# 7) Carga completa en background
docker compose exec -T backend sh -c '
nohup python3 -u /app/python-scripts/15_descargar_facturas.py \
  --excel /app/uploads/excel-XXXX.xlsx --workers 3 \
  > /tmp/carga_facturas.log 2>&1 &
echo "PID: $!"
'
docker compose exec backend tail -f /tmp/carga_facturas.log
```

---

## 15. Contacto / responsables

- Área de Conciliación — SIGEP
- Repositorio: *(completar)*
- Servidor de despliegue: `vm-app` (`192.168.238.60`)
- Acceso frontend: `http://192.168.238.60:8081/conciliacion-sigep`