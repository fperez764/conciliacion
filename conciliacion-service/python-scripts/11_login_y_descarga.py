"""
11_login_y_descarga.py
Login SIGEP + extracción de datos + descarga del PDF general del C-21.
"""
import argparse
import asyncio
import json
import random
import sys
import unicodedata
from datetime import datetime
from pathlib import Path
import os

import keyring
import psycopg2
from playwright.async_api import async_playwright, TimeoutError as PWTimeout

OUT = Path("recon_salida"); OUT.mkdir(exist_ok=True)
stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
URL_LOGIN = "https://sigep.gob.bo/rsseguridad/login.html"

def normalizar(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return ' '.join(s.lower().split())

async def shot(page, nombre):
    try:
        p = OUT / f"{stamp}_{nombre}.png"
        await page.screenshot(path=str(p), full_page=True)
    except Exception:
        pass

async def pausa(min_s=1.0, max_s=2.5):
    await asyncio.sleep(random.uniform(min_s, max_s))

async def login_sigep(page):
    usuario = os.getenv("SIGEP_USUARIO")
    clave = os.getenv("SIGEP_CLAVE")

    if not usuario or not clave:
        def _get(k_keyring, k_env):
            try:
                v = keyring.get_password("sigep", k_keyring)
                if v: return v
            except Exception: pass
            env_path = Path(__file__).parent / ".env"
            if env_path.exists():
                for line in env_path.read_text().splitlines():
                    if line.startswith(f"{k_env}="):
                        return line.split("=", 1)[1].strip()
            return None
        usuario = usuario or _get("usuario", "SIGEP_USUARIO")
        clave = clave or _get("clave", "SIGEP_CLAVE")

    if not usuario or not clave:
        raise RuntimeError("Credenciales SIGEP no encontradas en variables de entorno, keyring ni .env")

    print(f"  [login] Iniciando sesión para {usuario}")
    await page.goto(URL_LOGIN, wait_until="networkidle", timeout=45000)
    
    try:
        await page.wait_for_selector('form#login', timeout=30000)
    except Exception as e:
        print("  [ERROR] No se encontró el formulario de login. Tomando captura...")
        await page.screenshot(path="/app/error_login.png")
        raise e

    await page.wait_for_timeout(1000)
    await page.fill('input[name="user"]', usuario)
    await page.fill('input[name="pasw"]', clave)
    await page.keyboard.press("Tab")
    await page.wait_for_timeout(500)

    try:
        await page.click('form#login button[type="submit"]', timeout=5000)
    except Exception:
        await page.evaluate("() => document.querySelector('form#login').requestSubmit()")

    print(f"  [login] enviado, esperando redirects OAuth2...")
    resultado = "timeout"
    for i in range(60):
        await page.wait_for_timeout(1000)
        cur = page.url
        if "/faces/" in cur or "jspx" in cur.lower():
            resultado = "adf"; break
        if "changepass" in cur:
            resultado = "requiere_cambio_clave"; break
        if "error=" in cur or "invalid" in cur.lower():
            resultado = "oauth_error"; break

    if resultado != "adf":
        if resultado == "requiere_cambio_clave":
            raise RuntimeError("El SIGEP exige cambiar la contraseña. Por favor, ingresa manualmente, cambia la clave y actualiza el .env")
        await page.screenshot(path="/app/error_redirect.png")
        raise RuntimeError(f"Login falló: {resultado}. URL: {page.url}")

    for i in range(20):
        await page.wait_for_timeout(1000)
        sk = await page.evaluate("() => { for (const k of Object.keys(localStorage)) { if (k.startsWith('oracle.adfinternal.view.rich.sessionKey_')) return k; } return null; }")
        if sk: break

async def info_menuitem(page, texto):
    obj_norm = normalizar(texto)
    return await page.evaluate(f"""
        () => {{
            const objetivo = {json.dumps(obj_norm)};
            const norm = s => (s || '').normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/\\s+/g, ' ').trim();
            for (const tr of document.querySelectorAll('[role=menuitem]')) {{
                const r = tr.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0)) continue;
                const txt = norm(tr.innerText);
                if (txt !== objetivo && !txt.startsWith(objetivo)) continue;
                const a = tr.querySelector('a');
                const t = a || tr;
                const ra = t.getBoundingClientRect();
                return {{ id: tr.id, x: Math.round(ra.x + ra.width/2), y: Math.round(ra.y + ra.height/2) }};
            }}
            return null;
        }}
    """)

async def esperar_hijo(page, texto_hijo, timeout_ms=3000):
    obj_norm = normalizar(texto_hijo)
    intentos = max(1, timeout_ms // 150)
    for _ in range(intentos):
        ok = await page.evaluate(f"""
            () => {{
                const objetivo = {json.dumps(obj_norm)};
                const norm = s => (s || '').normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/\\s+/g, ' ').trim();
                for (const tr of document.querySelectorAll('[role=menuitem]')) {{
                    const r = tr.getBoundingClientRect();
                    if (!(r.width > 0 && r.height > 0)) continue;
                    if (norm(tr.innerText).includes(objetivo)) return true;
                }}
                return false;
            }}
        """)
        if ok: return True
        await page.wait_for_timeout(150)
    return False

async def abrir_padre(page, texto_padre, texto_hijo):
    info = await info_menuitem(page, texto_padre)
    if not info: return False
    await page.mouse.move(info['x'] - 30, info['y'], steps=3)
    await page.wait_for_timeout(80)
    await page.mouse.move(info['x'], info['y'], steps=5)
    if not await esperar_hijo(page, texto_hijo, timeout_ms=2500): return False
    hijo = await info_menuitem(page, texto_hijo)
    if hijo:
        await page.mouse.move(hijo['x'], hijo['y'], steps=2)
        await page.wait_for_timeout(200)
    return True

async def click_hoja(page, texto):
    info = await info_menuitem(page, texto)
    if not info: return False
    await page.mouse.click(info['x'], info['y'])
    return True

async def navegar_al_reporte(page):
    try:
        await page.locator('[role=menuitem]:visible').filter(has_text="CONSULTAS DEL SIGEP").first.click(timeout=5000)
        await page.wait_for_timeout(900)
    except Exception: return False
    if not await abrir_padre(page, "Recursos", "Comprobantes de Ejecucion de Recursos"): return False
    if not await abrir_padre(page, "Comprobantes de Ejecucion de Recursos", "Consulta de documentos con Imputacion"): return False
    if not await click_hoja(page, "Consulta de documentos con Imputacion"): return False
    for _ in range(30):
        await page.wait_for_timeout(1000)
        if "SrecRecursosCiplist" in page.url:
            await page.wait_for_timeout(1000)
            return True
    return False

async def marcar_estado_todo(page):
    v = await page.evaluate("() => document.getElementById('pt1:queryId:val00::content')?.value || ''")
    if v and 'todo' in v.lower(): return True
    try:
        await page.locator('[id="pt1:queryId:val00::content"]').click(timeout=5000)
        await page.wait_for_timeout(1500)
        cand = await page.evaluate("""
            () => {
                const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
                const out = [];
                for (const el of document.querySelectorAll('label, span, td, div, a')) {
                    if (el.children.length > 2) continue;
                    if (norm(el.textContent) !== 'Todo') continue;
                    if (el.closest('[role=menuitem], [role=menu], [role=menubar]')) continue;
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    out.push({x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2)});
                }
                return out;
            }
        """)
        if cand:
            await page.mouse.click(cand[0]['x'], cand[0]['y'])
            await page.wait_for_timeout(2000)
        await page.keyboard.press("Escape")
        await page.wait_for_timeout(1500)
        return True
    except Exception: return False

async def aplicar_devengado(page, valor):
    try:
        inp = page.locator('[id="pt1:queryId:val20::content"]')
        await inp.click()
        await inp.fill(valor)
        await page.keyboard.press("Tab")
        await page.wait_for_timeout(1500)
        return (await inp.input_value()) == valor
    except Exception: return False

async def click_buscar_y_detectar_tabla(page):
    try:
        await page.locator('[id="pt1:queryId::search"]').click(timeout=10000)
        await page.wait_for_timeout(500)
    except Exception: return None

    return await page.evaluate(r"""() => {
        const consultar = document.querySelector('a[title="Consultar"]');
        if (!consultar) return null;
        const t = consultar.closest('table');
        if (!t) return null;
        t.setAttribute('data-sigep-results', '1');
        const filas = [...t.querySelectorAll('tbody tr, tr')].filter(tr => tr.querySelector('a[title="Consultar"]'));
        return { num_filas: filas.length };
    }""")

async def descargar_general(page, ruta_base, fecha, devengado):
    destino = ruta_base / "general" / f"{devengado}_REjecRecC21CIP_{fecha}.pdf"
    destino.parent.mkdir(parents=True, exist_ok=True)
    for sel in ['#pt1\\:pt_ctb_pdf', 'img[title="Exportar Pdf"]', 'div[title="Exportar Pdf"]']:
        loc = page.locator(sel).first
        if await loc.count() > 0:
            try:
                async with page.expect_download(timeout=120000) as dl:
                    await loc.click(timeout=15000)
                d = await dl.value
                await d.save_as(destino)
                print(f"  [general]  {destino.name}")
                return destino
            except Exception as e:
                print(f"  [general]  {e}")
                return None
    return None

async def extraer_campos_detalle(page):
    return await page.evaluate(r"""() => {
        const norm = s => (s || '').replace(/\s+/g, ' ').trim();
        const out = {};
        const elementos = [...document.querySelectorAll('input, select, textarea')];
        for (const el of elementos) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue;
            if (el.type === 'hidden') continue;
            let label = null;
            if (el.id) {
                const lab = document.querySelector(`label[for="${el.id}"]`);
                if (lab) label = norm(lab.innerText);
            }
            if (!label) {
                let p = el.parentElement;
                for (let i = 0; i < 3 && p; i++, p = p.parentElement) {
                    const lab = p.querySelector(':scope > label');
                    if (lab) { label = norm(lab.innerText); break; }
                }
            }
            if (!label) {
                let prev = el.previousElementSibling;
                for (let i = 0; i < 4 && prev; i++) {
                    if (prev.tagName === 'LABEL' && norm(prev.innerText).length > 0) {
                        label = norm(prev.innerText); break;
                    }
                    prev = prev.previousElementSibling;
                }
            }
            if (!label && el.closest('td')) {
                const td = el.closest('td');
                const tds = [...td.parentElement.querySelectorAll('td')];
                const idx = tds.indexOf(td);
                if (idx > 0) {
                    const anterior = tds[idx - 1];
                    if (anterior && norm(anterior.innerText).length < 60) {
                        label = norm(anterior.innerText);
                    }
                }
            }
            if (!label) continue;
            let valor = '';
            if (el.tagName === 'SELECT') valor = el.options[el.selectedIndex]?.text?.trim() || el.value;
            else if (el.type === 'checkbox' || el.type === 'radio') valor = el.checked ? 'Sí' : 'No';
            else valor = el.value;
            let key = label, i = 2;
            while (out[key] !== undefined) { key = `${label}_${i}`; i++; }
            out[key] = valor;
        }
        const textoCompleto = document.body.innerText;
        const match = textoCompleto.match(/TOTAL\s+DOCUMENTO\s*:?\s*([\d.,]+)/i);
        if (match && match[1]) {
            out['Total Monto:'] = match[1];
        }
        out['_titulo_pantalla'] = norm(document.querySelector('h1, .Titulo, [class*="titulo"]')?.innerText || '');
        out['_url'] = location.href;
        return out;
    }""")

async def extraer_datos_tabla(page, ctx, ruta_base, devengado):
    resultados = []
    filas = await page.evaluate(r"""() => {
        const t = document.querySelector('[data-sigep-results="1"]');
        if (!t) return [];
        return [...t.querySelectorAll('tbody tr, tr')]
            .filter(tr => tr.querySelector('a[title="Consultar"]'))
            .map((tr, i) => ({idx: i, campos: [...tr.querySelectorAll('td')].map(td => td.innerText.trim())}));
    }""")

    print(f"  [transacciones] Extrayendo datos de {len(filas)} fila(s)...")
    CAMPOS = ["opciones","entidad","dir_adm","nro_devengado","nro_percibido","sec","dev","per",
              "estado","tipo_doc","sistema","medio_percepcion","total","fecha_elaboracion","resumen"]

    for i, f in enumerate(filas):
        registro = {}
        for j, v in enumerate(f['campos']):
            k = CAMPOS[j] if j < len(CAMPOS) else f"col_{j}"
            registro[k] = v
        
        try:
            loc = page.locator('[data-sigep-results="1"] a[title="Consultar"]').nth(i)
            if await loc.count() > 0:
                await loc.click(timeout=10000, force=True)
                await page.wait_for_function("() => document.body.innerText.includes('DOCUMENTO')", timeout=20000)
                await page.wait_for_timeout(500)
                
                campos_detalle = await extraer_campos_detalle(page)
                
                resultados.append({
                    "fila": i+1, 
                    "archivo": None,
                    "estado": "ok", 
                    "campos_listado": registro, 
                    "campos_detalle": campos_detalle
                })
                print(f"     fila {i+1} extraída")
                
                if i < len(filas) - 1:
                    await page.go_back(timeout=10000)
                    await page.wait_for_timeout(3000)
        except Exception as e:
            print(f"     Error extrayendo fila {i+1}: {e}")
            resultados.append({"fila": i+1, "archivo": None, "estado": "error_extraccion", "campos_listado": registro, "campos_detalle": {}})
            try: await page.go_back(timeout=5000)
            except: pass

    return resultados

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--devengado", default=None)
    ap.add_argument("--fecha-inicial", default=None)
    ap.add_argument("--fecha-final", default=None)
    ap.add_argument("--fecha", default=datetime.now().strftime("%Y-%m-%d"))
    ap.add_argument("--retry", action="store_true")
    args = ap.parse_args()

    devengados = []
    if args.devengado:
        devengados = [args.devengado]
    
    # 👇 MODIFICACIÓN: El reintento ahora también filtra por fechas
    elif args.retry:
        if not args.fecha_inicial or not args.fecha_final:
            print("[FALLO] Se requiere rango de fechas para reintentar.")
            sys.exit(1)
            
        print(f"Buscando C-21 pendientes de descarga entre {args.fecha_inicial} y {args.fecha_final} en la BD...")
        try:
            conn = psycopg2.connect(
                host=os.getenv("DB_HOST", "192.168.238.61"), 
                port=os.getenv("DB_PORT", "5432"), 
                dbname=os.getenv("DB_NAME", "gestion"), 
                user=os.getenv("DB_USER", "sigep_user"), 
                password=os.getenv("DB_PASS", keyring.get_password("postgresql", "clave")),
                sslmode="require"
            )
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT DISTINCT f.nro_c21_devengado 
                    FROM sigep_rep.facturas_excel f
                    LEFT JOIN sigep_rep.transacciones t ON t.nro_devengado = f.nro_c21_devengado
                    LEFT JOIN sigep_rep.documentos d ON d.transaccion_id = t.id AND d.tipo = 'general'
                    WHERE d.id IS NULL
                      AND f.nro_c21_devengado IS NOT NULL
                      AND f.fecha_excel BETWEEN %s AND %s
                """, (args.fecha_inicial, args.fecha_final))
                devengados = [row[0] for row in cur.fetchall()]
            conn.close()
            print(f"  Se encontraron {len(devengados)} C-21 pendientes para este rango.")
        except Exception as e:
            print(f"Error conectando a BD: {e}")
            sys.exit(1)
            
    elif args.fecha_inicial and args.fecha_final:
        print(f"Buscando C-21 entre {args.fecha_inicial} y {args.fecha_final} en la BD...")
        try:
            conn = psycopg2.connect(
                host=os.getenv("DB_HOST", "192.168.238.61"), 
                port=os.getenv("DB_PORT", "5432"), 
                dbname=os.getenv("DB_NAME", "gestion"), 
                user=os.getenv("DB_USER", "sigep_user"), 
                password=os.getenv("DB_PASS", keyring.get_password("postgresql", "clave")),
                sslmode="require"
            )
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT DISTINCT nro_c21_devengado 
                    FROM sigep_rep.facturas_excel 
                    WHERE fecha_excel BETWEEN %s AND %s 
                    AND nro_c21_devengado IS NOT NULL
                """, (args.fecha_inicial, args.fecha_final))
                devengados = [row[0] for row in cur.fetchall()]
            conn.close()
        except Exception as e:
            print(f"Error conectando a BD: {e}")
            sys.exit(1)

    if not devengados:
        print("No hay devengados para procesar.")
        return

    print(f"Se encontraron {len(devengados)} devengados para procesar.")
    ruta_base = Path("descargas") / args.fecha
    ruta_base.mkdir(parents=True, exist_ok=True)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True, 
            executable_path='/usr/bin/chromium',
            args=['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
        )
        ctx = await browser.new_context(
            viewport={"width": 1600, "height": 900}, 
            accept_downloads=True,
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
        page = await ctx.new_page()

        resultados_totales = []

        try:
            print("[1/5] Login SIGEP")
            await login_sigep(page)

            for i, dev in enumerate(devengados):
                print(f"\n=== PROCESANDO DEVENGADO {i+1}/{len(devengados)}: {dev} ===")
                try:
                    print("[2/5] Navegando al reporte")
                    if not await navegar_al_reporte(page):
                        print(f"[FALLO] Navegación falló para {dev}")
                        continue

                    if not await marcar_estado_todo(page): continue
                    if not await aplicar_devengado(page, dev): continue

                    print(f"[4/5] Buscar")
                    tabla = await click_buscar_y_detectar_tabla(page)
                    if not tabla or tabla['num_filas'] == 0:
                        print(f"Sin resultados para {dev}")
                        continue

                    print(f"[5/5] Extrayendo datos y descargando general")
                    
                    individuales = await extraer_datos_tabla(page, ctx, ruta_base, dev)
                    general = await descargar_general(page, ruta_base, args.fecha, dev)

                    resultados_totales.append({
                        "fecha": args.fecha,
                        "devengado": dev,
                        "general": str(general) if general else None,
                        "filas_encontradas": tabla['num_filas'],
                        "individuales": individuales,
                    })
                    
                    json_path = ruta_base / "resumen_descarga.json"
                    json_path.write_text(json.dumps(resultados_totales, indent=2, ensure_ascii=False), encoding="utf-8")
                    print(f"  [JSON] Progreso guardado en {json_path}")

                    await pausa(2, 4)

                except Exception as e_dev:
                    print(f"[ERROR] Falló el devengado {dev}: {e_dev}")
                    json_path = ruta_base / "resumen_descarga.json"
                    json_path.write_text(json.dumps(resultados_totales, indent=2, ensure_ascii=False), encoding="utf-8")
                    continue

            print(f"\n Proceso completado. Total devengados procesados: {len(resultados_totales)}")
            await browser.close()

        except Exception as e:
            print(f"\n[ERROR GLOBAL] {e}")
            if resultados_totales:
                json_path = ruta_base / "resumen_descarga.json"
                json_path.write_text(json.dumps(resultados_totales, indent=2, ensure_ascii=False), encoding="utf-8")
                print(f"  [JSON] Guardado de emergencia en {json_path}")
            try: await browser.close()
            except Exception: pass

if __name__ == "__main__":
    asyncio.run(main())