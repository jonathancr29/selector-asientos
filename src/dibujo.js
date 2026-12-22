// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
const svg = document.getElementById('plano');
const hojaEditor = document.getElementById('hoja-editor');
const superficieHoja = document.getElementById('superficie-hoja');
const rejillaHoja = document.getElementById('rejilla-hoja');
const puntoHoja = document.getElementById('punto-hoja');
const lineasHoja = document.getElementById('lineas-hoja');
let escalaRejilla = 0;

// La columna cero es el margen de los rotulos. El origen de la hoja y
// el de cada repeticion coinciden con las celdas que acepta motivoNoCabe.
function dibujarHoja() {
  superficieHoja.setAttribute('x', PASO);
  superficieHoja.setAttribute('y', 0);
  superficieHoja.setAttribute('width', salaActual.hoja.ancho * PASO);
  superficieHoja.setAttribute('height', salaActual.hoja.alto * PASO);
  document.getElementById('tamano-hoja').textContent = salaActual.hoja.ancho + ' × ' + salaActual.hoja.alto + ' celdas';
}

// Una trama para toda la hoja. Al alejar, espaciar las referencias en
// multiplos enteros de celda. Desplazar la vista no modifica el patron.
function ajustarRejilla(escala) {
  if (escala === escalaRejilla || escala <= 0) return;
  escalaRejilla = escala;
  const px = PASO * escala;
  const salto = px >= 8 ? 1 : px >= 1.6 ? 5 : Math.ceil(8 / px / 10) * 10;
  const lado = salto * PASO;
  rejillaHoja.setAttribute('x', PASO);
  rejillaHoja.setAttribute('width', lado);
  rejillaHoja.setAttribute('height', lado);
  const centro = (Math.floor(salto / 2) + .5) * PASO;
  puntoHoja.setAttribute('cx', centro);
  puntoHoja.setAttribute('cy', centro);
  puntoHoja.setAttribute('r', 1.05 / escala);
  lineasHoja.setAttribute('d', 'M0 0H' + lado + 'V' + lado + 'H0Z');
  lineasHoja.setAttribute('stroke-width', 1 / escala);
}

// Las cotas se calculan para el encuadre completo. El texto ocupa siempre
// los mismos pixeles y la cota derecha deja sitio a las letras de fila.
function dibujarMedidasHoja(escala, derecha, margenPx) {
  const separacion = Math.min(16, margenPx / 2);
  function cota(id, n, x, y, giro) {
    const grupo = document.getElementById(id);
    const mitad = n * PASO * escala / 2;
    grupo.setAttribute('display', mitad < 32 || margenPx < 16 ? 'none' : 'inline');
    grupo.setAttribute('transform', `translate(${x} ${y}) rotate(${giro}) scale(${1 / escala})`);
    grupo.querySelector('text').textContent = n;
    grupo.querySelector('path').setAttribute('d', `M${-mitad} -4v8m0 -4H-19M19 0H${mitad}m0 -4v8`);
  }
  cota('cota-ancho', salaActual.hoja.ancho, (1 + salaActual.hoja.ancho / 2) * PASO, -separacion / escala, 0);
  // Dejar libre el borde derecho para el tirador del ancho.
  const lado = Math.min(26, margenPx - 7);
  cota('cota-alto', salaActual.hoja.alto, derecha + lado / escala, salaActual.hoja.alto * PASO / 2, -90);
}

function elegirCuadricula(tipo) {
  hojaEditor.dataset.cuadriculaActiva = tipo;
  puntoHoja.setAttribute('display', tipo === 'puntos' ? 'inline' : 'none');
  lineasHoja.setAttribute('display', tipo === 'lineas' ? 'inline' : 'none');
  for (const boton of document.querySelectorAll('[data-cuadricula]')) {
    boton.setAttribute('aria-pressed', String(boton.dataset.cuadricula === tipo));
  }
}
for (const boton of document.querySelectorAll('[data-cuadricula]')) {
  boton.addEventListener('click', () => elegirCuadricula(boton.dataset.cuadricula));
}
elegirCuadricula('puntos');
document.getElementById('mostrar-medidas').addEventListener('change', e => {
  hojaEditor.classList.toggle('sin-medidas', !e.target.checked);
});
const capaMuebles = document.getElementById('muebles');
const capaRealceZona = document.getElementById('realce-zona');
const capaButacas = document.getElementById('butacas');
const capaPiezas = document.getElementById('piezas');
const capaSeleccion = document.getElementById('seleccion-banda');
const capaArea = document.getElementById('area');
const capaSubtitulos = document.getElementById('subtitulos');
const capaRotuloSeleccion = document.getElementById('rotulo-seleccion');
const formatoDinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const dinero = (centavos) => formatoDinero.format(centavos / 100);
const porId = new Map();   // id -> butaca, para no recorrer la lista en cada interaccion
let mesasPorId = new Map();
let lugaresPorGrupo = new Map();
let indiceEditor = null;
const rotulosDeFila = new Map();

