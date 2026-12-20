// ---- Configuracion del evento y del catalogo. Los formularios no escriben hasta confirmar.
function errorComercial(seccion, mensaje) {
  const aviso = controlZona('error-' + seccion);
  aviso.textContent = mensaje || '';
  aviso.hidden = !mensaje;
}

for (const seccion of ['evento', 'tipo', 'general']) {
  controlZona('cancelar-' + seccion).onclick = () => controlZona('dialogo-' + seccion).close();
}

controlZona('configurar-evento').onclick = () => {
  const { evento } = borradorBoletos;
  controlZona('evento-nombre').value = evento.nombre;
  controlZona('evento-fecha').value = evento.fecha || '';
  controlZona('evento-id').value = evento.id;
  controlZona('evento-limpiar').checked = false;
  errorComercial('evento');
  controlZona('dialogo-evento').showModal();
};

controlZona('form-evento').onsubmit = e => {
  e.preventDefault();
  const evento = { ...borradorBoletos.evento, nombre: controlZona('evento-nombre').value.trim(),
    fecha: controlZona('evento-fecha').value.trim(), id: controlZona('evento-id').value.trim() };
  if (!evento.nombre || !idDeEventoValido(evento.id)) return errorComercial('evento', 'Revisa el nombre y el identificador.');
  const cambios = { evento };
  if (controlZona('evento-limpiar').checked) {
    const tipo = { id: 'general', nombre: 'General', precioCentavos: 0, activa: true };
    Object.assign(cambios, { categorias: new Map([[tipo.id, tipo]]), asignaciones: new Map(),
      exclusiones: new Set(), generales: new Map(), gruposCompletos: new Set() });
  }
  controlZona('dialogo-evento').close();
  registrarBoletos(cambios, 'Evento actualizado.');
};

function opcionesDeTipo(selector, omitir) {
  selector.replaceChildren();
  for (const tipo of borradorBoletos.categorias.values()) {
    if (tipo.activa && tipo.id !== omitir) selector.add(new Option(tipo.nombre + ' · ' + dinero(tipo.precioCentavos), tipo.id));
  }
}

function mostrarTipo() {
  const { categorias, asignaciones, generales } = borradorBoletos;
  const tipo = categorias.get(controlZona('tipo-actual').value);
  controlZona('tipo-nombre').value = tipo?.nombre || '';
  controlZona('tipo-precio').value = tipo ? (tipo.precioCentavos / 100).toFixed(2) : '';
  controlZona('tipo-activo').checked = tipo?.activa ?? true;
  controlZona('eliminar-tipo').hidden = !tipo;
  let lugares = 0;
  let accesos = 0;
  for (const id of asignaciones.values()) if (id === tipo?.id) lugares++;
  for (const g of generales.values()) if (g.categoriaId === tipo?.id) accesos++;
  controlZona('uso-tipo').textContent = tipo
    ? lugares + ' lugares · ' + accesos + ' zonas generales. Los cambios se aplican a todo el evento.'
    : 'Admite cortesías (0) y hasta dos decimales.';
  controlZona('sustitucion-tipo').hidden = !lugares && !accesos;
  const reemplazo = controlZona('tipo-reemplazo');
  opcionesDeTipo(reemplazo, tipo?.id);
  reemplazo.add(new Option('Elegir reemplazo…', ''), 0);
  reemplazo.value = '';
  errorComercial('tipo');
}

function abrirTipos(nuevo) {
  const selector = controlZona('tipo-actual');
  selector.replaceChildren(new Option('＋ Nuevo tipo', ''));
  for (const c of borradorBoletos.categorias.values()) selector.add(new Option(c.nombre + (c.activa ? '' : ' (inactivo)'), c.id));
  selector.value = nuevo ? '' : borradorBoletos.destino;
  mostrarTipo();
  controlZona('dialogo-tipo').showModal();
  controlZona('tipo-nombre').focus();
}

