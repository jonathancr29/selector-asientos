// ---------------------------------------------------------------------------
// Resumen: agrupa por mesa cuando la butaca pertenece a una.
// ---------------------------------------------------------------------------
function actualizarResumen() {
  // En orden de plano, no de clic: el detalle sale estable.
  const lista = butacas.filter((b) => elegidas.has(b.id));
  const seleccionEvento = eventoConectado && solicitudDeSeleccionEvento(elegidas, eventoConectado, cantidadesGenerales);
  const cantidad = seleccionEvento && !seleccionEvento.errores ? seleccionEvento.cantidad : lista.length;
  document.getElementById('cuenta').textContent = String(cantidad);
  document.getElementById('total').textContent = seleccionEvento && !seleccionEvento.errores
    ? dinero(seleccionEvento.totalCentavos) : 'Precio no disponible';
  document.getElementById('vacio').hidden = cantidad > 0;
  document.getElementById('detalle-vacio').hidden = cantidad > 0;

  const cubos = new Map();
  for (const b of lista) {
    const clave = b.nivel + ':' + (b.grupo ? 'mesa:' + b.grupo.id : 'zona:' + b.zona);
    if (!cubos.has(clave)) cubos.set(clave, []);
    cubos.get(clave).push(b);
  }
  const detalle = document.getElementById('detalle');
  detalle.textContent = '';
  for (const items of cubos.values()) {
    const li = document.createElement('li');
    const zonasDelGrupo = new Set(items.map((b) => b.zona));
    const nombre = items[0].grupo ? items[0].grupo.nombre + ' · ' +
      (zonasDelGrupo.size === 1 ? zonas[items[0].zona].nombre : 'varias zonas') : items[0].seccion;
    const cuantos = (items[0].grupo && items[0].grupo.completa ? (items[0].grupo.tipo === 'palco' ? 'palco completo, ' : 'mesa completa, ') : '') +
                    (items.length === 1 ? '1 lugar' : items.length + ' lugares');
    const cuales = items.map((b) => (b.grupo ? b.numero : b.fila + b.numero)).join(', ');
    li.textContent = (salaActual.niveles.length > 1 ? items[0].nombreNivel + ' · ' : '') + nombre + ' · ' + cuantos + ' (' + cuales + ')' +
      (eventoConectado ? ' · ' + dinero(items.reduce((s, b) => s + eventoConectado.lugares.get(b.id).categoria.precioCentavos, 0)) : '');
    detalle.appendChild(li);
  }
  for (const [id, cantidad] of cantidadesGenerales) {
    const zona = eventoConectado?.generales.get(id);
    if (!zona) continue;
    const li = document.createElement('li');
    li.textContent = zona.nombre + ' · Acceso general · ' + plural(cantidad, 'entrada', 'entradas') + ' · ' + dinero(cantidad * zona.categoria.precioCentavos);
    detalle.appendChild(li);
  }
}

// ---------------------------------------------------------------------------
// Cambio de tipo de sala
// ---------------------------------------------------------------------------
const frase = (ids, singular, plural) => (!ids.length ? ''
  : ids.length === 1
    ? 'Se soltó 1 butaca que ' + singular + ': ' + ids[0] + '.'
    : 'Se soltaron ' + ids.length + ' butacas que ' + plural + ': ' + ids.join(', ') + '.');