// Solo referencias a la escena actual. El visor conectado conserva sus propios indices.
function indexarEditor() {
  const porNivel = new Map();
  const porZona = new Map(Object.keys(zonas).map(id => [id, []]));
  const porY = new Map();
  const porPieza = new Map();
  const orden = new Map();
  for (const b of butacas) {
    const nivel = b.nivel || salaActual.nivel;
    if (!porNivel.has(nivel)) porNivel.set(nivel, []);
    porNivel.get(nivel).push(b);
    if (nivel !== salaActual.nivel) continue;
    porZona.get(b.zona).push(b);
    const pieza = piezaDeButaca(b);
    if (pieza) {
      if (!porPieza.has(pieza)) porPieza.set(pieza, []);
      porPieza.get(pieza).push(b);
    }
    const y = Math.floor(b.y);
    if (!porY.has(y)) porY.set(y, []);
    porY.get(y).push(b);
    orden.set(b.id, orden.size);
  }
  return { porNivel, porZona, porPieza, porY, orden, visibles: porNivel.get(salaActual.nivel) || [] };
}

function lugaresEnMarco(area) {
  const { porY, orden, visibles } = indiceEditor;
  if (area.y2 - area.y1 + 1 >= porY.size / 2) return butacasEnArea(visibles, area);
  const candidatos = [];
  for (let y = Math.floor(area.y1); y <= Math.floor(area.y2); y++) {
    for (const b of porY.get(y) || []) candidatos.push(b);
  }
  return butacasEnArea(candidatos, area).sort((a, b) => orden.get(a.id) - orden.get(b.id));
}
// La zona abre la etiqueta, como saldra en el boleto; el id queda aparte.
const etiquetaDe = (b) => b.accesoGeneral ? zonas[b.zona].nombre + ', acceso general, sin asiento asignado' : ((salaActual?.niveles?.length > 1 ? b.nombreNivel + ', ' : '') + (b.sectorFisico ? b.sectorFisico.nombre + ', ' : '') + (b.grupo?.tipo === 'palco' ? zonas[b.zona].nombre + ', ' + b.grupo.nombre + ', lugar ' + b.numero : b.grupo ? zonas[b.zona].nombre + ', mesa ' + b.numeroMesa +
  (b.grupo.completa ? ' completa' : '') + ', lugar ' + b.numero
  : b.seccion + ', fila ' + b.fila + ', butaca ' + b.numero));

function nodo(nombre, atributos) {
  const el = document.createElementNS(NS, nombre);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  return el;
}

function texto(clase, x, y, contenido) {
  const t = nodo('text', { class: clase, x, y });
  t.textContent = contenido;
  return t;
}

// Un tablero de mesa completa: se puede tocar (en Previsualizar) y se marca elegido
// cuando sus lugares lo estan.
function marcarTableroDeMesa(tablero, id) {
  const mesa = mesasPorId.get(id);
  if (!mesa || !mesa.completa || herramienta === 'seleccion') return;
  tablero.classList.add('completa');
  const libres = (lugaresPorGrupo.get(id) || []).filter(b => b.estado === 'libre');
  if (libres.length && libres.every((b) => elegidas.has(b.id))) tablero.classList.add('elegida');
}

