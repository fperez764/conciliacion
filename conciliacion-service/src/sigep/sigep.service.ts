import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { spawn } from 'child_process';
import { PDFDocument } from 'pdf-lib';
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';

export interface C21MasterRow {
  nro_c21_raw: string;
  nro_c21_devengado: string;
  nro_c21_percibido: string | null;
  nro_c21_sec: string | null;
  total_facturas: string;
  facturas_ok: string;
  facturas_con_error: string;
  monto_facturado: string | null;
  monto_pagado: string | null;
  transaccion_id: string | null;
  monto_c21: string | null;
  estado_doc: string | null;
  fecha_elaboracion: string | null;
  documentos_count: string;
  documento_ruta: string | null;
}

export interface FacturaDetalleRow {
  id: string;
  nro_factura: string;
  fecha_excel: string;
  razon_social: string | null;
  importe_facturado: string | null;
  importe_pagado: string | null;
  estado_descarga: string;
  motivo_fallo: string | null;
  url_pdf: string | null;
  archivo_local: string | null;
  fila_excel: number | null;
  archivo_excel: string | null;
  nro_c21_raw: string;
  nro_c21_devengado: string;
  nro_c21_percibido: string | null;
  nro_c21_sec: string | null;
  mes_excel: number | null;
  documento_ruta: string | null;
  documento_hash: string | null;
  estado_doc: string | null;
  transaccion_id: string | null;
}

@Injectable()
export class SigepService {
  private descargaEstado = { enProceso: false, mensaje: 'Inactivo' };

  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async getMaster(fechaIni: string, fechaFin: string, page: number = 1, limit: number = 20) {
    const offset = (page - 1) * limit;

    // 1. Contamos los C-21 basándonos en el Excel en el rango de fechas
    const countRes = await this.ds.query(
      `
      SELECT COUNT(*) FROM (
        SELECT DISTINCT nro_c21_raw, nro_c21_devengado
        FROM sigep_rep.facturas_excel
        WHERE fecha_excel BETWEEN $1 AND $2
          AND nro_c21_raw IS NOT NULL
          AND nro_c21_devengado IS NOT NULL
      ) AS sub
      `,
      [fechaIni, fechaFin],
    );
    const total = parseInt(countRes[0].count, 10);

    // 2. Obtenemos los datos aplicando la misma lógica
    const data = await this.ds.query(
      `
      WITH c21_en_rango AS (
        -- A. Buscamos los devengados que tengan AL MENOS UNA factura en el rango de fechas
        SELECT DISTINCT nro_c21_raw, nro_c21_devengado
        FROM sigep_rep.facturas_excel
        WHERE fecha_excel BETWEEN $1 AND $2
          AND nro_c21_raw IS NOT NULL
          AND nro_c21_devengado IS NOT NULL
      ),
      sumas_totales AS (
        -- B. Sumamos TODAS las facturas de esos devengados (sin importar si la fecha cruza el rango)
        SELECT 
          f.nro_c21_raw, 
          f.nro_c21_devengado,
          COUNT(*) AS total_facturas,
          COUNT(*) FILTER (WHERE f.estado_descarga = 'ok') AS facturas_ok,
          COUNT(*) FILTER (WHERE f.estado_descarga <> 'ok') AS facturas_con_error,
          SUM(f.importe_facturado)::numeric(18,2) AS monto_facturado,
          SUM(f.importe_pagado)::numeric(18,2) AS monto_pagado
        FROM sigep_rep.facturas_excel f
        JOIN c21_en_rango r 
          ON f.nro_c21_raw = r.nro_c21_raw 
         AND f.nro_c21_devengado = r.nro_c21_devengado
        GROUP BY f.nro_c21_raw, f.nro_c21_devengado
      )
      -- C. Armamos el resultado final
      SELECT 
        f.nro_c21_raw,
        f.nro_c21_devengado,
        f.total_facturas,
        f.facturas_ok,
        f.facturas_con_error,
        f.monto_facturado,
        f.monto_pagado,
        t.id AS transaccion_id,
        COALESCE(NULLIF(t.total_monto, 0), NULLIF(t.total_bs, 0), 0) AS monto_c21,
        t.estado_doc,
        t.fecha_elaboracion,
        COALESCE((
          SELECT COUNT(*)::int 
          FROM sigep_rep.documentos d 
          WHERE d.transaccion_id = t.id AND d.tipo = 'general'
        ), 0) AS documentos_count,
        (
          SELECT CONCAT('/descargas/', SUBSTRING(d.ruta_local, POSITION('descargas/' IN d.ruta_local) + 10))
          FROM sigep_rep.documentos d
          WHERE d.transaccion_id = t.id AND d.tipo = 'general'
          LIMIT 1
        ) AS documento_ruta
      FROM sumas_totales f
      
      -- 👇 USAMOS LEFT JOIN LATERAL PARA QUE EL C-21 SE MUESTRE AUNQUE NO SE HAYA DESCARGADO AÚN
      LEFT JOIN LATERAL (
        SELECT id, total_monto, total_bs, estado_doc, fecha_elaboracion
        FROM sigep_rep.transacciones
        WHERE nro_devengado = f.nro_c21_devengado
        LIMIT 1
      ) t ON true
      
      ORDER BY NULLIF(regexp_replace(f.nro_c21_devengado, '\\D', '', 'g'), '')::numeric NULLS LAST,
               f.nro_c21_raw
      LIMIT $3 OFFSET $4
      `,
      [fechaIni, fechaFin, limit, offset],
    );

    return { data, total, page, limit };
  }

