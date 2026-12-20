// ---- Capas de trabajo. La numeracion temporal nunca cambia la presentacion del mapa.
let capaEditor = 'zonas';
let numerosEditor = null;
let revisionEditor = null;
let loteActivo = null;
let realceActivo = false;
const vistaDeBoletos = () => capaEditor === 'boletos' || probandoBoletos;
const numerosEnEditor = () => modo === 'editor' && herramienta === 'seleccion' && !probandoBoletos && numerosEditor === true;
const clavesVista = {
  estructura: {
    fila: ['Filas', '#436ee8'], sector: ['Sectores', '#0b8974'], mesa: ['Mesas', '#9056d6'], palco: ['Palcos', '#ca6826'],
  },
  disponibilidad: {
    libre: ['Libres', '#07836c'], ocupada: ['Ocupados', '#cc425c'], bloqueada: ['Bloqueados', '#687489'],
  },
  validacion: {
    correcto: ['Sin avisos', '#288576'], pendiente: ['Por confirmar', '#ba700d'], conflicto: ['Conflicto', '#ce4153'],
  },
};
const motivosRevision = {
  pendiente: ['Zona por confirmar', 'Comprueba que la zona indica la ubicación física de todos estos lugares, independientemente del precio.'],
  mixta: ['Grupo en varias zonas', 'Asigna una sola zona a los lugares del grupo. Los ocupados se conservan.'],
  provisional: ['Nombre provisional', 'Elige un nombre definitivo para esta zona.'],
  nombre: ['Nombre repetido', 'Distingue esta zona de las demás con un nombre único.'],
  sinNombre: ['Zona sin nombre', 'Define el nombre de la zona física.'],
  incompleta: ['Falta etiqueta oficial', 'Completa las etiquetas en Diseño del recinto.'],
  repetida: ['Etiqueta repetida', 'Revisa la zona y la numeración de estos lugares en Diseño del recinto.'],
};

function claveVistaEditor(b) {
  if (capaEditor === 'estructura') return b.grupo ? (b.grupo.tipo === 'palco' ? 'palco' : 'mesa')
    : b.sectorFisico ? 'sector' : 'fila';
  if (capaEditor === 'disponibilidad') return b.estado;
  const avisos = revisionEditor.avisos.get(b.id);
  if (!avisos) return 'correcto';
  return avisos.size === 1 && avisos.has('pendiente') ? 'pendiente' : 'conflicto';
}

function colorVistaEditor(b, boleto) {
  if (vistaDeBoletos()) return colorBoleto(boleto);
  if (capaEditor === 'zonas') return coloresEditor.get(b.zona);
  return clavesVista[capaEditor][claveVistaEditor(b)][1];
}

function descripcionVistaEditor(b, boleto, avisos) {
  if (vistaDeBoletos()) return b.estado === 'libre' ? etiquetaBoleto(boleto) : '';
  if (avisos) return ', ' + [...avisos].map(tipo => motivosRevision[tipo][0]).join(', ');
  if (capaEditor === 'disponibilidad' && b.estado === 'libre') return ', libre en el plano local';
  if (capaEditor === 'estructura' && b.filaFisica) return ', ' + b.filaFisica.nombre;
  return '';
}

function prepararVistaEditor(activo) {
  if (!activo && capaEditor !== 'zonas') {
    capaEditor = 'zonas';
    controlZona('leyenda-vista').hidden = true;
    controlZona('leyenda-vista').replaceChildren();
    controlZona('lotes-revision').replaceChildren();
    controlZona('revision-editor').hidden = true;
  }
  revisionEditor = capaEditor === 'validacion' ? revisionDeLugares(planoEditable(), butacas) : null;
  loteActivo = null;
  controlZona('detalle-revision').hidden = true;
}