function dibujarMuebles() {
  rotulosDeFila.clear();
  const palcos = new Map();
  for (const [id, lista] of lugaresPorGrupo) if (lista[0].grupo?.tipo === 'palco') palcos.set(id, lista);
  const zonasPalco = new Map();
  for (const lista of palcos.values()) {
    const zona = lista[0].zona;
    if (!zonasPalco.has(zona)) zonasPalco.set(zona, []);
    zonasPalco.get(zona).push(...lista);
  }
  const divisionesPorZona = new Map(modo === 'vista' ? [...zonasPalco].map(([id, lista]) =>
    [id, divisionesDePalcos(lista, centroDelEscenario(escenario))]) : []);
  for (const lista of palcos.values()) {
    const x = Math.min(...lista.map((b) => b.x));
    const y = Math.min(...lista.map((b) => b.y));
    const ancho = Math.max(...lista.map((b) => b.x)) + 1 - x;
    const alto = Math.max(...lista.map((b) => b.y)) + 1 - y;
    const g = nodo('g', { class: 'palco-fisico', 'aria-hidden': 'true' });
    if (modo === 'editor') g.appendChild(nodo('rect', { x: x * PASO - 2, y: y * PASO - 2, width: ancho * PASO + 4, height: alto * PASO + 4, rx: 3 }));
    if (modo === 'editor') g.appendChild(texto('subtitulo', x * PASO, y * PASO - 4, lista[0].grupo.nombre));
    else {
      const r = rotuloDePalco(lista, centroDelEscenario(escenario), divisionesPorZona.get(lista[0].zona));
      const t = nodo('text', { class: 'rotulo-palco', x: r.x * PASO, y: r.y * PASO });
      r.lineas.forEach((linea, i) => {
        const tramo = nodo('tspan', { x: r.x * PASO, y: r.y * PASO + (i - (r.lineas.length - 1) / 2) * 6 });
        tramo.textContent = linea; t.appendChild(tramo);
      });
      g.appendChild(t);
    }
    capaMuebles.appendChild(g);
  }
  if (modo === 'vista') {
    const divisiones = nodo('g', { class: 'divisiones-palcos', 'aria-hidden': 'true' });
    for (const lista of divisionesPorZona.values()) for (const d of lista) {
      divisiones.appendChild(nodo('line', { x1: d.desde.x * PASO, y1: d.desde.y * PASO,
        x2: d.hasta.x * PASO, y2: d.hasta.y * PASO }));
    }
    capaMuebles.appendChild(divisiones);
    const referencias = referenciasDeFilasLaterales(butacasVisibles().filter(b => !b.accesoGeneral), centroDelEscenario(escenario));
    const filas = nodo('g', { class: 'referencias-filas', 'aria-hidden': 'true' });
    for (const d of referencias.divisiones) filas.appendChild(nodo('line', { x1: d.desde.x * PASO, y1: d.desde.y * PASO, x2: d.hasta.x * PASO, y2: d.hasta.y * PASO }));
    for (const r of referencias.rotulos) filas.appendChild(texto('rotulo-fila-lateral', r.x * PASO, r.y * PASO, r.lineas.join(' ')));
    capaMuebles.appendChild(filas);
  }
  for (const r of planos[tipoActual]?.regionesLibres || TIPOS_DE_SALA[tipoActual].regionesLibres || []) {
    const g = nodo('g', { class: 'region-libre', 'aria-hidden': 'true', transform: `translate(${r.x * PASO} ${r.y * PASO}) rotate(${r.giro})` });
    g.append(nodo('rect', { x: 0, y: 0, width: r.ancho * PASO, height: r.alto * PASO, rx: 2 }), texto('subtitulo', 3, 5, r.nombre));
    capaMuebles.appendChild(g);
  }
  for (const m of muebles) {
    if (m.tipo === 'escenario') {
      const rect = nodo('rect', { class: 'escenario', x: m.x * PASO, y: m.y * PASO,
        width: m.w * PASO, height: m.h * PASO, rx: 3 });
      const cx = (m.x + m.w / 2) * PASO, cy = (m.y + m.h / 2) * PASO;
      const rotulo = texto('escenario-texto', cx, cy, 'ESCENARIO');
      if (m.h > m.w) rotulo.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
      rect.dataset.pieza = rotulo.dataset.pieza = 'escenario';
      capaMuebles.append(rect, rotulo);
    } else if (m.tipo === 'mesa') {
      const rect = nodo('rect', { class: 'mueble', x: m.x * PASO + 1, y: m.y * PASO + 1,
        width: m.w * PASO - 2, height: m.h * PASO - 2, rx: 4 });
      // En una celda sola «Mesa 4» no cabe: solo el numero. En vertical, el texto se gira.
      const cx = (m.x + m.w / 2) * PASO, cy = (m.y + m.h / 2) * PASO;
      const unaCelda = m.w === 1 && m.h === 1;
      const rotulo = texto('rotulo', cx, cy, unaCelda ? m.numero : m.texto);
      if (!unaCelda && m.h > m.w) rotulo.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
      rect.dataset.pieza = rotulo.dataset.pieza = m.mesa;
      marcarTableroDeMesa(rect, m.mesa);
      capaMuebles.append(rect, rotulo);
    } else if (m.tipo === 'mesa-redonda') {
      const cx = (m.x + m.w / 2) * PASO, cy = (m.y + m.h / 2) * PASO;
      const circulo = nodo('circle', { class: 'mueble', cx, cy, r: (m.w * PASO) / 2 - 1 });
      // En una mesa de una celda «Mesa 4» no cabe: solo el numero.
      const rotulo = texto('rotulo', cx, cy, m.w === 1 ? m.numero : m.texto);
      circulo.dataset.pieza = rotulo.dataset.pieza = m.mesa;
      marcarTableroDeMesa(circulo, m.mesa);
      capaMuebles.append(circulo, rotulo);
    } else if (m.tipo === 'forma') {
      const rect = nodo('rect', { class: 'forma-' + m.forma, x: m.x * PASO + 1, y: m.y * PASO + 1,
        width: m.w * PASO - 2, height: m.h * PASO - 2, rx: 3 });
      const cx = (m.x + m.w / 2) * PASO, cy = (m.y + m.h / 2) * PASO;
      const rotulo = texto('rotulo forma-texto', cx, cy, m.texto);
      if (m.h > m.w) rotulo.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
      rect.dataset.pieza = rotulo.dataset.pieza = m.pieza;
      capaMuebles.append(rect, rotulo);
    } else if (m.tipo === 'rotulo') {
      if (eventoConectado && butacasVisibles().some(b => b.banda === m.banda && b.accesoGeneral)) continue;
      const rotulo = texto('rotulo', (m.x + 0.5) * PASO, (m.y + 0.5) * PASO, m.texto);
      rotulosDeFila.set(m, rotulo);
      capaMuebles.appendChild(rotulo);
    } else if (m.tipo === 'guia') {
      if (eventoConectado && butacasVisibles().some(b => b.banda === m.banda && b.accesoGeneral)) continue;
      capaMuebles.appendChild(texto('rotulo guia', (m.x + 0.5) * PASO, (m.y + 0.5) * PASO, m.texto));
    } else if (m.tipo === 'subtitulo') {
      (m.lugar === 'margen' ? capaMuebles : capaSubtitulos).appendChild(dibujarSubtitulo(m));
    }
  }
  if (modo !== 'editor') return;
  // Borde superior de cada banda (y de cada banda dentro de una vertical) y borde
  // izquierdo de cada vertical que no empieza en la primera columna.
  for (const r of salaActual.regiones) {
    if (r.tipo === 'banda' && r.y > 0) {
      const x1 = r.x * PASO;
      const x2 = r.profundidad ? (r.x + r.ancho) * PASO : (salaActual.ancho + 1) * PASO;
      capaMuebles.appendChild(nodo('line', { class: 'limite-banda', x1, y1: r.y * PASO, x2, y2: r.y * PASO }));
    }
    if (r.tipo === 'vertical' && r.x > 1) {
      capaMuebles.appendChild(nodo('line', { class: 'limite-vertical', x1: r.x * PASO, y1: r.y * PASO,
        x2: r.x * PASO, y2: (r.y + r.alto) * PASO }));
    }
  }
}