  async getDetalle(
    nroC21Raw: string,
    nroC21Dev: string,
  ): Promise<FacturaDetalleRow[]> {
    const rows: FacturaDetalleRow[] = await this.ds.query(
      `
      SELECT 
        f.id, f.nro_factura, f.fecha_excel, f.razon_social,
        f.importe_facturado, f.importe_pagado,
        f.estado_descarga, f.motivo_fallo, f.url_pdf, f.archivo_local,
        f.fila_excel, f.archivo_excel,
        f.nro_c21_raw, f.nro_c21_devengado, f.nro_c21_percibido,
        f.nro_c21_sec, f.mes_excel,
        t.estado_doc,
        t.id AS transaccion_id,
        (
          SELECT CONCAT('/descargas/', SUBSTRING(d.ruta_local, POSITION('descargas/' IN d.ruta_local) + 10))
          FROM sigep_rep.documentos d
          WHERE d.transaccion_id = t.id AND d.tipo = 'general'
          LIMIT 1
        ) AS documento_ruta,
        (
          SELECT d.hash_sha256
          FROM sigep_rep.documentos d
          WHERE d.transaccion_id = t.id AND d.tipo = 'general'
          LIMIT 1
        ) AS documento_hash
      FROM sigep_rep.facturas_excel f
      LEFT JOIN LATERAL (
        SELECT t.id, t.estado_doc
        FROM sigep_rep.transacciones t 
        WHERE t.nro_devengado = f.nro_c21_devengado
          AND EXTRACT(YEAR FROM t.fecha_elaboracion) = EXTRACT(YEAR FROM f.fecha_excel)
        LIMIT 1
      ) t ON true
      WHERE f.nro_c21_raw = $1
        AND f.nro_c21_devengado = $2
      ORDER BY f.fecha_excel, f.nro_factura
      `,
      [nroC21Raw, nroC21Dev],
    );
    if (rows.length === 0) {
      throw new NotFoundException(`No hay facturas para C-21 ${nroC21Raw}`);
    }
    return rows;
  }

  async descargarDocumentos(fechaIni: string, fechaFin: string) {
    if (this.descargaEstado.enProceso) {
      return { status: 'error', message: 'Ya hay un proceso de descarga en curso.' };
    }
    this.descargaEstado = { enProceso: true, mensaje: 'Descargando desde SIGEP...' };
    const comando = `python3 /app/python-scripts/11_login_y_descarga.py --fecha-inicial ${fechaIni} --fecha-final ${fechaFin} --fecha ${new Date().toISOString().split('T')[0]} && python3 /app/python-scripts/13_cargar_actual.py --fecha ${new Date().toISOString().split('T')[0]}`;
    const child = spawn('sh', ['-c', comando]);
    child.stdout.on('data', (data) => console.log(`[Python SIGEP]: ${data.toString()}`));
    child.stderr.on('data', (data) => console.error(`[Python Error]: ${data.toString()}`));
    child.on('close', (code) => {
      this.descargaEstado = { enProceso: false, mensaje: code === 0 ? 'Proceso completado exitosamente.' : 'Error en la descarga.' };
    });
    return { status: 'processing', message: 'Proceso iniciado.' };
  }

