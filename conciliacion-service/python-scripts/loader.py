"""
loader.py — Carga idempotente en PostgreSQL (esquema sigep_rep).
Si la base no está disponible, encola en SQLite local y reintenta.
"""
import hashlib
import json
import sqlite3
from datetime import datetime
from pathlib import Path

import psycopg2
from psycopg2.extras import Json


def _parse_date(s):
    if not s:
        return None
    try:
        return datetime.strptime(s, "%d/%m/%Y").date()
    except Exception:
        return None


def _parse_float(s):
    if not s:
        return None
    try:
        return float(str(s).replace(",", ""))
    except Exception:
        return None


class Loader:
    def __init__(self, pg_config, cola_path, equipo):
        self.pg_config = pg_config
        self.cola_path = Path(cola_path)
        self.equipo = equipo
        self._init_cola()

    # ----------------------------------------------------------
    # Cola SQLite (SIN prefijo sigep_rep., SQLite no tiene schemas)
    # ----------------------------------------------------------
    def _init_cola(self):
        self.cola_path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.cola_path) as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS pendientes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    tipo TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    intentos INTEGER DEFAULT 0
                )
            """)

    def _encolar(self, tipo, payload):
        with sqlite3.connect(self.cola_path) as conn:
            conn.execute(
                "INSERT INTO pendientes (tipo, payload) VALUES (?, ?)",
                (tipo, json.dumps(payload, default=str, ensure_ascii=False)),
            )
        print(f"[cola] {tipo} encolado")

    def reintentar_pendientes(self):
        if not self.cola_path.exists():
            return
        with sqlite3.connect(self.cola_path) as conn:
            rows = conn.execute(
                "SELECT id, tipo, payload FROM pendientes ORDER BY id"
            ).fetchall()
        for rid, tipo, payload in rows:
            try:
                data = json.loads(payload)
                if tipo == "transaccion":
                    self.cargar_transaccion(
                        data["ejecucion_id"],
                        data["campos_listado"],
                        data["campos_detalle"],
                        data["devengado_filtro"],
                    )
                elif tipo == "documento":
                    self.cargar_documento(
                        data["transaccion_id"],
                        Path(data["ruta_local"]),
                        data["tipo"],
                    )
                with sqlite3.connect(self.cola_path) as conn:
                    conn.execute("DELETE FROM pendientes WHERE id = ?", (rid,))
            except Exception as e:
                print(f"[cola] Falló reintento {rid}: {e}")

    # ----------------------------------------------------------
    # Conexión PostgreSQL
    # ----------------------------------------------------------
    def _conectar(self):
        try:
            return psycopg2.connect(**self.pg_config)
        except Exception as e:
            print(f"[pg] No se pudo conectar: {e}")
            return None

    # ----------------------------------------------------------
    # Ejecuciones
    # ----------------------------------------------------------
    def crear_ejecucion(self, fecha_proceso, devengado_filtro):
        conn = self._conectar()
        if conn is None:
            return None
        try:
            with conn.cursor() as cur:
                # Cerrar huérfanas (mismo equipo, en_curso, más de 1 hora)
                cur.execute("""
                    UPDATE sigep_rep.ejecuciones
                    SET estado = 'fallido', fin = now(),
                        detalle = detalle || '{"motivo": "huérfana"}'::jsonb
                    WHERE equipo_origen = %s
                    AND estado = 'en_curso'
                    AND inicio < now() - INTERVAL '1 hour'
                """, (self.equipo,))
                if cur.rowcount:
                    print(f"[pg] Cerradas {cur.rowcount} ejecuciones huérfanas")

                cur.execute("""
                    INSERT INTO sigep_rep.ejecuciones
                        (equipo_origen, fecha_proceso, devengado_filtro, inicio, estado)
                    VALUES (%s, %s, %s, now(), 'en_curso')
                    RETURNING id
                """, (self.equipo, fecha_proceso, devengado_filtro))
                eid = cur.fetchone()[0]
            conn.commit()
            print(f"[pg] Ejecución creada: id={eid}")
            return eid
        except Exception as e:
            conn.rollback()
            print(f"[pg] Error creando ejecución: {e}")
            return None
        finally:
            conn.close()

    def cerrar_ejecucion(self, ejecucion_id, estado, total_tx=0, total_doc=0):
        conn = self._conectar()
        if conn is None:
            return
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    UPDATE sigep_rep.ejecuciones
                    SET fin = now(), estado = %s,
                        total_transacciones = %s, total_documentos = %s
                    WHERE id = %s
                """, (estado, total_tx, total_doc, ejecucion_id))
            conn.commit()
        except Exception as e:
            conn.rollback()
            print(f"[pg] Error cerrando ejecución: {e}")
        finally:
            conn.close()

    # ----------------------------------------------------------
    # Transacciones (38 columnas = 38 placeholders)
    # ----------------------------------------------------------
    def cargar_transaccion(self, ejecucion_id, campos_listado, campos_detalle, devengado_filtro):
        cl = campos_listado
        cd = campos_detalle

        id_tx = f"{cl.get('entidad')}-{cl.get('dir_adm')}-{cl.get('nro_devengado')}-{cl.get('nro_percibido')}-{cl.get('sec')}"
        extras = {k: v for k, v in cl.items() if k.startswith("col_")}

        conn = self._conectar()
        if conn is None:
            self._encolar("transaccion", {
                "ejecucion_id": ejecucion_id,
                "campos_listado": cl,
                "campos_detalle": cd,
                "devengado_filtro": devengado_filtro,
            })
            return None

        try:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO sigep_rep.transacciones (
                        id_transaccion, ejecucion_id,
                        entidad, dir_adm, nro_devengado, nro_percibido, sec,
                        estado_doc, tipo_doc, sistema, medio_percepcion,
                        total_bs, fecha_elaboracion, resumen,
                        tipo_documento, tipo_registro, documento_respaldo,
                        fecha_documento_respaldo, devengado_check, percibido_check,
                        medio_percepcion_det, numero, fecha_elaboracion_det,
                        otros_financiadores, sisin, sigade, moneda, compra_venta,
                        tipo_cambio, fecha_tipo_cambio, total_monto,
                        fecha_verificacion, fecha_desverificacion, fecha_aprobacion,
                        presupuestario, extra_listado,
                        equipo_origen, devengado_filtro
                    ) VALUES (
                        %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s,
                        %s, %s
                    )
                    ON CONFLICT (id_transaccion) DO UPDATE SET
                        estado_doc = EXCLUDED.estado_doc,
                        total_bs = EXCLUDED.total_bs,
                        total_monto = EXCLUDED.total_monto,
                        extra_listado = sigep_rep.transacciones.extra_listado || EXCLUDED.extra_listado,
                        equipo_origen = EXCLUDED.equipo_origen,
                        actualizado_en = now()
                    RETURNING id
                """, (
                    id_tx, ejecucion_id,
                    cl.get('entidad'), cl.get('dir_adm'), cl.get('nro_devengado'),
                    cl.get('nro_percibido'), cl.get('sec'),
                    cl.get('estado'), cl.get('tipo_doc'), cl.get('sistema'),
                    cl.get('medio_percepcion'),
                    _parse_float(cl.get('total')),
                    _parse_date(cl.get('fecha_elaboracion')),
                    cl.get('resumen'),
                    cd.get('Tipo de Documento (Requerido)'),
                    cd.get('Tipo de Registro (Requerido)'),
                    cd.get('Documento de Respaldo (Requerido)'),
                    _parse_date(cd.get('Fecha Documento respaldo (Requerido)')),
                    cd.get('Devengado') == 'Sí',
                    cd.get('Percibido:_2') == 'Sí',
                    cd.get('Medio de Percepcion (Requerido)'),
                    cd.get('Numero (Requerido)'),
                    _parse_date(cd.get('Fecha de Elaboracion (Requerido)')),
                    cd.get('Otros Financiadores'),
                    cd.get('Sisin'), cd.get('Sigade'),
                    cd.get('Monedas (Requerido)'),
                    cd.get('Compra Venta (Requerido)'),
                    _parse_float(cd.get('Tipo de Cambio (Requerido)')),
                    _parse_date(cd.get('Fecha de Tipo de Cambio')),
                    _parse_float(cd.get('Total Monto:')),
                    _parse_date(cd.get('Fecha de Verificación:')),
                    _parse_date(cd.get('Fecha de Desverificación:')),
                    _parse_date(cd.get('Fecha Aprobación')),
                    cl.get('col_19'),
                    Json(extras),
                    self.equipo, devengado_filtro,
                ))
                tx_id = cur.fetchone()[0]
            conn.commit()
            print(f"[pg] Transacción cargada: id={tx_id} ({id_tx})")
            return tx_id
        except Exception as e:
            conn.rollback()
            print(f"[pg] Error cargando transacción: {type(e).__name__}: {e}")
            self._encolar("transaccion", {
                "ejecucion_id": ejecucion_id,
                "campos_listado": cl,
                "campos_detalle": cd,
                "devengado_filtro": devengado_filtro,
            })
            return None
        finally:
            conn.close()

    # ----------------------------------------------------------
    # Documentos
    # ----------------------------------------------------------
    def cargar_documento(self, transaccion_id, ruta_pdf: Path, tipo: str):
        if not ruta_pdf.exists():
            print(f"[doc] No existe: {ruta_pdf}")
            return None

        contenido = ruta_pdf.read_bytes()
        hash_sha = hashlib.sha256(contenido).hexdigest()
        tamano = len(contenido)

        conn = self._conectar()
        if conn is None:
            self._encolar("documento", {
                "transaccion_id": transaccion_id,
                "ruta_local": str(ruta_pdf),
                "tipo": tipo,
                "hash": hash_sha,
                "tamano": tamano,
            })
            return None

        try:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO sigep_rep.documentos
                        (transaccion_id, tipo, ruta_local, hash_sha256, tamano_bytes, equipo_origen)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (transaccion_id, tipo, hash_sha256) DO NOTHING
                    RETURNING id
                """, (transaccion_id, tipo, str(ruta_pdf), hash_sha, tamano, self.equipo))
                row = cur.fetchone()
            conn.commit()
            if row:
                print(f"[pg] Documento cargado: id={row[0]} ({tipo}: {ruta_pdf.name})")
                return row[0]
            else:
                print(f"[pg] Documento ya existía (skip): {ruta_pdf.name}")
                return None
        except Exception as e:
            conn.rollback()
            print(f"[pg] Error cargando documento: {type(e).__name__}: {e}")
            self._encolar("documento", {
                "transaccion_id": transaccion_id,
                "ruta_local": str(ruta_pdf),
                "tipo": tipo,
                "hash": hash_sha,
                "tamano": tamano,
            })
            return None
        finally:
            conn.close()