// En el margen, texto alineado a la derecha antes de la columna de rotulos. En un
// borde, una etiqueta con fondo sobre la linea, para que se lea encima del limite.
function dibujarSubtitulo(m) {
  if (m.lugar === 'margen') {
    const t = texto('subtitulo', -1, (m.y + 0.5) * PASO, m.texto);
    t.dataset.subtitulo = m.banda;
    return t;
  }
  const g = nodo('g', { class: 'subtitulo-borde' });
  g.append(nodo('rect', { x: m.x * PASO + 1.5, y: m.y * PASO - 2, width: m.texto.length * 1.8 + 3, height: 4, rx: 1.2 }),
           texto('', m.x * PASO + 3, m.y * PASO, m.texto));
  g.dataset.subtitulo = m.banda;
  if (m.vertical) g.dataset.vertical = m.vertical;
  return g;
}

// Cada capa (banda, vertical o franja) tiene su color, por su orden en el arbol.
// Todos pasan 3:1 contra el fondo del plano y ninguno es el azul de las piezas,
// el rojo de ocupada ni el verde de la sombra.
const COLORES_DE_CAPA = ['#fbbf24', '#a78bfa', '#2dd4bf', '#f472b6', '#fb923c', '#22d3ee', '#bef264', '#e879f9'];
// Las bandas con zona comparten su color. El resto sigue el orden del arbol.
function colorDeCapa(id) {
  const banda = bandaDe(salaActual, id);
  const zona = banda && zonaDeBanda(banda);
  if (zona) {
    if (zonas[zona]?.color) return zonas[zona].color;
    const i = Object.keys(zonas).indexOf(zona);
    return i < 0 ? null : COLORES_DE_CAPA[i % COLORES_DE_CAPA.length];
  }
  const i = capasDe(salaActual.bandas).indexOf(id);
  return i < 0 ? null : COLORES_DE_CAPA[i % COLORES_DE_CAPA.length];
}

