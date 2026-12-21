// ---- Zonas y lugares. Los IDs de trabajo nunca entran en el mapa ni en la compra.
const controlZona = (id) => document.getElementById(id);
const lugaresEditor = new Set();
const coloresEditor = new Map();
const filasEditor = new Map();
const botonesLugares = new Map();
const ayudaSeleccionEscritorio = 'Elige una zona, toca butacas o arrastra. Ctrl suma áreas · Alt resta · Espacio desplaza.';
const ayudaSeleccionLugares = () => editorCompacto() ? consejosTactiles[gestoTactil] : ayudaSeleccionEscritorio;
const paletaEditor = ['#436ee8', '#9060d8', '#0b9986', '#e98932', '#d64c81', '#267992', '#72843a', '#b75038'];
const nombresPaleta = ['Azul', 'Violeta', 'Verde', 'Naranja', 'Rosa', 'Petróleo', 'Oliva', 'Terracota'];
let ultimoLugarEditor = null;
let destinoEditor = '';

function reiniciarLugares() {
  limpiarRealceEditor();
  prepararPrevision(controlZona('numeracion-prevista'));
  lugaresEditor.clear();
  botonesLugares.clear();
  filasEditor.clear();
  destinoEditor = '';
  ultimoLugarEditor = null;
  if (arrastre?.area) arrastre = null;
  limpiarArea();
}

function prepararEditorZonas() {
  const activo = modo === 'editor' && herramienta === 'seleccion';
  prepararBoletos(activo);
  prepararVistaEditor(activo);
  controlZona('app').classList.toggle('en-zonas', activo);
  controlZona('modo-diseno').setAttribute('aria-pressed', String(!activo));
  controlZona('modo-zonas').setAttribute('aria-pressed', String(activo));
  controlZona('lateral-configuracion').setAttribute('aria-label', activo ? 'Selección de lugares' : 'Piezas del plano');
  if (modo !== 'editor') return;
  controlZona('recinto-editor').textContent = TIPOS_DE_SALA[tipoActual].nombre;
  if (!activo) return;
  coloresEditor.clear();
  Object.entries(zonas).forEach(([id, z], i) => coloresEditor.set(id, z.color || paletaEditor[i % paletaEditor.length]));
}

function abrirSeccionEditor(nueva) {
  if (modo !== 'editor' || herramienta === nueva) return;
  cambiarHerramienta(nueva);
  reencuadrar(true);
}

controlZona('modo-zonas').onclick = () => abrirSeccionEditor('seleccion');
controlZona('modo-diseno').onclick = () => abrirSeccionEditor('mesas');
controlZona('vista-editor').onclick = () => {
  if (editandoBoletos) return alternarPruebaBoletos(true);
  cambiarModo('vista');
  controlZona('modo-editor').focus();
};
controlZona('menos-editor').onclick = () => controlZona('alejar').click();
controlZona('mas-editor').onclick = () => controlZona('acercar').click();
controlZona('ajustar-editor').onclick = () => {
  if (realceActivo && !probandoBoletos) anunciar('Plano completo. Se conserva la selección.');
  realceActivo = false;
  dibujarRealceEditor();
  controlZona('ajustar').click();
};
controlZona('guardar-editor').onclick = () => {
  if (editandoBoletos) return descargarBoletos();
  controlZona('nombre-guardar').value = controlZona('nombre-mapa').value;
  controlZona('dialogo-guardar').showModal();
  controlZona('nombre-guardar').select();
};
controlZona('cancelar-guardar').onclick = () => controlZona('dialogo-guardar').close();
controlZona('form-guardar-editor').onsubmit = (e) => {
  e.preventDefault();
  const nombre = controlZona('nombre-guardar').value.trim();
  if (!nombre) return controlZona('nombre-guardar').focus();
  controlZona('nombre-mapa').value = nombre;
  controlZona('dialogo-guardar').close();
  guardarMapa();
};

// ---- Seleccion. El indice de filas se renueva al cambiar la geometria o numeracion.
const claveFilaEditor = (b) => JSON.stringify([b.zona, b.sectorFisico?.id, b.filaFisica?.id, b.fila]);

