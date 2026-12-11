"""
11_login_y_descarga.py
Login SIGEP + descarga C-21 en UN SOLO proceso Playwright.
Elimina el problema del storage_state no reutilizable entre procesos.
"""
import psycopg2
import argparse
import asyncio
import json
import random
import sys
import unicodedata
from datetime import datetime
from pathlib import Path

import keyring
from playwright.async_api import async_playwright, TimeoutError as PWTimeout

OUT = Path("recon_salida"); OUT.mkdir(exist_ok=True)
stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
URL_LOGIN = "https://sigep.gob.bo/rsseguridad/login.html"
URL_INICIO = "https://sigep.gob.bo/seguridad/faces/inicio.jspx"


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


# ============================================================
# LOGIN
# ============================================================
async def login_sigep(page):
    import os
    from pathlib import Path

    def _get(k_keyring, k_env):
        try:
            v = keyring.get_password("sigep", k_keyring)
            if v:
                return v
        except Exception:
            pass
        # fallback .env
        env_path = Path(__file__).parent / ".env"
        if env_path.exists():
            for line in env_path.read_text().splitlines():
                if line.startswith(f"{k_env}="):
                    return line.split("=", 1)[1].strip()
        return None

    usuario = _get("usuario", "SIGEP_USUARIO")
    clave = _get("clave", "SIGEP_CLAVE")
    if not usuario or not clave:
        raise RuntimeError("Credenciales SIGEP no encontradas en keyring ni en .env")

    print(f"  [login] usuario={usuario}")
    await page.goto(URL_LOGIN, wait_until="domcontentloaded", timeout=30000)
    await page.wait_for_selector('form#login', timeout=15000)
    await page.wait_for_timeout(1200)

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
        if "error=" in cur or "invalid" in cur.lower():
            resultado = "oauth_error"; break

    if resultado != "adf":
        raise RuntimeError(f"Login falló: {resultado}. URL: {page.url}")

    for i in range(20):
        await page.wait_for_timeout(1000)
        sk = await page.evaluate("""
            () => {
                for (const k of Object.keys(localStorage)) {
                    if (k.startsWith('oracle.adfinternal.view.rich.sessionKey_')) return k;
                }
                return null;
            }
        """)
        if sk:
            print(f"  [login] sessionKey OK tras {i+1}s")
            break

    print(f"  [login] URL post-login: {page.url[:100]}")


# ============================================================
# MENÚ
# ============================================================
async def info_menuitem(page, texto):
    obj_norm = normalizar(texto)
    return await page.evaluate(f"""
        () => {{
            const objetivo = {json.dumps(obj_norm)};
            const norm = s => (s || '').normalize('NFKD')
                .replace(/[\\u0300-\\u036f]/g, '')
                .toLowerCase().replace(/\\s+/g, ' ').trim();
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
                const norm = s => (s || '').normalize('NFKD')
                    .replace(/[\\u0300-\\u036f]/g, '')
                    .toLowerCase().replace(/\\s+/g, ' ').trim();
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
    print("  [nav] al reporte")
    try:
        await page.locator('[role=menuitem]:visible').filter(has_text="CONSULTAS DEL SIGEP").first.click(timeout=5000)
        await page.wait_for_timeout(900)
    except Exception: return False
    if not await abrir_padre(page, "Recursos", "Comprobantes de Ejecucion de Recursos"): return False
    if not await abrir_padre(page, "Comprobantes de Ejecucion de Recursos",
                             "Consulta de documentos con Imputacion"): return False
    if not await click_hoja(page, "Consulta de documentos con Imputacion"): return False
    for _ in range(30):
        await page.wait_for_timeout(1000)
        if "SrecRecursosCiplist" in page.url:
            print(f"  [nav] ✅ reporte cargado")
            await page.wait_for_timeout(1000)
            return True
    return False


# ============================================================
# FILTROS
# ============================================================
async def marcar_estado_todo(page):
    print("  [filtro] Estado = Todo")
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
        v = await page.evaluate("() => document.getElementById('pt1:queryId:val00::content')?.value || ''")
        return v and 'todo' in v.lower()
    except Exception:
        return False


async def aplicar_devengado(page, valor):
    print(f"  [filtro] Devengado = {valor}")
    try:
        inp = page.locator('[id="pt1:queryId:val20::content"]')
        await inp.click()
        await inp.fill(valor)
        await page.keyboard.press("Tab")
        await page.wait_for_timeout(1500)
        return (await inp.input_value()) == valor
    except Exception:
        return False


async def click_buscar_y_detectar_tabla(page):
    print("  [buscar]")
    try:
        await page.locator('[id="pt1:queryId::search"]').click(timeout=10000)
        await page.wait_for_timeout(500)
    except Exception:
        return None

    tabla = await page.evaluate(r"""() => {
        const consultar = document.querySelector('a[title="Consultar"]');
        if (!consultar) return null;
        const t = consultar.closest('table');
        if (!t) return null;
        t.setAttribute('data-sigep-results', '1');
        const filas = [...t.querySelectorAll('tbody tr, tr')].filter(tr => tr.querySelector('a[title="Consultar"]'));
        return {
            num_filas: filas.length,
            primera: filas.length > 0 ? [...filas[0].querySelectorAll('td')].map(td => td.innerText.trim()) : []
        };
    }""")
    if tabla:
        print(f"  [buscar] ✅ {tabla['num_filas']} fila(s)")
    return tabla


# ============================================================
# DESCARGAS
# ============================================================
async def descargar_general(page, ruta_base, fecha, devengado):
    print(f"  [general] descargando")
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
                print(f"  [general] ✅ {destino.name}")
                return destino
            except Exception as e:
                print(f"  [general] ❌ {e}")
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
        out['_titulo_pantalla'] = norm(document.querySelector('h1, .Titulo, [class*="titulo"]')?.innerText || '');
        out['_url'] = location.href;
        return out;
    }""")