function actualizarAforo(sala) {
  if (eventoConectado) {
    const c = conteosDeEvento(eventoConectado);
    document.getElementById('aforo').textContent = c.inventariados + ' inventariados · ' + c.utilizables + ' utilizables · ' +
      c.habilitados + ' habilitados · ' + c.disponibles + ' disponibles confirmados · ' + c.comprables + ' comprables · ' + c.conjuntosComprables + ' conjuntos completos disponibles' +
      ([...eventoConectado.generales.values()].some(z => z.disponibles === null) ? ' · Acceso general con disponibilidad sin confirmar' : '');
    return;
  }
  const bandasDeFilas = hojasDe(sala.bandas).filter((b) => b.tipo === 'filas');
  const filas = bandasDeFilas.reduce((s, b) => s + b.filas, 0);
  // «de 12 butacas» solo si todas las filas ocupan el ancho de la sala.
  const todasAnchas = bandasDeFilas.every((b) => !b.profundidad);
  document.getElementById('aforo').textContent = [
    'Sala de ' + sala.ancho + ' columnas',
    !filas ? 'sin filas' : todasAnchas ? plural(filas, 'fila', 'filas') + ' de ' + sala.columnas.length + ' butacas'
      : plural(filas, 'fila', 'filas') + ' en bandas',
    mesas.length ? plural(mesas.length, 'mesa', 'mesas') : 'sin mesas',
    ...(bloquesFilas.length ? [plural(bloquesFilas.length, 'bloque de filas', 'bloques de filas')] : []),
    ...(butacasSueltas.length ? [plural(butacasSueltas.length, 'butaca suelta', 'butacas sueltas')] : []),
    ...(formas.length ? [plural(formas.length, 'forma', 'formas')] : []),
    ...(escenario.ausente ? ['sin escenario'] : []),
    ...(sala.niveles.length > 1 ? [butacasVisibles().length + ' lugares en ' + sala.niveles.find((n) => n.id === sala.nivel).nombre] : []),
    butacas.length + ' lugares en total',
  ].join(' · ');
}

function redibujar(tipo, boletos = null) {
  if (eventoConectado && tipo !== tipoActual) { anunciar('El evento conserva su recinto y revisión.'); return; }
  zonaExplorada = null;
  palcoExplorado = null;
  seleccionFisica.clear();
  reiniciarLugares();
  if (arrastreMesa) terminarArrastreMesa(false);
  tipoActual = tipo;
  if (TIPOS_DE_SALA[tipo].revisionFisica?.estado === 'publicada' && modo === 'editor') cambiarModo('vista');
  marcarActivas([]);
  bandaActiva = null;
  const esMapa = TIPOS_DE_SALA[tipo].grupo === GRUPO_MAPAS;
  document.getElementById('nombre-mapa').value = esMapa ? TIPOS_DE_SALA[tipo].nombre : '';
  document.getElementById('eliminar-mapa').hidden = !esMapa;
  salaActual = generarPlano(tipo, planos[tipo]);
  if (!planos[tipo]) planos[tipo] = planoDesdeSala(tipo, salaActual);
  if (!historiales[tipo]) historiales[tipo] = crearHistorial(fotoDelPlano());
  if (boletos) boletosPorPlano.set(historiales[tipo], boletos);
  // Antes de dibujar: asi el DOM nace ya con la seleccion que sobrevive.
  const { ausentes, noLibres } = conciliarSeleccion(elegidas, butacas);
  completarMesasElegidas(elegidas, butacas);
  dibujarTodo();
  anunciar('');

  actualizarResumen();
  actualizarAforo(salaActual);
  actualizarControles();
  actualizarEstadoEdicion();
  reencuadrar();
  document.getElementById('aviso').textContent = [
    frase(ausentes, 'esta sala no tiene', 'esta sala no tiene'),
    frase(noLibres, 'en esta sala no está libre', 'en esta sala no están libres'),
  ].filter(Boolean).join(' ');
}

window.addEventListener('beforeunload', (e) => {
  if (!Object.values(historiales).some((h) => h.tieneCambios() || boletosPorPlano.get(h)?.historial.tieneCambios())) return;
  e.preventDefault();
  e.returnValue = '';
});

// ---------------------------------------------------------------------------
// Mapas guardados: en el navegador (localStorage) y como archivos JSON.
// ---------------------------------------------------------------------------
const selector = document.getElementById('tipo-sala');
const campoNombre = document.getElementById('nombre-mapa');
const CLAVE_ALMACEN = 'selector-asientos:mapas';

