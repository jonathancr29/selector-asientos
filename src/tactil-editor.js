// ---- Los paneles reutilizan los controles del escritorio. Abrirlos no cambia el encuadre.
const pantallaCompacta = matchMedia('(max-width: 1050px), (max-height: 600px), (pointer: coarse) and (max-width: 1366px)');
const barraTactil = controlZona('barra-tactil');
const botonHerramientas = controlZona('abrir-herramientas');
const botonPropiedades = controlZona('abrir-propiedades');
const editorCompacto = () => modo === 'editor' && pantallaCompacta.matches;
let panelTactil = null;
let gestoTactil = 'elegir';

function cerrarPanelTactil(devolverFoco = true) {
  if (!panelTactil) return;
  const { panel, boton } = panelTactil;
  panelTactil = null;
  panel.classList.remove('panel-abierto');
  controlZona('fondo-tactil').hidden = true;
  boton.setAttribute('aria-expanded', 'false');
  if (devolverFoco) boton.focus({ preventScroll: true });
}

function abrirPanelTactil(boton) {
  if (!editorCompacto() || boton.hidden || boton === panelTactil?.boton) return;
  cerrarPanelTactil(false);
  const panel = controlZona(boton.getAttribute('aria-controls'));
  panelTactil = { boton, panel };
  panel.classList.add('panel-abierto');
  controlZona('fondo-tactil').hidden = false;
  boton.setAttribute('aria-expanded', 'true');
  panel.scrollTop = 0;
  panel.querySelector('.cabecera-panel button').focus({ preventScroll: true });
}

for (const boton of [botonHerramientas, botonPropiedades]) {
  boton.onclick = () => panelTactil?.boton === boton ? cerrarPanelTactil() : abrirPanelTactil(boton);
}
for (const cerrar of document.querySelectorAll('.cabecera-panel button')) cerrar.onclick = () => cerrarPanelTactil();
controlZona('fondo-tactil').onclick = () => cerrarPanelTactil();
document.addEventListener('focusin', e => {
  if (panelTactil && !panelTactil.panel.contains(e.target) && !e.target.closest('dialog, #barra-tactil')) cerrarPanelTactil(false);
});
document.addEventListener('keydown', e => {
  if (!panelTactil || e.key !== 'Escape' || e.target.closest('dialog')) return;
  e.preventDefault();
  e.stopPropagation();
  cerrarPanelTactil();
}, true);

function actualizarCuentaTactil(n) {
  const cuenta = controlZona('cuenta-tactil');
  const texto = n ? String(n) : '';
  if (cuenta.textContent !== texto) cuenta.textContent = texto;
}

function actualizarIndicadorDiseno() {
  const gesto = editorCompacto() ? gestoTactil : 'elegir';
  controlZona('indicador-diseno').textContent = gesto === 'mover' ? 'Mover'
    : gesto === 'sumar' ? 'Sumar' : usandoLazo ? 'Lazo' : nombresHerramienta[herramienta];
}

function actualizarBarraTactil() {
  const seleccionando = herramienta === 'seleccion';
  const prueba = probandoBoletos;
  const piezas = herramienta === 'mesas';
  const activo = editorCompacto() && !prueba;
  svg.classList.toggle('ajusta-hoja', construyendo() && !prueba && !usandoLazo && (!activo || gestoTactil === 'elegir'));
  svg.classList.toggle('desplazando', activo && gestoTactil === 'mover');
  if (!editorCompacto()) return;
  botonHerramientas.hidden = prueba;
  botonHerramientas.querySelector('span').textContent = seleccionando ? 'Zonas' : 'Piezas';
  botonPropiedades.querySelector('span').textContent = prueba ? 'Cesta' : seleccionando ? 'Asignar' : 'Editar';
  controlZona('lateral-herramientas').querySelector('.cabecera-panel strong').textContent = seleccionando ? 'Zonas y filas' : 'Diseño del recinto';
  controlZona('lateral-configuracion').querySelector('.cabecera-panel strong').textContent = prueba ? 'Simulación' : seleccionando ? 'Asignar lugares' : 'Editar plano';
  for (const b of barraTactil.querySelectorAll('[data-gesto]')) {
    const accion = b.dataset.gesto;
    b.hidden = prueba || (accion === 'sumar' && !seleccionando && !piezas) || (accion === 'restar' && !seleccionando);
    b.setAttribute('aria-pressed', String(accion === gestoTactil && (accion !== 'elegir' || seleccionando || (piezas && !usandoLazo))));
  }
  if (!prueba) actualizarCuentaTactil(seleccionando ? lugaresEditor.size : piezasActivas.size);
}

function reiniciarGestos() {
  cancelarPunteros();
  cerrarPanelTactil(false);
  gestoTactil = 'elegir';
  svg.classList.remove('desplazando');
}

const consejosTactiles = {
  elegir: 'Toca para elegir o arrastra para seleccionar. Dos dedos desplazan y acercan.',
  sumar: 'Toca o dibuja un área para añadir a la selección.',
  restar: 'Toca o dibuja un área para quitar de la selección.',
  mover: 'Arrastra para desplazar. Usa dos dedos para acercar o alejar.',
};
for (const b of barraTactil.querySelectorAll('[data-gesto]')) b.onclick = () => {
  cerrarPanelTactil(false);
  cancelarPunteros();
  const accion = b.dataset.gesto;
  if (accion === 'elegir' && herramienta !== 'seleccion') elegirModoDiseno(false);
  gestoTactil = accion;
  if (enDiseno()) actualizarIndicadorDiseno();
  actualizarBarraTactil();
  anunciar(consejosTactiles[accion]);
};

function adaptarEditor() {
  const estado = controlZona('estado');
  const ayudaAnterior = estado.textContent;
  reiniciarGestos();
  controlZona('app').classList.toggle('compacto', pantallaCompacta.matches);
  for (const id of ['limpiar-piezas', 'limpiar-lugares']) controlZona(id).textContent = pantallaCompacta.matches ? 'Limpiar' : '×';
  controlZona('pista-biblioteca').textContent = pantallaCompacta.matches
    ? 'Elige una pieza y toca la hoja para colocarla.' : 'Elige una pieza y luego una celda, o arrástrala al plano.';
  actualizarBarraTactil();
  if (modo === 'editor' && herramienta === 'seleccion' && !probandoBoletos &&
      (ayudaAnterior === ayudaSeleccionEscritorio || Object.values(consejosTactiles).includes(ayudaAnterior))) {
    anunciar(ayudaSeleccionLugares());
  }
  if (enDiseno()) actualizarIndicadorDiseno();
}
pantallaCompacta.addEventListener('change', adaptarEditor);
adaptarEditor();

// El cambio de capa, los rotulos y la rotacion pueden cambiar la proporcion del plano.
new ResizeObserver(() => {
  if (modo === 'editor' && salaActual && !punteros.size && !insercionDiseno) reencuadrar(true);
}).observe(svg);
