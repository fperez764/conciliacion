"""
15_descargar_facturas.py
Descarga masiva de PDFs de facturas a partir de un archivo Excel.
"""
import argparse
import json
import socket
import sys
import time
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, date
from pathlib import Path

import pandas as pd
import psycopg2
import requests

OUT = Path("recon_salida"); OUT.mkdir(exist_ok=True)
FACTURAS_BASE = Path("descargas") / "facturas"
stamp = datetime.now().strftime("%Y%m%d_%H%M%S")

TIMEOUT = (10, 60)
REINTENTOS = 3
PAUSA_REINTENTO = 2
MAX_WORKERS_DEFAULT = 3

COLS_ESPERADAS = {
    "fecha":            "FECHA",
    "nro_factura":      "N° DE FACTURA",
    "razon_social":     "RAZON SOCIAL",
    "importe_facturado":"Importe  Facturado",
    "importe_pagado":   "Importe Pagado por el Cliente",
    "c21":              "N° C-21",
    "mes":              "Mes",
}

def _password():
    # 👇 Usamos la variable de entorno de Docker en lugar de keyring
    pwd = os.getenv("DB_PASS")
    if not pwd:
        raise RuntimeError("No hay password de PostgreSQL en las variables de entorno")
    return pwd

def _pg_facturas():  # .102, sin SSL
    return {
        "host": "192.168.238.102", "port": 5432,
        "dbname": "abefac", "user": "cliente_fac", "password": "cli3nt3fac5",
        "sslmode": "prefer", "connect_timeout": 10,
    }

def _pg_sigep():  # .61, con SSL
    return {
        "host": os.getenv("DB_HOST", "192.168.238.61"), 
        "port": int(os.getenv("DB_PORT", "5432")),
        "dbname": os.getenv("DB_NAME", "gestion"), 
        "user": os.getenv("DB_USER", "sigep_user"), 
        "password": _password(),
        "sslmode": "require", "connect_timeout": 10,
        "options": "-c search_path=sigep_rep,public",
    }

def _normalizar_col(s):
    return " ".join(str(s).strip().split()).lower()

def _parse_fecha(valor):
    if valor is None or (isinstance(valor, float) and pd.isna(valor)):
        return None
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    try:
        return pd.to_datetime(valor, dayfirst=True).date()
    except Exception:
        return None

def extraer_c21_componentes(raw):
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return (None, None, None)
    s = str(raw).strip().replace(",", ".")
    if not s:
        return (None, None, None)
    partes = s.split(".")
    while len(partes) < 3:
        partes.append("0")
    partes = partes[:3]
    out = []
    for p in partes:
        p = p.strip()
        if not p:
            out.append("0")
            continue
        try:
            out.append(str(int(p)))
        except ValueError:
            out.append(p)
    return tuple(out)

def buscar_url_factura(conn, nro, fecha):
    with conn.cursor() as cur:
        if fecha is None:
            cur.execute("""
                SELECT url_pdf FROM fac.factura
                WHERE numero_factura = %s
                ORDER BY fecha_emision DESC LIMIT 1
            """, (nro,))
        else:
            cur.execute("""
                SELECT url_pdf FROM fac.factura
                WHERE numero_factura = %s AND fecha_emision::date = %s::date
                ORDER BY fecha_emision DESC LIMIT 1
            """, (nro, fecha))
        row = cur.fetchone()
        return row[0] if row else None

