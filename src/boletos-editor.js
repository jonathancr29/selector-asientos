// ---- Un borrador por sesion de plano. Su historial nunca se serializa con el recinto.
const boletosPorPlano = new WeakMap();
const cestaPrueba = new Set();
let borradorBoletos = null;
let editandoBoletos = false;
let capaBoletos = false;
let probandoBoletos = false;

function ejemploBoletos(revision) {
  return leerBorradorBoletos({
    formato: 'sintaquilla/borrador-boletos', version: 1,
    evento: { id: 'demo_jazz', nombre: 'Noche de jazz', moneda: 'MXN', fecha: '18 abr 2027 · 20:00', revision },
    categorias: [
      { id: 'vip', nombre: 'VIP', precioCentavos: 120000, activa: true },
      { id: 'preferente', nombre: 'Preferente', precioCentavos: 85000, activa: true },
      { id: 'general', nombre: 'General', precioCentavos: 50000, activa: true },
    ], asignaciones: [],
  }, revision, []);
}

function iniciarBoletos(datos) {
  const activas = [...datos.categorias.values()].filter(c => c.activa);
  const colores = new Map(activas.map((c, i) => [c.id, i < 3 ? paletaEditor[[1, 0, 2][i]]
    : i < paletaEditor.length ? paletaEditor[i] : 'hsl(' + (i * 137 % 360) + ', 55%, 42%)']));
  const historial = crearHistorial({ firma: JSON.stringify([...datos.asignaciones]) });
  borradorBoletos = { ...datos, historial, colores, destino: activas[0].id };
  boletosPorPlano.set(historiales[tipoActual], borradorBoletos);
}

function prepararBoletos(activo) {
  if (!activo) {
    if (!borradorBoletos) return;
    borradorBoletos = null;
    editandoBoletos = capaBoletos = probandoBoletos = false;
    cestaPrueba.clear();
  } else {
    const revision = planoEditable().revisionFisica;
    const anterior = boletosPorPlano.get(historiales[tipoActual]);
    if (anterior?.evento.revision.recintoId === revision.recintoId && anterior.evento.revision.numero === revision.numero) {
      borradorBoletos = anterior;
    } else iniciarBoletos(ejemploBoletos(revision));
  }
  actualizarControlesBoletos();
}

function actualizarControlesBoletos() {
  controlZona('app').classList.toggle('prueba-boletos', probandoBoletos);
  controlZona('guardar-editor').textContent = editandoBoletos ? 'Descargar boletos' : 'Guardar';
  controlZona('historial-editor').setAttribute('aria-label', editandoBoletos ? 'Historial de boletos' : 'Historial del plano');
  controlZona('editar-boletos').setAttribute('aria-pressed', String(editandoBoletos));
  controlZona('editar-zonas').setAttribute('aria-pressed', String(!editandoBoletos));
  controlZona('panel-zonas').hidden = editandoBoletos;
  controlZona('panel-boletos').hidden = !editandoBoletos;
  controlZona('volver-boletos').hidden = !probandoBoletos;
  controlZona('compra-prueba').hidden = !probandoBoletos;
  controlZona('capa-zonas').setAttribute('aria-pressed', String(!capaBoletos));
  controlZona('capa-boletos').setAttribute('aria-pressed', String(capaBoletos));
  controlZona('leyenda-boletos').hidden = !(capaBoletos || probandoBoletos);
  controlZona('cobertura-boletos').hidden = !(editandoBoletos || capaBoletos);
  actualizarEstadoEdicion();
}

const boletoDeLugar = b => b.estado === 'libre' && borradorBoletos.categorias.get(borradorBoletos.asignaciones.get(b.id));
const colorBoleto = c => borradorBoletos.colores.get(c?.id) || '#9ba7ba';

function dibujarPanelBoletos() {
  const { evento, categorias, destino } = borradorBoletos;
  controlZona('nombre-evento-editor').textContent = evento.nombre + (evento.id === 'demo_jazz' ? ' · Ejemplo' : '');
  controlZona('fecha-evento-editor').textContent = evento.fecha || evento.id;
  const lista = controlZona('tipos-boleto');
  const leyenda = controlZona('leyenda-boletos');
  lista.replaceChildren();
  leyenda.replaceChildren();
  function clave(c) {
    const elemento = document.createElement('span');
    const muestra = document.createElement('span');
    muestra.className = 'color-editor';
    muestra.style.backgroundColor = colorBoleto(c);
    elemento.append(muestra, c?.nombre || 'Sin boleto');
    leyenda.append(elemento);
  }
  for (const c of categorias.values()) {
    if (!c.activa) continue;
    clave(c);
    const opcion = document.createElement('label');
    const icono = iconoDe('boleto');
    icono.style.color = colorBoleto(c);
    const precio = document.createElement('strong');
    precio.textContent = dinero(c.precioCentavos);
    const radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: 'tipo-boleto', value: c.id, checked: c.id === destino });
    radio.onchange = () => { borradorBoletos.destino = c.id; actualizarInspectorBoletos(); };
    opcion.append(icono, c.nombre, precio, radio);
    lista.append(opcion);
  }
  clave(null);
  actualizarCobertura();
  if (probandoBoletos) resumirPrueba();
}