// { nombre: mapa }, o null si el navegador no deja leer (modo privado, bloqueo).
function leerAlmacen() {
  try {
    const texto = localStorage.getItem(CLAVE_ALMACEN);
    const datos = texto ? JSON.parse(texto) : {};
    return datos && typeof datos === 'object' && !Array.isArray(datos)
      ? Object.assign(Object.create(null), datos) : Object.create(null);
  } catch {
    return null;
  }
}

function escribirAlmacen(mapas) {
  try {
    localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(mapas));
    return true;
  } catch {
    return false;
  }
}

// Otra pestana puede haber congelado el mapa desde que se cargo el selector.
// undefined cancela la operacion; null permite los flujos sin almacenamiento.
function leerDestinoDeMapa(nombre, confirmar = false) {
  const local = TIPOS_DE_SALA[claveDeMapa(nombre)];
  const almacen = leerAlmacen();
  if (local?.revisionFisica?.estado === 'publicada' || almacen?.[nombre]?.revisionFisica?.estado === 'publicada') {
    anunciar('La revisión publicada se conserva. Usa otro nombre.');
    return;
  }
  if (confirmar && (local || almacen?.[nombre])) {
    const pendiente = boletosPorPlano.get(historiales[claveDeMapa(nombre)])?.historial.tieneCambios();
    if (!confirm('Ya hay un mapa llamado «' + nombre + '». ' +
        (pendiente ? 'Se perderán sus boletos sin descargar. ' : '') + '¿Sobrescribirlo?')) return;
    // El almacen puede haber cambiado mientras el dialogo estaba abierto.
    return leerDestinoDeMapa(nombre);
  }
  return almacen;
}

// Las opciones salen de TIPOS_DE_SALA, agrupadas; «Mis mapas» al final y por nombre.
function construirSelector(valor) {
  selector.textContent = '';
  const entradas = Object.entries(TIPOS_DE_SALA);
  const mapasOrdenados = entradas.filter(([, d]) => d.grupo === GRUPO_MAPAS)
    .sort(([, a], [, b]) => a.nombre.localeCompare(b.nombre, 'es'));
  const grupos = new Map();
  for (const [id, { nombre, grupo }] of [...entradas.filter(([, d]) => d.grupo !== GRUPO_MAPAS), ...mapasOrdenados]) {
    if (!grupos.has(grupo)) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = grupo;
      grupos.set(grupo, optgroup);
      selector.appendChild(optgroup);
    }
    grupos.get(grupo).appendChild(new Option(nombre, id));
  }
  selector.value = valor;
}

const idsActuales = () => new Set(butacas.map((b) => b.id));

function guardarMapa() {
  const nombre = campoNombre.value.trim();
  if (!nombre) {
    anunciar('Escribe un nombre para el mapa.');
    campoNombre.focus();
    return;
  }
  const clave = claveDeMapa(nombre);
  const almacen = leerDestinoDeMapa(nombre, clave !== tipoActual);
  if (almacen === undefined) return;
  if (almacen === null) {
    anunciar('Este navegador no permite guardar mapas aquí. Usa «Exportar JSON».');
    return;
  }
  const nivelAntes = salaActual.nivel;
  const mapa = mapaDesdePlano(nombre, planoEditable(), new Date().toISOString(), idsActuales());
  almacen[nombre] = mapa;
  if (!escribirAlmacen(almacen)) {
    anunciar('No se pudo guardar: el almacenamiento del navegador está lleno o bloqueado. Usa «Exportar JSON».');
    return;
  }
  registrarMapa(mapa);
  // Al guardar con otro nombre, el trabajo comercial acompana a la copia en memoria.
  const boletos = boletosPorPlano.get(historiales[tipoActual]);
  boletosPorPlano.delete(historiales[tipoActual]);
  historiales[tipoActual].marcarGuardado();
  delete planos[clave];   // lo guardado pasa a ser el punto de partida del mapa
  delete historiales[clave];
  construirSelector(clave);
  redibujar(clave, boletos);
  if (salaActual.niveles.some((n) => n.id === nivelAntes) && salaActual.nivel !== nivelAntes) cambiarNivelVista(nivelAntes);
  anunciar('Mapa «' + nombre + '» guardado en este navegador.');
}