function seleccionarLugares(lista, sumar = false, restar = false) {
  if (probandoBoletos) return;
  quitarRealceEditor();
  limpiarArea();
  const siguientes = new Set(sumar || restar ? lugaresEditor : []);
  for (const b of lista) {
    if (restar) siguientes.delete(b.id);
    else siguientes.add(b.id);
  }
  for (const id of lugaresEditor) if (!siguientes.has(id)) marcarLugarEditor(lugaresEditor, porId.get(id), false);
  for (const id of siguientes) if (!lugaresEditor.has(id)) marcarLugarEditor(lugaresEditor, porId.get(id), true);
  ultimoLugarEditor = restar ? null : lista.at(-1)?.id;
  actualizarInspectorZonas();
  anunciar(ayudaSeleccionLugares());
}

// Tocar solo los nodos que cambian. Las marcas de ocupacion y bloqueo prevalecen.
function marcarLugarEditor(conjunto, b, valor) {
  b.nodo.classList.toggle('elegida', valor);
  b.nodo.setAttribute('aria-checked', String(valor));
  b.nodo._apariencia = null;
  if (valor) { conjunto.add(b.id); ponerMarca(b); }
  else { conjunto.delete(b.id); b.nodo.querySelector('.marca-elegida')?.remove(); }
}

function elegirLugarEditor(b, e) {
  if (probandoBoletos) return probarLugar(b);
  const anterior = porId.get(ultimoLugarEditor);
  if (e.shiftKey && anterior && !b.grupo && !anterior.grupo && claveFilaEditor(anterior) === claveFilaEditor(b)) {
    const fila = filasEditor.get(claveFilaEditor(b));
    const i = fila.indexOf(anterior);
    const j = fila.indexOf(b);
    seleccionarLugares(fila.slice(Math.min(i, j), Math.max(i, j) + 1), true, e.altKey);
    ultimoLugarEditor = b.id;
  } else seleccionarLugares([b], true, e.altKey || lugaresEditor.has(b.id));
}

controlZona('limpiar-lugares').onclick = () => seleccionarLugares([]);
controlZona('todos-lugares').onclick = () => seleccionarLugares(indiceEditor.visibles);
controlZona('grupo-lugares').onclick = () => {
  const grupo = porId.get(ultimoLugarEditor)?.grupo;
  if (grupo) seleccionarLugares(lugaresPorGrupo.get(grupo.id), true);
};
document.addEventListener('keydown', (e) => {
  if (herramienta !== 'seleccion' || e.defaultPrevented || e.target.closest('dialog')) return;
  if (probandoBoletos) {
    if (e.key === 'Escape') alternarPruebaBoletos(false);
    return;
  }
  if (e.key === 'Escape') {
    if (arrastre?.area) { arrastre = null; limpiarArea(); anunciar('Área cancelada.'); }
    else seleccionarLugares([]);
  } else if (svg.contains(e.target) && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    seleccionarLugares(indiceEditor.visibles);
  }
});

function muestraZona(id) {
  const marca = document.createElement('span');
  marca.className = 'color-editor';
  marca.style.backgroundColor = coloresEditor.get(id);
  return marca;
}

function botonLugares(lista, texto, etiqueta) {
  const boton = document.createElement('button');
  boton.textContent = texto;
  boton.disabled = !lista.length;
  boton.setAttribute('aria-label', etiqueta + ', ' + plural(lista.length, 'lugar', 'lugares'));
  boton.onclick = (e) => {
    seleccionarLugares(lista, e.ctrlKey || e.metaKey || gestoTactil === 'sumar', e.altKey || gestoTactil === 'restar');
    if (boton.dataset.zona) realzarLugares(false);
    cerrarPanelTactil();
  };
  botonesLugares.set(boton, lista);
  return boton;
}

