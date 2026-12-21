// ---- Un borrador por sesion de plano. Su historial nunca se serializa con el recinto.
const boletosPorPlano = new WeakMap();
const cestaPrueba = new Set();
const cantidadesPrueba = new Map();
const entradasPrueba = new Map();
let balanceBoletos = null;
let borradorBoletos = null;
let editandoBoletos = false;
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

function fotoBoletos({ evento, categorias, asignaciones, exclusiones, generales, gruposCompletos }) {
  return { firma: JSON.stringify({ evento, categorias: [...categorias], asignaciones: [...asignaciones],
    exclusiones: [...exclusiones], generales: [...generales], gruposCompletos: [...gruposCompletos] }) };
}

function actualizarTipos(datos) {
  const activas = [...datos.categorias.values()].filter(c => c.activa);
  const colores = new Map(activas.map((c, i) => [c.id, i < 3 ? paletaEditor[[1, 0, 2][i]]
    : i < paletaEditor.length ? paletaEditor[i] : 'hsl(' + (i * 137 % 360) + ', 55%, 42%)']));
  datos.colores = colores;
  if (!colores.has(datos.destino)) datos.destino = activas[0].id;
}

function iniciarBoletos(datos) {
  borradorBoletos = { ...datos, historial: crearHistorial(fotoBoletos(datos)) };
  actualizarTipos(borradorBoletos);
  boletosPorPlano.set(historiales[tipoActual], borradorBoletos);
}