  //  MODIFICADO: Ahora recibe fechas
  async reintentarDescargas(fechaIni: string, fechaFin: string) {
    if (this.descargaEstado.enProceso) {
      return { status: 'error', message: 'Ya hay un proceso de descarga en curso.' };
    }
    this.descargaEstado = { enProceso: true, mensaje: 'Reintentando descargas fallidas...' };
    
    // Se pasan las fechas al script en modo --retry
    const comando = `python3 /app/python-scripts/11_login_y_descarga.py --retry --fecha-inicial ${fechaIni} --fecha-final ${fechaFin} --fecha ${new Date().toISOString().split('T')[0]} && python3 /app/python-scripts/13_cargar_actual.py --fecha ${new Date().toISOString().split('T')[0]}`;
    
    const child = spawn('sh', ['-c', comando]);
    child.stdout.on('data', (data) => console.log(`[Python SIGEP]: ${data.toString()}`));
    child.stderr.on('data', (data) => console.error(`[Python Error]: ${data.toString()}`));
    child.on('close', (code) => {
      this.descargaEstado = { enProceso: false, mensaje: code === 0 ? 'Reintento completado.' : 'Error en el reintento.' };
    });
    return { status: 'processing', message: 'Reintento iniciado.' };
  }

  getEstadoDescarga() {
    return this.descargaEstado;
  }

  async unificarPdfs(nroC21Raw: string, nroC21Dev: string, fechaIni: string, fechaFin: string) {
    const mergedPdf = await PDFDocument.create();
    let hasPages = false;

    const generalDoc = await this.ds.query(
      `SELECT d.ruta_local FROM sigep_rep.transacciones t
       JOIN sigep_rep.documentos d ON d.transaccion_id = t.id AND d.tipo = 'general'
       WHERE t.nro_devengado = $1 LIMIT 1`, 
      [nroC21Dev]
    );

    if (generalDoc.length > 0 && fs.existsSync(generalDoc[0].ruta_local)) {
      const pdfBytes = fs.readFileSync(generalDoc[0].ruta_local);
      const pdf = await PDFDocument.load(pdfBytes);
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
      hasPages = true;
    }

    const facturas = await this.ds.query(
      `SELECT url_pdf FROM sigep_rep.facturas_excel
       WHERE nro_c21_raw = $1 AND nro_c21_devengado = $2
       AND fecha_excel BETWEEN $3 AND $4 AND url_pdf IS NOT NULL`, 
      [nroC21Raw, nroC21Dev, fechaIni, fechaFin]
    );

    for (const f of facturas) {
      try {
        const response = await axios.get(f.url_pdf, { responseType: 'arraybuffer', timeout: 10000 });
        const pdfBytes = response.data;
        const pdf = await PDFDocument.load(pdfBytes);
        const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
        copiedPages.forEach((page) => mergedPdf.addPage(page));
        hasPages = true;
      } catch (err) {
        console.error(`No se pudo descargar el PDF de la factura: ${f.url_pdf}`, err.message);
      }
    }

    if (!hasPages) {
      throw new NotFoundException('No se encontraron archivos PDF para unificar.');
    }

    const pdfBytes = await mergedPdf.save();
    const outputDir = '/app/descargas/unificados';
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    
    const safeName = `${nroC21Raw}_${nroC21Dev}_unificado.pdf`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const outputPath = path.join(outputDir, safeName);
    fs.writeFileSync(outputPath, pdfBytes);

    return { url: `/descargas/unificados/${safeName}` };
  }

  async descargarFacturasDesdeExcel(filePath: string) {
    if (this.descargaEstado.enProceso) {
      return { status: 'error', message: 'Ya hay un proceso de descarga en curso.' };
    }
    this.descargaEstado = { enProceso: true, mensaje: 'Descargando facturas desde el Excel...' };
    
    // Lanzamos el script 15 pasándole la ruta del archivo subido
    const comando = `python3 /app/python-scripts/15_descargar_facturas.py --excel ${filePath} --workers 3`;
    
    const child = spawn('sh', ['-c', comando]);
    child.stdout.on('data', (data) => console.log(`[Python Facturas]: ${data.toString()}`));
    child.stderr.on('data', (data) => console.error(`[Python Facturas Error]: ${data.toString()}`));
    
    child.on('close', (code) => {
      this.descargaEstado = { enProceso: false, mensaje: code === 0 ? 'Facturas del Excel procesadas.' : 'Error al procesar el Excel.' };
      // Opcional: Borrar el archivo subido después de procesarlo
      // import * as fs from 'fs'; if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    });
    
    return { status: 'processing', message: 'Procesando Excel e iniciando descarga...' };
  }

}