function dibujarEditorZonas() {
  const { visibles, porZona } = indiceEditor;
  filasEditor.clear();
  botonesLugares.clear();
  for (const b of visibles) {
    if (b.grupo) continue;
    const clave = claveFilaEditor(b);
    if (!filasEditor.has(clave)) filasEditor.set(clave, []);
    filasEditor.get(clave).push(b);
  }
  const origen = controlZona('zonas-origen');
  const destinos = controlZona('zonas-destino');
  const barra = controlZona('barra-aforo');
  origen.replaceChildren();
  destinos.replaceChildren();
  barra.replaceChildren();
  if (!porZona.has(destinoEditor)) destinoEditor = '';
  for (const [id, lista] of porZona) {
    const nombre = zonas[id].nombre;
    const fila = document.createElement('div');
    const boton = botonLugares(lista, nombre, 'Seleccionar ' + nombre);
    boton.dataset.zona = id;
    const cuenta = document.createElement('span');
    cuenta.textContent = lista.length;
    boton.prepend(muestraZona(id));
    boton.append(cuenta);
    const editar = document.createElement('button');
    editar.setAttribute('aria-label', 'Editar ' + nombre);
    editar.append(iconoDe('editar'));
    editar.onclick = () => abrirDialogoZona(id);
    fila.append(boton, editar);
    origen.append(fila);
    const tramo = muestraZona(id);
    tramo.style.flexGrow = lista.length;
    barra.append(tramo);

    const opcion = document.createElement('label');
    const radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: 'destino-zona', value: id, checked: destinoEditor === id });
    radio.onchange = () => { destinoEditor = id; actualizarInspectorZonas(); };
    opcion.append(muestraZona(id), nombre, radio);
    destinos.append(opcion);
  }
  controlZona('capacidad-editor').textContent = plural(visibles.length, 'lugar', 'lugares');
  controlZona('detalle-aforo').textContent = plural(visibles.filter(b => b.estado === 'bloqueada').length, 'bloqueado', 'bloqueados') +
    ' · ' + plural(visibles.filter(b => b.estado === 'ocupada').length, 'ocupado', 'ocupados');
  const filas = controlZona('filas-editor');
  filas.replaceChildren();
  controlZona('atajos-filas').hidden = !filasEditor.size;
  const secciones = new Map();
  for (const lista of filasEditor.values()) {
    const b = lista[0];
    const nombre = zonas[b.zona].nombre + (b.sectorFisico ? ' · ' + b.sectorFisico.nombre : '');
    const clave = JSON.stringify([b.zona, b.sectorFisico?.id]);
    if (!secciones.has(clave)) {
      const grupo = document.createElement('div');
      const titulo = document.createElement('p');
      titulo.textContent = nombre;
      grupo.append(titulo);
      filas.append(grupo);
      secciones.set(clave, grupo);
    }
    secciones.get(clave).append(botonLugares(lista, b.fila, nombre + ', fila ' + b.fila));
  }
  dibujarPanelBoletos();
  actualizarVistaEditor();
  actualizarInspectorZonas();
}

// Comparar etiquetas solo bajo demanda para mantener agil cada gesto de seleccion.
// Al cambiar el destino o los IDs, la prevision anterior deja de ser aplicable.
function prepararPrevision(elemento, plano, zona, disponible) {
  elemento.open = false;
  elemento.hidden = !disponible;
  const panel = elemento.querySelector('section');
  panel.replaceChildren();
  elemento.ontoggle = null;
  if (!disponible) return;
  elemento.ontoggle = () => {
    if (!elemento.open || elemento.hidden || !indiceEditor) return;
    const { cambios, motivo } = preverNumeracionDeZona(tipoActual, plano, indiceEditor.visibles, lugaresEditor, zona);
    if (motivo || !cambios.length) {
      panel.textContent = motivo || 'Se conservará la numeración de todos los lugares.';
      return;
    }
    const vecinos = cambios.filter(c => !lugaresEditor.has(c.id)).length;
    const total = document.createElement('p');
    total.textContent = plural(cambios.length, 'lugar cambia', 'lugares cambian') + ' de numeración.' +
      (vecinos ? ' ' + plural(vecinos, 'queda', 'quedan') + ' fuera de la selección.' : '');
    const lista = document.createElement('ul');
    const mas = document.createElement('button');
    mas.type = 'button';
    mas.textContent = 'Ver más cambios';
    panel.replaceChildren(total, lista, mas);
    let desde = 0;
    const mostrarPagina = () => {
      for (const cambio of cambios.slice(desde, desde + 20)) {
        const fila = document.createElement('li');
        const id = document.createElement('strong');
        id.textContent = cambio.id;
        fila.append(id, cambio.antes + ' → ' + cambio.despues);
        lista.append(fila);
      }
      desde += 20;
      mas.hidden = desde >= cambios.length;
    };
    mas.onclick = mostrarPagina;
    mostrarPagina();
  };
}

