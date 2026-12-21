import { useCallback, useState } from 'react'
import { useApi } from '../api/ApiContext'
import { useCarga } from '../hooks/useCarga'
import type { EntradaBitacora, FiltrosBitacora } from '../types'

function aCsv(lista: EntradaBitacora[]): string {
  const celda = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
  return ['Fecha;Usuario;Rol;Acción;Objeto;Detalle',
    ...lista.map((b) => [new Date(b.fecha).toLocaleString('es-CL'), b.usuario, b.rol, b.accion,
      `${b.objeto}${b.objeto_id ? ` #${b.objeto_id}` : ''}`, b.detalle].map(celda).join(';'))].join('\n')
}

/** RF_12: bitácora de auditoría (solo lectura; el backend impide modificarla), con informe por rango de fechas. */
export function Bitacora() {
  const api = useApi()
  const [filtros, setFiltros] = useState<FiltrosBitacora>({})
  const [aplicados, setAplicados] = useState<FiltrosBitacora>({})
  const cargar = useCallback(() => api.buscarBitacora(aplicados), [api, aplicados])
  const { datos, error, cargando } = useCarga(cargar)
  const [filtro, setFiltro] = useState('')

  function exportar(lista: EntradaBitacora[]) {
    const url = URL.createObjectURL(new Blob(['\ufeff' + aCsv(lista)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `bitacora_${aplicados.desde ?? 'inicio'}_${aplicados.hasta ?? 'hoy'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const f = filtro.trim().toLowerCase()
  const lista = (datos ?? []).filter((b) => !f || `${b.usuario} ${b.accion} ${b.objeto} ${b.detalle}`.toLowerCase().includes(f))

  return (
    <section>
      <h1>Bitácora de auditoría</h1>
      <p className="sub-claro">Registro inmodificable de ingresos, cargas, registros, validaciones y cambios de usuarios, empresas, carpetas y formatos.</p>
      <form className="filtros" onSubmit={(e) => { e.preventDefault(); setAplicados(filtros) }}>
        <label>Usuario<input value={filtros.usuario ?? ''} onChange={(e) => setFiltros({ ...filtros, usuario: e.target.value })} /></label>
        <label>Desde<input type="date" value={filtros.desde ?? ''} onChange={(e) => setFiltros({ ...filtros, desde: e.target.value })} /></label>
        <label>Hasta<input type="date" value={filtros.hasta ?? ''} onChange={(e) => setFiltros({ ...filtros, hasta: e.target.value })} /></label>
        <button className="btn btn-chico" type="submit">Generar informe</button>
        <label>Buscar<input value={filtro} placeholder="usuario, acción o detalle" onChange={(e) => setFiltro(e.target.value)} /></label>
      </form>
      {cargando && <p className="cargando">Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {!cargando && !error && (
        <>
          <p><button className="btn btn-sec btn-chico" onClick={() => exportar(lista)} disabled={!lista.length}>⬇ Exportar informe (CSV)</button>
            {' '}<small>{lista.length} acciones</small></p>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Fecha</th><th>Usuario</th><th>Rol</th><th>Acción</th><th>Objeto</th><th>Detalle</th></tr></thead>
              <tbody>
                {lista.map((b) => (
                  <tr key={b.id}>
                    <td>{new Date(b.fecha).toLocaleString('es-CL')}</td>
                    <td>{b.usuario}</td>
                    <td>{b.rol || '—'}</td>
                    <td><b>{b.accion}</b></td>
                    <td>{b.objeto}{b.objeto_id ? ` #${b.objeto_id}` : ''}</td>
                    <td>{b.detalle || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lista.length === 0 && <p className="sub-claro">Sin acciones registradas.</p>}
        </>
      )}
    </section>
  )
}