async def descargar_desde_detalle(page, ctx, idx, destino):
    try:
        loc = page.locator('[data-sigep-results="1"] a[title="Consultar"]').nth(idx)
        if await loc.count() == 0: return False, "no_link", {}
        await loc.click(timeout=10000, force=True)
    except Exception as e:
        return False, f"click_error: {e}", {}

    try:
        await page.wait_for_function(
            "() => document.body.innerText.includes('DOCUMENTO')",
            timeout=20000,
        )
        await page.wait_for_timeout(500)
    except PWTimeout:
        return False, "detalle_timeout", {}

    campos = await extraer_campos_detalle(page)

    boton = None
    for sel in ['img[title="PDF"]:visible', 'img[title*="PDF" i]:visible',
                'img[alt*="PDF" i]:visible']:
        loc = page.locator(sel).first
        if await loc.count() > 0:
            boton = loc; break

    if not boton:
        return False, "no_pdf_button", campos

    try:
        async with page.expect_download(timeout=20000) as dl:
            await boton.click(timeout=10000, force=True)
        download = await dl.value
        await download.save_as(destino)
        return True, "download", campos
    except Exception as e:
        return False, f"download_error: {e}", campos


async def descargar_individuales(page, ctx, ruta_base, devengado, dry_run=False):
    individuales_dir = ruta_base / "individuales"
    individuales_dir.mkdir(parents=True, exist_ok=True)
    resultados = []

    filas = await page.evaluate(r"""() => {
        const t = document.querySelector('[data-sigep-results="1"]');
        if (!t) return [];
        return [...t.querySelectorAll('tbody tr, tr')]
            .filter(tr => tr.querySelector('a[title="Consultar"]'))
            .map((tr, i) => ({idx: i, campos: [...tr.querySelectorAll('td')].map(td => td.innerText.trim())}));
    }""")

    print(f"  [individuales] {len(filas)} fila(s) con Consultar")
    CAMPOS = ["opciones","entidad","dir_adm","nro_devengado","nro_percibido","sec","dev","per",
              "estado","tipo_doc","sistema","medio_percepcion","total","fecha_elaboracion","resumen"]

    for i, f in enumerate(filas):
        registro = {}
        for j, v in enumerate(f['campos']):
            k = CAMPOS[j] if j < len(CAMPOS) else f"col_{j}"
            registro[k] = v
        print(f"  [individuales] fila {i+1}: dev={registro.get('nro_devengado','')} total={registro.get('total','')}")

        if dry_run:
            resultados.append({"fila": i+1, "estado": "dry_run", "campos_listado": registro, "campos_detalle": {}})
            continue

        destino = individuales_dir / f"{devengado}_{i+1:03d}.pdf"
        ok, motivo, campos = await descargar_desde_detalle(page, ctx, i, destino)
        if ok:
            print(f"    ✅ {destino.name}")
            resultados.append({"fila": i+1, "archivo": str(destino), "estado": "ok",
                               "campos_listado": registro, "campos_detalle": campos})
            await pausa(1.5, 3.0)
        else:
            print(f"    ❌ {motivo}")
            resultados.append({"fila": i+1, "archivo": None, "estado": motivo,
                               "campos_listado": registro, "campos_detalle": campos})

        if i < len(filas) - 1:
            try:
                await page.go_back(timeout=10000)
                await page.wait_for_timeout(3000)
            except Exception:
                pass

    return resultados


