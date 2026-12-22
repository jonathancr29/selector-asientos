// ---- Herramientas de construccion. El estado de trabajo nunca entra en el mapa.
const enDiseno = () => modo === 'editor' && herramienta !== 'seleccion' && !eventoConectado;
const construyendo = () => enDiseno() && herramienta === 'mesas';
const seccionesDiseno = controlZona('secciones-diseno');
let usandoLazo = false;
let portapiezas = null;
let sesionDiseno = null;
let pisoDiseno = null;
const posicionesFijas = new Set();
const hayFijas = () => [...piezasActivas].some(id => posicionesFijas.has(id));

function abrirPanelDiseno(id) {
  for (const b of seccionesDiseno.children) {
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-controls') === id));
  }
  seccionesDiseno.parentElement.dataset.panel = id;
  if (id === 'grupo-mapa') controlZona(id).open = true;
}
for (const b of seccionesDiseno.children) b.onclick = () => abrirPanelDiseno(b.getAttribute('aria-controls'));
abrirPanelDiseno('biblioteca-diseno');

function mostrarBandaDiseno(enfocar) {
  if (enfocar) abrirPanelTactil(botonHerramientas);
  abrirPanelDiseno('panel-bandas');
  controlZona('grupo-distribucion').open = true;
  const campo = listaBandas.querySelector('input[data-op="nombre"][data-banda="' + bandaActiva + '"]');
  if (enfocar && campo) { campo.focus(); campo.select(); }
}
controlZona('editar-banda').onclick = () => mostrarBandaDiseno(true);

function abrirOpcionesDiseno(id, campo) {
  abrirPanelTactil(botonPropiedades);
  const grupo = controlZona(id);
  grupo.open = true;
  controlZona(campo).focus();
}
controlZona('ir-niveles').onclick = () => abrirOpcionesDiseno('grupo-niveles', 'nombre-nivel');
controlZona('ir-palcos').onclick = () => abrirOpcionesDiseno('grupo-estructura', 'tipo-fisico');
controlZona('ver-escenario').onclick = () => {
  marcarActiva('escenario');
  mostrarPiezaNueva('escenario');
};
controlZona('limpiar-piezas').onclick = () => {
  marcarBandaActiva(null);
  marcarActivas([]);
  if (editorCompacto()) cerrarPanelTactil();
  else controlZona('seleccionar-diseno').focus();
};

function elegirModoDiseno(lazo) {
  cerrarColocacion();
  if (!construyendo()) abrirSeccionEditor('mesas');
  gestoTactil = 'elegir';
  cerrarPanelTactil();
  usandoLazo = lazo;
  actualizarDiseno();
  actualizarBarraTactil();
  anunciar(lazo ? 'Dibuja un lazo alrededor del centro de las piezas. Ctrl suma a la selección.' : 'Toca una pieza o arrastra para seleccionar varias.');
}
controlZona('seleccionar-diseno').onclick = () => elegirModoDiseno(false);
controlZona('lazo-diseno').onclick = () => elegirModoDiseno(!usandoLazo);
controlZona('terminar-herramienta').onclick = () => elegirModoDiseno(false);
for (const c of document.querySelectorAll('[data-capa-diseno]')) {
  c.onchange = () => {
    if (c.dataset.capaDiseno === 'tiradores' && !c.checked && arrastreTirador) cancelarPunteros();
    controlZona('app').classList.toggle('sin-' + c.dataset.capaDiseno, !c.checked);
  };
}

const nombresHerramienta = { mesas: 'Seleccionar', bloquear: 'Bloquear', zona: 'Pincel de zona',
  numeracion: 'Numerar', ajustar: 'Ajustar butaca', fisica: 'Estructura física' };

// Proponer medidas no modifica la escena ni el historial. La confirmacion
// vuelve a medir el nivel vigente, incluso si cambio con el formulario abierto.
const formatoHoja = controlZona('formato-hoja');
const anchoHoja = controlZona('ancho-hoja');
const altoHoja = controlZona('alto-hoja');
const botonMinimoHoja = controlZona('minimo-hoja');
const botonAplicarHoja = controlZona('aplicar-hoja');
let hojaDelFormulario = null;
let minimoDelFormulario = null;
for (const campo of [anchoHoja, altoHoja]) {
  campo.min = LADO_MINIMO_HOJA;
  campo.max = LADO_MAXIMO_HOJA;
  campo.oninput = revisarHoja;
}
controlZona('limites-hoja').textContent = LADO_MINIMO_HOJA + ' a ' + LADO_MAXIMO_HOJA + ' celdas por lado';

function mostrarTamanoHoja({ ancho, alto }) {
  anchoHoja.value = ancho;
  altoHoja.value = alto;
  revisarHoja();
}

function revisarHoja() {
  const ancho = anchoHoja.valueAsNumber, alto = altoHoja.valueAsNumber;
  const clave = ancho + 'x' + alto;
  formatoHoja.value = [...formatoHoja.options].some(o => o.value === clave) ? clave : '';
  botonMinimoHoja.hidden = true;
  if (ancho === salaActual.hoja.ancho && alto === salaActual.hoja.alto) {
    controlZona('aviso-hoja').textContent = '';
    botonAplicarHoja.disabled = true;
    return;
  }
  const plano = planoEditable();
  const minimo = minimoDelFormulario ??= minimoHoja(plano, salaActual);
  const motivo = motivoTamanoHoja(plano, minimo, ancho, alto);
  controlZona('aviso-hoja').textContent = motivo ? motivo[0].toUpperCase() + motivo.slice(1) + '.' : '';
  botonAplicarHoja.disabled = Boolean(motivo);
  if (motivo && !motivoTamanoHoja(plano, minimo, minimo.ancho, minimo.alto)) {
    botonMinimoHoja.textContent = 'Usar mínimo de ' + minimo.ancho + ' × ' + minimo.alto;
    botonMinimoHoja.hidden = false;
  }
}

