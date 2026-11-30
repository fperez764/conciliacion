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
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async getMaster(fechaIni: string, fechaFin: string, page: number = 1, limit: number = 20) {
    const offset = (page - 1) * limit;

    // 1. Contar el total de C-21 que cumplen la condición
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

    // 2. Traer solo los registros de la página actual
    const data = await this.ds.query(
      `
      SELECT 
        f.nro_c21_raw,
        f.nro_c21_devengado,
        MAX(f.nro_c21_percibido)                    AS nro_c21_percibido,
        MAX(f.nro_c21_sec)                          AS nro_c21_sec,
        COUNT(*)                                    AS total_facturas,
        COUNT(*) FILTER (WHERE f.estado_descarga = 'ok')  AS facturas_ok,
        COUNT(*) FILTER (WHERE f.estado_descarga <> 'ok') AS facturas_con_error,
        SUM(f.importe_facturado)::numeric(18,2)     AS monto_facturado,
        SUM(f.importe_pagado)::numeric(18,2)        AS monto_pagado,
        MAX(t.id)                                   AS transaccion_id,
        MAX(t.total_monto)::numeric(18,2)           AS monto_c21,
        MAX(t.estado_doc)                           AS estado_doc,
        MAX(t.fecha_elaboracion)                    AS fecha_elaboracion,
        COUNT(DISTINCT d.id)                        AS documentos_count
      FROM sigep_rep.facturas_excel f
      LEFT JOIN sigep_rep.transacciones t 
          ON t.nro_devengado = f.nro_c21_devengado
        AND EXTRACT(YEAR FROM t.fecha_elaboracion) = EXTRACT(YEAR FROM f.fecha_excel)
      LEFT JOIN sigep_rep.documentos d 
          ON d.transaccion_id = t.id AND d.tipo = 'general'
      WHERE f.fecha_excel BETWEEN $1 AND $2
        AND f.nro_c21_raw IS NOT NULL
        AND f.nro_c21_devengado IS NOT NULL
      GROUP BY f.nro_c21_raw, f.nro_c21_devengado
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
        d.ruta_local  AS documento_ruta,
        d.hash_sha256 AS documento_hash,
        t.estado_doc,
        t.id          AS transaccion_id
      FROM sigep_rep.facturas_excel f
      LEFT JOIN sigep_rep.transacciones t 
          ON t.nro_devengado = f.nro_c21_devengado
         AND EXTRACT(YEAR FROM t.fecha_elaboracion) = EXTRACT(YEAR FROM f.fecha_excel)
      LEFT JOIN sigep_rep.documentos d 
          ON d.transaccion_id = t.id AND d.tipo = 'general'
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
}