# ============================================================
# MAIN
# ============================================================
async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--devengado", default=None)
    ap.add_argument("--fecha-inicial", default=None)
    ap.add_argument("--fecha-final", default=None)
    ap.add_argument("--fecha", default=datetime.now().strftime("%Y-%m-%d"))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    # 1. Determinar qué devengados vamos a descargar
    devengados_a_procesar = []
    if args.devengado:
        devengados_a_procesar = [args.devengado]
    elif args.fecha_inicial and args.fecha_final:
        print(f"Buscando C-21 entre {args.fecha_inicial} y {args.fecha_final} en la BD...")
        # Conexión a la base de datos (usando las credenciales de tu otro script)
        conn = psycopg2.connect(
            host="192.168.238.61", port=5432, dbname="gestion", 
            user="sigep_user", password=keyring.get_password("postgresql", "clave"),
            sslmode="require"
        )
        with conn.cursor() as cur:
            cur.execute("""
                SELECT DISTINCT nro_c21_devengado 
                FROM sigep_rep.facturas_excel 
                WHERE fecha_excel BETWEEN %s AND %s 
                AND nro_c21_devengado IS NOT NULL
            """, (args.fecha_inicial, args.fecha_final))
            devengados_a_procesar = [row[0] for row in cur.fetchall()]
        conn.close()
    
    if not devengados_a_procesar:
        print("No hay devengados para descargar en este rango.")
        return

    ruta_base = Path("descargas") / args.fecha

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True, 
            executable_path='/usr/bin/chromium-browser'
        )
        ctx = await browser.new_context(
            viewport={"width": 1600, "height": 900},
            accept_downloads=True,
        )
        page = await ctx.new_page()
        page.on("framenavigated",
                lambda f: print(f"  [nav] {f.url[:110]}") if f == page.main_frame else None)

        try:
            print(f"\n[1/5] Login SIGEP")
            await login_sigep(page)

            print(f"\n[2/5] Navegando al reporte")
            if not await navegar_al_reporte(page):
                print("[FALLO] Navegación falló")
                await browser.close()
                sys.exit(1)

            print(f"\n[3/5] Aplicando filtros")
            if not await marcar_estado_todo(page):
                print("[FALLO] Estado=Todo")
                await browser.close()
                sys.exit(1)
            if not await aplicar_devengado(page, args.devengado):
                print("[FALLO] Devengado")
                await browser.close()
                sys.exit(1)

            print(f"\n[4/5] Buscar")
            tabla = await click_buscar_y_detectar_tabla(page)
            if not tabla or tabla['num_filas'] == 0:
                print("[FALLO] Sin resultados")
                await browser.close()
                sys.exit(1)

            print(f"\n[5/5] Descargando")
            general = None
            individuales = []

            if not args.dry_run:
                general = await descargar_general(page, ruta_base, args.fecha, args.devengado)
                await pausa(2, 4)
            # individuales = await descargar_individuales(page, ctx, ruta_base, args.devengado, dry_run=args.dry_run)

            resumen = {
                "fecha": args.fecha,
                "devengado": args.devengado,
                "general": str(general) if general else None,
                "filas_encontradas": tabla['num_filas'],
                "individuales_ok": sum(1 for r in individuales if r["estado"] == "ok"),
                "individuales_fallidos": sum(1 for r in individuales if r["estado"] not in ("ok", "dry_run")),
                "individuales": individuales,
            }
            ruta_base.mkdir(parents=True, exist_ok=True)
            (ruta_base / "resumen_descarga.json").write_text(
                json.dumps(resumen, indent=2, ensure_ascii=False), encoding="utf-8"
            )
            print(f"\n=== RESUMEN ===")
            print(f"  General: {'OK' if general else 'FALLÓ'}")
            print(f"  Individuales OK: {resumen['individuales_ok']}")

            await page.wait_for_timeout(3000)
            await browser.close()

        except Exception as e:
            print(f"\n[ERROR] {e}")
            import traceback; traceback.print_exc()
            try: await browser.close()
            except Exception: pass
            sys.exit(1)

if __name__ == "__main__":
    asyncio.run(main())