formatoHoja.onchange = () => {
  if (!formatoHoja.value) { anchoHoja.focus(); anchoHoja.select(); return; }
  const [ancho, alto] = formatoHoja.value.split('x').map(Number);
  mostrarTamanoHoja({ ancho, alto });
};
botonMinimoHoja.onclick = () => {
  mostrarTamanoHoja(minimoHoja(planoEditable(), salaActual));
  botonAplicarHoja.focus();
};
controlZona('dimensiones-hoja').onsubmit = e => {
  e.preventDefault();
  if (!enDiseno() || arrastreTirador) return;
  aplicarTamanoHoja(anchoHoja.valueAsNumber, altoHoja.valueAsNumber);
};

function aplicarTamanoHoja(ancho, alto) {
  if (ancho === salaActual.hoja.ancho && alto === salaActual.hoja.alto) return;
  const nuevo = cambiarTamanoHoja(planoEditable(), salaActual, ancho, alto);
  if (nuevo.motivo) {
    minimoDelFormulario = null;
    revisarHoja();
    anunciar('No se cambió la hoja. ' + nuevo.motivo[0].toUpperCase() + nuevo.motivo.slice(1) + '.');
    return;
  }
  planos[tipoActual] = nuevo;
  regenerar('Hoja de ' + ancho + ' × ' + alto + ' celdas.', undefined, { movimiento: true });
  calcularEncuadre();
}

// Los agarres se dibujan en pixeles de pantalla desde el borde exterior.
// En hojas muy estrechas o bajas se separan del agarre de la esquina.
const tiradoresHoja = controlZona('tiradores-hoja');
const propuestaHoja = controlZona('propuesta-hoja');
const lecturaHoja = controlZona('lectura-hoja');
function colocarTiradoresHoja({ ancho, alto }, escala) {
  if (!(escala > 0)) return;
  const w = ancho * PASO * escala, h = alto * PASO * escala;
  tiradoresHoja.setAttribute('transform', 'translate(' + PASO + ' 0) scale(' + 1 / escala + ')');
  const [derecha, inferior, esquina] = tiradoresHoja.children;
  // En horizontal puede faltar margen debajo del papel. En ese caso la
  // esquina se agarra por la derecha, siempre fuera de las celdas.
  const margen = (vista.y + vista.h - salaActual.hoja.alto * PASO) * escala;
  const lateral = margen >= 0 && margen < 26 && (vista.x + vista.w - (salaActual.hoja.ancho + 1) * PASO) * escala >= 26;
  const yEsquina = h - (lateral ? 28 : 0);
  derecha.setAttribute('transform', 'translate(' + w + ' ' + Math.min(h / 2, yEsquina - 22) + ')');
  inferior.setAttribute('transform', 'translate(' + Math.min(w / 2, w - 22) + ' ' + h + ')');
  esquina.setAttribute('transform', 'translate(' + w + ' ' + yEsquina + ')');
}

function iniciarTiradorHoja(e, tirador) {
  const escala = svg.getBoundingClientRect().width / vista.w;
  arrastreTirador = { tipo: 'hoja', lado: tirador.dataset.lado, tirador, pointerId: e.pointerId,
    x: e.clientX, y: e.clientY, escala, original: salaActual.hoja,
    minimo: minimoDelFormulario ??= minimoHoja(planoEditable(), salaActual) };
  svg.dataset.lado = tirador.dataset.lado;
  tirador.classList.add('activo');
  svg.classList.add('ajustando-hoja');
  preverHoja(salaActual.hoja, arrastreTirador);
}

// Medir el desplazamiento desde el primer contacto evita que el ancho del
// agarre o el zoom hagan saltar una celda al pulsar. La vista queda fija.
function medidasDeHoja(e, gesto) {
  const { original, lado, escala } = gesto;
  const ajustar = (eje, delta) => {
    const pasos = Math.sign(delta) * Math.round(Math.abs(delta) / (PASO * escala));
    if ((lado !== eje && lado !== 'ambos') || !pasos) return original[eje];
    return Math.max(LADO_MINIMO_HOJA, Math.min(LADO_MAXIMO_HOJA, original[eje] + pasos));
  };
  return { ancho: ajustar('ancho', e.clientX - gesto.x), alto: ajustar('alto', e.clientY - gesto.y) };
}

function preverHoja(medidas, gesto) {
  const { ancho, alto } = medidas;
  if (gesto.previa?.ancho === ancho && gesto.previa.alto === alto) return;
  gesto.previa = medidas;
  const motivo = motivoTamanoHoja(planoEditable(), gesto.minimo, ancho, alto);
  svg.classList.toggle('recorte-invalido', Boolean(motivo));
  // El relleno par-impar colorea solo la diferencia entre los dos contornos.
  const marco = m => 'M' + PASO + ' 0h' + m.ancho * PASO + 'v' + m.alto * PASO + 'H' + PASO + 'Z';
  const [diferencia, borde] = propuestaHoja.children;
  diferencia.setAttribute('d', marco(gesto.original) + marco(medidas));
  borde.setAttribute('x', PASO);
  borde.setAttribute('width', ancho * PASO);
  borde.setAttribute('height', alto * PASO);
  colocarTiradoresHoja(medidas, gesto.escala);
  lecturaHoja.textContent = ancho + ' × ' + alto + ' celdas' + (motivo ? ' · ' + motivo : '');
  lecturaHoja.hidden = false;
}

function terminarTiradorHoja(gesto, aplicar, e) {
  svg.classList.remove('ajustando-hoja', 'recorte-invalido');
  delete svg.dataset.lado;
  gesto.tirador.classList.remove('activo');
  lecturaHoja.hidden = true;
  colocarTiradoresHoja(salaActual.hoja, anchoVistaPx / vista.w);
  if (!aplicar || !construyendo() || salaActual.hoja !== gesto.original) return;
  const { ancho, alto } = medidasDeHoja(e, gesto);
  aplicarTamanoHoja(ancho, alto);
}