function cambiarCapaEditor(capa) {
  if (modo !== 'editor' || herramienta !== 'seleccion' || probandoBoletos) return;
  const distinta = capaEditor !== capa;
  capaEditor = capa;
  prepararVistaEditor(true);
  actualizarControlesBoletos();
  actualizarVistaEditor();
  if (distinta && revisionEditor) {
    controlZona('catalogo-editor').parentElement.scrollTop = 0;
    if (matchMedia('(max-width: 900px)').matches) controlZona('revision-editor').scrollIntoView({ block: 'start' });
  }
  if (distinta) reencuadrar(true);
  dibujarButacas();
  if (distinta) anunciar(revisionEditor?.lotes.length ? 'Elige un aviso para revisar los lugares afectados.' : ayudaSeleccionLugares);
}

for (const boton of controlZona('capas-editor').children) {
  boton.onclick = () => cambiarCapaEditor(boton.dataset.capa);
}

function actualizarVistaEditor() {
  for (const boton of controlZona('capas-editor').children) {
    boton.setAttribute('aria-pressed', String(capaEditor === boton.dataset.capa));
  }
  const nivel = nivelesDe(planoEditable()).find(n => n.id === salaActual.nivel);
  controlZona('numeros-editor').setAttribute('aria-pressed', String(numerosEditor ?? Boolean(nivel?.butacasNumeradas)));
  const leyenda = controlZona('leyenda-vista');
  leyenda.replaceChildren();
  leyenda.hidden = probandoBoletos || !clavesVista[capaEditor];
  if (!leyenda.hidden) {
    const grupos = new Map(Object.keys(clavesVista[capaEditor]).map(k => [k, []]));
    for (const b of porId.values()) grupos.get(claveVistaEditor(b)).push(b);
    for (const [clave, lista] of grupos) {
      if (!lista.length) continue;
      const [nombre, color] = clavesVista[capaEditor][clave];
      const boton = document.createElement('button');
      const muestra = document.createElement('span');
      muestra.className = 'color-editor';
      muestra.style.backgroundColor = color;
      boton.append(muestra, nombre + ' · ' + lista.length);
      boton.onclick = e => seleccionarLugares(lista, e.ctrlKey || e.metaKey, e.altKey);
      leyenda.append(boton);
    }
    if (capaEditor === 'disponibilidad') leyenda.append('Estado local · Sin consulta de venta');
  }
  controlZona('revision-editor').hidden = !revisionEditor;
  if (revisionEditor) dibujarRevision();
  else controlZona('lotes-revision').replaceChildren();
  dibujarRealceEditor();
}

controlZona('numeros-editor').onclick = () => {
  const nivel = nivelesDe(planoEditable()).find(n => n.id === salaActual.nivel);
  numerosEditor = !(numerosEditor ?? nivel?.butacasNumeradas);
  controlZona('numeros-editor').setAttribute('aria-pressed', String(numerosEditor));
  dibujarButacas();
};

// ---- El encuadre usa los limites del visor y el realce conserva los huecos.
function limpiarRealceEditor() {
  numerosEditor = null;
  quitarRealceEditor();
}

function quitarRealceEditor() {
  realceActivo = false;
  loteActivo = null;
  controlZona('detalle-revision').hidden = true;
  controlZona('lotes-revision').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  dibujarRealceEditor();
}

function dibujarRealceEditor() {
  const capa = controlZona('realce-editor');
  capa.replaceChildren();
  const activo = realceActivo && !probandoBoletos && lugaresEditor.size > 0;
  svg.classList.toggle('realzando', activo);
  if (!activo) return [];
  // Seguir el orden de las filas en el plano, aunque se hayan elegido a saltos.
  const seleccion = [...porId.values()].filter(b => lugaresEditor.has(b.id));
  const palcos = seleccion.filter(b => b.grupo?.tipo === 'palco');
  const trazos = contornosDeZona(seleccion.filter(b => b.grupo?.tipo !== 'palco'));
  for (const puntos of [...trazos, ...contornosDePalcos(palcos, centroDelEscenario(escenario))]) {
    capa.append(nodo('path', { d: trazoSuaveDeContorno(puntos) }));
  }
  return seleccion;
}

function realzarLugares(encuadrar) {
  if (!lugaresEditor.size || probandoBoletos) return;
  realceActivo = true;
  const seleccion = dibujarRealceEditor();
  if (encuadrar) encuadrarLugares(seleccion);
}
controlZona('enfocar-lugares').onclick = () => realzarLugares(true);

