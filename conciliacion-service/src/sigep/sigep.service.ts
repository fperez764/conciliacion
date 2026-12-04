import { spawn } from 'child_process';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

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

    const countRes = await this.ds.query(
      `
      SELECT COUNT(*) FROM (
        SELECT f.nro_c21_raw, f.nro_c21_devengado
        FROM sigep_rep.facturas_excel f
        WHERE f.fecha_excel BETWEEN $1 AND $2
          AND f.nro_c21_raw IS NOT NULL
          AND f.nro_c21_devengado IS NOT NULL
        GROUP BY f.nro_c21_raw, f.nro_c21_devengado
      ) AS sub
      `,
      [fechaIni, fechaFin],
    );
    const total = parseInt(countRes[0].count, 10);

    const data = await this.ds.query(
      `
      SELECT 
        f.nro_c21_raw,
        f.nro_c21_devengado,
        f.total_facturas,
        f.facturas_ok,
        f.facturas_con_error,
        f.monto_facturado,
        f.monto_pagado,
        t.id AS transaccion_id,
        t.total_monto AS monto_c21,
        t.estado_doc,
        t.fecha_elaboracion,
        COALESCE(d.documentos_count, 0) AS documentos_count
      FROM (
        SELECT 
          nro_c21_raw,
          nro_c21_devengado,
          COUNT(*) AS total_facturas,
          COUNT(*) FILTER (WHERE estado_descarga = 'ok') AS facturas_ok,
          COUNT(*) FILTER (WHERE estado_descarga <> 'ok') AS facturas_con_error,
          SUM(importe_facturado)::numeric(18,2) AS monto_facturado,
          SUM(importe_pagado)::numeric(18,2) AS monto_pagado,
          MIN(fecha_excel) AS min_fecha_excel
        FROM sigep_rep.facturas_excel
        WHERE fecha_excel BETWEEN $1 AND $2
          AND nro_c21_raw IS NOT NULL
          AND nro_c21_devengado IS NOT NULL
        GROUP BY nro_c21_raw, nro_c21_devengado
      ) f
      LEFT JOIN LATERAL (
        SELECT t.id, t.total_monto, t.estado_doc, t.fecha_elaboracion
        FROM sigep_rep.transacciones t
        WHERE t.nro_devengado = f.nro_c21_devengado
          AND EXTRACT(YEAR FROM t.fecha_elaboracion) = EXTRACT(YEAR FROM f.min_fecha_excel)
        LIMIT 1
      ) t ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS documentos_count
        FROM sigep_rep.documentos d
        WHERE d.transaccion_id = t.id AND d.tipo = 'general'
      ) d ON true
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
    fechaIni: string,
    fechaFin: string,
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
          SELECT d.ruta_local 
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
        AND f.fecha_excel BETWEEN $3 AND $4
      ORDER BY f.fecha_excel, f.nro_factura
      `,
      [nroC21Raw, nroC21Dev, fechaIni, fechaFin],
    );
    if (rows.length === 0) {
      throw new NotFoundException(
        `No hay facturas para C-21 ${nroC21Raw} en el rango`,
      );
    }
    return rows;
  }

  async descargarDocumentos(fechaIni: string, fechaFin: string) {
    if (this.descargaEstado.enProceso) {
      return { status: 'error', message: 'Ya hay un proceso de descarga en curso.' };
    }

    this.descargaEstado = { enProceso: true, mensaje: 'Descargando desde SIGEP...' };

    const scriptDescarga = '/app/python-scripts/11_login_y_descarga.py';
    const scriptCarga = '/app/python-scripts/13_cargar_actual.py';
    const fechaHoy = new Date().toISOString().split('T')[0];

    const comando = `python3 ${scriptDescarga} --fecha-inicial ${fechaIni} --fecha-final ${fechaFin} --fecha ${fechaHoy} && python3 ${scriptCarga} --fecha ${fechaHoy}`;
    const child = spawn('sh', ['-c', comando]);

    child.stdout.on('data', (data) => console.log(`[Python SIGEP]: ${data.toString()}`));
    child.stderr.on('data', (data) => console.error(`[Python Error]: ${data.toString()}`));

    child.on('close', (code) => {
      console.log(`[Python] Proceso finalizado con código ${code}`);
      this.descargaEstado = { 
        enProceso: false, 
        mensaje: code === 0 ? 'Proceso completado exitosamente.' : 'Error en la descarga.' 
      };
    });

    return { status: 'processing', message: 'Proceso iniciado.' };
  }

  getEstadoDescarga() {
    return this.descargaEstado;
  }  
}