// Contorno de la banda seleccionada y su subtitulo resaltado. Solo en el editor.
// Su nombre se muda a una etiqueta rellena en el borde inferior, en la capa mas
// alta del plano: no la tapan butacas, mesas ni piezas. El subtitulo de siempre se
// oculta mientras (salvo uno compartido con su vertical, que tambien nombra a la otra).
function dibujarSeleccionBanda() {
  capaSeleccion.textContent = '';
  capaRotuloSeleccion.textContent = '';
  const activa = modo === 'editor' ? bandaActiva : null;
  const color = activa && colorDeCapa(activa);
  for (const n of svg.querySelectorAll('[data-subtitulo]')) {
    const compartido = Boolean(n.dataset.vertical) && n.dataset.vertical !== n.dataset.subtitulo;
    n.classList.toggle('oculta', Boolean(color) && !compartido && n.dataset.subtitulo === activa);
  }
  const r = color && salaActual.regiones.find((region) => region.id === activa && region.tipo !== 'resto');
  if (!r) return;
  const contorno = nodo('rect', { class: 'contorno-banda', x: r.x * PASO + 0.7, y: r.y * PASO + 0.7,
    width: r.ancho * PASO - 1.4, height: r.alto * PASO - 1.4, rx: 2 });
  contorno.style.setProperty('--capa', color);
  capaSeleccion.appendChild(contorno);
  const nombre = bandaDe(salaActual, activa).nombre;
  const abajo = (r.y + r.alto) * PASO;
  const rotulo = nodo('g', { class: 'rotulo-seleccion', 'aria-hidden': 'true' });
  rotulo.append(nodo('rect', { x: r.x * PASO + 1.5, y: abajo - 3, width: nombre.length * 2.3 + 4, height: 6, rx: 1.5 }),
                texto('', r.x * PASO + 3.5, abajo, nombre));
  rotulo.style.setProperty('--capa', color);
  capaRotuloSeleccion.appendChild(rotulo);
}

// El icono de butaca en la celda (x, y), girado 'mira' grados sobre su centro:
// hacia el tablero en un lugar de mesa, hacia el escenario en una butaca de fila.
const simboloAsiento = { clasico: '#butaca', amplio: '#butaca-numerada', moderno: '#butaca-moderna' };
function glifoButaca(x, y, mira = 0, estilo) {
  const glifo = nodo('use', { href: simboloAsiento[estilo],
    x: x * PASO + (PASO - GLIFO) / 2, y: y * PASO + (PASO - GLIFO) / 2, width: GLIFO, height: GLIFO });
  // El moderno abre hacia arriba en su dibujo original, los otros hacia abajo.
  const giro = estilo === 'moderno' ? (mira + 180) % 360 : mira;
  if (giro) glifo.setAttribute('transform', `rotate(${giro} ${(x + 0.5) * PASO} ${(y + 0.5) * PASO})`);
  return glifo;
}

// La marca de estado de una butaca: la palomita de elegida, el aspa de ocupada o la raya
// de bloqueada. Se pone encima del glifo, asi que va como ultimo hijo.
function ponerMarca(b) {
  if (b.nodo.querySelector('.marca')) return;
  const libre = b.estado === 'libre';
  const cual = libre ? 'elegida' : b.estado;
  const marca = nodo('use', { class: 'marca marca-' + cual, href: '#marca-' + cual,
    x: b.x * PASO + (PASO - GLIFO) / 2, y: b.y * PASO + (PASO - GLIFO) / 2,
    width: GLIFO, height: GLIFO });
  if (b.estiloAsiento === 'amplio' || mostrarNumeroAsiento(b)) {
    marca.classList.add('esquina');
    if (b.estiloAsiento !== 'amplio') marca.setAttribute('href', '#insignia-' + cual);
    marca.setAttribute('x', b.x * PASO + PASO - 3);
    marca.setAttribute('y', b.y * PASO);
    marca.setAttribute('width', 3); marca.setAttribute('height', 3);
    b.nodo.appendChild(marca); return;
  }
  // El hueco del icono, donde va la marca, es horizontal con el asiento a 0 o
  // 180 grados y vertical a 90 o 270. Solo en esos dos giros la marca gira con
  // el asiento: derecha no cabe en el hueco y se pisa con respaldo y asiento.
  if (b.estiloAsiento === 'moderno') {
    centrarEnAsiento(marca, b, -GLIFO / 2);
  } else if (b.mira % 180 === 90) {
    marca.setAttribute('transform', `rotate(${b.mira} ${(b.x + 0.5) * PASO} ${(b.y + 0.5) * PASO})`);
  }
  b.nodo.appendChild(marca);
}

// En iconos girados de lado o numerados la marca lleva posicion propia.
const pincelSimple = b => b.estado === 'libre' && !b.butacaNumerada && !elegidas.has(b.id) &&
  (b.estiloAsiento === 'clasico' && b.mira % 180 !== 90 || b.estiloAsiento === 'moderno' && b.mira === 180);

const mostrarNumeroAsiento = b => modo === 'editor' && herramienta === 'seleccion' && !probandoBoletos
  ? numerosEditor ?? b.butacaNumerada : b.butacaNumerada;