function descargarDocumento(dato, nombre) {
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(new Blob([JSON.stringify(dato, null, 2) + '\n'], { type: 'application/json' }));
  enlace.download = nombre;
  document.body.appendChild(enlace); enlace.click(); enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 0);
}

// La comprobacion y las dos salidas pasan por el mismo candidato. Revalidar en
// cada intento sin sustituir la escena, el nivel, la seleccion ni sus nodos.
function validarSalidaFisica(nombre, congelar = false) {
  return conservarEscenaGenerada(() => {
    const candidato = mapaDesdePlano(nombre, planoEditable(), new Date().toISOString(), idsActuales());
    return congelar ? publicarRevisionFisica(candidato) : exportarLugaresDeMapa(candidato);
  });
}

function mostrarResultadoFisico(mensaje, errores) {
  if (errores) {
    mensaje += errores.slice(0, 3).join('; ') + (errores.length > 3 ? '… (' + errores.length + ' problemas)' : '') + '.';
    if (modo === 'editor' && !eventoConectado && !probandoBoletos) {
      abrirSeccionEditor('seleccion');
      filtroRevision = '';
      cambiarCapaEditor('validacion');
      const lote = lotesVisibles()[0];
      if (lote) revisarLote(lote);
    }
  }
  if (revisionEditor) {
    const panel = controlZona('resultado-revision');
    panel.hidden = false;
    panel.textContent = mensaje;
    panel.classList.toggle('fallo', Boolean(errores));
    controlZona('salida-revision').hidden = Boolean(errores);
    if (!loteActivo || !errores) panel.focus();
  }
  anunciar(mensaje);
}

controlZona('comprobar-revision').onclick = () => {
  if (!revisionEditor || probandoBoletos || eventoConectado) return;
  const nombre = campoNombre.value.trim() || TIPOS_DE_SALA[tipoActual].nombre;
  const { errores, catalogo } = validarSalidaFisica(nombre);
  if (errores) return mostrarResultadoFisico('Revisa el recinto. ', errores);
  mostrarResultadoFisico('Catálogo válido · ' + nombre + ' · Revisión ' + catalogo.revision.numero + '. ' +
    plural(catalogo.lugares.length, 'lugar', 'lugares') + '. Puedes exportar o congelar el recinto. Los boletos se descargan aparte.');
};
controlZona('catalogo-revision').onclick = () => controlZona('exportar-lugares').click();
controlZona('congelar-revision').onclick = () => controlZona('publicar-revision').click();

document.getElementById('publicar-revision').addEventListener('click', () => {
  if (modo !== 'editor' || eventoConectado || probandoBoletos) return;
  const nombre = campoNombre.value.trim() || TIPOS_DE_SALA[tipoActual].nombre;
  if (leerDestinoDeMapa(nombre) === undefined) return;
  const resultado = validarSalidaFisica(nombre, true);
  if (resultado.errores) return mostrarResultadoFisico('No se congeló la revisión: ', resultado.errores);
  const numero = resultado.catalogo.revision.numero;
  const pendientes = [tipoActual, claveDeMapa(nombre)].some(clave => boletosPorPlano.get(historiales[clave])?.historial.tieneCambios());
  if (!confirm((pendientes ? 'Se perderán los boletos sin descargar. ' : '') +
      'Congelar la revisión ' + numero + ' de «' + nombre + '» con ' + resultado.catalogo.lugares.length +
      ' lugares. Sus IDs y ubicación quedarán cerrados; para editar crearás otra revisión. ¿Continuar?')) return;
  const almacen = leerDestinoDeMapa(nombre);
  if (almacen === undefined) return;
  if (almacen) { almacen[nombre] = resultado.mapa; if (!escribirAlmacen(almacen)) { anunciar('No se pudo guardar la revisión. Exporta el borrador y vuelve a intentar.'); return; } }
  const clave = registrarMapa(resultado.mapa);
  historiales[tipoActual].marcarGuardado(); delete planos[clave]; delete historiales[clave];
  descargarDocumento(resultado.mapa, nombreDeArchivo(nombre).replace('.json', '-revision-' + numero + '.json'));
  construirSelector(clave); redibujar(clave);
  anunciar('Revisión ' + numero + ' congelada y exportada. No se ha publicado en Sin Taquilla.');
});

