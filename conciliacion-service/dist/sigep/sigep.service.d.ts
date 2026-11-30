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
export declare class SigepService {
    private readonly ds;
    constructor(ds: DataSource);
    getMaster(fechaIni: string, fechaFin: string): Promise<C21MasterRow[]>;
    getDetalle(nroC21Raw: string, nroC21Dev: string, fechaIni: string, fechaFin: string): Promise<FacturaDetalleRow[]>;
}