// Solo gira el desplazamiento del centro del respaldo. Texto y marcas
// mantienen su orientacion incluso en mesas redondas.
function centrarEnAsiento(elemento, b, margen = 0) {
  const angulo = (b.mira || 0) * Math.PI / 180;
  const distancia = b.estiloAsiento === 'moderno' ? 1.8 / 22 : b.estiloAsiento === 'amplio' ? 1 / 24 : -.5 / 24;
  elemento.setAttribute('x', (b.x + .5) * PASO + margen - Math.sin(angulo) * GLIFO * distancia);
  elemento.setAttribute('y', (b.y + .5) * PASO + margen + Math.cos(angulo) * GLIFO * distancia);
}

let origenButacasDibujadas = null;
function dibujarButacas(cambios = null) {
  if (!cambios) {
    for (const muestra of document.querySelectorAll('.leyenda .muestra')) {
      muestra.firstElementChild.setAttribute('href', simboloAsiento[salaActual.estiloAsiento]);
      muestra.classList.toggle('moderno', salaActual.estiloAsiento === 'moderno');
    }
  }
  // Un mismo id puede representar otro lugar en otro mapa. La reutilizacion solo
  // vale dentro de la misma definicion; al cambiarla se dibuja desde cero.
  const origen = TIPOS_DE_SALA[tipoActual];
  if (origen !== origenButacasDibujadas) capaButacas.textContent = '';
  origenButacasDibujadas = origen;
  const anteriores = cambios ? null : new Map([...capaButacas.children].map((g) => [g.dataset.id, g]));
  if (!cambios) porId.clear();
  const bloqueando = modo === 'editor' && herramienta === 'bloquear';
  const pintando = modo === 'editor' && herramienta === 'zona';
  const seleccionando = modo === 'editor' && herramienta === 'seleccion';
  const numerando = seleccionando || (modo === 'editor' && ['numeracion', 'ajustar', 'fisica'].includes(herramienta));
  const pincel = document.getElementById('zona-pincel').value;
  // En el primer dibujo se injerta un fragmento. En los siguientes, cada id conserva
  // su nodo, foco y lugar en el arbol si no cambio; solo se mueven los que cambiaron
  // de orden y se quitan los ids que ya no existen.
  const trozo = cambios || anteriores.size ? null : document.createDocumentFragment();
  let siguiente = capaButacas.firstElementChild;
  const lista = cambios || indiceEditor?.visibles || butacasVisibles();
  lista.forEach((b, indice) => {
    const generalPrueba = probandoBoletos && borradorBoletos.generales.has(b.zona);
    const acceso = b.accesoGeneral || generalPrueba;
    const numerada = mostrarNumeroAsiento(b) && !acceso;
    const estilo = b.accesoGeneral ? 'amplio' : b.estiloAsiento;
    const seleccionable = b.estado === 'libre';
    const elegida = probandoBoletos ? cestaPrueba.has(b.id) : seleccionando ? lugaresEditor.has(b.id)
      : modo === 'editor' && herramienta === 'fisica' ? seleccionFisica.has(b.id) : elegidas.has(b.id);
    // Al bloquear, cada butaca es un checkbox de «bloqueada»; las ocupadas no se tocan.
    // Con el pincel, cada butaca es un checkbox de «de la zona elegida», marcada con la
    // palomita si ya es de esa zona. Las ocupadas no cambian de zona.
    const dePincel = pintando && b.zona === pincel;
    const simple = pintando && pincelSimple(b);
    const marcada = bloqueando ? b.estado === 'bloqueada' : pintando ? dePincel : elegida;
    const boleto = seleccionando && vistaDeBoletos() ? boletoDeLugar(b) : null;
    const avisos = seleccionando && !probandoBoletos && avisosDeVista(b);
    const excluida = seleccionando && vistaDeBoletos() && seleccionable && borradorBoletos.exclusiones.has(b.id);
    const inactiva = probandoBoletos ? !disponibleEnPrueba(b) : b.accesoGeneral ? false : numerando ? false : bloqueando || pintando ? b.estado === 'ocupada' : !seleccionable;
    const g = cambios ? b.nodo : anteriores.get(b.id) || nodo('g', { role: 'checkbox' });
    if (seleccionando) g.style.setProperty('--zona', colorVistaEditor(b, boleto));
    else if (g.style.length) g.style.removeProperty('--zona');
    if (!cambios && !anteriores.has(b.id)) {
      g.dataset.id = b.id;
      // El area sensible ocupa exactamente la celda. El glifo queda encima.
      g.appendChild(nodo('rect', { class: 'toque', x: b.x * PASO, y: b.y * PASO,
        width: PASO, height: PASO, rx: 2 }));
      g.appendChild(glifoButaca(b.x, b.y, b.mira, estilo));
    }
    const geometria = b.x + ',' + b.y + ',' + b.mira + ',' + estilo;
    const cambioGeometria = g._geometria !== undefined && g._geometria !== geometria;
    if (cambioGeometria) {
      g.firstElementChild.setAttribute('x', b.x * PASO);
      g.firstElementChild.setAttribute('y', b.y * PASO);
      g.replaceChild(glifoButaca(b.x, b.y, b.mira, estilo), g.children[1]);
    }
    g._geometria = geometria;
    let numero = g.querySelector('.numero-butaca');
    const cambioNumero = Boolean(numero) !== numerada;
    if (numerada) {
      if (!numero) { numero = nodo('text', { class: 'numero-butaca', 'aria-hidden': 'true' }); g.appendChild(numero); }
      centrarEnAsiento(numero, b);
      numero.textContent = String(b.numero);
      if (String(b.numero).length > 2) { numero.setAttribute('textLength', 4.8); numero.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
      else { numero.removeAttribute('textLength'); numero.removeAttribute('lengthAdjust'); }
    } else numero?.remove();
    const pieza = piezaDeButaca(b) || '';
    const clase = 'butaca ' + (estilo === 'amplio' ? 'numerada' : estilo) + (b.accesoGeneral ? ' acceso-general' : '') + (seleccionable ? '' : ' ' + b.estado) +
      (avisos ? ' con-aviso' : '') + (excluida ? ' excluida' : seleccionando && vistaDeBoletos() && seleccionable && !boleto ? ' sin-boleto' : '') +
      (modo === 'editor' && herramienta === 'fisica' && seleccionFisica.has(b.id) ? ' fisica-seleccionada' : '') +
      (simple ? ' pincel-simple' : '') + (elegida ? ' elegida' : '') +
      (piezasActivas.has(pieza) && modo === 'editor' && !conButacas() ? ' de-pieza-activa' : '');
    const etiqueta = (generalPrueba ? zonas[b.zona].nombre : etiquetaDe(b)) + (seleccionando ? descripcionVistaEditor(b, boleto, avisos) : '') + (bloqueando
      ? (b.estado === 'ocupada' ? ', ocupada' : ', bloquear')
      : pintando ? ', zona ' + zonas[b.zona].nombre + (b.estado === 'ocupada' ? ', ocupada' : '')
      : (b.accesoGeneral ? '' : b.motivoEvento ? ', ' + b.motivoEvento : seleccionable ? '' : ', ' + b.estado));
    // tabindex movil: un solo punto de tabulacion. Colocando mesas, ninguno.
    const tabindex = (modo === 'vista' || conButacas()) && (cambios ? indiceEditor.orden.get(b.id) : indice) === 0 ? '0' : '-1';
    const apariencia = [clase, marcada, inactiva, etiqueta, tabindex, pieza].join('\u0000');
    if (g._apariencia !== apariencia) {
      g.setAttribute('class', clase);
      g.setAttribute('role', acceso ? 'button' : 'checkbox');
      if (acceso) g.removeAttribute('aria-checked');
      else g.setAttribute('aria-checked', String(marcada));
      g.setAttribute('aria-label', etiqueta);
      if (!cambios) g.setAttribute('tabindex', tabindex);
      if (inactiva) g.setAttribute('aria-disabled', 'true');
      else g.removeAttribute('aria-disabled');
      if (pieza) g.dataset.pieza = pieza;
      else delete g.dataset.pieza;
      g._apariencia = apariencia;
    }
    b.nodo = g;
    porId.set(b.id, b);
    // La marca solo se crea si se va a ver. La de una butaca libre sin elegir estaba ahi
    // igualmente, oculta por CSS: en un recinto grande son 18.000 nodos que nadie mira, la
    // cuarta parte del plano. Al elegirla la pone 'alternar'.
    const marca = b.accesoGeneral || simple ? null : !seleccionable ? b.estado : elegida || dePincel ? 'elegida' : null;
    const anterior = g.querySelector('.marca');
    if (!marca) anterior?.remove();
    else if (cambioGeometria || cambioNumero || !anterior?.classList.contains('marca-' + marca)) {
      anterior?.remove();
      ponerMarca(b);
    }
    if (cambios) return;
    if (trozo) trozo.appendChild(g);
    else if (g === siguiente) siguiente = siguiente.nextElementSibling;
    else capaButacas.insertBefore(g, siguiente);
  });
  if (cambios) return;
  if (trozo) capaButacas.appendChild(trozo);
  for (const [id, g] of anteriores) if (!porId.has(id)) g.remove();
}

// Solo en el editor: una zona por pieza (mesa o bloque de filas) que cubre toda su
// huella. Es lo que se agarra con el raton y lo que recibe el foco con el teclado.
const etiquetaPieza = (m) => (esEscenario(m)
  ? 'Escenario, ' + m.ancho + ' × ' + m.alto + ' celdas'
  : esMesaRedonda(m)
  ? m.nombre + ', redonda, ' + plural(m.lugares, 'lugar', 'lugares') + (m.giro ? ', girada ' + m.giro + '°' : '')
  : esForma(m)
  ? m.nombre + ', ' + FORMAS[m.forma].nombre.toLowerCase() + ' de ' + m.ancho + ' × ' + m.alto + ' celdas'
  : esButacaSuelta(m)
  ? m.nombre + ', zona ' + zonas[m.zonaEfectiva].nombre + (m.giro ? ', girada ' + m.giro + '°' : '')
  : esBloqueFilas(m)
  ? m.nombre + ', bloque de ' + m.filas + ' × ' + m.ancho + ' butacas, zona ' + zonas[m.zonaEfectiva].nombre +
    (m.giro ? ', girado ' + m.giro + '°' : '')
  : m.nombre + ', ' + m.geo.lugares.length + ' lugares' +
    (m.giro ? ', girada ' + m.giro + '°' : '') + (m.cabeceras ? ', con cabeceras' : '') +
    (m.unLado ? ', un solo lado' : '')) + ', columna ' + m.x + ', fila ' + m.y;

function dibujarPiezas() {
  if (modo !== 'editor' || conButacas()) return;
  const piezas = [...(escenario.ausente ? [] : [escenario]), ...mesas, ...bloquesFilas, ...formas, ...butacasSueltas];
  // Si la pieza activa ya no existe (se elimino), el punto de tabulacion va a la primera.
  const hayActiva = piezas.some((m) => m.id === mesaActiva);
  piezas.forEach((m, indice) => {
    // Varias pueden estar seleccionadas; la principal es la que lleva el tabindex.
    const activa = piezasActivas.has(m.id);
    const principal = m.id === mesaActiva;
    const pieza = nodo(m.geo.libre ? 'path' : 'rect', {
      class: 'pieza' + (activa ? ' activa' : ''), x: m.x * PASO + 0.5, y: m.y * PASO + 0.5,
      width: m.geo.ancho * PASO - 1, height: m.geo.alto * PASO - 1, rx: 3,
      role: 'button', 'aria-label': etiquetaPieza(m), 'aria-describedby': 'pista',
      'aria-pressed': String(activa),
      tabindex: (hayActiva ? principal : indice === 0) ? '0' : '-1',
    });
    if (m.geo.libre) {
      pieza.setAttribute('d', m.geo.lugares.map((l) => `M${(m.x+l.dx)*PASO+.5},${(m.y+l.dy)*PASO+.5}h${PASO-1}v${PASO-1}h${1-PASO}z`).join(' '));
    }
    pieza.dataset.pieza = m.id;
    capaPiezas.appendChild(pieza);
  });
}

// Las traslaciones conservan el orden de los IDs pero pueden renumerar a sus
// vecinos. Enlazar los objetos nuevos incluso cuando se conserva todo el SVG.
function cambiosDeButacas({ zonaEditada }) {
  const lista = indiceEditor.visibles;
  if (revisionEditor || lista.length !== porId.size || lista.some(b => !porId.has(b.id))) return null;
  const cambios = [];
  for (const b of lista) {
    const antes = porId.get(b.id);
    b.nodo = antes.nodo;
    porId.set(b.id, b);
    if (b.zona === zonaEditada || !b.nodo._apariencia || antes.x !== b.x || antes.y !== b.y ||
        antes.mira !== b.mira || antes.numero !== b.numero || antes.numeroMesa !== b.numeroMesa ||
        antes.fila !== b.fila || antes.seccion !== b.seccion || antes.zona !== b.zona) cambios.push(b);
  }
  return cambios;
}

function dibujarTodo(edicion = null) {
  cerrarColocacion();
  if (eventoConectado) aplicarEventoAButacas();
  if (modo === 'editor') dibujarHoja();
  indiceEditor = modo === 'editor' ? indexarEditor() : null;
  mesasPorId = new Map(mesas.map(m => [m.id, m]));
  lugaresPorGrupo = agruparLugaresPorGrupo(indiceEditor?.visibles || butacasVisibles());
  prepararEditorZonas();
  if (herramienta === 'zona') llenarPincel();
  capaMuebles.textContent = '';
  capaSubtitulos.textContent = '';
  capaPiezas.textContent = '';
  dibujarMuebles();
  dibujarButacas(edicion && indiceEditor ? cambiosDeButacas(edicion) : null);
  dibujarPiezas();
  dibujarBandas();
  dibujarZonas();
  dibujarSeleccionBanda();
  dibujarTiradores();
  actualizarExploradorZonas();
  if (herramienta === 'seleccion') dibujarEditorZonas();
}
