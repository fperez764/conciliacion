import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, FileText, ExternalLink, Loader2 } from 'lucide-react';
import {
  C21Master, FacturaDetalle,
  num, sigepApi,
} from '../services/sigepService';

const today = () => new Date().toISOString().slice(0, 10);
const firstOfMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
};

const fmtBs = (n: number) =>
  `Bs. ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ConciliacionSigepPage() {
  const [fechaIni, setFechaIni] = useState(firstOfMonth());
  const [fechaFin, setFechaFin] = useState(today());
  const [selected, setSelected] = useState<C21Master | null>(null);

  const { data: c21List = [], isLoading, isError, error } = useQuery({
    queryKey: ['sigep-c21', fechaIni, fechaFin],
    queryFn: () => sigepApi.listC21(fechaIni, fechaFin),
  });

  const selectedFinal = selected ?? c21List[0] ?? null;

  return (
    <div className="flex h-screen flex-col bg-gray-50">
      {/* Barra de filtros */}
      <header className="px-6 py-3 border-b bg-white flex items-end gap-3">
        <label className="text-xs">
          <span className="text-gray-600">Desde</span>
          <input
            type="date"
            value={fechaIni}
            onChange={(e) => setFechaIni(e.target.value)}
            className="block mt-1 px-3 py-1.5 border rounded text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="text-gray-600">Hasta</span>
          <input
            type="date"
            value={fechaFin}
            onChange={(e) => setFechaFin(e.target.value)}
            className="block mt-1 px-3 py-1.5 border rounded text-sm"
          />
        </label>
        <div className="flex-1" />
        <div className="text-xs text-gray-500">
          {isLoading ? 'Cargando…' : `${c21List.length} C-21 encontrados`}
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* MAESTRO */}
        <aside className="w-[420px] border-r bg-white flex flex-col">
          <div className="flex-1 overflow-y-auto">
            {isLoading && (
              <div className="flex items-center gap-2 p-4 text-sm text-gray-500">
                <Loader2 className="animate-spin" size={16} /> Consultando SIGEP…
              </div>
            )}
            {isError && (
              <div className="p-4 text-sm text-red-600">
                Error: {(error as Error).message}
              </div>
            )}
            {!isLoading && c21List.length === 0 && (
              <p className="p-4 text-sm text-gray-500">
                Sin C-21 en el rango seleccionado.
              </p>
            )}

            {c21List.map((c) => {
              const diff = num(c.monto_facturado) - num(c.monto_c21);
              const isSelected =
                selectedFinal?.nro_c21_raw === c.nro_c21_raw &&
                selectedFinal?.nro_c21_devengado === c.nro_c21_devengado;
              return (
                <button
                  key={`${c.nro_c21_raw}-${c.nro_c21_devengado}`}
                  onClick={() => setSelected(c)}
                  className={`w-full text-left px-4 py-3 border-b hover:bg-gray-50 ${
                    isSelected ? 'bg-blue-50 border-l-4 border-l-blue-600' : ''
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">
                        C-21 {c.nro_c21_raw}
                      </div>
                      <div className="text-xs text-gray-500">
                        Devengado {c.nro_c21_devengado}
                      </div>
                      <div className="text-xs text-gray-400 mt-1 flex items-center gap-2">
                        <span>{c.total_facturas} fact.</span>
                        {+c.facturas_con_error > 0 && (
                          <span className="text-amber-600">
                            · {c.facturas_con_error} sin PDF
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold font-mono">
                        {fmtBs(num(c.monto_facturado))}
                      </div>
                      <div className="text-[10px] text-gray-500 font-mono">
                        SIGEP: {fmtBs(num(c.monto_c21))}
                      </div>
                      {Math.abs(diff) > 0.01 ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 mt-1 inline-block">
                          Δ {fmtBs(diff)}
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-700 mt-1 inline-block">
                          Cuadra
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* DETALLE */}
        <main className="flex-1 overflow-y-auto p-6">
          {!selectedFinal ? (
            <EmptyState />
          ) : (
            <DetallePanel
              c21={selectedFinal}
              fechaIni={fechaIni}
              fechaFin={fechaFin}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function DetallePanel({
  c21, fechaIni, fechaFin,
}: { c21: C21Master; fechaIni: string; fechaFin: string }) {
  const { data: facturas = [], isLoading } = useQuery({
    queryKey: [
      'sigep-facturas',
      c21.nro_c21_raw,
      c21.nro_c21_devengado,
      fechaIni, fechaFin,
    ],
    queryFn: () =>
      sigepApi.listFacturas(
        c21.nro_c21_raw, c21.nro_c21_devengado, fechaIni, fechaFin,
      ),
  });

  const totals = useMemo(() => {
    const facturado = facturas.reduce((s, f) => s + num(f.importe_facturado), 0);
    const pagado = facturas.reduce((s, f) => s + num(f.importe_pagado), 0);
    const c21m = num(c21.monto_c21);
    return { facturado, pagado, c21m, diffC21: facturado - c21m };
  }, [facturas, c21.monto_c21]);

  return (
    <>
      <header className="mb-4">
        <h2 className="text-2xl font-bold">
          C-21 <span className="font-mono">{c21.nro_c21_raw}</span>
        </h2>
        <p className="text-sm text-gray-600">
          Devengado SIGEP <span className="font-mono">{c21.nro_c21_devengado}</span>
          {c21.fecha_elaboracion && ` · ${c21.fecha_elaboracion}`}
          {c21.estado_doc && ` · ${c21.estado_doc}`}
          {c21.transaccion_id
            ? ` · ${c21.documentos_count} doc(s) en SIGEP`
            : ' · ⚠ sin transacción SIGEP'}
        </p>
      </header>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Card label="Monto SIGEP (C-21)" value={fmtBs(totals.c21m)} tone="neutral" />
        <Card label="Facturado (Excel)" value={fmtBs(totals.facturado)} tone="neutral" />
        <Card label="Pagado (Excel)" value={fmtBs(totals.pagado)} tone="neutral" />
        <Card
          label="Diferencia"
          value={fmtBs(totals.diffC21)}
          tone={Math.abs(totals.diffC21) < 0.01 ? 'ok' : 'warn'}
        />
      </section>

      <section className="bg-white rounded-lg border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-3 py-2">Factura</th>
              <th className="px-3 py-2">Fecha</th>
              <th className="px-3 py-2">Razón Social</th>
              <th className="px-3 py-2 text-right">Facturado</th>
              <th className="px-3 py-2 text-right">Pagado</th>
              <th className="px-3 py-2">PDF</th>
              <th className="px-3 py-2">Doc SIGEP</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-gray-500">
                  Cargando facturas…
                </td>
              </tr>
            )}
            {!isLoading && facturas.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-gray-400">
                  Sin facturas
                </td>
              </tr>
            )}
            {facturas.map((f) => (
              <FilaFactura key={f.id} f={f} />
            ))}
          </tbody>
          {facturas.length > 0 && (
            <tfoot className="bg-gray-50 font-medium">
              <tr>
                <td colSpan={3} className="px-3 py-2 text-right">Totales</td>
                <td className="px-3 py-2 text-right font-mono">
                  {fmtBs(totals.facturado)}
                </td>
                <td className="px-3 py-2 text-right font-mono">
                  {fmtBs(totals.pagado)}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </section>
    </>
  );
}

function FilaFactura({ f }: { f: FacturaDetalle }) {
  const pdfOk = f.estado_descarga === 'ok';
  return (
    <tr className="border-t hover:bg-gray-50">
      <td className="px-3 py-2 font-mono text-xs">{f.nro_factura}</td>
      <td className="px-3 py-2 text-xs">{f.fecha_excel}</td>
      <td className="px-3 py-2 text-xs truncate max-w-[240px]">
        {f.razon_social ?? '—'}
      </td>
      <td className="px-3 py-2 text-right font-mono">
        {fmtBs(num(f.importe_facturado))}
      </td>
      <td className="px-3 py-2 text-right font-mono">
        {fmtBs(num(f.importe_pagado))}
      </td>
      <td className="px-3 py-2">
        {pdfOk ? (
          <a
            href={f.url_pdf ?? '#'}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
            title={f.archivo_local ?? ''}
          >
            <CheckCircle2 size={14} /> Ver
            <ExternalLink size={11} />
          </a>
        ) : (
          <span
            className="inline-flex items-center gap-1 text-xs text-amber-600"
            title={f.motivo_fallo ?? ''}
          >
            <AlertCircle size={14} />
            {f.estado_descarga}
          </span>
        )}
      </td>
      <td className="px-3 py-2 text-xs">
        {f.documento_ruta ? (
          <span className="inline-flex items-center gap-1 text-green-700">
            <FileText size={13} /> OK
          </span>
        ) : (
          <span className="text-gray-400">—</span>
        )}
      </td>
    </tr>
  );
}

function Card({
  label, value, tone,
}: { label: string; value: string; tone: 'ok' | 'warn' | 'neutral' }) {
  const bg =
    tone === 'ok' ? 'bg-green-50 border-green-200'
    : tone === 'warn' ? 'bg-amber-50 border-amber-200'
    : 'bg-white border-gray-200';
  return (
    <div className={`p-3 rounded-lg border ${bg}`}>
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className="text-lg font-semibold mt-1 font-mono">{value}</p>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-full flex items-center justify-center text-gray-400">
      <div className="text-center">
        <FileText size={48} className="mx-auto mb-2" />
        <p>Selecciona un C-21 de la lista</p>
      </div>
    </div>
  );
}