// El SVG puede capturar el raton sin recibir el foco del teclado.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || arrastreTirador?.tipo !== 'hoja') return;
  e.preventDefault();
  cancelarPunteros();
  anunciar('Cambio de tamaño cancelado.');
}, true);

function actualizarDiseno() {
  if (!construyendo()) {
    usandoLazo = false;
    cerrarMenuDiseno();
  }
  if (!enDiseno() || !salaActual) return;
  if (hojaDelFormulario !== salaActual.hoja) {
    hojaDelFormulario = salaActual.hoja;
    minimoDelFormulario = null;
    mostrarTamanoHoja(salaActual.hoja);
  }
  if (sesionDiseno !== historiales[tipoActual] || pisoDiseno !== salaActual.nivel) {
    posicionesFijas.clear();
    portapiezas = null;
    sesionDiseno = historiales[tipoActual];
    pisoDiseno = salaActual.nivel;
  }
  // Deshacer una creacion puede dejar el mismo ID disponible para otra pieza.
  const grupo = [];
  if (posicionesFijas.size || piezasActivas.size) {
    const vigentes = new Map(piezasDelPlano().map(p => [p.id, p]));
    if (!escenario.ausente) vigentes.set(escenario.id, escenario);
    for (const id of posicionesFijas) if (!vigentes.has(id)) posicionesFijas.delete(id);
    for (const id of piezasActivas) if (vigentes.has(id)) grupo.push(vigentes.get(id));
  }
  const pieza = grupo.length === 1 ? grupo[0] : null;
  const banda = bandaActiva && bandaDe(salaActual, bandaActiva);
  const fijas = hayFijas();
  const copiables = grupo.length > 0 && !grupo.some(esEscenario);
  actualizarIndicadorDiseno();
  controlZona('seleccionar-diseno').setAttribute('aria-pressed', String(construyendo() && !usandoLazo));
  controlZona('lazo-diseno').setAttribute('aria-pressed', String(usandoLazo));
  const botonEscenario = controlZona('alternar-escenario');
  botonEscenario.querySelector('span').textContent = escenario.ausente ? 'Añadir escenario' : 'Quitar escenario';
  botonEscenario.disabled = posicionesFijas.has('escenario') && !escenario.ausente;
  if (escenario.ausente) botonEscenario.dataset.crear = 'escenario';
  else {
    delete botonEscenario.dataset.crear;
    botonEscenario.removeAttribute('aria-pressed');
  }
  controlZona('sin-piezas').hidden = Boolean(grupo.length);
  controlZona('datos-pieza').hidden = !grupo.length;
  controlZona('limpiar-piezas').hidden = !grupo.length && !banda;
  controlZona('editar-banda').hidden = !banda;
  controlZona('terminar-herramienta').hidden = construyendo();
  controlZona('ver-escenario').hidden = Boolean(banda || escenario.ausente || !construyendo());
  if (!grupo.length) controlZona('mesa-activa').textContent = banda ? banda.nombre : construyendo() ? 'Sin selección' : nombresHerramienta[herramienta];
  controlZona('ayuda-diseno').textContent = banda ? 'Edita el nombre, la zona o el tamaño de esta banda.'
    : !construyendo() ? controlZona('pista').textContent
    : 'Elige una pieza para editarla. Arrastra sobre el fondo para seleccionar varias o usa Ctrl + clic.';
  controlZona('resumen-diseno').textContent = plural(indiceEditor?.visibles.length || 0, 'lugar', 'lugares') + ' · ' +
    plural(mesas.length, 'mesa', 'mesas') + ' · ' + plural(bloquesFilas.length, 'bloque', 'bloques');
  controlZona('grupo-geometria').hidden = !esBloqueFilas(pieza) && herramienta !== 'ajustar';
  controlZona('zona-pieza').parentElement.hidden = controlZona('zona-pieza').disabled;
  controlZona('nombre-pieza').parentElement.hidden = controlZona('nombre-pieza').disabled;
  controlZona('orden-diseno').hidden = grupo.length < 2 || !copiables;
  for (const b of controlZona('orden-diseno').children) b.disabled = fijas || (b.hasAttribute('data-repartir') && grupo.length < 3);
  controlZona('pegar-diseno').disabled = !portapiezas || !construyendo();
  controlZona('copiar-diseno').disabled = controlZona('serie-diseno').disabled = !copiables;
  controlZona('fijar-diseno').textContent = fijas ? 'Liberar posición' : 'Fijar posición';
  controlZona('fijar-diseno').setAttribute('aria-pressed', String(fijas));
  for (const b of botonesDeMesa()) {
    b.hidden = !grupo.every(p => aplica(b.dataset.accion, p));
    if (fijas && b.dataset.accion !== 'duplicar') b.disabled = true;
  }
  controlZona('posicion-diseno').hidden = !pieza;
  if (!pieza) return;
  const rectangulo = esForma(pieza) || esEscenario(pieza);
  const libre = Boolean(pieza.geometria);
  function campo(id, valor, max, paso = 1) {
    const c = controlZona('pieza-' + id);
    c.parentElement.hidden = valor === undefined;
    c.disabled = valor === undefined || fijas;
    c.max = max;
    c.step = paso;
    c.value = valor ?? '';
  }
  campo('x', pieza.x, 999, libre ? 'any' : 1);
  campo('y', pieza.y, 999, libre ? 'any' : 1);
  campo('giro', rectangulo ? undefined : pieza.giro || 0, libre ? 359.999 : 270, libre ? 'any' : 90);
  const redonda = esMesaRedonda(pieza);
  controlZona('etiqueta-tamano').textContent = redonda ? 'Lugares' : esBloqueFilas(pieza) ? 'Por fila' : rectangulo ? 'Ancho' : 'Largo';
  controlZona('etiqueta-alto').textContent = rectangulo ? 'Alto' : 'Filas';
  campo('ancho', redonda ? pieza.lugares : pieza.ancho ?? pieza.largo,
    redonda ? LUGARES_MAXIMOS_REDONDA : esEscenario(pieza) ? ESCENARIO_ANCHO_MAXIMO : esForma(pieza) ? FORMA_ANCHO_MAXIMO :
      esBloqueFilas(pieza) ? ANCHO_BLOQUE_MAXIMO : LARGO_MAXIMO, redonda ? 2 : 1);
  controlZona('pieza-ancho').min = redonda ? LUGARES_MINIMOS_REDONDA : 1;
  campo('alto', pieza.alto ?? pieza.filas, esEscenario(pieza) ? ESCENARIO_ALTO_MAXIMO : esForma(pieza) ? FORMA_ALTO_MAXIMO : FILAS_MAXIMAS);
  controlZona('posicion-diseno').querySelector('button').disabled = fijas;
  if (fijas) for (const c of controlZona('formulario-geometria').elements) c.disabled = true;
}