function guardarTipo(eliminar) {
  const id = controlZona('tipo-actual').value || null;
  let siguiente = 1;
  while (borradorBoletos.categorias.has('tipo_' + siguiente)) siguiente++;
  const tipo = eliminar ? null : { id: id || 'tipo_' + siguiente, nombre: controlZona('tipo-nombre').value.trim(),
    precioCentavos: precioEnCentavos(controlZona('tipo-precio').value), activa: controlZona('tipo-activo').checked };
  const cambios = cambiarCategoria(borradorBoletos, id, tipo, controlZona('tipo-reemplazo').value);
  if (cambios.motivo) return errorComercial('tipo', cambios.motivo);
  if (eliminar && !confirm('¿Eliminar el tipo «' + borradorBoletos.categorias.get(id).nombre + '» del evento?')) return;
  if (tipo?.activa) borradorBoletos.destino = tipo.id;
  controlZona('dialogo-tipo').close();
  registrarBoletos(cambios, eliminar ? 'Tipo eliminado.' : 'Tipo de boleto guardado.');
}

controlZona('nuevo-tipo').onclick = () => abrirTipos(true);
controlZona('configurar-tipos').onclick = () => abrirTipos(false);
controlZona('tipo-actual').onchange = mostrarTipo;
controlZona('eliminar-tipo').onclick = () => guardarTipo(true);
controlZona('form-tipo').onsubmit = e => { e.preventDefault(); guardarTipo(false); };

// ---- La seleccion indica grupos completos, pero las exclusiones son por lugar.
function alcanceComercial() {
  const grupos = new Set();
  const libres = [];
  let excluidos = 0;
  for (const id of lugaresEditor) {
    const b = porId.get(id);
    if (b?.grupo) grupos.add(b.grupo.id);
    if (b?.estado !== 'libre') continue;
    libres.push(id);
    if (borradorBoletos.exclusiones.has(id)) excluidos++;
  }
  return { grupos, libres, excluidos };
}

function mostrarModalidades() {
  const { grupos, libres, excluidos } = alcanceComercial();
  const completos = [...grupos].filter(id => borradorBoletos.gruposCompletos.has(id)).length;
  const pendientes = [...grupos].filter(id => balanceBoletos.incompletos.has(id)).length;
  controlZona('estado-grupos').textContent = grupos.size
    ? completos + ' de ' + grupos.size + ' grupos en venta completa. Afecta a toda la mesa o palco y suma sus precios.' +
      (pendientes ? ' Sin venta por grupo incompleto o zonas distintas (' + pendientes + ').' : '')
    : 'Elige un lugar de una mesa o palco para cambiar cómo se vende.';
  controlZona('venta-completa').disabled = completos === grupos.size;
  controlZona('venta-individual').disabled = !completos;
  controlZona('estado-exclusiones').textContent = excluidos + ' de ' + libres.length + ' libres excluidos del evento. Se conservan los boletos.';
  controlZona('excluir-lugares').disabled = excluidos === libres.length;
  controlZona('incluir-lugares').disabled = !excluidos;
}

function cambiarVentaCompleta(completa) {
  const gruposCompletos = new Set(borradorBoletos.gruposCompletos);
  for (const id of alcanceComercial().grupos) {
    if (completa) gruposCompletos.add(id);
    else gruposCompletos.delete(id);
  }
  registrarBoletos({ gruposCompletos }, completa ? 'Venta por grupo completo.' : 'Venta individual.');
}

function excluirLugares(excluir) {
  const exclusiones = new Set(borradorBoletos.exclusiones);
  for (const id of alcanceComercial().libres) {
    if (excluir) exclusiones.add(id);
    else exclusiones.delete(id);
  }
  registrarBoletos({ exclusiones }, excluir ? 'Exclusión aplicada al evento.' : 'Lugares reincorporados.');
}

controlZona('venta-completa').onclick = () => cambiarVentaCompleta(true);
controlZona('venta-individual').onclick = () => cambiarVentaCompleta(false);
controlZona('excluir-lugares').onclick = () => excluirLugares(true);
controlZona('incluir-lugares').onclick = () => excluirLugares(false);