def descargar_pdf(url, destino):
    import hashlib
    ultimo_motivo = "sin intentos"
    for intento in range(1, REINTENTOS + 1):
        try:
            r = requests.get(url, timeout=TIMEOUT, stream=True)
            if r.status_code != 200:
                ultimo_motivo = f"HTTP {r.status_code}"
                if r.status_code in (403, 404):
                    return False, f"fallo_http_{r.status_code}", ultimo_motivo, 0, None
                continue

            primer_chunk = next(r.iter_content(1024), b"")
            if not primer_chunk.startswith(b"%PDF"):
                return False, "no_es_pdf", "no empieza con %PDF", 0, None

            destino.parent.mkdir(parents=True, exist_ok=True)
            sha = hashlib.sha256()
            sha.update(primer_chunk)
            with open(destino, "wb") as f:
                f.write(primer_chunk)
                for c in r.iter_content(8192):
                    f.write(c)
                    sha.update(c)
            return True, "ok", None, destino.stat().st_size, sha.hexdigest()

        except requests.exceptions.Timeout:
            ultimo_motivo = f"timeout intento {intento}/{REINTENTOS}"
        except requests.exceptions.RequestException as e:
            ultimo_motivo = f"error red: {type(e).__name__}: {e}"

        if intento < REINTENTOS:
            time.sleep(PAUSA_REINTENTO * intento)

    return False, "error_red", ultimo_motivo, 0, None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--excel", required=True)
    ap.add_argument("--workers", type=int, default=MAX_WORKERS_DEFAULT)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--sin-fecha", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--equipo", default=socket.gethostname())
    args = ap.parse_args()

    excel_path = Path(args.excel)
    if not excel_path.exists():
        print(f"[FALLO] No existe el Excel: {excel_path}")
        sys.exit(1)

    print(f"[1/6] Leyendo Excel: {excel_path}")
    df = pd.read_excel(excel_path)
    print(f"  Filas totales: {len(df)}")

    if args.limit and args.limit > 0:
        df = df.head(args.limit)

    cols_norm = {_normalizar_col(c): c for c in df.columns}
    def col(n): return cols_norm.get(_normalizar_col(n))

    c_fecha = col(COLS_ESPERADAS["fecha"])
    c_fact  = col(COLS_ESPERADAS["nro_factura"])
    c_razon = col(COLS_ESPERADAS["razon_social"])
    c_imp_f = col(COLS_ESPERADAS["importe_facturado"])
    c_imp_p = col(COLS_ESPERADAS["importe_pagado"])
    c_c21   = col(COLS_ESPERADAS["c21"])
    c_mes   = col(COLS_ESPERADAS["mes"])

    if not c_fecha or not c_fact:
        print("[FALLO] Faltan columnas FECHA o N° DE FACTURA")
        sys.exit(1)

    carpeta_destino = FACTURAS_BASE / date.today().isoformat()
    carpeta_destino.mkdir(parents=True, exist_ok=True)

    print(f"\n[2/6] Conectando a .102 (abefac / cliente_fac)...")
    try:
        conn_fac = psycopg2.connect(**_pg_facturas())
        print(f"  ✅ Conexión OK")
    except Exception as e:
        print(f"[FALLO] No se pudo conectar a .102: {type(e).__name__}: {e}")
        sys.exit(1)

    filas = []
    sin_url = 0
    invalidas = 0

    for idx, fila in df.iterrows():
        try:
            nro = str(int(float(fila[c_fact]))).strip()
        except Exception:
            invalidas += 1
            continue
        fecha = _parse_fecha(fila[c_fecha])
        if fecha is None and not args.sin_fecha:
            invalidas += 1
            continue

        c21_raw = fila[c_c21] if c_c21 else None
        if isinstance(c21_raw, float) and pd.isna(c21_raw):
            c21_raw = None

        dev, perc, sec = extraer_c21_componentes(c21_raw)

        registro = {
            "fila_excel": int(idx) + 2,
            "archivo_excel": excel_path.name,
            "fecha_excel": fecha,
            "nro_factura": nro,
            "razon_social": str(fila[c_razon]) if c_razon and pd.notna(fila[c_razon]) else None,
            "importe_facturado": float(fila[c_imp_f]) if c_imp_f and pd.notna(fila[c_imp_f]) else None,
            "importe_pagado": float(fila[c_imp_p]) if c_imp_p and pd.notna(fila[c_imp_p]) else None,
            "nro_c21_raw": str(c21_raw) if c21_raw is not None else None,
            "nro_c21_devengado": dev,
            "nro_c21_percibido": perc,
            "nro_c21_sec": sec,
            "mes_excel": int(fila[c_mes]) if c_mes and pd.notna(fila[c_mes]) else None,
            "equipo_origen": args.equipo,
            "url_pdf": None,
            "archivo_local": None,
            "hash_sha256": None,
            "tamano_bytes": None,
            "estado_descarga": "pendiente",
            "motivo_fallo": None,
        }

        try:
            url = buscar_url_factura(conn_fac, int(nro), fecha)
        except Exception as e:
            registro["estado_descarga"] = "error_db_facturas"
            registro["motivo_fallo"] = f"{type(e).__name__}: {e}"
            filas.append(registro)
            continue

        if not url:
            registro["estado_descarga"] = "sin_url_db"
            sin_url += 1
        else:
            registro["url_pdf"] = url

        filas.append(registro)

    conn_fac.close()
    con_url = sum(1 for f in filas if f["url_pdf"])
    print(f"  Con URL:                {con_url}")
    print(f"  Sin URL en fac.factura: {sin_url}")
    print(f"  Filas inválidas:        {invalidas}")

    print(f"\n[2.5/6] Consultando existentes en .61...")
    try:
        conn_sigep = psycopg2.connect(**_pg_sigep())
    except Exception as e:
        print(f"[FALLO] No se pudo conectar a .61: {type(e).__name__}: {e}")
        sys.exit(1)

    existentes = set()
    with conn_sigep.cursor() as cur:
        for reg in filas:
            if reg["url_pdf"] is None:
                continue
            cur.execute("""
                SELECT 1 FROM sigep_rep.facturas_excel
                WHERE nro_factura = %s AND fecha_excel = %s AND nro_c21_raw IS NOT DISTINCT FROM %s
                LIMIT 1
            """, (reg["nro_factura"], reg["fecha_excel"], reg["nro_c21_raw"]))
            if cur.fetchone():
                existentes.add((reg["nro_factura"], reg["fecha_excel"], reg["nro_c21_raw"]))
                reg["estado_descarga"] = "ya_existia"

    print(f"  Ya cargadas previamente: {len(existentes)}")
    print(f"  Nuevas a descargar:     {sum(1 for f in filas if f['url_pdf']) - len(existentes)}")

    a_descargar = [
        f for f in filas
        if f["url_pdf"] and (f["nro_factura"], f["fecha_excel"], f["nro_c21_raw"]) not in existentes
    ]

    if args.dry_run:
        print(f"\n[DRY-RUN] Se descargarían {len(a_descargar)} PDFs. No se carga a DB.")
        return

    print(f"\n[3/6] Descargando {len(a_descargar)} PDFs con {args.workers} hilos...")
    def _worker(reg):
        destino = carpeta_destino / f"{reg['nro_factura']}.pdf"
        ok, estado, motivo, tamano, sha = descargar_pdf(reg["url_pdf"], destino)
        reg["estado_descarga"] = estado
        reg["motivo_fallo"] = motivo
        reg["tamano_bytes"] = tamano or None
        reg["hash_sha256"] = sha
        reg["archivo_local"] = str(destino) if ok else None
        return reg

    procesadas = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futuros = [pool.submit(_worker, reg) for reg in a_descargar]
        for fut in as_completed(futuros):
            reg = fut.result()
            procesadas += 1
            icono = "✅" if reg["estado_descarga"] == "ok" else "❌"
            print(f"  [{procesadas}/{len(a_descargar)}] {icono} {reg['nro_factura']}: {reg['estado_descarga']}")

    print(f"\n[4/6] Cargando {len(filas)} filas a sigep_rep.facturas_excel (.61)...")
    INSERT_SQL_SKIP = """
        INSERT INTO sigep_rep.facturas_excel (
            fecha_excel, nro_factura, razon_social,
            importe_facturado, importe_pagado,
            nro_c21_raw, nro_c21_devengado, nro_c21_percibido, nro_c21_sec,
            mes_excel,
            url_pdf, archivo_local, hash_sha256, tamano_bytes,
            estado_descarga, motivo_fallo,
            fila_excel, archivo_excel, equipo_origen
        ) VALUES (
            %s, %s, %s, %s, %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s, %s, %s,
            %s, %s, %s
        )
        ON CONFLICT (nro_factura, fecha_excel, (COALESCE(nro_c21_raw, ''))) DO NOTHING
    """
    nuevos = omitidos = fallos = 0
    with conn_sigep.cursor() as cur:
        for i, reg in enumerate(filas):
            try:
                cur.execute(INSERT_SQL_SKIP, (
                    reg["fecha_excel"], reg["nro_factura"], reg["razon_social"],
                    reg["importe_facturado"], reg["importe_pagado"],
                    reg["nro_c21_raw"], reg["nro_c21_devengado"], reg["nro_c21_percibido"], reg["nro_c21_sec"],
                    reg["mes_excel"],
                    reg["url_pdf"], reg["archivo_local"], reg["hash_sha256"], reg["tamano_bytes"],
                    reg["estado_descarga"], reg["motivo_fallo"],
                    reg["fila_excel"], reg["archivo_excel"], reg["equipo_origen"],
                ))
                if cur.rowcount > 0:
                    nuevos += 1
                else:
                    omitidos += 1
            except Exception as e:
                fallos += 1
                if fallos <= 5:
                    print(f"  [FALLO fila {reg['fila_excel']}] {type(e).__name__}: {e}")
            if (i + 1) % 500 == 0:
                conn_sigep.commit()
                print(f"  ...{i+1}/{len(filas)}")
        conn_sigep.commit()
    conn_sigep.close()

    print(f"  Nuevos insertados: {nuevos}")
    print(f"  Omitidos (ya existían): {omitidos}")
    print(f"  Fallidos: {fallos}")