controlZona('posicion-diseno').onsubmit = e => {
  e.preventDefault();
  if (!construyendo() || piezasActivas.size !== 1 || hayFijas()) return;
  const pieza = piezaPorId(mesaActiva);
  const c = configDePieza(pieza);
  for (const [campo, clave] of [['x','x'], ['y','y'], ['giro','giro'],
    ['ancho', esMesaRedonda(c) ? 'lugares' : esMesa(c) ? 'largo' : 'ancho'], ['alto', esBloqueFilas(c) ? 'filas' : 'alto']]) {
    const input = controlZona('pieza-' + campo);
    if (!input.disabled) c[clave] = input.valueAsNumber;
  }
  const fallo = (c.geometria && motivoGeometria(c)) || motivoNoCabe(salaActual, celdasOcupadas(c.id), c) ||
    motivoDeAforo(butacas.length - pieza.geo.lugares.length + huellaDe(c).lugares.length);
  if (fallo) return anunciar('No se aplicó el cambio. La pieza ' + fallo + '.');
  if (!confirmarRetiroDeFilas([c])) return;
  reemplazarMesa(c);
  regenerar('Propiedades actualizadas.');
  mostrarPiezaNueva(c.id);
};

controlZona('fijar-diseno').onclick = () => {
  const liberar = hayFijas();
  for (const id of piezasActivas) {
    if (liberar) posicionesFijas.delete(id);
    else posicionesFijas.add(id);
  }
  actualizarControles();
  anunciar(liberar ? 'Posición liberada.' : 'Posición fija en este nivel. Libérala para mover, transformar o eliminar la pieza.');
};

for (const b of controlZona('orden-diseno').children) b.onclick = () => {
  if (hayFijas()) return;
  const { orden, repartir } = b.dataset;
  const cambio = ordenarPiezas(planoEditable(), salaActual, [...piezasActivas], orden || repartir, Boolean(repartir));
  if (cambio.motivo) return anunciar('No se pudo ordenar. ' + cambio.motivo + '.');
  planos[tipoActual] = cambio.plano;
  regenerar(repartir ? 'Espacio distribuido.' : 'Piezas alineadas.', undefined, { movimiento: true });
};

// ---- Gestos. Ninguna sombra modifica el inventario.
function puntoLazo(e) {
  const u = enUnidades(e);
  return { x: u.x / PASO, y: u.y / PASO };
}
function trazarLazo(puntos, e) {
  puntos.push(puntoLazo(e));
  let poligono = capaArea.querySelector('polygon');
  if (!poligono) {
    poligono = nodo('polygon', { class: 'lazo-diseno' });
    capaArea.replaceChildren(poligono);
  }
  poligono.setAttribute('points', puntos.map(p => p.x * PASO + ',' + p.y * PASO).join(' '));
}

const trazosDiseno = nodo('g', { class: 'guias-diseno', 'aria-hidden': 'true' });
svg.appendChild(trazosDiseno);
let cuadroBorde = 0;
function detenerGuias() {
  cancelAnimationFrame(cuadroBorde);
  trazosDiseno.replaceChildren();
}

function desplazarEnBorde(e, continuar) {
  cancelAnimationFrame(cuadroBorde);
  if (vista.w >= vistaInicial.w) return;
  const r = svg.getBoundingClientRect();
  const direccion = (p, min, max) => p < min + 26 ? -1 : p > max - 26 ? 1 : 0;
  const dx = direccion(e.clientX, r.left, r.right);
  const dy = direccion(e.clientY, r.top, r.bottom);
  if (!dx && !dy) return;
  cuadroBorde = requestAnimationFrame(() => {
    const { x, y } = vista;
    vista.x += dx * vista.w * .009;
    vista.y += dy * vista.h * .009;
    aplicarVista();
    if (vista.x !== x || vista.y !== y) continuar(e);
  });
}

function referenciasDiseno(excluir) {
  const x = new Set();
  const y = new Set();
  for (const p of piezasDelPlano()) if (!excluir.has(p.id)) {
    x.add(p.x).add(p.x + p.geo.ancho);
    y.add(p.y).add(p.y + p.geo.alto);
  }
  return { x, y };
}

function alinearSombra(guias, geo, x, y, dentroDeHoja = false) {
  trazosDiseno.replaceChildren();
  const mostrar = controlZona('guias-diseno').checked;
  const iman = controlZona('iman-diseno').checked;
  function ajustar(inicio, largo, eje) {
    for (const delta of iman ? [0, -1, 1] : [0]) {
      const minimo = eje === 'x' ? 1 : 0;
      const limite = minimo + (eje === 'x' ? salaActual.hoja.ancho : salaActual.hoja.alto);
      if (dentroDeHoja && (inicio + delta < minimo || inicio + delta + largo > limite)) continue;
      for (const borde of [inicio + delta, inicio + largo + delta]) {
        if (!guias[eje].has(borde)) continue;
        const v = borde * PASO;
        if (mostrar) trazosDiseno.append(nodo('line', eje === 'x'
          ? { x1: v, x2: v, y1: vista.y, y2: vista.y + vista.h }
          : { y1: v, y2: v, x1: vista.x, x2: vista.x + vista.w }));
        return inicio + delta;
      }
    }
    return inicio;
  }
  return { x: ajustar(x, geo.ancho, 'x'), y: ajustar(y, geo.alto, 'y') };
}

