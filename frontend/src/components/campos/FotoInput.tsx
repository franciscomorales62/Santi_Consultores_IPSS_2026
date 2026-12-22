import { useId, useState, type ChangeEvent } from 'react'
import { comprimirFoto, leerConNombre, MAX_ARCHIVO_BYTES, nombreGuardado, validarArchivo } from '../../utils/archivos'
import { Escaner } from './Escaner'

export type ModoArchivo = 'foto' | 'adjunto' | 'escaneo'

const TEXTO: Record<ModoArchivo, { boton: string; icono: string; aria: string; item: string }> = {
  foto: { boton: 'Agregar foto', icono: '📷', aria: 'Subir foto', item: 'foto' },
  adjunto: { boton: 'Adjuntar archivo', icono: '📎', aria: 'Adjuntar', item: 'adjunto' },
  escaneo: { boton: 'Escanear documento', icono: '📄', aria: 'Escanear', item: 'documento' },
}

async function leerAdjunto(archivo: File): Promise<string> {
  const contenido = await leerConNombre(archivo)
  const motivo = validarArchivo({ nombre: archivo.name, tamano: archivo.size, contenido })
  if (motivo) throw new Error(`${archivo.name}: ${motivo}`)
  return contenido
}

/**
 * Captura de archivos.
 * - foto (Fo): en el celular abre la cámara trasera.
 * - escaneo (E): foto de un documento en papel o un PDF ya escaneado.
 * - adjunto: PDF, imagen, DOCX o XLSX; se guarda con su contenido y su nombre (B-31).
 */
export function FotoInput({ valor, onCambio, etiqueta, modo = 'foto', adjunto = false }: {
  valor: string[]; onCambio(v: string[]): void; etiqueta: string; modo?: ModoArchivo; adjunto?: boolean
}) {
  const id = useId()
  const m: ModoArchivo = adjunto ? 'adjunto' : modo
  const t = TEXTO[m]
  const [escaneando, setEscaneando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function agregar(e: ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(e.target.files ?? [])
    e.target.value = ''
    setError(null)
    try {
      const nuevos = await Promise.all(archivos.map(m === 'adjunto' ? leerAdjunto : comprimirFoto))
      const lista = [...valor, ...nuevos]
      // En base64, 4 caracteres equivalen a 3 bytes.
      if (m === 'adjunto' && lista.reduce((n, v) => n + v.length * 0.75, 0) > MAX_ARCHIVO_BYTES) throw new Error('Los adjuntos superan el máximo de 10 MB en total')
      onCambio(lista)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (escaneando) {
    return <Escaner onCancelar={() => setEscaneando(false)} onListo={(a) => { onCambio([...valor, ...a]); setEscaneando(false) }} />
  }

  return (
    <div className="fotos">
      {valor.map((src, i) => (
        <figure key={i} className="foto-mini">
          {m !== 'adjunto' && src.startsWith('data:image') ? <img src={src} alt={`${etiqueta} ${i + 1}`} />
            : m !== 'adjunto' && src.startsWith('data:application/pdf') ? <a className="adjunto-nombre" href={src} target="_blank" rel="noreferrer">📄 {nombreGuardado(src) ?? `Escaneo ${i + 1}.pdf`}</a>
            : <span className="adjunto-nombre">{t.icono} {nombreGuardado(src) ?? src}</span>}
          <button type="button" aria-label={`Quitar ${t.item} ${i + 1}`} onClick={() => onCambio(valor.filter((_, j) => j !== i))}>×</button>
        </figure>
      ))}
      {m === 'escaneo' ? (
        <button type="button" className="foto-agregar" onClick={() => setEscaneando(true)}>
          <span aria-hidden>{t.icono}</span> {t.boton}
        </button>
      ) : (
        <label htmlFor={id} className="foto-agregar">
          <span aria-hidden>{t.icono}</span> {t.boton}
        </label>
      )}
      {m !== 'escaneo' && <input
        id={id} type="file" className="oculto" multiple aria-label={`${t.aria}: ${etiqueta}`}
        accept={m === 'foto' ? 'image/*' : undefined}
        capture={m === 'foto' ? 'environment' : undefined}
        onChange={agregar}
      />}
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  )
}