document.getElementById('nuevo-borrador').addEventListener('click', () => {
  if (eventoConectado) { anunciar('El evento conserva su revisión publicada. Abre el editor fuera de la compra.'); return; }
  const origen = planoEditable();
  const nuevo = nuevaRevisionFisica(origen);
  const conocidas = Object.values(TIPOS_DE_SALA).map((d) => d.revisionFisica).filter((r) => r?.recintoId === origen.revisionFisica.recintoId);
  nuevo.revisionFisica.numero = Math.max(origen.revisionFisica.numero, ...conocidas.map((r) => r.numero)) + 1;
  const nombre = (TIPOS_DE_SALA[tipoActual].nombre.slice(0, 50) + ' · borrador ' + nuevo.revisionFisica.numero);
  const mapa = mapaDesdePlano(nombre, nuevo, null);
  const clave = registrarMapa(mapa); construirSelector(clave); redibujar(clave); cambiarModo('editor');
  anunciar('Nuevo borrador creado; la revisión anterior se conserva. Guarda este borrador cuando termines.');
});

function exportarMapa() {
  const nombre = campoNombre.value.trim() || TIPOS_DE_SALA[tipoActual].nombre;
  const mapa = mapaDesdePlano(nombre, planoEditable(), new Date().toISOString(), idsActuales());
  salaActual = generarPlano(tipoActual, planos[tipoActual]); dibujarTodo();
  const archivo = new Blob([JSON.stringify(mapa, null, 2) + '\n'], { type: 'application/json' });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(archivo);
  enlace.download = nombreDeArchivo(nombre);
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 0);
  historiales[tipoActual].marcarGuardado();
  actualizarEstadoEdicion();
  anunciar('Mapa «' + nombre + '» exportado como ' + enlace.download + '.');
}

function revisarZonasFisicas() {
  if (modo !== 'editor' || eventoConectado || probandoBoletos) return;
  abrirSeccionEditor('seleccion');
  filtroRevision = '';
  cambiarCapaEditor('validacion');
  const lote = revisionEditor.lotes.find(l => l.tipo === 'pendiente') || revisionEditor.lotes[0];
  if (lote) revisarLote(lote);
  else anunciar('No hay problemas de zonas ni etiquetas pendientes.');
}

function exportarCatalogoLugares() {
  const nombre = campoNombre.value.trim() || TIPOS_DE_SALA[tipoActual].nombre;
  const { catalogo, errores } = validarSalidaFisica(nombre);
  if (errores) return mostrarResultadoFisico('No se pudo exportar el catálogo: ', errores);
  const archivo = new Blob([JSON.stringify(catalogo, null, 2) + '\n'], { type: 'application/json' });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(archivo);
  enlace.download = nombreDeArchivo(nombre).replace(/\.json$/, '-lugares.json');
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 0);
  anunciar('Catálogo de ' + catalogo.lugares.length + ' lugares validado y exportado.');
}

// El limite de bytes complementa los limites de elementos y aforo del modelo.
const ARCHIVO_MAXIMO = 8 * 1024 * 1024;