const bibliotecaDiseno = controlZona('biblioteca-diseno');
let insercionDiseno = null;
let omitirClicDiseno = null;
function plantillaPieza(tipo) {
  if (tipo === 'escenario') return { id: 'escenario', tipo, ancho: Math.min(10, salaActual.hoja.ancho), alto: 2 };
  if (tipo === 'bloque') return { id: 'F1', tipo: 'filas', ancho: 5, filas: 2, giro: 0 };
  if (tipo === 'butaca') return { id: 'B1', tipo: 'butaca', giro: 0 };
  if (tipo === 'pista' || tipo === 'forma-barra') {
    const forma = tipo === 'pista' ? 'pista' : 'barra';
    const { ancho, alto } = FORMAS[forma];
    return { id: 'P1', tipo: 'forma', forma, ancho, alto };
  }
  return { id: 'M1', ...ESTILOS[tipo], giro: 0 };
}

const barraColocacion = controlZona('colocacion');
const buscarHuecoBoton = controlZona('buscar-hueco');
const ampliarBoton = controlZona('ampliar-colocar');
let ampliacionPendiente = null;

function informarColocacion(titulo, detalle, invalida = false) {
  barraColocacion.hidden = false;
  barraColocacion.classList.toggle('invalida', invalida);
  controlZona('pieza-colocacion').textContent = titulo;
  controlZona('detalle-colocacion').textContent = detalle;
  buscarHuecoBoton.hidden = !insercionDiseno?.manual || Boolean(ampliacionPendiente);
  ampliarBoton.hidden = !ampliacionPendiente;
}

function cerrarColocacion() {
  if (!insercionDiseno && !ampliacionPendiente) return;
  insercionDiseno?.boton.setAttribute('aria-pressed', 'false');
  insercionDiseno = null;
  ampliacionPendiente = null;
  svg.classList.remove('colocando', 'ampliacion-pendiente');
  barraColocacion.hidden = true;
  detenerGuias();
  sombra.classList.add('oculta');
}

function ofrecerAmpliacion(destinos, nueva) {
  const plano = planoEditable();
  const mayor = ampliacionParaColocar(plano, salaActual, destinos, nueva);
  if (!mayor) return false;
  ampliacionPendiente = { destinos, nueva, plano, sala: salaActual };
  svg.classList.add('ampliacion-pendiente');
  informarColocacion('Se necesitan ' + mayor.hoja.ancho + ' × ' + mayor.hoja.alto + ' celdas',
    'La hoja crecerá al confirmar.');
  return true;
}

// Hasta confirmar, el ID de la plantilla solo identifica su familia.
function confirmarInsercion(plano, destino) {
  if (esEscenario(destino)) {
    plano.escenario = configDeEscenario(destino);
    confirmarCopias({ plano, ids: ['escenario'] });
  } else {
    const { id } = registrarPiezaNueva(plano, destino);
    confirmarCopias({ plano, ids: [id] });
  }
}

ampliarBoton.onclick = () => {
  const oferta = ampliacionPendiente;
  if (!oferta) return;
  cerrarColocacion();
  const { destinos, nueva, plano, sala } = oferta;
  if (!construyendo() || sala !== salaActual || plano !== planoEditable() ||
      (!nueva && destinos.some(p => posicionesFijas.has(p.id)))) return;
  const mayor = ampliacionParaColocar(plano, sala, destinos, nueva);
  if (!mayor) return anunciar('El destino ha cambiado. Vuelve a elegirlo.');
  if (nueva) confirmarInsercion(mayor, destinos[0]);
  else {
    for (const p of destinos) {
      const config = esEscenario(p) ? mayor.escenario : configEnPlano(mayor, p.id);
      config.x = p.x;
      config.y = p.y;
    }
    planos[tipoActual] = mayor;
    regenerar('Hoja ampliada y selección movida.', undefined, { movimiento: true });
  }
  calcularEncuadre();
  anunciar('Hoja ampliada a ' + mayor.hoja.ancho + ' × ' + mayor.hoja.alto + ' celdas.');
};

function iniciarInsercion(boton, pointerId = null) {
  const base = plantillaPieza(boton.dataset.crear);
  const manual = pointerId === null;
  const geo = huellaDe(base);
  const nombre = boton.querySelector('span').textContent;
  insercionDiseno = { boton, base, geo, nombre, manual, pointerId, sala: salaActual };
  if (!manual) return;
  cerrarPanelTactil(false);
  boton.setAttribute('aria-pressed', 'true');
  svg.classList.add('colocando');
  controlZona('panel-nivel').focus({ preventScroll: true });
  informarColocacion(nombreInsercion(insercionDiseno), editorCompacto() ? 'Toca una celda de la hoja.' : 'Elige una celda o usa las flechas y Enter.');
}

const nombreInsercion = a => a.nombre + ' · ' + a.geo.ancho + ' × ' + a.geo.alto;