function actualizarInspectorZonas() {
  const n = lugaresEditor.size;
  if (!probandoBoletos) actualizarCuentaTactil(n);
  const seleccion = [...lugaresEditor].map(id => porId.get(id));
  const nombres = new Set(seleccion.map(b => zonas[b.zona].nombre));
  const filas = new Set(seleccion.filter(b => !b.grupo).map(b => b.fila));
  controlZona('cuenta-lugares').textContent = plural(n, 'lugar', 'lugares');
  controlZona('origen-lugares').textContent = !n ? 'Selecciona una zona, una fila o lugares en el plano.'
    : (nombres.size > 2 ? nombres.size + ' zonas' : [...nombres].join(', ')) +
      (filas.size ? ' · ' + (filas.size > 4 ? filas.size + ' filas' : (filas.size === 1 ? 'Fila ' : 'Filas ') + [...filas].join(', ')) : '');
  controlZona('limpiar-lugares').disabled = !n;
  controlZona('enfocar-lugares').disabled = !n;
  controlZona('crear-desde-seleccion').disabled = !n;
  const grupo = porId.get(ultimoLugarEditor)?.grupo;
  controlZona('grupo-lugares').hidden = !grupo || lugaresPorGrupo.get(grupo.id).every(b => lugaresEditor.has(b.id));
  if (grupo) controlZona('grupo-lugares').textContent = 'Completar ' + grupo.nombre;
  for (const [boton, lista] of botonesLugares) {
    const valor = String(Boolean(lista.length) && lista.every(b => lugaresEditor.has(b.id)));
    if (boton.getAttribute('aria-pressed') !== valor) boton.setAttribute('aria-pressed', valor);
  }
  if (editandoBoletos) {
    prepararPrevision(controlZona('numeracion-prevista'));
    return actualizarInspectorBoletos();
  }
  const previa = n && destinoEditor ? preverZonaDeLugares(planoEditable(), indiceEditor.visibles, lugaresEditor, destinoEditor) : null;
  const cambios = previa?.cambios?.length || 0;
  const omitidas = previa?.ocupadas || 0;
  prepararPrevision(controlZona('numeracion-prevista'), planoEditable(), destinoEditor, cambios);
  controlZona('impacto-zona').textContent = !n ? 'La asignación solo afecta al nivel visible.'
    : !previa ? 'Elige la zona que recibirán los lugares seleccionados.'
    : previa.motivo || (cambios ? plural(cambios, 'lugar', 'lugares') + ' → ' + zonas[destinoEditor].nombre : 'Sin cambios') +
      (omitidas ? ' · ' + omitidas + ' sin mover por ocupación' : '') +
      (cambios && planoEditable().modoNumeracion !== 'oficial' ? '. Se recalculará la numeración automática.' : '');
  controlZona('asignar-lugares').disabled = !cambios;
  if (cambios && borradorBoletos.asignaciones.size) controlZona('impacto-zona').textContent += ' Se conservan los boletos.';
}

function confirmarLugares(plano, zona) {
  const resultado = asignarZonaDeLugares(plano, indiceEditor.visibles, lugaresEditor, zona);
  if (resultado.motivo || !resultado.cambios.length) return resultado.motivo || 'No hay lugares que cambiar.';
  const lugares = capaEditor === 'zonas' && plano === planos[tipoActual] ? resultado.cambios : null;
  planos[tipoActual] = resultado.plano;
  if (capaEditor !== 'validacion') capaEditor = 'zonas';
  destinoEditor = zona;
  regenerar(plural(resultado.cambios.length, 'lugar asignado', 'lugares asignados') + ' a «' +
    plano.zonas.find(z => z.id === zona).nombre + '».' + (resultado.ocupadas ? ' Sin mover por ocupación: ' + resultado.ocupadas + '.' : ''),
    undefined, { lugares });
}
controlZona('asignar-lugares').onclick = () => {
  const motivo = confirmarLugares(planoEditable(), destinoEditor);
  if (motivo) anunciar(motivo);
  else cerrarPanelTactil();
};

// ---- Crear y asignar comparten un solo paso del historial.
const dialogoZona = controlZona('dialogo-zona');
dialogoZona.addEventListener('close', () => {
  if (!dialogoZona.open) prepararPrevision(controlZona('numeracion-nueva'));
});
const nombreZonaEditor = controlZona('nombre-zona-editor');
nombreZonaEditor.maxLength = NOMBRE_MAXIMO;
let zonaEnEdicion = '';
let crearConLugares = false;