// ---- Una modalidad general por zona fisica, incluso si ocupa varios pisos.
const nombreZonaVenta = id => zonas[id]?.nombre || id;
function mostrarGeneral() {
  const id = controlZona('general-zona').value;
  const zona = balanceBoletos.zonasVenta.get(id);
  const actual = borradorBoletos.generales.get(id);
  controlZona('general-aforo').textContent = (zona?.libres || 0) + ' libres sin excluir · ' +
    (actual ? 'Cupo actual ' + actual.cupo : 'Venta por lugar');
  controlZona('general-cupo').value = actual?.cupo ?? zona?.libres ?? 0;
  controlZona('general-tipo').value = actual?.categoriaId || borradorBoletos.destino;
  controlZona('quitar-general').hidden = !actual;
  controlZona('aplicar-general').disabled = !zona || zona.conGrupos;
  errorComercial('general', motivoGeneral(borradorBoletos, zona, actual || { categoriaId: borradorBoletos.destino, cupo: 0 }));
}

controlZona('configurar-general').onclick = () => {
  const selector = controlZona('general-zona');
  selector.replaceChildren();
  const ids = new Set([...balanceBoletos.zonasVenta.keys(), ...borradorBoletos.generales.keys()]);
  for (const id of ids) selector.add(new Option(nombreZonaVenta(id) + (borradorBoletos.generales.has(id) ? ' · General' : ''), id));
  const primera = porId.get(lugaresEditor.values().next().value)?.zona;
  const sugerida = balanceBoletos.conflictos.keys().next().value || primera;
  if (sugerida) selector.value = sugerida;
  opcionesDeTipo(controlZona('general-tipo'));
  mostrarGeneral();
  controlZona('dialogo-general').showModal();
};
controlZona('general-zona').onchange = mostrarGeneral;

function guardarGeneral(quitar) {
  const generales = new Map(borradorBoletos.generales);
  const zona = controlZona('general-zona').value;
  if (quitar) generales.delete(zona);
  else {
    const texto = controlZona('general-cupo').value.trim();
    const general = { zona, categoriaId: controlZona('general-tipo').value, cupo: /^\d+$/.test(texto) ? Number(texto) : NaN };
    const motivo = motivoGeneral(borradorBoletos, balanceBoletos.zonasVenta.get(zona), general);
    if (motivo) return errorComercial('general', motivo);
    generales.set(zona, general);
  }
  controlZona('dialogo-general').close();
  registrarBoletos({ generales }, quitar ? 'Venta por lugar restaurada.' : 'Cupo actualizado para todos los niveles.');
}
controlZona('quitar-general').onclick = () => guardarGeneral(true);
controlZona('form-general').onsubmit = e => { e.preventDefault(); guardarGeneral(false); };

function dibujarBalance() {
  const { aforo, pendientes, excluidos, incompletos, totalCentavos, porTipo, conflictos, zonasVenta } = balanceBoletos;
  const panel = controlZona('balance-boletos');
  panel.replaceChildren();
  function linea(texto, dato) {
    const p = document.createElement('p');
    const valor = document.createElement('strong');
    valor.textContent = dato;
    p.append(texto, valor);
    panel.append(p);
  }
  linea('Aforo en venta', aforo);
  linea('Ingreso potencial', dinero(totalCentavos));
  linea('Sin boleto', pendientes);
  linea('Excluidos', excluidos);
  if (incompletos.size) linea('Grupos sin venta', incompletos.size);
  for (const tipo of borradorBoletos.categorias.values()) {
    const n = porTipo.get(tipo.id) || 0;
    if (tipo.activa) linea(tipo.nombre + ' × ' + n, dinero(tipo.precioCentavos * n));
  }
  for (const [id, g] of borradorBoletos.generales) linea(nombreZonaVenta(id) + ' · General', 'Cupo ' + g.cupo);
  controlZona('configurar-general').disabled = !zonasVenta.size && !conflictos.size;
  const aviso = controlZona('conflictos-comercio');
  aviso.hidden = !conflictos.size;
  aviso.textContent = [...conflictos].map(([id, motivo]) => nombreZonaVenta(id) + ' · ' + motivo).join(' ');
  if (conflictos.size) controlZona('modalidades-editor').open = true;
}