function mostrarInsercion(a, punto, porCelda) {
  if (!a.iniciada) {
    a.iniciada = true;
    a.ocupadas = celdasOcupadas(null);
    a.guias = referenciasDiseno(new Set());
  }
  // El giro puede intercambiar ancho y alto. Encajar la huella ya orientada.
  if (esBloqueFilas(a.base)) {
    const giro = giroHaciaEscenario(punto.x + .5, punto.y + .5);
    if (giro !== a.base.giro) {
      a.base.giro = giro;
      a.geo = huellaDe(a.base);
    }
  }
  const origen = porCelda ? origenDeInsercion(salaActual, a.geo, punto) : punto;
  const ajustar = porCelda && !fueraDeSala(salaActual, punto.x, punto.y);
  const { x, y } = ajustar ? alinearSombra(a.guias, a.geo, origen.x, origen.y, true) : origen;
  if (esButacaSuelta(a.base)) a.base.giro = giroHaciaEscenario(x + .5, y + .5);
  const cambioGiro = !a.destino || a.destino.giro !== a.base.giro;
  if (!cambioGiro && a.destino.x === x && a.destino.y === y) return;
  a.destino = { ...a.base, x, y };
  if (cambioGiro) construirSombra([{ geo: huellaDe(a.destino) }]);
  a.motivo = motivoDeAforo(butacas.length + a.geo.lugares.length) || motivoNoCabe(salaActual, a.ocupadas, a.destino);
  sombra.setAttribute('transform', 'translate(' + x * PASO + ' ' + y * PASO + ')');
  sombra.classList.toggle('invalida', Boolean(a.motivo));
  sombra.classList.remove('oculta');
  informarColocacion(nombreInsercion(a), a.motivo ? 'No cabe. ' + a.motivo[0].toUpperCase() + a.motivo.slice(1) + '.'
    : 'Columna ' + x + ' · Fila ' + y, Boolean(a.motivo));
}

function ocultarDestino(a) {
  detenerGuias();
  a.destino = null;
  sombra.classList.add('oculta');
  if (a.manual) informarColocacion(nombreInsercion(a), 'Elige una celda en la hoja.');
  else barraColocacion.hidden = true;
}

function preverInsercion(e) {
  const a = insercionDiseno;
  if (!a || (a.pointerId !== null && a.pointerId !== e.pointerId)) return;
  const r = svg.getBoundingClientRect();
  if (!r.width || !r.height || e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) {
    ocultarDestino(a);
    return;
  }
  detenerGuias();
  if (a.pointerId !== null) desplazarEnBorde(e, preverInsercion);
  mostrarInsercion(a, celdaBajo(e), true);
}

function colocarDestino(a) {
  if (!construyendo() || a.sala !== salaActual) return cerrarColocacion();
  if (!a.destino) return;
  const { destino, motivo } = a;
  if (motivo) {
    if (ofrecerAmpliacion([destino], true)) {
      a.boton.setAttribute('aria-pressed', 'false');
      insercionDiseno = null;
      svg.classList.remove('colocando');
      return;
    }
    if (!a.manual) cerrarColocacion();
    anunciar('No se pudo colocar. La pieza ' + motivo + '.');
    return;
  }
  cerrarColocacion();
  confirmarInsercion(copiarPlano(planoEditable()), destino);
}

function terminarInsercion(e) {
  const a = insercionDiseno;
  if (!a || (e && e.pointerId !== a.pointerId)) return;
  if (!a.manual) omitirClicDiseno = a.boton;
  if (e?.type !== 'pointerup') return cerrarColocacion();
  if (!a.manual && !a.iniciada) {
    if (a.boton.contains(document.elementFromPoint(e.clientX,e.clientY))) omitirClicDiseno = null;
    cerrarColocacion();
    return;
  }
  preverInsercion(e);
  detenerGuias();
  a.pointerId = null;
  if (!a.destino && !a.manual) cerrarColocacion();
  else colocarDestino(a);
}

bibliotecaDiseno.addEventListener('pointerdown', e => {
  omitirClicDiseno = null;
  const boton = e.target.closest('[data-crear]');
  if (!boton || e.button !== 0 || punteros.size || insercionDiseno?.manual ||
      (editorCompacto() && e.pointerType === 'touch')) return;
  if (!construyendo() || usandoLazo) elegirModoDiseno(false);
  iniciarInsercion(boton, e.pointerId);
  boton.setPointerCapture(e.pointerId);
});
bibliotecaDiseno.addEventListener('click', e => {
  const boton = e.target.closest('[data-crear]');
  if (!boton || punteros.size) return;
  if (e.detail && omitirClicDiseno === boton) {
    omitirClicDiseno = null;
    return;
  }
  const misma = insercionDiseno?.boton === boton;
  cerrarColocacion();
  if (misma) return;
  elegirModoDiseno(false);
  iniciarInsercion(boton);
});
bibliotecaDiseno.addEventListener('pointermove', preverInsercion);
for (const evento of ['pointerup', 'pointercancel', 'lostpointercapture']) bibliotecaDiseno.addEventListener(evento, terminarInsercion);

buscarHuecoBoton.onclick = () => {
  if (!insercionDiseno?.manual || !construyendo()) return;
  const tipo = insercionDiseno.boton.dataset.crear;
  cerrarColocacion();
  if (tipo === 'escenario') buscarHuecoEscenario();
  else if (tipo === 'pista' || tipo === 'forma-barra') agregarFormaNueva(tipo === 'pista' ? 'pista' : 'barra');
  else if (tipo === 'butaca') conTopeDeAforo(agregarButacaNueva);
  else if (tipo === 'bloque') conTopeDeAforo(agregarBloqueNuevo);
  else conTopeDeAforo(() => agregarMesaNueva(tipo));
};

controlZona('cancelar-colocacion').onclick = () => {
  cancelarPunteros();
  anunciar('Colocación cancelada.');
  controlZona('panel-nivel').focus({ preventScroll: true });
};

document.addEventListener('pointerdown', e => {
  if (barraColocacion.contains(e.target) || punteros.size) return;
  if (ampliacionPendiente || (insercionDiseno?.manual && !svg.contains(e.target) && !e.target.closest('[data-crear]'))) cerrarColocacion();
}, true);