function actualizarCobertura() {
  let pendientes = 0;
  let asignados = 0;
  for (const b of porId.values()) {
    if (b.estado !== 'libre') continue;
    if (boletoDeLugar(b)) asignados++;
    else pendientes++;
  }
  controlZona('cobertura-boletos').textContent = asignados + ' con boleto · ' + pendientes + ' sin boleto';
  controlZona('sin-boleto').textContent = pendientes ? pendientes + ' sin boleto' : asignados ? 'Todos con boleto' : 'Sin lugares libres';
  controlZona('sin-boleto').disabled = !pendientes;
}

function actualizarInspectorBoletos() {
  const { categorias, destino } = borradorBoletos;
  const tipo = categorias.get(destino);
  const { cambios, actuales, omitidos, reemplazos, cantidad, totalCentavos } =
    preverBoletos(borradorBoletos, porId, lugaresEditor, destino);
  const actual = categorias.get([...actuales][0]);
  controlZona('actuales-boletos').textContent = !cantidad ? '' : actuales.size > 1
    ? 'Varios tipos de boleto' : actual ? 'Boleto actual · ' + actual.nombre : 'Sin boleto asignado';
  const efecto = !lugaresEditor.size ? 'Elige lugares del nivel visible.' : !cantidad ? ''
    : !cambios.length ? 'La selección ya tiene este boleto.'
    : plural(cambios.length, 'cambio', 'cambios') + (reemplazos ? ' · ' + plural(reemplazos, 'reemplazo', 'reemplazos') : '') + '.';
  controlZona('impacto-boleto').textContent = [efecto, omitidos ? omitidos + ' sin cambiar por bloqueo u ocupación.' : ''].filter(Boolean).join(' ');
  const subtotal = controlZona('subtotal-boleto');
  subtotal.hidden = !cantidad;
  subtotal.firstElementChild.textContent = cantidad + ' × ' + dinero(tipo.precioCentavos);
  subtotal.lastElementChild.textContent = dinero(totalCentavos);
  controlZona('asignar-boleto').disabled = !cambios.length;
  controlZona('quitar-boleto').disabled = !cantidad || (actuales.size === 1 && !actual);
}

function mostrarCapaBoletos(valor, cambios) {
  const alternando = capaBoletos !== valor;
  capaBoletos = valor;
  actualizarControlesBoletos();
  if (alternando) reencuadrar(true);
  if (alternando || !cambios) dibujarButacas();
  else for (const id of cambios) {
    const b = porId.get(id);
    const tipo = boletoDeLugar(b);
    b.nodo.style.setProperty('--zona', colorBoleto(tipo));
    b.nodo.setAttribute('aria-label', etiquetaDe(b) + etiquetaBoleto(tipo));
    b.nodo._apariencia = null;
  }
}

const etiquetaBoleto = tipo => tipo ? ', ' + tipo.nombre + ', ' + dinero(tipo.precioCentavos) : ', sin boleto';

function editarAsignaciones(valor) {
  editandoBoletos = valor;
  mostrarCapaBoletos(valor);
  actualizarInspectorZonas();
}

function aplicarBoletos(destino) {
  if (!editandoBoletos || probandoBoletos) return;
  const resultado = asignarBoletos(borradorBoletos, porId, lugaresEditor, destino);
  if (!resultado.asignaciones) return;
  borradorBoletos.asignaciones = resultado.asignaciones;
  borradorBoletos.historial.registrar({ firma: JSON.stringify([...resultado.asignaciones]) });
  mostrarCapaBoletos(true, resultado.cambios);
  actualizarCobertura();
  actualizarInspectorBoletos();
  anunciar(destino ? plural(resultado.cambios.length, 'boleto asignado', 'boletos asignados') + ' · ' +
    borradorBoletos.categorias.get(destino).nombre : plural(resultado.cambios.length, 'boleto retirado', 'boletos retirados'));
}

