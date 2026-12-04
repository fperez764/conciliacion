"""
13_cargar_actual.py
Lee descargas/<fecha>/resumen_descarga.json y lo carga en PostgreSQL.
"""
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

import keyring

from loader import Loader


def _pg_config():
    import os
    from pathlib import Path
    
    password = os.getenv("DB_PASS")
    
    if not password:
        try:
            import keyring
            password = keyring.get_password("postgresql", "clave")
        except Exception:
            pass
            
        if not password:
            env_path = Path(__file__).parent / ".env"
            if env_path.exists():
                for line in env_path.read_text().splitlines():
                    if line.startswith("PG_SIGEP_PASSWORD="):
                        password = line.split("=", 1)[1].strip()
                        break
                        
    if not password:
        raise RuntimeError("No se encontró password.")
        
    return {
        "host": os.getenv("DB_HOST", "192.168.238.61"),
        "port": int(os.getenv("DB_PORT", "5432")),
        "dbname": os.getenv("DB_NAME", "gestion"),
        "user": os.getenv("DB_USER", "sigep_user"),
        "password": password,
        "sslmode": "require",
        "connect_timeout": 10,
        "options": "-c search_path=sigep_rep,public",
    }


def cargar_desde_json(fecha: str, equipo: str = "PC-UBU-SIGEP"):
    ruta = Path("descargas") / fecha
    json_path = ruta / "resumen_descarga.json"
    if not json_path.exists():
        print(f"No existe: {json_path}")
        return {"ok": False, "error": "sin resumen_descarga.json"}

    data = json.loads(json_path.read_text(encoding="utf-8"))

    # Convertir a lista si es un solo objeto (compatibilidad)
    if isinstance(data, dict):
        data = [data]

    loader = Loader(
        pg_config=_pg_config(),
        cola_path=Path("cola_local.db"),
        equipo=equipo,
    )

    loader.reintentar_pendientes()

    total_ejecuciones = 0
    total_tx_global = 0
    total_doc_global = 0

    for item in data:
        print(f"\nProcesando devengado: {item.get('devengado')}")
        
        ejec_id = loader.crear_ejecucion(
            fecha_proceso=item["fecha"],
            devengado_filtro=item["devengado"],
        )
        if not ejec_id:
            continue

        total_tx = 0
        total_doc = 0
        tx_id_ultimo = None

        for ind in item.get("individuales", []):
            if ind["estado"] != "ok":
                print(f"[skip] fila {ind['fila']}: {ind['estado']}")
                continue

            tx_id = loader.cargar_transaccion(
                ejecucion_id=ejec_id,
                campos_listado=ind["campos_listado"],
                campos_detalle=ind["campos_detalle"],
                devengado_filtro=item["devengado"],
            )
            if tx_id:
                total_tx += 1
                tx_id_ultimo = tx_id
                ruta_pdf = Path(ind["archivo"])
                if ruta_pdf.exists():
                    loader.cargar_documento(tx_id, ruta_pdf, tipo="individual")
                    total_doc += 1

        if item.get("general") and tx_id_ultimo:
            general_path = Path(item["general"])
            if general_path.exists():
                loader.cargar_documento(tx_id_ultimo, general_path, tipo="general")
                total_doc += 1

        loader.cerrar_ejecucion(ejec_id, "exitoso", total_tx, total_doc)
        total_ejecuciones += 1
        total_tx_global += total_tx
        total_doc_global += total_doc

    print(f"\n=== RESUMEN CARGA GLOBAL ===")
    print(f"  Ejecuciones:   {total_ejecuciones}")
    print(f"  Transacciones: {total_tx_global}")
    print(f"  Documentos:    {total_doc_global}")

    return {
        "ok": True,
        "ejecuciones": total_ejecuciones,
        "transacciones": total_tx_global,
        "documentos": total_doc_global,
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--fecha", default=datetime.now().strftime("%Y-%m-%d"))
    ap.add_argument("--equipo", default="PC-UBU-SIGEP")
    args = ap.parse_args()
    r = cargar_desde_json(args.fecha, args.equipo)
    sys.exit(0 if r["ok"] else 1)