async function importarMapa(archivo) {
  if (archivo.size > ARCHIVO_MAXIMO) {
    anunciar('No se pudo importar ' + archivo.name + ': es demasiado grande para ser un mapa (pasa de 8 MB).');
    return;
  }
  let dato;
  try {
    dato = JSON.parse(await archivo.text());
  } catch {
    anunciar('No se pudo importar ' + archivo.name + ': no es un JSON válido.');
    return;
  }
  let resultado;
  try { resultado = conservarEscenaGenerada(() => validarMapa(dato)); }
  catch { anunciar('No se pudo importar ' + archivo.name + ': no se pudo validar el mapa.'); return; }
  const { mapa, errores } = resultado;
  if (errores) {
    anunciar('No se pudo importar ' + archivo.name + ': ' + errores.slice(0, 3).join('; ') +
             (errores.length > 3 ? '…' : '') + '.');
    return;
  }
  const clave = claveDeMapa(mapa.nombre);
  const almacen = leerDestinoDeMapa(mapa.nombre, true);
  if (almacen === undefined) return;
  const guardado = Boolean(almacen) && ((almacen[mapa.nombre] = mapa), escribirAlmacen(almacen));
  registrarMapa(mapa);
  delete planos[clave];
  delete historiales[clave];
  construirSelector(clave);
  redibujar(clave);
  anunciar('Mapa «' + mapa.nombre + '» importado' + (guardado
    ? ' y guardado en este navegador.'
    : '. No se pudo guardar en el navegador: estará disponible hasta recargar la página.'));
}

function eliminarMapa() {
  const { nombre } = TIPOS_DE_SALA[tipoActual];
  if (!confirm('¿Eliminar el mapa «' + nombre + '» de este navegador? No se puede deshacer.')) return;
  const almacen = leerAlmacen();
  if (!almacen) {
    anunciar('No se pudo eliminar el mapa: no se puede acceder al almacenamiento del navegador.');
    return;
  }
  delete almacen[nombre];
  if (!escribirAlmacen(almacen)) {
    anunciar('No se pudo eliminar el mapa: el almacenamiento del navegador está lleno o bloqueado.');
    return;
  }
  delete TIPOS_DE_SALA[tipoActual];
  delete planos[tipoActual];
  delete historiales[tipoActual];
  construirSelector('mixta-ambos');
  redibujar('mixta-ambos');
  anunciar('Mapa «' + nombre + '» eliminado.');
}

document.getElementById('guardar-mapa').addEventListener('click', guardarMapa);
campoNombre.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') guardarMapa();
});
document.getElementById('eliminar-mapa').addEventListener('click', eliminarMapa);
document.getElementById('exportar-mapa').addEventListener('click', exportarMapa);
document.getElementById('exportar-lugares').addEventListener('click', exportarCatalogoLugares);
document.getElementById('confirmar-zonas-fisicas').addEventListener('click', revisarZonasFisicas);
document.getElementById('importar-mapa').addEventListener('click', () =>
  document.getElementById('archivo-mapa').click());
document.getElementById('archivo-mapa').addEventListener('change', (e) => {
  const [archivo] = e.target.files;
  e.target.value = '';   // para poder importar otra vez el mismo archivo
  if (archivo) importarMapa(archivo);
});

// Al cargar: los mapas guardados que sigan siendo validos entran en el selector.
const almacenInicial = leerAlmacen();
// Los que no validan (dañados, o de una version futura) se quedan en el almacen
// sin tocar, pero no se cargan, y se avisa de cuales son.
const mapasDescartados = [];
for (const [nombre, dato] of Object.entries(almacenInicial || {})) {
  let mapa;
  try { ({ mapa } = conservarEscenaGenerada(() => validarMapa(dato))); }
  catch { mapasDescartados.push(nombre); continue; }
  if (mapa) registrarMapa(mapa);
  else mapasDescartados.push(nombre);
}
construirSelector('mixta-ambos');
// Un mapa en blanco solo tiene sentido en el editor: se abre directamente ahi.
selector.addEventListener('change', () => {
  redibujar(selector.value);
  if (selector.value !== 'mapa-en-blanco') return;
  cambiarModo('editor');
  anunciar('Mapa en blanco de ' + salaActual.ancho + ' × ' + salaActual.alto + ': agrega espacios, bloques de ' +
           'filas, mesas o el escenario, y guárdalo con un nombre en «Mis mapas».');
});
redibujar(selector.value);
if (mapasDescartados.length) {
  anunciar((mapasDescartados.length === 1 ? 'No se pudo cargar el mapa guardado «'
    : 'No se pudieron cargar los mapas guardados «') + mapasDescartados.join('», «') +
    (mapasDescartados.length === 1 ? '»: está dañado.' : '»: están dañados.'));
}