function restaurarBoletos(accion) {
  const estado = borradorBoletos.historial[accion]();
  if (!estado) return;
  borradorBoletos.asignaciones = new Map(JSON.parse(estado.firma));
  mostrarCapaBoletos(true);
  actualizarCobertura();
  actualizarInspectorBoletos();
  anunciar(accion === 'deshacer' ? 'Asignación deshecha.' : 'Asignación rehecha.');
}

controlZona('capa-boletos').onclick = () => mostrarCapaBoletos(true);
controlZona('capa-zonas').onclick = () => mostrarCapaBoletos(false);
controlZona('editar-boletos').onclick = () => editarAsignaciones(true);
controlZona('editar-zonas').onclick = () => editarAsignaciones(false);
controlZona('asignar-boleto').onclick = () => aplicarBoletos(borradorBoletos.destino);
controlZona('quitar-boleto').onclick = () => aplicarBoletos(null);
controlZona('sin-boleto').onclick = () => seleccionarLugares(butacasVisibles().filter(b => b.estado === 'libre' && !boletoDeLugar(b)));

// ---- Simulacion local, sin tocar ni la seleccion de trabajo ni la de compra.
function alternarPruebaBoletos(valor) {
  limpiarArea();
  cestaPrueba.clear();
  probandoBoletos = valor;
  actualizarControlesBoletos();
  dibujarButacas();
  reencuadrar(true);
  if (valor) {
    controlZona('titulo-prueba').textContent = controlZona('nombre-evento-editor').textContent;
    resumirPrueba();
  }
  controlZona(valor ? 'volver-boletos' : 'vista-editor').focus();
  anunciar(valor ? 'Prueba los lugares con boleto. Esta simulación no reserva.' : ayudaSeleccionLugares);
}

function probarLugar(b) {
  if (!boletoDeLugar(b)) return anunciar('Este lugar no está disponible en la simulación.');
  marcarLugarEditor(cestaPrueba, b, !cestaPrueba.has(b.id));
  resumirPrueba();
}

function resumirPrueba() {
  const cuenta = controlZona('cuenta-prueba');
  const porTipo = new Map();
  let total = 0;
  for (const id of cestaPrueba) {
    const tipo = borradorBoletos.categorias.get(borradorBoletos.asignaciones.get(id));
    porTipo.set(tipo, (porTipo.get(tipo) || 0) + 1);
    total += tipo.precioCentavos;
  }
  cuenta.replaceChildren();
  for (const [tipo, n] of porTipo) {
    const linea = document.createElement('p');
    linea.textContent = tipo.nombre + ' · ' + n + ' × ' + dinero(tipo.precioCentavos);
    cuenta.append(linea);
  }
  cuenta.append(plural(cestaPrueba.size, 'lugar', 'lugares') + ' · ' + dinero(total));
  controlZona('vaciar-prueba').disabled = !cestaPrueba.size;
}

controlZona('vaciar-prueba').onclick = () => { cestaPrueba.clear(); dibujarButacas(); resumirPrueba(); };
controlZona('volver-boletos').onclick = () => alternarPruebaBoletos(false);

// ---- El archivo de trabajo puede estar incompleto. No se carga como evento de venta.
function descargarBoletos() {
  descargarDocumento(documentoBoletos(borradorBoletos, butacas), 'boletos-' + borradorBoletos.evento.id + '.json');
  borradorBoletos.historial.marcarGuardado();
  actualizarEstadoEdicion();
  anunciar('Descarga de boletos iniciada. Guarda el mapa por separado.');
}

const archivoBoletos = controlZona('archivo-boletos');
controlZona('cargar-boletos').onclick = () => archivoBoletos.click();
archivoBoletos.onchange = async () => {
  const archivo = archivoBoletos.files[0];
  archivoBoletos.value = '';
  if (!archivo) return;
  if (archivo.size > ARCHIVO_MAXIMO) return anunciar('El archivo de boletos es demasiado grande.');
  const sesion = borradorBoletos;
  let dato;
  try { dato = JSON.parse(await archivo.text()); }
  catch { return anunciar('No se pudo leer el archivo de boletos.'); }
  if (!editandoBoletos || probandoBoletos || sesion !== borradorBoletos) return;
  const nuevo = leerBorradorBoletos(dato, planoEditable().revisionFisica, butacas);
  if (nuevo.motivo) return anunciar(nuevo.motivo);
  if (sesion.historial.tieneCambios() && !confirm('¿Reemplazar las asignaciones sin descargar de este evento?')) return;
  iniciarBoletos(nuevo);
  dibujarPanelBoletos();
  editarAsignaciones(true);
  anunciar('Boletos de «' + nuevo.evento.nombre + '» cargados.');
};
