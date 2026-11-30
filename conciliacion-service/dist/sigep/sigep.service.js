"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SigepService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
let SigepService = class SigepService {
    constructor(ds) {
        this.ds = ds;
    }
    async getMaster(fechaIni, fechaFin) {
        return this.ds.query(`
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
      `, [fechaIni, fechaFin]);
    }
    async getDetalle(nroC21Raw, nroC21Dev, fechaIni, fechaFin) {
        const rows = await this.ds.query(`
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
      `, [nroC21Raw, nroC21Dev, fechaIni, fechaFin]);
        if (rows.length === 0) {
            throw new common_1.NotFoundException(`No hay facturas para C-21 ${nroC21Raw} en el rango`);
        }
        return rows;
    }
};
exports.SigepService = SigepService;
exports.SigepService = SigepService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource])
], SigepService);
//# sourceMappingURL=sigep.service.js.map