svg.addEventListener('pointerleave', () => {
  if (insercionDiseno?.manual && insercionDiseno.pointerId === null) ocultarDestino(insercionDiseno);
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (insercionDiseno || ampliacionPendiente)) {
    e.preventDefault();
    cancelarPunteros();
    anunciar('Colocación cancelada.');
    return;
  }
  const a = insercionDiseno;
  if (!a?.manual || a.pointerId !== null || e.target !== controlZona('panel-nivel')) return;
  const flecha = FLECHAS[e.key];
  if (!flecha && e.key !== 'Enter') return;
  e.preventDefault();
  if (e.key === 'Enter' && a.destino) return colocarDestino(a);
  const centro = { x: Math.floor((vista.x + vista.w/2)/PASO), y: Math.floor((vista.y + vista.h/2)/PASO) };
  const p = a.destino || origenDeInsercion(salaActual, a.geo, centro);
  const x = Math.max(1, Math.min(LADO_MAXIMO_HOJA, p.x + (flecha?.dx || 0)));
  const y = Math.max(0, Math.min(Math.max(salaActual.hoja.alto, LADO_MAXIMO_HOJA) - 1, p.y + (flecha?.dy || 0)));
  detenerGuias();
  mostrarInsercion(a, { x, y }, false);
  asegurarVisible({ x, y, w: a.geo.ancho, h: a.geo.alto });
});

// ---- Copias locales. Conservar una instantanea de la seleccion, incluso tras moverla.
function copiarDiseno() {
  if (!construyendo() || !piezasActivas.size || piezasActivas.has('escenario')) return;
  portapiezas = { plano: copiarPlano(planoEditable()), ids: [...piezasActivas] };
  controlZona('pegar-diseno').disabled = false;
  anunciar('Piezas copiadas. Usa Ctrl + V o clic derecho en el destino.');
}

function confirmarCopias(resultado) {
  planos[tipoActual] = resultado.plano;
  regenerar(plural(resultado.ids.length, 'pieza creada', 'piezas creadas') + '.');
  marcarActivas(resultado.ids);
  mostrarPiezaNueva(mesaActiva);
}

function pegarDiseno(destino) {
  if (!portapiezas || !construyendo()) return;
  const { plano, ids } = portapiezas;
  const actual = planoEditable();
  const seleccion = new Set(ids);
  const sectores = new Set((actual.sectores || []).map(s => s.id));
  const regiones = new Set(actual.regionesLibres.map(r => r.id));
  if (ids.some(id => {
    const c = configEnPlano(plano, id);
    return (c.zona && !zonas[c.zona]) || (c.region && !regiones.has(c.region));
  }) || Object.entries(plano.identidadFisica).some(([k,f]) => seleccion.has(k.split('-')[0]) &&
    (!zonas[f.zona] || (f.sectorId && !sectores.has(f.sectorId))))) return anunciar('Cambió la estructura del recinto. Vuelve a copiar la selección.');
  const pegar = (eje, sitio) => repetirPiezas(actual, salaActual, plano, ids, 1, eje, 0, sitio);
  let resultado = pegar('x', destino);
  if (!destino && resultado.motivo) resultado = pegar('y');
  if (resultado.motivo) return anunciar('No se pudo pegar. ' + resultado.motivo + '. Prueba con clic derecho en un espacio libre.');
  confirmarCopias(resultado);
}
controlZona('copiar-diseno').onclick = copiarDiseno;
controlZona('pegar-diseno').onclick = () => pegarDiseno();
controlZona('serie-diseno').onclick = () => {
  controlZona('error-serie').hidden = true;
  controlZona('serie-espacio').max = ANCHO_MAXIMO;
  controlZona('dialogo-serie').showModal();
};
controlZona('cancelar-serie').onclick = () => controlZona('dialogo-serie').close();
controlZona('form-serie').onsubmit = e => {
  e.preventDefault();
  const plano = planoEditable();
  const resultado = repetirPiezas(plano, salaActual, plano, [...piezasActivas], controlZona('serie-copias').valueAsNumber,
    controlZona('serie-eje').value, controlZona('serie-espacio').valueAsNumber);
  if (resultado.motivo) return errorDiseno('serie', resultado.motivo);
  controlZona('dialogo-serie').close();
  confirmarCopias(resultado);
};

const menuDiseno = controlZona('menu-diseno');
let destinoMenu = null;
function cerrarMenuDiseno() {
  menuDiseno.hidden = true;
  destinoMenu = null;
}
svg.addEventListener('contextmenu', e => {
  if (e.pointerType === 'touch' && enDiseno()) { e.preventDefault(); return; }
  if (!construyendo() || arrastreMesa || arrastreTirador) return;
  const id = e.target.closest('.pieza')?.dataset.pieza;
  if (!id && !portapiezas) return;
  e.preventDefault();
  if (id && !piezasActivas.has(id)) marcarActiva(id);
  destinoMenu = celdaBajo(e);
  for (const b of menuDiseno.children) {
    const accion = b.dataset.menu;
    b.hidden = accion === 'pegar' ? !portapiezas : !id || (accion !== 'fijar' && piezasActivas.has('escenario'));
    if (accion === 'fijar') b.textContent = controlZona('fijar-diseno').textContent;
    b.disabled = accion === 'eliminar' && hayFijas();
  }
  menuDiseno.hidden = false;
  menuDiseno.style.left = Math.max(0, Math.min(e.clientX, innerWidth - menuDiseno.offsetWidth)) + 'px';
  menuDiseno.style.top = Math.max(0, Math.min(e.clientY, innerHeight - menuDiseno.offsetHeight)) + 'px';
  menuDiseno.querySelector('button:not([hidden])').focus({ preventScroll: true });
});
menuDiseno.onclick = e => {
  const accion = e.target.dataset.menu;
  if (!accion || menuDiseno.hidden || !construyendo()) return;
  const destino = destinoMenu;
  cerrarMenuDiseno();
  if (accion === 'pegar') pegarDiseno(destino);
  else if (accion === 'eliminar' || accion === 'duplicar') ejecutarAccion(accion);
  else controlZona(accion + '-diseno').click();
};
for (const evento of ['pointerdown', 'focusin']) document.addEventListener(evento, e => {
  if (!menuDiseno.hidden && !menuDiseno.contains(e.target)) cerrarMenuDiseno();
});
document.addEventListener('keydown', e => {
  if (!construyendo() || e.defaultPrevented || e.target.closest('dialog, input, textarea, select, [contenteditable]')) return;
  if (e.key === 'Escape') {
    if (!menuDiseno.hidden) {
      cerrarMenuDiseno();
      capaPiezas.querySelector('[data-pieza="' + mesaActiva + '"]')?.focus();
    } else if (arrastre?.marco) {
      arrastre = null;
      svg.classList.remove('arrastrando');
      dibujarArea(null);
    } else if (usandoLazo) elegirModoDiseno(false);
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || arrastreMesa || arrastreTirador) return;
  if (e.key.toLowerCase() === 'c' && piezasActivas.size && !window.getSelection().toString()) {
    e.preventDefault();
    copiarDiseno();
  }
  if (e.key.toLowerCase() === 'v' && portapiezas) { e.preventDefault(); pegarDiseno(); }
});