function abrirDialogoZona(id, asignar = false) {
  zonaEnEdicion = id;
  crearConLugares = asignar;
  nombreZonaEditor.value = zonas[id]?.nombre || '';
  controlZona('titulo-zona').textContent = id ? 'Editar zona' : 'Crear zona física';
  controlZona('aceptar-zona-editor').textContent = id ? 'Guardar' : asignar ? 'Crear y asignar' : 'Crear';
  const borrar = controlZona('borrar-zona-editor');
  borrar.hidden = !id;
  const bloqueo = id && motivoEliminarZona(planoEditable(), id);
  borrar.disabled = Boolean(bloqueo);
  const paleta = controlZona('paleta-editor');
  paleta.replaceChildren();
  const usados = new Set(coloresEditor.values());
  const elegido = coloresEditor.get(id) || paletaEditor.find(c => !usados.has(c)) || paletaEditor[0];
  [...new Set([...paletaEditor, elegido])].forEach((color, i) => {
    const radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: 'color-zona', value: color, checked: color === elegido });
    radio.style.backgroundColor = color;
    radio.setAttribute('aria-label', nombresPaleta[i] || color);
    paleta.append(radio);
  });
  const aviso = controlZona('aviso-zona');
  aviso.textContent = bloqueo ? 'No se puede eliminar. ' + bloqueo : '';
  controlZona('aceptar-zona-editor').disabled = false;
  controlZona('numeracion-nueva').hidden = !asignar;
  if (asignar) {
    const nuevo = agregarZona(planoEditable());
    const previa = nuevo.motivo ? nuevo : preverZonaDeLugares(nuevo, indiceEditor.visibles, lugaresEditor, nuevo.zonas.at(-1).id);
    aviso.textContent = previa.motivo || (plural(previa.cambios.length, 'lugar', 'lugares') + ' para asignar.' +
      (previa.ocupadas ? ' Sin mover por ocupación: ' + previa.ocupadas + '.' : '') +
      (planoEditable().modoNumeracion === 'oficial' ? '' : ' Se recalculará la numeración automática.'));
    controlZona('aceptar-zona-editor').disabled = !previa.cambios?.length;
    prepararPrevision(controlZona('numeracion-nueva'), nuevo, nuevo.zonas?.at(-1).id, previa.cambios?.length);
  }
  dialogoZona.showModal();
  nombreZonaEditor.select();
}

controlZona('crear-zona-editor').onclick = () => abrirDialogoZona('');
controlZona('crear-desde-seleccion').onclick = () => abrirDialogoZona('', true);
controlZona('cancelar-zona-editor').onclick = () => dialogoZona.close();
controlZona('borrar-zona-editor').onclick = () => {
  const plano = eliminarZona(planoEditable(), zonaEnEdicion);
  if (plano.motivo) { controlZona('aviso-zona').textContent = plano.motivo; return; }
  dialogoZona.close();
  planos[tipoActual] = plano;
  regenerar('Zona eliminada.');
  controlZona('crear-zona-editor').focus();
};
controlZona('form-zona-editor').onsubmit = (e) => {
  e.preventDefault();
  const nombre = nombreZonaEditor.value.trim();
  const color = controlZona('paleta-editor').querySelector(':checked').value;
  const aviso = controlZona('aviso-zona');
  const plano = zonaEnEdicion ? planoEditable() : agregarZona(planoEditable(), nombre);
  if (plano.motivo) { aviso.textContent = plano.motivo; return; }
  const id = zonaEnEdicion || plano.zonas.at(-1).id;
  const nuevo = editarZona(plano, id, { nombre, color });
  if (nuevo.motivo) { aviso.textContent = nuevo.motivo; return; }
  if (crearConLugares) {
    const motivo = confirmarLugares(nuevo, id);
    if (motivo) { aviso.textContent = motivo; return; }
  } else {
    planos[tipoActual] = nuevo;
    if (!zonaEnEdicion) destinoEditor = id;
    regenerar('Zona «' + nombre + '» ' + (zonaEnEdicion ? 'actualizada.' : 'creada.'), undefined,
      { zonaEditada: zonaEnEdicion });
  }
  dialogoZona.close();
  if (crearConLugares && editorCompacto()) return cerrarPanelTactil();
  controlZona('zonas-origen').querySelector('[data-zona="' + id + '"]').nextElementSibling.focus();
};