// ---- Revision de todos los pisos. La clave permite reencontrar el lote tras cambiar nivel.
function dibujarRevision() {
  const { lotes, avisos } = revisionEditor;
  const utilizables = butacas.filter(b => b.estado !== 'bloqueada').length;
  controlZona('resumen-revision').textContent = plural(butacas.length, 'lugar', 'lugares') + ' · ' + utilizables +
    ' utilizables. ' + (avisos.size ? plural(avisos.size, 'lugar por revisar', 'lugares por revisar') + '.' : 'Sin avisos de zonas ni etiquetas.');
  const lista = controlZona('lotes-revision');
  lista.replaceChildren();
  const niveles = new Map(salaActual.niveles.map(n => [n.id, n.nombre]));
  for (const lote of lotes) {
    const boton = document.createElement('button');
    boton.setAttribute('aria-pressed', String(loteActivo === lote));
    const texto = document.createElement('strong');
    texto.textContent = motivosRevision[lote.tipo][0] + ' · ' + lote.ids.size;
    const detalle = document.createElement('span');
    detalle.textContent = niveles.get(lote.nivel) + ' · ' + (lote.nombre || zonas[lote.zona]?.nombre);
    boton.append(texto, detalle);
    boton.onclick = () => revisarLote(lote);
    lista.append(boton);
  }
  controlZona('siguiente-revision').hidden = !lotes.length;
}

function revisarLote(lote) {
  if (!revisionEditor || probandoBoletos) return;
  if (salaActual.nivel !== lote.nivel) cambiarNivelVista(lote.nivel);
  const actual = revisionEditor.lotes.find(l => l.clave === lote.clave);
  if (!actual || actual.nivel !== salaActual.nivel) return;
  if (editandoBoletos) {
    editandoBoletos = false;
    actualizarControlesBoletos();
  }
  seleccionarLugares([...actual.ids].map(id => porId.get(id)));
  loteActivo = actual;
  const boton = controlZona('lotes-revision').children[revisionEditor.lotes.indexOf(actual)];
  boton.setAttribute('aria-pressed', 'true');
  boton.focus({ preventScroll: true });
  boton.scrollIntoView({ block: 'nearest' });
  const [titulo, ayuda] = motivosRevision[actual.tipo];
  controlZona('detalle-revision').hidden = false;
  controlZona('problema-revision').textContent = titulo + ' · ' + (actual.nombre || zonas[actual.zona].nombre);
  controlZona('ayuda-revision').textContent = ayuda;
  controlZona('aceptar-revision').hidden = actual.tipo !== 'pendiente';
  controlZona('renombrar-revision').hidden = !['nombre', 'provisional', 'sinNombre'].includes(actual.tipo);
  realzarLugares(true);
  if (matchMedia('(max-width: 900px)').matches) controlZona('capas-editor').scrollIntoView({ block: 'start' });
  anunciar('Revisando ' + plural(actual.ids.size, 'lugar', 'lugares') + '. Ajusta el plano para volver al encuadre completo.');
}

controlZona('siguiente-revision').onclick = () => {
  const { lotes } = revisionEditor;
  revisarLote(lotes[(lotes.indexOf(loteActivo) + 1) % lotes.length]);
};
controlZona('renombrar-revision').onclick = () => abrirDialogoZona(loteActivo.zona);
controlZona('aceptar-revision').onclick = () => {
  if (loteActivo?.tipo !== 'pendiente' || probandoBoletos || eventoConectado) return;
  const plano = confirmarZonasFisicas(planoEditable(), loteActivo);
  if (plano.motivo) return anunciar(plano.motivo);
  const n = loteActivo.ids.size;
  planos[tipoActual] = plano;
  regenerar('Zona física confirmada para ' + plural(n, 'lugar', 'lugares') + '.');
  controlZona(revisionEditor.lotes.length ? 'siguiente-revision' : 'capa-validacion').focus();
};