// ---- Asistente de filas. El candidato se comprueba antes de consumir IDs.
function errorDiseno(id, mensaje) {
  const aviso = controlZona('error-' + id);
  aviso.hidden = false;
  aviso.textContent = mensaje;
}

function prepararFilas() {
  const forma = controlZona('filas-forma').value;
  const oficial = controlZona('modo-numeracion').value === 'oficial';
  const cantidad = controlZona('filas-cantidad').valueAsNumber * controlZona('filas-ancho').valueAsNumber;
  for (const [campo, mostrar] of Object.entries({ radio: forma === 'arco', apertura: forma === 'arco', paso: forma !== 'arco',
    giro: forma === 'diagonal', inicio: oficial, numero: oficial })) {
    const input = controlZona('filas-' + campo);
    input.disabled = input.parentElement.hidden = !mostrar;
  }
  controlZona('ayuda-filas').textContent = (oficial ? 'Numeración oficial por fila.' : 'Numeración automática por zona.') +
    (forma === 'recta' ? '' : ' Deja espacio suficiente para evitar solapes.');
  controlZona('total-filas').textContent = cantidad > 0 ? plural(cantidad, 'lugar', 'lugares') : 'Revisa las dimensiones';
  controlZona('error-filas').hidden = true;
}
controlZona('crear-filas').onclick = () => {
  if (!construyendo()) elegirModoDiseno(false);
  controlZona('filas-cantidad').max = FILAS_MAXIMAS;
  controlZona('filas-ancho').max = ANCHO_BLOQUE_MAXIMO;
  const selector = controlZona('filas-zona');
  selector.replaceChildren(new Option('Heredar de la banda', ''));
  for (const [id, z] of Object.entries(zonas)) if (id !== 'mesas') selector.add(new Option(z.nombre, id));
  prepararFilas();
  controlZona('asistente-diseno').showModal();
};
controlZona('cancelar-filas').onclick = () => controlZona('asistente-diseno').close();
controlZona('form-filas').oninput = prepararFilas;
controlZona('form-filas').onsubmit = e => {
  e.preventDefault();
  const valor = campo => controlZona('filas-' + campo).valueAsNumber;
  const tipo = controlZona('filas-forma').value;
  const plano = copiarPlano(planoEditable());
  const config = { id: nuevoIdDe(plano, listaDeId('F1')), tipo: 'filas', ancho: valor('ancho'), filas: valor('cantidad'),
    giro: tipo === 'diagonal' ? valor('giro') : 0, x: 1, y: 0 };
  const zona = controlZona('filas-zona').value;
  if (zona) config.zona = zona;
  if (tipo !== 'recta' || valor('paso') !== 1 || valor('distancia') !== 1) {
    config.geometria = { ...geometriaInicial(), tipo: tipo === 'arco' ? 'arco' : 'recta',
      separacion: tipo === 'arco' ? 1 : valor('paso'), separacionFilas: valor('distancia'),
      ...(tipo === 'arco' ? { radio: valor('radio'), apertura: valor('apertura') } : {}) };
  }
  const fallo = motivoDeAforo(butacas.length + config.filas * config.ancho) || (config.geometria && motivoGeometria(config));
  if (fallo) return errorDiseno('filas', fallo);
  const geo = huellaDe(config);
  const prueba = motivoNoCabe(salaActual, new Map(), { ...config, y: salaActual.filas.min });
  if (prueba) return errorDiseno('filas', 'El bloque ' + prueba + '. Revisa sus medidas y separaciones.');
  const ocupadas = celdasOcupadas(null);
  let sitio;
  for (let y = salaActual.filas.min; !sitio && y + geo.alto <= salaActual.filas.max + 1.0000001; y++) {
    for (let x = 1; x + geo.ancho <= salaActual.hoja.ancho + 1.0000001; x++) {
      if (!geo.lugares.some(l => choqueDeRectangulo(ocupadas, { x: x + l.dx, y: y + l.dy, ancho: 1, alto: 1 }))) {
        sitio = { ...config, x, y };
        break;
      }
    }
  }
  if (!sitio || motivoNoCabe(salaActual, ocupadas, sitio)) return errorDiseno('filas', 'No hay espacio libre para el bloque. Reduce su tamaño o amplía el plano.');
  plano.bloquesFilas.push(sitio);
  let resultado = { plano };
  if (plano.modoNumeracion === 'oficial') resultado = conservarEscenaGenerada(() => {
    generarPlano(tipoActual, plano);
    return numerarBloqueNuevo(sincronizarIdentidad(plano), sitio, controlZona('filas-inicio').value.trim().toUpperCase(),
      controlZona('filas-numero').value.trim());
  });
  if (resultado.motivo) return errorDiseno('filas', resultado.motivo);
  controlZona('asistente-diseno').close();
  confirmarCopias({ plano: resultado.plano, ids: [sitio.id] });
};