function prepararBoletos(activo) {
  if (!activo) {
    if (!borradorBoletos) return;
    borradorBoletos = null;
    balanceBoletos = null;
    editandoBoletos = probandoBoletos = false;
    cestaPrueba.clear();
    cantidadesPrueba.clear();
    entradasPrueba.clear();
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
  controlZona('guardar-editor').setAttribute('aria-label', editandoBoletos ? 'Descargar boletos' : 'Guardar el mapa');
  controlZona('historial-editor').setAttribute('aria-label', editandoBoletos ? 'Historial de boletos' : 'Historial del plano');
  controlZona('editar-boletos').setAttribute('aria-pressed', String(editandoBoletos));
  controlZona('editar-zonas').setAttribute('aria-pressed', String(!editandoBoletos));
  controlZona('panel-zonas').hidden = editandoBoletos;
  controlZona('panel-boletos').hidden = !editandoBoletos;
  controlZona('volver-boletos').hidden = !probandoBoletos;
  controlZona('compra-prueba').hidden = !probandoBoletos;
  controlZona('leyenda-boletos').hidden = !vistaDeBoletos();
  controlZona('cobertura-boletos').hidden = !(editandoBoletos || vistaDeBoletos());
  actualizarEstadoEdicion();
}

const boletoDeLugar = b => b.estado === 'libre' && !borradorBoletos.exclusiones.has(b.id) &&
  borradorBoletos.categorias.get(borradorBoletos.generales.get(b.zona)?.categoriaId || borradorBoletos.asignaciones.get(b.id));
const colorBoleto = c => borradorBoletos.colores.get(c?.id) || '#9ba7ba';

function dibujarPanelBoletos() {
  const { evento, categorias, destino } = borradorBoletos;
  controlZona('nombre-evento-editor').textContent = evento.nombre + (evento.id === 'demo_jazz' ? ' · Ejemplo' : '');
  controlZona('fecha-evento-editor').textContent = evento.fecha || evento.id;
  const lista = controlZona('tipos-boleto');
  const leyenda = controlZona('leyenda-boletos');
  lista.replaceChildren();
  leyenda.replaceChildren();
  function clave(c, excluidos = false) {
    const elemento = document.createElement('button');
    elemento.type = 'button';
    elemento.disabled = probandoBoletos;
    elemento.onclick = e => {
      const lugares = butacasVisibles().filter(b => {
        if (b.estado !== 'libre') return false;
        if (c) return boletoDeLugar(b)?.id === c.id;
        return excluidos ? borradorBoletos.exclusiones.has(b.id) : admiteAsignacion(borradorBoletos, b) && !boletoDeLugar(b);
      });
      seleccionarLugares(lugares, e.ctrlKey || e.metaKey || gestoTactil === 'sumar', e.altKey || gestoTactil === 'restar');
    };
    const muestra = document.createElement('span');
    muestra.className = 'color-editor';
    muestra.style.backgroundColor = excluidos ? '#495266' : colorBoleto(c);
    elemento.append(muestra, excluidos ? 'Excluido' : c?.nombre || 'Sin boleto');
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
  if (borradorBoletos.exclusiones.size) clave(null, true);
  actualizarCobertura();
  if (probandoBoletos) dibujarPrueba();
}

function actualizarCobertura() {
  balanceBoletos = resumenComercial(borradorBoletos, butacas);
  dibujarBalance();
  let pendientes = 0;
  let asignados = 0;
  for (const b of porId.values()) {
    if (!admiteAsignacion(borradorBoletos, b)) continue;
    if (boletoDeLugar(b)) asignados++;
    else pendientes++;
  }
  controlZona('cobertura-boletos').textContent = asignados + ' con boleto · ' + pendientes + ' sin boleto';
  controlZona('sin-boleto').textContent = pendientes ? pendientes + ' sin boleto' : asignados ? 'Todos con boleto' : 'Sin pendientes';
  controlZona('sin-boleto').disabled = !pendientes;
}

function actualizarInspectorBoletos() {
  mostrarModalidades();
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
  const causas = new Set();
  if (omitidos) for (const id of lugaresEditor) {
    const b = porId.get(id);
    if (b.estado !== 'libre') causas.add(b.estado === 'ocupada' ? 'ocupación' : 'bloqueo');
    else if (borradorBoletos.exclusiones.has(id)) causas.add('exclusión');
    else if (borradorBoletos.generales.has(b.zona)) causas.add('acceso general');
  }
  controlZona('impacto-boleto').textContent = [efecto, omitidos ? omitidos + ' sin cambiar por ' + [...causas].join(', ') + '.' : ''].filter(Boolean).join(' ');
  const subtotal = controlZona('subtotal-boleto');
  subtotal.hidden = !cantidad;
  subtotal.firstElementChild.textContent = cantidad + ' × ' + dinero(tipo.precioCentavos);
  subtotal.lastElementChild.textContent = dinero(totalCentavos);
  controlZona('asignar-boleto').disabled = !cambios.length;
  controlZona('quitar-boleto').disabled = !cantidad || (actuales.size === 1 && !actual);
}

function actualizarCapaBoletos(cambios) {
  if (revisionEditor && filtroRevision === 'sinBoleto') return cambiarCapaEditor('validacion');
  if (capaEditor !== 'boletos' || !cambios) return cambiarCapaEditor('boletos');
  for (const id of cambios) {
    const b = porId.get(id);
    const tipo = boletoDeLugar(b);
    b.nodo.style.setProperty('--zona', colorBoleto(tipo));
    b.nodo.classList.toggle('sin-boleto', !tipo);
    b.nodo.setAttribute('aria-label', etiquetaDe(b) + descripcionVistaEditor(b, tipo));
    b.nodo._apariencia = null;
  }
  actualizarEstadoEdicion();
}

const etiquetaBoleto = tipo => tipo ? ', ' + tipo.nombre + ', ' + dinero(tipo.precioCentavos) : ', sin boleto';

function editarAsignaciones(valor) {
  editandoBoletos = valor;
  cambiarCapaEditor(valor ? 'boletos' : 'zonas');
  actualizarInspectorZonas();
}

function aplicarBoletos(destino) {
  if (!editandoBoletos || probandoBoletos) return;
  const resultado = asignarBoletos(borradorBoletos, porId, lugaresEditor, destino);
  if (!resultado.asignaciones) return;
  const mensaje = destino ? plural(resultado.cambios.length, 'boleto asignado', 'boletos asignados') + ' · ' +
    borradorBoletos.categorias.get(destino).nombre : plural(resultado.cambios.length, 'boleto retirado', 'boletos retirados');
  registrarBoletos({ asignaciones: resultado.asignaciones }, mensaje, resultado.cambios);
  cerrarPanelTactil();
}

function registrarBoletos(cambios, mensaje, ids) {
  Object.assign(borradorBoletos, cambios);
  borradorBoletos.historial.registrar(fotoBoletos(borradorBoletos));
  refrescarBoletos(ids);
  anunciar(mensaje);
}

function refrescarBoletos(ids) {
  if (ids) actualizarCobertura();
  else {
    actualizarTipos(borradorBoletos);
    dibujarPanelBoletos();
  }
  actualizarCapaBoletos(ids);
  actualizarInspectorBoletos();
}

function restaurarBoletos(accion) {
  const estado = borradorBoletos.historial[accion]();
  if (!estado) return;
  const d = JSON.parse(estado.firma);
  Object.assign(borradorBoletos, { evento: d.evento, categorias: new Map(d.categorias), asignaciones: new Map(d.asignaciones),
    exclusiones: new Set(d.exclusiones), generales: new Map(d.generales), gruposCompletos: new Set(d.gruposCompletos) });
  refrescarBoletos();
  anunciar(accion === 'deshacer' ? 'Cambio comercial deshecho.' : 'Cambio comercial rehecho.');
}

controlZona('editar-boletos').onclick = () => editarAsignaciones(true);
controlZona('editar-zonas').onclick = () => editarAsignaciones(false);
controlZona('asignar-boleto').onclick = () => aplicarBoletos(borradorBoletos.destino);
controlZona('quitar-boleto').onclick = () => aplicarBoletos(null);
controlZona('sin-boleto').onclick = () => seleccionarLugares(butacasVisibles().filter(b => admiteAsignacion(borradorBoletos, b) && !boletoDeLugar(b)));

// ---- Simulacion local, sin tocar ni la seleccion de trabajo ni la de compra.
function alternarPruebaBoletos(valor) {
  reiniciarGestos();
  limpiarArea();
  cestaPrueba.clear();
  cantidadesPrueba.clear();
  entradasPrueba.clear();
  probandoBoletos = valor;
  actualizarBarraTactil();
  for (const boton of controlZona('leyenda-boletos').children) boton.disabled = valor;
  actualizarControlesBoletos();
  actualizarVistaEditor();
  dibujarButacas();
  reencuadrar(true);
  if (valor) {
    controlZona('titulo-prueba').textContent = controlZona('nombre-evento-editor').textContent;
    dibujarPrueba();
  }
  controlZona(valor ? 'volver-boletos' : 'vista-editor').focus();
  anunciar(valor ? 'Prueba los lugares con boleto. Esta simulación no reserva.' : ayudaSeleccionLugares());
}

function disponibleEnPrueba(b) {
  const general = borradorBoletos.generales.get(b.zona);
  return general ? general.cupo > 0 && !balanceBoletos.conflictos.has(b.zona) && Boolean(boletoDeLugar(b))
    : balanceBoletos.disponibles.has(b.id);
}

function probarLugar(b) {
  if (!disponibleEnPrueba(b)) return anunciar('Este lugar no está disponible en la simulación.');
  if (entradasPrueba.has(b.zona)) {
    abrirPanelTactil(botonPropiedades);
    return entradasPrueba.get(b.zona).focus();
  }
  const agregar = !cestaPrueba.has(b.id);
  const ids = b.grupo && borradorBoletos.gruposCompletos.has(b.grupo.id) ? balanceBoletos.grupos.get(b.grupo.id).ids : [b.id];
  for (const id of ids) {
    if (porId.has(id)) marcarLugarEditor(cestaPrueba, porId.get(id), agregar);
    else if (agregar) cestaPrueba.add(id);
    else cestaPrueba.delete(id);
  }
  resumirPrueba();
}

function dibujarPrueba() {
  const panel = controlZona('generales-prueba');
  panel.replaceChildren();
  entradasPrueba.clear();
  for (const [id, { cupo, categoriaId }] of borradorBoletos.generales) {
    const tipo = borradorBoletos.categorias.get(categoriaId);
    const etiqueta = document.createElement('label');
    const cantidad = document.createElement('input');
    Object.assign(cantidad, { type: 'number', min: 0, max: cupo, value: cantidadesPrueba.get(id) || 0,
      disabled: !cupo || balanceBoletos.conflictos.has(id) });
    cantidad.oninput = () => {
      if (cantidad.validity.valid && cantidad.valueAsNumber > 0) cantidadesPrueba.set(id, cantidad.valueAsNumber);
      else cantidadesPrueba.delete(id);
      cantidad.setAttribute('aria-invalid', String(!cantidad.validity.valid));
      resumirPrueba();
    };
    cantidad.onchange = () => {
      cantidad.value = cantidadesPrueba.get(id) || 0;
      cantidad.removeAttribute('aria-invalid');
    };
    etiqueta.append(nombreZonaVenta(id) + ' · ' + tipo.nombre + ' · ' + dinero(tipo.precioCentavos) +
      (balanceBoletos.conflictos.has(id) ? ' · Revisar cupo' : ' · Máx. ' + cupo), cantidad);
    panel.append(etiqueta);
    entradasPrueba.set(id, cantidad);
  }
  resumirPrueba();
}

function resumirPrueba() {
  const cuenta = controlZona('cuenta-prueba');
  const porTipo = new Map();
  let total = 0;
  let lugares = 0;
  function sumar(tipo, n) {
    porTipo.set(tipo, (porTipo.get(tipo) || 0) + n);
    total += tipo.precioCentavos * n;
    lugares += n;
  }
  for (const id of cestaPrueba) sumar(balanceBoletos.disponibles.get(id), 1);
  for (const [id, n] of cantidadesPrueba) sumar(borradorBoletos.categorias.get(borradorBoletos.generales.get(id).categoriaId), n);
  cuenta.replaceChildren();
  for (const [tipo, n] of porTipo) {
    const linea = document.createElement('p');
    linea.textContent = tipo.nombre + ' · ' + n + ' × ' + dinero(tipo.precioCentavos);
    cuenta.append(linea);
  }
  cuenta.append(plural(lugares, 'lugar', 'lugares') + ' · ' + dinero(total));
  actualizarCuentaTactil(lugares);
  controlZona('vaciar-prueba').disabled = !lugares;
}

controlZona('vaciar-prueba').onclick = () => {
  cestaPrueba.clear();
  cantidadesPrueba.clear();
  dibujarButacas();
  dibujarPrueba();
};
controlZona('volver-boletos').onclick = () => alternarPruebaBoletos(false);

// ---- El archivo de trabajo puede estar incompleto. No se carga como evento de venta.
function descargarBoletos() {
  if (resumenComercial(borradorBoletos, butacas).conflictos.size) {
    controlZona('configurar-general').click();
    return anunciar('Revisa el acceso general antes de descargar los boletos.');
  }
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
  if (sesion.historial.tieneCambios() && !confirm('¿Reemplazar los cambios sin descargar de este evento?')) return;
  iniciarBoletos(nuevo);
  dibujarPanelBoletos();
  editarAsignaciones(true);
  anunciar('Boletos de «' + nuevo.evento.nombre + '» cargados.');
};
