import { useMemo, useState, useEffect, type ChangeEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, FileText, ExternalLink, Loader2, Calendar, Download } from 'lucide-react';
import { 
  type C21Master, 
  num, 
  formatDate, 
  sigepApi 
} from '../services/sigepService';

const fmtBs = (n: number) =>
  `Bs. ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ConciliacionSigepPage() {
  const queryClient = useQueryClient();
  
  const [fechaIni, setFechaIni] = useState('2026-01-01');
  const [fechaFin, setFechaFin] = useState('2026-01-31');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<C21Master | null>(null);

  const { data: response, isLoading, isError, error } = useQuery({
    queryKey: ['sigep-c21', fechaIni, fechaFin, page],
    queryFn: () => sigepApi.listC21(fechaIni, fechaFin, page, 20),
  });

  const { data: estadoDescarga } = useQuery({
    queryKey: ['estado-descarga'],
    queryFn: () => sigepApi.obtenerEstadoDescarga(),
    refetchInterval: 3000, 
  });

  const { mutate: iniciarDescarga, isPending: isDownloading } = useMutation({
    mutationFn: () => sigepApi.descargarC21(fechaIni, fechaFin),
    onSuccess: (data) => {
      if (data.status === 'error') alert(` ${data.message}`);
      else alert(' ' + data.message);
      queryClient.invalidateQueries({ queryKey: ['estado-descarga'] }); 
    },
    onError: () => alert(' Error de conexión al intentar iniciar la descarga.'),
  });

  const { mutate: reintentar, isPending: isRetrying } = useMutation({
    //  MODIFICADO: Pasamos fechaIni y fechaFin
    mutationFn: () => sigepApi.reintentarDescargas(fechaIni, fechaFin),
    onSuccess: (data) => {
      if (data.status === 'error') alert(` ${data.message}`);
      else alert(' Reintento iniciado.');
      queryClient.invalidateQueries({ queryKey: ['estado-descarga'] }); 
    },
  });

  useEffect(() => {
    if (estadoDescarga && !estadoDescarga.enProceso) {
      queryClient.invalidateQueries({ queryKey: ['sigep-c21'] });
      queryClient.invalidateQueries({ queryKey: ['sigep-facturas'] });
    }
  }, [estadoDescarga?.enProceso, queryClient]);

  const { mutate: unificar } = useMutation({
    mutationFn: ({ raw, dev }: { raw: string, dev: string }) => sigepApi.unificarPdfs(raw, dev, fechaIni, fechaFin),
    onSuccess: (data) => window.open(data.url, '_blank'),
    onError: () => alert('Error al unificar. Asegúrate de que existan los PDFs.')
  });

  const handleFechaIniChange = (val: string) => {
    setFechaIni(val);
    setPage(1);
    if (val) {
      const [year, month] = val.split('-');
      const lastDayDate = new Date(Number(year), Number(month), 0);
      const lastDayStr = `${lastDayDate.getFullYear()}-${String(lastDayDate.getMonth() + 1).padStart(2, '0')}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
      setFechaFin(lastDayStr);
    }
  };

  const c21List = response?.data ?? [];
  const totalRecords = response?.total ?? 0;
  const totalPages = Math.ceil(totalRecords / 20);
  const selectedFinal = selected ?? c21List[0] ?? null;

  return (
    <div className="flex h-screen flex-col bg-gray-50">
      <header className="px-6 py-3 border-b bg-white flex items-end gap-3 shadow-sm z-10">
        <label className="text-xs">
          <span className="text-gray-600">Desde</span>
          <DateInput value={fechaIni} onChange={handleFechaIniChange} />
        </label>
        <label className="text-xs">
          <span className="text-gray-600">Hasta</span>
          <DateInput value={fechaFin} onChange={(val) => { setFechaFin(val); setPage(1); }} />
        </label>

        <div className="flex items-center gap-2 mb-0.5">
          <button
            onClick={() => iniciarDescarga()}
            disabled={isDownloading}
            className={`px-4 py-1.5 text-white text-sm font-medium rounded flex items-center gap-2 transition ${isDownloading ? 'bg-gray-400' : 'bg-green-600 hover:bg-green-700'}`}
          >
            {isDownloading ? <Loader2 className="animate-spin" size={16} /> : <Download size={16} />}
            {isDownloading ? 'Enviando...' : 'Descargar C-21'}
          </button>

          <button
            onClick={() => reintentar()}
            disabled={isRetrying}
            className={`px-4 py-1.5 text-white text-sm font-medium rounded flex items-center gap-2 transition ${isRetrying ? 'bg-gray-400' : 'bg-amber-500 hover:bg-amber-600'}`}
            title="Reintentar C-21 que no tienen documento descargado"
          >
            {isRetrying ? <Loader2 className="animate-spin" size={16} /> : <AlertCircle size={16} />}
            Reintentar Fallidos
          </button>
          
          {estadoDescarga?.enProceso && (
            <span className="text-xs text-blue-600 animate-pulse font-medium ml-2">
              {estadoDescarga.mensaje}
            </span>
          )}
        </div>

        <div className="flex-1" />
        <div className="text-xs text-gray-500 font-medium">
          {isLoading ? 'Cargando…' : `${totalRecords} C-21 encontrados`}
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-[450px] border-r bg-white flex flex-col">
          <div className="flex-1 overflow-y-auto">
            {isLoading && (
              <div className="flex items-center gap-2 p-4 text-sm text-gray-500">
                <Loader2 className="animate-spin" size={16} /> Consultando SIGEP…
              </div>
            )}
            {isError && <div className="p-4 text-sm text-red-600">Error: {(error as Error).message}</div>}
            {!isLoading && c21List.length === 0 && <p className="p-4 text-sm text-gray-500">Sin C-21 en el rango seleccionado.</p>}

            {c21List.map((c) => {
              const diff = num(c.monto_facturado) - num(c.monto_c21);
              const isSelected = selectedFinal?.nro_c21_raw === c.nro_c21_raw && selectedFinal?.nro_c21_devengado === c.nro_c21_devengado;
              return (
                <div
                  key={`${c.nro_c21_raw}-${c.nro_c21_devengado}`}
                  onClick={() => setSelected(c)}
                  className={`w-full text-left px-4 py-3 border-b hover:bg-gray-50 transition cursor-pointer ${isSelected ? 'bg-blue-50 border-l-4 border-l-blue-600' : ''}`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">C-21 {c.nro_c21_raw}</div>
                      <div className="text-xs text-gray-500">Devengado {c.nro_c21_devengado}</div>
                      <div className="text-xs text-gray-400 mt-1 flex items-center gap-2">
                        <span>{c.total_facturas} fact.</span>
                        {+c.facturas_con_error > 0 && <span className="text-amber-600">· {c.facturas_con_error} sin PDF</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold font-mono">{fmtBs(num(c.monto_facturado))}</div>
                      <div className="text-[10px] text-gray-500 font-mono mt-0.5">SIGEP: {fmtBs(num(c.monto_c21))}</div>
                      {Math.abs(diff) > 0.01 ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 mt-1 inline-block">Δ {fmtBs(diff)}</span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-700 mt-1 inline-block">Cuadra</span>
                      )}
                    </div>
                  </div>

                  {c.documento_ruta && (
                    <div className="flex gap-3 mt-2 border-t pt-2">
                      <a href={c.documento_ruta} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-gray-600 hover:text-blue-600 flex items-center gap-1 font-medium">
                        <FileText size={14} /> Ver C-21
                      </a>
                      <button onClick={(e) => { e.stopPropagation(); unificar({ raw: c.nro_c21_raw, dev: c.nro_c21_devengado }); }} className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 font-medium">
                        <Download size={14} /> Unificar PDFs
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="border-t p-3 bg-gray-50 flex items-center justify-between text-sm">
            <button disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1 border rounded bg-white disabled:opacity-50">Anterior</button>
            <span className="text-gray-500 font-medium">Pág {page} de {totalPages || 1}</span>
            <button disabled={page >= totalPages || totalPages === 0} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 border rounded bg-white disabled:opacity-50">Siguiente</button>
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto p-6">
          {!selectedFinal ? <EmptyState /> : <DetallePanel c21={selectedFinal} />}
        </main>
      </div>
    </div>
  );
}

function DetallePanel({ c21 }: { c21: C21Master }) {
  const { data: facturas = [], isLoading } = useQuery({
    queryKey: ['sigep-facturas', c21.nro_c21_raw, c21.nro_c21_devengado],
    queryFn: () => sigepApi.listFacturas(c21.nro_c21_raw, c21.nro_c21_devengado),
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
        <h2 className="text-2xl font-bold">C-21 <span className="font-mono">{c21.nro_c21_raw}</span></h2>
        <p className="text-sm text-gray-600">
          Devengado SIGEP <span className="font-mono">{c21.nro_c21_devengado}</span>
          {c21.fecha_elaboracion && ` · ${formatDate(c21.fecha_elaboracion)}`}
          {c21.transaccion_id ? ` · ${c21.documentos_count} doc(s) en SIGEP` : ' · ⚠ sin transacción SIGEP'}
        </p>
      </header>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Card label="Monto SIGEP (C-21)" value={fmtBs(totals.c21m)} tone="neutral" />
        <Card label="Facturado (Excel)" value={fmtBs(totals.facturado)} tone="neutral" />
        <Card label="Pagado (Excel)" value={fmtBs(totals.pagado)} tone="neutral" />
        <Card label="Diferencia" value={fmtBs(totals.diffC21)} tone={Math.abs(totals.diffC21) < 0.01 ? 'ok' : 'warn'} />
      </section>

      <section className="bg-white rounded-lg border overflow-hidden shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-left border-b">
            <tr>
              <th className="px-3 py-2">Factura</th>
              <th className="px-3 py-2">Fecha</th>
              <th className="px-3 py-2">Razón Social</th>
              <th className="px-3 py-2 text-right">Facturado</th>
              <th className="px-3 py-2 text-right">Pagado</th>
              <th className="px-3 py-2">PDF</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">Cargando facturas…</td></tr>}
            {!isLoading && facturas.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-400">Sin facturas</td></tr>}
            {facturas.map((f) => (
              <tr key={f.id} className="border-b last:border-0 hover:bg-gray-50 transition">
                <td className="px-3 py-2 font-mono text-xs">{f.nro_factura}</td>
                <td className="px-3 py-2 text-xs">{formatDate(f.fecha_excel)}</td>
                <td className="px-3 py-2 text-xs truncate max-w-[240px]">{f.razon_social ?? '—'}</td>
                <td className="px-3 py-2 text-right font-mono">{fmtBs(num(f.importe_facturado))}</td>
                <td className="px-3 py-2 text-right font-mono">{fmtBs(num(f.importe_pagado))}</td>
                <td className="px-3 py-2">
                  {f.estado_descarga === 'ok' ? (
                    <a href={f.documento_ruta ?? '#'} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline">
                      <CheckCircle2 size={14} /> Ver <ExternalLink size={11} />
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-600" title={f.motivo_fallo ?? ''}>
                      <AlertCircle size={14} /> {f.estado_descarga}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {facturas.length > 0 && (
            <tfoot className="bg-gray-50 font-medium border-t">
              <tr>
                <td colSpan={3} className="px-3 py-2 text-right">Totales</td>
                <td className="px-3 py-2 text-right font-mono">{fmtBs(totals.facturado)}</td>
                <td className="px-3 py-2 text-right font-mono">{fmtBs(totals.pagado)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </section>
    </>
  );
}

function Card({ label, value, tone }: { label: string; value: string; tone: 'ok' | 'warn' | 'neutral' }) {
  const bg = tone === 'ok' ? 'bg-green-50 border-green-200' : tone === 'warn' ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200';
  return (
    <div className={`p-3 rounded-lg border shadow-sm ${bg}`}>
      <p className="text-[11px] text-gray-500 font-medium">{label}</p>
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

function DateInput({ value, onChange }: { value: string; onChange: (val: string) => void }) {
  const displayValue = value ? value.split('-').reverse().join('/') : '';
  const handleTextChange = (e: ChangeEvent<HTMLInputElement>) => {
    let v = e.target.value.replace(/\D/g, '');
    if (v.length > 8) v = v.slice(0, 8);
    if (v.length >= 5) v = `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}`;
    else if (v.length >= 3) v = `${v.slice(0, 2)}/${v.slice(2)}`;
    if (v.length === 10) {
      const [d, m, y] = v.split('/');
      onChange(`${y}-${m}-${d}`);
    }
  };

  return (
    <div className="relative flex items-center mt-1 w-36">
      <input type="text" value={displayValue} onChange={handleTextChange} placeholder="DD/MM/YYYY" className="w-full pl-3 pr-8 py-1.5 border rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className="absolute right-0 w-8 h-full opacity-0 cursor-pointer" title="Seleccionar fecha" />
      <Calendar size={16} className="absolute right-2.5 text-gray-400 pointer-events-none" />
    </div>
  );
}