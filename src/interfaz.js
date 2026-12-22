// ---------------------------------------------------------------------------
// Panel de bandas (editor). Es HTML normal: una lista con botones, recorrible
// con Tab. Se rehace entero con cada cambio y el foco vuelve al mismo control.
// ---------------------------------------------------------------------------
const listaBandas = document.getElementById('lista-bandas');

// Estado transitorio del visor; no pertenece al plano ni a la selección de compra.
let zonaExplorada = null;
let palcoExplorado = null;
const botonesZonasVista = document.getElementById('zonas-vista');
const selectorNivelZona = document.getElementById('nivel-zona');
const selectorPalcoVista = document.getElementById('palco-vista');
const lugaresDeZonaVisible = () => butacasVisibles().filter((b) => b.zona === zonaExplorada && (!palcoExplorado || b.grupo?.id === palcoExplorado));

function trazoSuaveDeContorno(puntos) {
  if (!puntos.length) return '';
  const esquinas = puntos.map((p, i) => {
    const anterior = puntos[(i + puntos.length - 1) % puntos.length], siguiente = puntos[(i + 1) % puntos.length];
    const a = Math.hypot(p.x - anterior.x, p.y - anterior.y), b = Math.hypot(p.x - siguiente.x, p.y - siguiente.y);
    const r = Math.min(.4, a / 3, b / 3);
    return { p, antes: { x: p.x + (anterior.x - p.x) * r / (a || 1), y: p.y + (anterior.y - p.y) * r / (a || 1) },
      despues: { x: p.x + (siguiente.x - p.x) * r / (b || 1), y: p.y + (siguiente.y - p.y) * r / (b || 1) } };
  });
  const xy = (p) => p.x * PASO + ',' + p.y * PASO;
  return 'M' + xy(esquinas[0].antes) + esquinas.map((e, i) => (i ? 'L' + xy(e.antes) : '') + 'Q' + xy(e.p) + ' ' + xy(e.despues)).join(' ') + 'Z';
}

function textoDeZona(lista) {
  const r = resumenDeZona(lista, eventoConectado);
  const nombreNivel = salaActual.niveles.find((n) => n.id === salaActual.nivel)?.nombre || '';
  const partes = [zonas[zonaExplorada].nombre + ' · ' + nombreNivel + (palcoExplorado ? ' · ' + lista[0].grupo.nombre : ''),
    r.inventariados + ' lugares físicos'];
  if (!eventoConectado) return partes.join(' · ') + ' · Precio no disponible · Disponibilidad sin confirmar';
  const formato = new Intl.NumberFormat('es-MX', { style: 'currency', currency: eventoConectado.cabecera.moneda });
  const precio = (v) => v === 0 ? 'Gratis' : formato.format(v / 100);
  const general = eventoConectado.generales.get(zonaExplorada);
  if (general) return partes.join(' · ') + ' · Acceso general · ' + precio(general.categoria.precioCentavos) + ' por entrada · ' +
    general.cupo + ' entradas habilitadas en toda la zona · ' + (general.disponibles === null ? 'Disponibilidad sin confirmar' :
      general.disponibles === 0 ? (general.cupo ? 'Agotado' : 'No habilitada para esta función') : general.disponibles + ' disponibles en toda la zona');
  const rango = (ps) => ps.length === 1 ? precio(ps[0]) : 'De ' + precio(ps[0]) + ' a ' + precio(ps.at(-1));
  partes.push(r.habilitados ? r.habilitados + ' habilitados' : 'No habilitada para esta función');
  partes.push(r.comprables + ' lugares comprables');
  if (r.desconocidos) partes.push(r.desconocidos + ' con disponibilidad sin confirmar');
  if (r.preciosIndividuales.length) partes.push(rango(r.preciosIndividuales) + ' por lugar');
  if (r.conjuntos.length) {
    const ps = [...new Set(r.conjuntos.map((g) => g.precioCentavos).filter((v) => v !== null))].sort((a, b) => a - b);
    const palcos = r.conjuntos.every((g) => g.tipo === 'box');
    partes.push(r.conjuntos.filter((g) => g.comprable).length + (palcos ? ' palcos completos comprables' : ' conjuntos completos comprables'));
    if (ps.length) partes.push(rango(ps) + (palcos ? ' por palco completo' : ' por conjunto completo'));
  }
  if (!r.preciosIndividuales.length && !r.conjuntos.some((g) => g.precioCentavos !== null)) partes.push('Precio no disponible');
  return partes.join(' · ');
}

function actualizarExploradorZonas() {
  const panel = document.getElementById('explorador-zonas');
  panel.hidden = modo !== 'vista';
  actualizarControlGeneral();
  capaRealceZona.textContent = '';
  if (panel.hidden) return;
  const presentes = new Set(butacas.map((b) => b.zona));
  if (zonaExplorada && !presentes.has(zonaExplorada)) zonaExplorada = null;
  for (const boton of [...botonesZonasVista.children]) if (!presentes.has(boton.dataset.zona)) boton.remove();
  for (const [id, z] of Object.entries(zonas)) {
    if (!presentes.has(id)) continue;
    let boton = [...botonesZonasVista.children].find((b) => b.dataset.zona === id);
    if (!boton) {
      boton = document.createElement('button'); boton.type = 'button'; boton.dataset.zona = id;
      botonesZonasVista.appendChild(boton);
    }
    boton.textContent = z.nombre;
    boton.setAttribute('aria-pressed', String(zonaExplorada === id));
    boton.setAttribute('aria-controls', 'panel-nivel resumen-zona');
  }
  document.getElementById('quitar-realce-zona').hidden = !zonaExplorada;
  const niveles = salaActual.niveles.filter((n) => butacas.some((b) => b.zona === zonaExplorada && b.nivel === n.id));
  document.getElementById('etiqueta-nivel-zona').hidden = niveles.length < 2;
  const opciones = JSON.stringify(niveles.map((n) => [n.id, n.nombre]));
  if (selectorNivelZona.dataset.opciones !== opciones) {
    selectorNivelZona.textContent = '';
    for (const n of niveles) selectorNivelZona.appendChild(new Option(n.nombre, n.id));
    selectorNivelZona.dataset.opciones = opciones;
  }
  selectorNivelZona.value = salaActual.nivel;
  const resumen = document.getElementById('resumen-zona');
  const listaZona = butacasVisibles().filter((b) => b.zona === zonaExplorada);
  const palcos = new Map(listaZona.filter((b) => b.grupo?.tipo === 'palco').map((b) => [b.grupo.id, b.grupo.nombre]));
  if (palcoExplorado && !palcos.has(palcoExplorado)) palcoExplorado = null;
  document.getElementById('etiqueta-palco-vista').hidden = !palcos.size;
  const opcionesPalco = JSON.stringify([...palcos]);
  if (selectorPalcoVista.dataset.opciones !== opcionesPalco) {
    selectorPalcoVista.textContent = ''; selectorPalcoVista.appendChild(new Option('Todos los palcos', ''));
    for (const [id, nombre] of palcos) selectorPalcoVista.appendChild(new Option(nombre, id));
    selectorPalcoVista.dataset.opciones = opcionesPalco;
  }
  selectorPalcoVista.value = palcoExplorado || '';
  if (!zonaExplorada) { resumen.textContent = 'Elige una zona para ver su ubicación e información.'; return; }
  const lista = lugaresDeZonaVisible();
  resumen.textContent = lista.length ? textoDeZona(lista) : zonas[zonaExplorada].nombre + ' · Esta zona está en otro nivel.';
  const lugaresPalco = lista.filter((b) => b.grupo?.tipo === 'palco');
  const contornos = [...contornosDeZona(lista.filter((b) => b.grupo?.tipo !== 'palco')),
    ...(palcoExplorado ? [envolventeDePalco(lugaresPalco)] : contornosDePalcos(lugaresPalco, centroDelEscenario(escenario)))];
  for (const puntos of contornos) {
    if (!puntos.length) continue;
    capaRealceZona.appendChild(nodo('path', { d: trazoSuaveDeContorno(puntos) }));
  }
}

function actualizarControlGeneral() {
  const zona = eventoConectado?.generales.get(zonaExplorada);
  document.getElementById('compra-general').hidden = modo !== 'vista' || !zona;
  const input = document.getElementById('cantidad-general');
  input.disabled = !zona?.comprable;
  input.max = String(zona?.disponibles ?? 0);
  input.value = String(cantidadesGenerales.get(zonaExplorada) || 0);
}

document.getElementById('cantidad-general').addEventListener('change', (e) => {
  try {
    cantidadGeneralDelEvento(zonaExplorada, e.target.value === '' ? NaN : Number(e.target.value));
    anunciar('Cantidad de acceso general actualizada.');
  } catch (error) { actualizarControlGeneral(); anunciar(error.message); }
});

function encuadrarZona() {
  encuadrarLugares(lugaresDeZonaVisible());
}

function encuadrarLugares(lista) {
  if (!lista.length) return;
  const caja = svg.getBoundingClientRect();
  if (!caja.width || !caja.height) return;
  const xs = lista.map((b) => b.x), ys = lista.map((b) => b.y);
  const x = (Math.min(...xs) - 1.5) * PASO, y = (Math.min(...ys) - 1.5) * PASO;
  const w = (Math.max(...xs) - Math.min(...xs) + 4) * PASO;
  const h = (Math.max(...ys) - Math.min(...ys) + 4) * PASO;
  const ancho = Math.min(vistaInicial.w, Math.max(VISTA_MINIMA, w, h * caja.width / caja.height));
  vista = { x: x + w / 2 - ancho / 2, y: y + h / 2 - ancho * caja.height / caja.width / 2,
    w: ancho, h: ancho * caja.height / caja.width };
  aplicarVista();
}

function explorarZona(id, nivel = null) {
  if (modo !== 'vista' || !zonas[id]) return;
  const lista = butacas.filter((b) => b.zona === id);
  if (!lista.length) return;
  zonaExplorada = id;
  palcoExplorado = null;
  const destino = nivel || (lista.some((b) => b.nivel === salaActual.nivel) ? salaActual.nivel : lista[0].nivel);
  cambiarNivelVista(destino);
  actualizarExploradorZonas();
  reencuadrar();
  encuadrarZona();
}

botonesZonasVista.addEventListener('click', (e) => {
  const boton = e.target.closest('button[data-zona]');
  if (boton) explorarZona(boton.dataset.zona);
});
botonesZonasVista.addEventListener('keydown', (e) => {
  const boton = e.target.closest('button[data-zona]');
  if (boton && ['Enter', ' '].includes(e.key)) { e.preventDefault(); boton.click(); }
});
selectorNivelZona.addEventListener('change', () => explorarZona(zonaExplorada, selectorNivelZona.value));
selectorPalcoVista.addEventListener('change', () => {
  palcoExplorado = selectorPalcoVista.value || null;
  actualizarExploradorZonas(); reencuadrar(); encuadrarZona();
});
document.getElementById('quitar-realce-zona').addEventListener('click', () => {
  zonaExplorada = null; palcoExplorado = null; actualizarExploradorZonas(); reencuadrar();
});

// Las zonas fisicas que pueden llevar filas (todas menos la de mesas).
// 'heredada' es la zona que la pieza tomaria de su banda: con ella, la primera opcion
// es heredarla, que es como nacen las piezas. Sin ella (una pieza fuera de toda banda
// con zona) hay que elegir una: el plano nunca guarda una butaca sin zona.
function llenarZonasDeFilas(select, actual, { heredada = null, conMesas = false, mezcla = false } = {}) {
  select.textContent = '';
  // Varias piezas con zonas distintas: se ve que no coinciden y elegir una las iguala.
  if (mezcla) select.appendChild(new Option('— varias zonas —', 'mezcla', false, true));
  if (heredada && zonas[heredada]) {
    select.appendChild(new Option('Hereda: ' + zonas[heredada].nombre,
                                  '', false, !actual && !mezcla));
  }
  for (const [id, { nombre }] of Object.entries(zonas)) {
    if (id !== 'mesas' || conMesas) select.appendChild(new Option(nombre, id, false, id === actual));
  }
}

// Un icono del sprite, para los botones que crea el script.
function iconoDe(id) {
  const svgIcono = nodo('svg', { class: 'ico', 'aria-hidden': 'true', focusable: 'false' });
  svgIcono.appendChild(nodo('use', { href: '#i-' + id }));
  return svgIcono;
}

// Boton de icono del panel: el nombre va en aria-label y en el tooltip.
function boton(icono, etiqueta, op, banda, deshabilitado = false) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icono';
  b.appendChild(iconoDe(icono));
  b.setAttribute('aria-label', etiqueta);
  b.dataset.tooltip = etiqueta;
  b.dataset.op = op;
  b.dataset.banda = banda;
  b.disabled = deshabilitado;
  return b;
}

function dibujarBandas() {
  if (modo !== 'editor') return;
  // Los campos de columnas muestran la sala actual, salvo mientras se escriben.
  const { bloques, pasillos } = distribucionDeSala(salaActual);
  const campoBloques = document.getElementById('bloques-sala');
  const campoPasillos = document.getElementById('pasillos-sala');
  if (document.activeElement !== campoBloques) campoBloques.value = bloques.join(', ');
  if (document.activeElement !== campoPasillos) campoPasillos.value = pasillos.join(', ');
  // Un lienzo solo muestra su ancho; una plantilla, bloques y pasillos.
  for (const id of ['columnas-lienzo', 'ayuda-lienzo']) document.getElementById(id).hidden = !salaActual.lienzo;
  for (const id of ['columnas-plantilla', 'ayuda-columnas']) document.getElementById(id).hidden = salaActual.lienzo;
  const campoAncho = document.getElementById('ancho-lienzo');
  if (document.activeElement !== campoAncho) campoAncho.value = String(salaActual.ancho);
  const activo = document.activeElement;
  const foco = listaBandas.contains(activo) ? { op: activo.dataset.op, banda: activo.dataset.banda } : null;
  listaBandas.textContent = '';
  for (const li of filasDeBandas(salaActual.bandas, false)) listaBandas.appendChild(li);
  if (foco) {
    const destino = listaBandas.querySelector(`[data-op="${foco.op}"][data-banda="${foco.banda}"]`);
    if (destino && !destino.disabled) destino.focus();
    else document.getElementById('agregar-banda-filas').focus();
  }
}

// Catalogo de zonas fisicas, separado de la distribucion: se rehace y el foco
// vuelve al mismo control.
const listaZonas = document.getElementById('lista-zonas');

function dibujarZonas() {
  if (modo !== 'editor') return;
  const antecedentes = planos[tipoActual]?.antecedentesComerciales || TIPOS_DE_SALA[tipoActual].antecedentesComerciales;
  const aviso = document.getElementById('antecedentes-comerciales');
  const precios = antecedentes?.preciosPorZona.length || 0;
  const completas = antecedentes?.mesasCompletas.length || 0;
  aviso.hidden = !precios && !completas;
  aviso.textContent = 'Antecedentes pendientes de revisión: ' + precios + ' precios de zona y ' + completas +
    ' mesas completas. Se conservan al guardar, pero no configuran este mapa ni futuros eventos.';
  const activo = document.activeElement;
  const foco = listaZonas.contains(activo) ? { op: activo.dataset.op, zona: activo.dataset.zona } : null;
  listaZonas.textContent = '';
  const usadas = { bandas: salaActual.bandas, mesas, bloquesFilas, butacasSueltas,
    zonasDeAsiento: Object.fromEntries(butacas.filter((b) => b.zona !== b.zonaOriginal).map((b) => [b.id, b.zona])) };
  const sueltas = Object.entries(zonas);
  listaZonas.hidden = false;
  for (const [id, { nombre }] of sueltas) {
    const li = document.createElement('li');
    li.className = 'banda';
    const campo = (clase, op, valor, etiqueta, extra = {}) => {
      const input = document.createElement('input');
      Object.assign(input, { type: 'text', className: clase, value: valor, autocomplete: 'off' }, extra);
      input.setAttribute('aria-label', etiqueta);
      input.dataset.op = op;
      input.dataset.zona = id;
      return input;
    };
    const lugares = butacas.filter((b) => b.zona === id).length;
    const detalle = document.createElement('span');
    detalle.className = 'banda-detalle';
    detalle.textContent = plural(lugares, 'lugar', 'lugares') + (id === 'mesas' ? ' · lugares de mesa' : '');
    const usos = id === 'mesas' ? 0 : usosDeZona(usadas, id);
    const eliminar = document.createElement('button');
    eliminar.type = 'button';
    eliminar.className = 'icono';
    eliminar.appendChild(iconoDe('eliminar'));
    eliminar.setAttribute('aria-label', 'Eliminar la zona ' + nombre);
    eliminar.dataset.tooltip = 'Eliminar la zona ' + nombre;
    eliminar.dataset.op = 'eliminar-zona';
    eliminar.dataset.zona = id;
    eliminar.disabled = id === 'mesas' || usos > 0 || Object.keys(zonas).filter((z) => z !== 'mesas').length <= 1;
    li.append(
      campo('nombre-zona', 'nombre-zona', nombre, 'Nombre de la zona ' + nombre, { maxLength: NOMBRE_MAXIMO }),
      eliminar, detalle);
    listaZonas.appendChild(li);
  }
  if (foco) {
    const destino = listaZonas.querySelector('[data-op="' + foco.op + '"][data-zona="' + foco.zona + '"]');
    if (destino && !destino.disabled) destino.focus();
    else document.getElementById('agregar-zona').focus();
  }
}

function aplicarCampoDeZona(campo) {
  const { op, zona: id } = campo.dataset;
  const zona = zonas[id];
  if (!zona) return;
  if (op === 'nombre-zona') {
    const nombre = campo.value.trim();
    if (nombre === zona.nombre) return;
    if (!aplicarBandas(editarZona(planoEditable(), id, { nombre }), zona.nombre + ' se llama ahora «' + nombre + '».')) {
      campo.value = zona.nombre;
    }
    return;
  }

}

listaZonas.addEventListener('change', (e) => {
  const campo = e.target.closest('input[data-zona]');
  if (campo) aplicarCampoDeZona(campo);
});
listaZonas.addEventListener('keydown', (e) => {
  const campo = e.target.closest('input[data-zona]');
  if (!campo) return;
  if (e.key === 'Enter') {
    aplicarCampoDeZona(campo);
  } else if (e.key === 'Escape') {
    const zona = zonas[campo.dataset.zona];
    if (zona) campo.value = zona.nombre;
  }
});
listaZonas.addEventListener('click', (e) => {
  const boton = e.target.closest('button[data-op="eliminar-zona"]');
  if (!boton) return;
  const nombre = zonas[boton.dataset.zona].nombre;
  aplicarBandas(eliminarZona(planoEditable(), boton.dataset.zona), 'Zona «' + nombre + '» eliminada.');
});
// Crear zona no modifica la distribucion del plano.
document.getElementById('agregar-zona').addEventListener('click', () => {
  if (!aplicarBandas(agregarZona(planoEditable()), 'Zona física agregada. Escribe su nombre.')) return;
  const campo = listaZonas.querySelector('li:last-child input');
  if (campo) { campo.focus(); campo.select(); }
});

// Los botones de información de los grupos: abren y cierran su texto de ayuda. Van
// dentro del <summary>, así que el clic no debe abrir ni cerrar también el grupo.
for (const [boton, ayuda] of [['info-columnas', 'ayuda-de-columnas'], ['info-zonas', 'ayuda-de-zonas']]) {
  document.getElementById(boton).addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const panel = document.getElementById(ayuda);
    panel.hidden = !panel.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!panel.hidden));
    reencuadrar();   // en pantallas angostas la ayuda empuja el plano
  });
}

// Una lista de bandas (de la sala o de una vertical) como elementos <li>.
// El principio de la fila de una banda o vertical: muestra de su color, su nombre
// (un campo; vacio, el de por defecto) y la marca de seleccionada.
function inicioDeFila(item, clase) {
  const li = document.createElement('li');
  li.className = clase;
  li.dataset.banda = item.id;
  const detalle = document.createElement('span');
  detalle.className = 'banda-detalle';
  const nombre = document.createElement('span');
  nombre.className = 'banda-nombre';
  if (item.tipo === 'escenario') {
    nombre.textContent = item.nombre;
    li.append(nombre, detalle);
    return { li, detalle };
  }
  li.style.setProperty('--capa', colorDeCapa(item.id));
  if (item.id === bandaActiva) {
    li.classList.add('activa');
    li.setAttribute('aria-current', 'true');
  }
  const muestra = document.createElement('span');
  muestra.className = 'muestra-capa';
  muestra.setAttribute('aria-hidden', 'true');
  const campo = document.createElement('input');
  Object.assign(campo, { type: 'text', maxLength: NOMBRE_MAXIMO, autocomplete: 'off',
                         value: item.nombrePropio || '',
                         placeholder: item.nombre });
  campo.setAttribute('aria-label', 'Nombre de ' + item.nombre);
  campo.dataset.op = 'nombre';
  campo.dataset.banda = item.id;
  nombre.appendChild(campo);
  li.append(muestra, nombre, boton('aplicar', 'Guardar el nombre de ' + item.nombre, 'guardar', item.id), detalle);
  return { li, detalle };
}

// Zona fisica asignada a la banda; varias pueden compartir numeracion.
function selectorDeZona(banda) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Zona para nuevos lugares de ' + banda.nombre);
  select.dataset.tooltip = 'Zona para nuevos lugares';
  select.dataset.op = 'zona';
  select.dataset.banda = banda.id;
  if (banda.tipo !== 'filas' && banda.tipo !== 'mesas') {
    select.appendChild(new Option('Sin zona', '', false, !banda.zona));
  }
  for (const [id, { nombre }] of Object.entries(zonas)) {
    if (id === 'mesas' && banda.tipo === 'filas') continue;   // la de mesas no numera filas
    select.appendChild(new Option(nombre, id, false, id === banda.zona));
  }
  select.appendChild(new Option('Zona nueva…', 'nueva'));
  return select;
}

function filasDeBandas(bandas, enVertical) {
  return bandas.map((banda, i) => {
    const { li, detalle } = inicioDeFila(banda, 'banda');
    const controles = document.createElement('div');
    controles.className = 'banda-controles';
    const n = banda.nombre;
    if (banda.tipo === 'escenario') {
      detalle.textContent = escenario.ausente
        ? 'Franja inicial · sin escenario: agrégalo con «Agregar escenario» en la barra del editor'
        : 'Franja inicial · el escenario se mueve y cambia de tamaño en el plano';
      return li;
    }
    if (banda.tipo === 'filas') {
      detalle.textContent = plural(banda.filas, 'fila', 'filas') +
        (enVertical ? ' · ' + plural(banda.anchoOcupado, 'columna', 'columnas') : '');
      controles.append(
        boton('menos-fila', 'Quitar una fila a ' + n, 'menos', banda.id, banda.filas <= 1),
        boton('mas-fila', 'Agregar una fila a ' + n, 'mas', banda.id, banda.filas >= FILAS_MAXIMAS),
        selectorDeZona(banda));
    } else if (tieneAlto(banda)) {
      detalle.textContent = plural(banda.alto, 'fila', 'filas');
      controles.append(
        boton('menos-fila', 'Quitar una fila de alto a ' + n, 'menos', banda.id, banda.alto <= 1),
        boton('mas-fila', 'Agregar una fila de alto a ' + n, 'mas', banda.id, banda.alto >= ALTO_MAXIMO),
        selectorDeZona(banda));
      if (banda.tipo === 'espacio') {
        const guias = boton('guias', 'Guías de fila en ' + n, 'guias', banda.id);
        guias.setAttribute('aria-pressed', String(Boolean(banda.guias)));
        controles.appendChild(guias);
      }
    } else {
      detalle.textContent = plural(banda.verticales.length, 'banda vertical', 'bandas verticales') +
        ' · ' + plural(banda.alto, 'fila', 'filas');
      controles.append(
        boton('agregar-vertical', 'Agregar una banda vertical a ' + n, 'agregar-vertical', banda.id,
              banda.verticales.length >= VERTICALES_MAXIMAS),
        selectorDeZona(banda));
    }
    const anterior = bandas[i - 1];
    controles.append(
      boton('arriba', 'Subir ' + n, 'subir', banda.id, !anterior || anterior.tipo === 'escenario'),
      boton('abajo', 'Bajar ' + n, 'bajar', banda.id, i === bandas.length - 1),
      boton('duplicar', 'Duplicar ' + n, 'duplicar', banda.id),
      boton('eliminar', 'Eliminar ' + n, 'eliminar', banda.id));
    const seleccionar = boton('zona', 'Seleccionar lugares de ' + n, 'lugares', banda.id);
    seleccionar.className = 'seleccionar-banda';
    seleccionar.textContent = 'Seleccionar lugares';
    controles.append(seleccionar);
    li.appendChild(controles);
    if (esDivision(banda)) {
      const ol = document.createElement('ol');
      ol.setAttribute('aria-label', 'Bandas verticales de ' + n);
      banda.verticales.forEach((v, k) => ol.appendChild(filaDeVertical(v, k, banda.verticales)));
      li.appendChild(ol);
    }
    return li;
  });
}

function filaDeVertical(v, k, verticales) {
  const { li, detalle } = inicioDeFila(v, 'banda banda-vertical');
  const ultima = k === verticales.length - 1;
  detalle.textContent = plural(v.anchoOcupado, 'columna', 'columnas') + (ultima ? ' (el resto)' : '');
  const n = v.nombre;
  const controles = document.createElement('div');
  controles.className = 'banda-controles';
  controles.append(
    boton('acortar', 'Quitar una columna de ancho a ' + n, 'angosta', v.id, ultima || v.anchoOcupado <= 1),
    boton('alargar', 'Agregar una columna de ancho a ' + n, 'ancha', v.id, ultima),
    boton('izquierda', 'Mover ' + n + ' a la izquierda', 'izquierda', v.id, k === 0),
    boton('derecha', 'Mover ' + n + ' a la derecha', 'derecha', v.id, ultima),
    boton('agregar-filas', 'Agregar una banda de filas en ' + n, 'agregar-filas-en', v.id),
    boton('agregar-mesas', 'Agregar una zona de mesas en ' + n, 'agregar-mesas-en', v.id),
    boton('agregar-espacio', 'Agregar un espacio en ' + n, 'agregar-espacio-en', v.id),
    boton('duplicar', 'Duplicar ' + n, 'duplicar', v.id, verticales.length >= VERTICALES_MAXIMAS),
    boton('eliminar', 'Eliminar ' + n, 'eliminar', v.id, verticales.length === 1));
  li.appendChild(controles);
  const ol = document.createElement('ol');
  ol.setAttribute('aria-label', 'Bandas de ' + n);
  for (const hija of filasDeBandas(v.bandas, true)) ol.appendChild(hija);
  li.appendChild(ol);
  return li;
}

// Aplica un plano nuevo de bandas si todas las mesas siguen cabiendo. Si alguna
// no cabe, se vuelve al plano anterior y se explica cual y por que.
function aplicarBandas(resultado, mensaje) {
  if (resultado.motivo) {
    anunciar('No se pudo: ' + resultado.motivo + '.');
    return false;
  }
  const antes = fotoDeButacas();
  const mesasAntes = new Map([...mesas, ...bloquesFilas, ...formas, ...butacasSueltas].map((m) => [m.id, m.nombre]));
  const previo = planos[tipoActual];
  planos[tipoActual] = resultado;
  salaActual = generarPlano(tipoActual, resultado);
  const errorDeBandas = salaActual.errorDeBandas || motivoDeAforo(butacas.length);
  const fallo = !errorDeBandas && primeraPiezaQueNoCabe(salaActual);
  if (errorDeBandas || fallo) {
    planos[tipoActual] = previo;
    salaActual = generarPlano(tipoActual, previo);
    anunciar('No se pudo: ' + (errorDeBandas || fallo.pieza.nombre + ' ' + fallo.motivo) + '.');
    return false;
  }
  const quitadas = [...mesasAntes].filter(([id]) => !piezasDe(resultado).some((m) => m.id === id))
                                  .map(([, nombre]) => nombre);
  regenerar(mensaje + (quitadas.length ? ' Se quitaron con ella: ' + quitadas.join(', ') + '.' : ''), antes);
  calcularEncuadre();
  return true;
}

// Duplica una banda, vertical o franja y selecciona la copia. Si el foco estaba en
// el panel, pasa al mismo control de la copia.
function duplicarBandaPorId(id) {
  const banda = bandaDe(salaActual, id);
  if (!banda) return;
  const plano = planoEditable();
  const nuevoId = 'banda' + plano.siguienteBanda;
  const esVertical = ubicar(salaActual.bandas, id).esVertical;
  const op = listaBandas.contains(document.activeElement) && document.activeElement.dataset.op;
  if (!aplicarBandas(duplicarBanda(plano, salaActual, id), '')) return;
  const copia = bandaDe(salaActual, nuevoId);
  const destino = op && listaBandas.querySelector('[data-op="' + op + '"][data-banda="' + nuevoId + '"]');
  if (destino && !destino.disabled) destino.focus();
  marcarBandaActiva(nuevoId);
  anunciar(banda.nombre + ' duplicada: ' + copia.nombre + (esVertical ? ', a su derecha.' : ', debajo.') +
           ' Queda seleccionada.');
}

function aplicarNombreDeBanda(campo) {
  const id = campo.dataset.banda;
  const banda = bandaDe(salaActual, id);
  if (!banda) return;
  const nombre = campo.value.trim().slice(0, NOMBRE_MAXIMO);
  if (nombre === (banda.nombrePropio || '')) return;
  aplicarBandas(renombrarBanda(planoEditable(), id, nombre),
    nombre ? banda.nombre + ' se llama ahora «' + nombre + '».' : banda.nombre + ' vuelve a su nombre por defecto.');
}

// Selecciona una banda (o ninguna, con null): contorno en el plano y fila marcada
// en el panel. Sin redibujar, para no perder el foco ni lo que se escribe.
function marcarBandaActiva(id) {
  bandaActiva = id;
  if (id && mesaActiva) marcarActiva(null);
  for (const li of listaBandas.querySelectorAll('li[data-banda]')) {
    const si = li.dataset.banda === id;
    li.classList.toggle('activa', si);
    if (si) li.setAttribute('aria-current', 'true');
    else li.removeAttribute('aria-current');
  }
  dibujarSeleccionBanda();
  actualizarDiseno();
}

listaBandas.addEventListener('click', (e) => {
  const control = e.target.closest('button[data-op]');
  if (!control) return;
  const { op, banda: id } = control.dataset;
  const plano = planoEditable();
  const banda = bandaDe(salaActual, id);
  const n = banda.nombre;
  if (op === 'lugares') {
    const r = salaActual.regiones.find(r => r.tipo === 'banda' && r.id === id);
    const lugares = butacasEnArea(butacasVisibles(), { x1: r.x, y1: r.y, x2: r.x + r.ancho - 1, y2: r.y + r.alto - 1 });
    if (!lugares.length) { anunciar('No hay lugares en esta banda.'); return; }
    abrirSeccionEditor('seleccion');
    seleccionarLugares(lugares);
    document.getElementById('modo-zonas').focus();
  } else if (op === 'menos' || op === 'mas') {
    const delta = op === 'mas' ? 1 : -1;
    const resultado = redimensionarBanda(plano, salaActual, id, delta);
    const valor = banda.tipo === 'filas' ? banda.filas + delta : banda.alto + delta;
    aplicarBandas(resultado, n + ': ' + (banda.tipo === 'filas'
      ? plural(valor, 'fila', 'filas') + '.' : plural(valor, 'fila', 'filas') + ' de alto.'));
  } else if (op === 'subir' || op === 'bajar') {
    aplicarBandas(moverBanda(plano, salaActual, id, op === 'subir' ? -1 : 1),
                  n + (op === 'subir' ? ' subida.' : ' bajada.'));
  } else if (op === 'izquierda' || op === 'derecha') {
    aplicarBandas(moverBanda(plano, salaActual, id, op === 'izquierda' ? -1 : 1),
                  n + ' movida a la ' + op + '.');
  } else if (op === 'angosta' || op === 'ancha') {
    const delta = op === 'ancha' ? 1 : -1;
    aplicarBandas(cambiarAnchoVertical(plano, salaActual, id, delta),
                  n + ': ' + plural(banda.anchoOcupado + delta, 'columna', 'columnas') + '.');
  } else if (op === 'agregar-vertical') {
    aplicarBandas(agregarVertical(plano, salaActual, id), 'Banda vertical agregada a ' + n + '.');
  } else if (op === 'agregar-filas-en' || op === 'agregar-mesas-en' || op === 'agregar-espacio-en') {
    const tipo = op.split('-')[1];
    aplicarBandas(agregarBandaEnVertical(plano, salaActual, id, tipo),
                  { filas: 'Banda de 2 filas agregada', mesas: 'Zona de mesas de 4 filas agregada',
                    espacio: 'Espacio de 4 filas agregado' }[tipo] + ' en ' + n + '.');
  } else if (op === 'guias') {
    aplicarBandas(alternarGuias(plano, id), (banda.guias ? 'Sin guías de fila en ' : 'Guías de fila en ') + n + '.');
  } else if (op === 'guardar') {
    const campo = control.closest('li[data-banda]').querySelector('input[data-op="nombre"]');
    if (campo) aplicarNombreDeBanda(campo);
  } else if (op === 'duplicar') {
    duplicarBandaPorId(id);
  } else if (op === 'eliminar') {
    aplicarBandas(eliminarBanda(plano, salaActual, id), n + ' eliminada.');
  }
});

// Tocar cualquier control de una banda la selecciona.
listaBandas.addEventListener('focusin', (e) => {
  const li = e.target.closest('li[data-banda]');
  if (li && li.dataset.banda !== 'escenario' && li.dataset.banda !== bandaActiva) marcarBandaActiva(li.dataset.banda);
});

listaBandas.addEventListener('keydown', (e) => {
  const campo = e.target.closest('input[data-op]');
  if (!campo) return;
  const esNombre = campo.dataset.op === 'nombre';
  if (e.key === 'Enter') {
    if (esNombre) aplicarNombreDeBanda(campo);
  } else if (e.key === 'Escape') {
    const banda = bandaDe(salaActual, campo.dataset.banda);
    campo.value = (banda && banda.nombrePropio) || '';
  }
});

listaBandas.addEventListener('change', (e) => {
  const campo = e.target.closest('input[data-op]');
  if (campo) {
    if (campo.dataset.op === 'nombre') aplicarNombreDeBanda(campo);
    return;
  }
  const control = e.target.closest('select[data-op]');
  if (!control) return;
  const { op, banda: id } = control.dataset;
  const antes = bandaDe(salaActual, id).nombre;
  if (control.value === 'nueva') {
    if (aplicarBandas(zonaNuevaParaBanda(planoEditable(), id, antes), '')) {
      const puesta = bandaDe(salaActual, id);
      anunciar('Los nuevos lugares de ' + antes + ' heredarán «' + zonas[puesta.zona].nombre + '». Para los existentes usa Zonas y lugares.');
    }
    return;
  }
  aplicarBandas(cambiarZonaBanda(planoEditable(), id, control.value),
                (control.value ? 'Los nuevos lugares de ' + antes + ' heredarán «' + zonas[control.value].nombre + '».'
                              : antes + ' queda sin zona propia.') + ' Para los existentes usa Zonas y lugares.');
});

function aplicarColumnas() {
  const { distribucion, motivo } = leerDistribucion(
    document.getElementById('bloques-sala').value, document.getElementById('pasillos-sala').value);
  if (motivo) {
    anunciar('No se pudo: ' + motivo + '.');
    return;
  }
  const { bloques, pasillos } = distribucion;
  const butacasPorFila = bloques.reduce((s, b) => s + b, 0);
  aplicarBandas(cambiarDistribucion(planoEditable(), salaActual, distribucion),
    'Columnas: ' + bloques.join(', ') +
    (pasillos.length ? ' · pasillos de ' + pasillos.join(', ') : ' · sin pasillos') +
    ' · ' + plural(butacasPorFila, 'butaca', 'butacas') + ' por fila.');
}

document.getElementById('aplicar-columnas').addEventListener('click', aplicarColumnas);
for (const id of ['bloques-sala', 'pasillos-sala']) {
  document.getElementById(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') aplicarColumnas();
  });
}

document.getElementById('agregar-banda-filas').addEventListener('click', () => {
  aplicarBandas(agregarBanda(planoEditable(), 'filas'), 'Banda de 2 filas agregada al final.');
});
document.getElementById('agregar-banda-mesas').addEventListener('click', () => {
  aplicarBandas(agregarBanda(planoEditable(), 'mesas'), 'Zona de mesas de 4 filas agregada al final.');
});
document.getElementById('agregar-espacio').addEventListener('click', () => {
  aplicarBandas(agregarBanda(planoEditable(), 'espacio'), 'Espacio de 4 filas agregado al final.');
});

function aplicarAnchoLienzo() {
  const texto = document.getElementById('ancho-lienzo').value.trim();
  const ancho = /^\d+$/.test(texto) ? Number(texto) : NaN;
  if (ancho === salaActual.ancho) return;
  aplicarBandas(cambiarAnchoLienzo(planoEditable(), salaActual, ancho),
                'Bandas de ' + plural(ancho, 'columna', 'columnas') + '.');
}
document.getElementById('aplicar-ancho-lienzo').addEventListener('click', aplicarAnchoLienzo);
document.getElementById('ancho-lienzo').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') aplicarAnchoLienzo();
});

document.getElementById('agregar-division').addEventListener('click', () => {
  aplicarBandas(agregarBanda(planoEditable(), 'division', salaActual.ancho),
                'Franja con dos bandas verticales agregada al final, cada una con un espacio vacío de 4 filas.');
});

// ---------------------------------------------------------------------------
// Zoom y desplazamiento: se mueve el viewBox, no el DOM.
// ---------------------------------------------------------------------------
let vista, vistaInicial;
let anchoVistaPx = 0;

// El visor mantiene una celda de margen. En el editor se reserva aire en
// pixeles para distinguir el papel del exterior incluso en recintos grandes.
//
// Si el plano tiene un alto fijo (Previsualizar: ajustado a la pantalla), el encuadre
// se ensancha o se alarga para tener la misma proporcion que el <svg>, centrado. Asi
// el viewBox llena el elemento sin franjas y cada pixel sigue siendo una misma
// distancia en unidades, que es lo que suponen enUnidades y el arrastre.
function calcularEncuadre() {
  const conHoja = modo === 'editor' && !probandoBoletos;
  let izquierda = conHoja ? 1 : 0, arriba = 0;
  const limites = conHoja ? salaActual.hoja : salaActual;
  let derecha = limites.ancho + 1, abajo = limites.alto;
  function incluir(c) {
    izquierda = Math.min(izquierda, c.x);
    arriba = Math.min(arriba, c.y);
    derecha = Math.max(derecha, c.x + (c.w || 1));
    abajo = Math.max(abajo, c.y + (c.h || 1));
  }
  for (const m of muebles) incluir(m);
  // En edicion las celdas ya estan dentro de la hoja, aun si esta vacia.
  if (!conHoja) for (const b of butacasVisibles()) incluir(b);
  const caja = svg.getBoundingClientRect();
  anchoVistaPx = caja.width;
  let margen = PASO;
  if (conHoja && caja.width && caja.height) {
    const borde = Math.min(36, caja.width / 8, caja.height / 8);
    margen = borde * PASO * Math.max((derecha - izquierda) / (caja.width - 2 * borde),
      (abajo - arriba) / (caja.height - 2 * borde));
  }
  let x = izquierda * PASO - margen;
  let y = arriba * PASO - margen;
  let w = derecha * PASO + margen - x;
  let h = abajo * PASO + margen - y;
  if (caja.width > 0 && caja.height > 0) {
    const proporcion = caja.width / caja.height;
    if (w / h < proporcion) {
      const ancho = h * proporcion;
      // Centrar el papel si sobra espacio, sin recortar sus rotulos laterales.
      const centro = (1 + limites.ancho / 2) * PASO;
      x = conHoja ? Math.max(x + w - ancho, Math.min(x, centro - ancho / 2)) : x - (ancho - w) / 2;
      w = ancho;
    } else {
      const alto = w / proporcion;
      y -= (alto - h) / 2;
      h = alto;
    }
  }
  vistaInicial = { x, y, w, h };
  if (conHoja && anchoVistaPx && caja.height) dibujarMedidasHoja(anchoVistaPx / w, derecha * PASO, margen * anchoVistaPx / w);
  vista = { ...vistaInicial };
  aplicarVista();
}

// El alto del plano lo da el CSS: en escritorio, el hueco entre el encabezado y el pie
// (la sala se ve completa sin scroll); en pantallas angostas o bajas, el ancho. Aqui solo
// se limpia un alto puesto a mano por una version anterior.
function ajustarAltoDelPlano() {
  if (svg.style.height) svg.style.height = '';
}

// Vuelve a ajustar el alto y el encuadre. Con 'conservarZoom', mantiene el centro y la
// proporcion de zoom de la vista actual (al cambiar el tamaño de la ventana).
function vistaRelativa() {
  return { factor: vista.w / vistaInicial.w, cx: vista.x + vista.w / 2, cy: vista.y + vista.h / 2 };
}

function reencuadrar(conservarZoom = false) {
  const anterior = conservarZoom && vista && vistaInicial ? vistaRelativa() : null;
  ajustarAltoDelPlano();
  calcularEncuadre();
  recuperarZoom(anterior);
}

// Al volver a un piso puede haber cambiado el espacio del SVG. Reutilizar
// el ancho y alto absolutos dejaria franjas y alteraria la celda del puntero.
function recuperarZoom(anterior) {
  if (!anterior || anterior.factor >= .999) return;
  const factor = Math.min(1, Math.max(VISTA_MINIMA / vistaInicial.w, anterior.factor));
  vista.w = vistaInicial.w * factor;
  vista.h = vistaInicial.h * factor;
  vista.x = anterior.cx - vista.w / 2;
  vista.y = anterior.cy - vista.h / 2;
  aplicarVista();
}

// ---------------------------------------------------------------------------
// Paneles del encabezado (hojas de informacion) y del pie (detalle de la seleccion).
// En escritorio flotan sobre el plano; en pantallas angostas empujan el contenido y hay
// que reencuadrar. Se cierran con su boton, con Esc o al tocar el plano.
// ---------------------------------------------------------------------------
const hojasInfo = document.getElementById('hojas-info');
const hojas = [...hojasInfo.querySelectorAll('.hoja')];
const puntos = [...hojasInfo.querySelectorAll('.punto')];
let hojaActual = 0;

function abrirPanel(panel, boton, abrir) {
  if (panel.hidden === !abrir) return;
  panel.hidden = !abrir;
  boton.setAttribute('aria-expanded', String(abrir));
  reencuadrar(true);
}

function mostrarHoja(indice) {
  hojaActual = Math.max(0, Math.min(hojas.length - 1, indice));
  hojas.forEach((hoja, i) => { hoja.hidden = i !== hojaActual; });
  puntos.forEach((punto, i) => {
    if (i === hojaActual) punto.setAttribute('aria-current', 'true');
    else punto.removeAttribute('aria-current');
  });
  document.getElementById('hoja-anterior').disabled = hojaActual === 0;
  document.getElementById('hoja-siguiente').disabled = hojaActual === hojas.length - 1;
}

const cerrarPlegables = () => {
  abrirPanel(hojasInfo, document.getElementById('boton-info'), false);
  abrirPanel(document.getElementById('panel-detalle'), document.getElementById('boton-detalle'), false);
};
svg.addEventListener('pointerdown', cerrarPlegables);

document.getElementById('boton-info').addEventListener('click', () => {
  const abrir = hojasInfo.hidden;
  abrirPanel(hojasInfo, document.getElementById('boton-info'), abrir);
  if (abrir) mostrarHoja(hojaActual);
});
document.getElementById('hoja-anterior').addEventListener('click', () => mostrarHoja(hojaActual - 1));
document.getElementById('hoja-siguiente').addEventListener('click', () => mostrarHoja(hojaActual + 1));
for (const punto of puntos) punto.addEventListener('click', () => mostrarHoja(Number(punto.dataset.hoja)));
document.getElementById('cerrar-info').addEventListener('click', () => {
  abrirPanel(hojasInfo, document.getElementById('boton-info'), false);
  document.getElementById('boton-info').focus();
});
// Las flechas del teclado pasan de hoja mientras el foco esta en el panel.
hojasInfo.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    mostrarHoja(hojaActual + (e.key === 'ArrowRight' ? 1 : -1));
  }
});
document.getElementById('boton-detalle').addEventListener('click', () => {
  const panel = document.getElementById('panel-detalle');
  abrirPanel(panel, document.getElementById('boton-detalle'), panel.hidden);
});

let esperaDeTamano = null;
addEventListener('resize', () => {
  if (arrastreTirador?.tipo === 'hoja') cancelarPunteros();
  clearTimeout(esperaDeTamano);
  esperaDeTamano = setTimeout(() => reencuadrar(true), 120);
});

function aplicarVista() {
  // La vista no puede salir del encuadre inicial: el plano nunca se pierde de
  // vista. Como el zoom minimo ES el encuadre inicial, el rango nunca es vacio.
  const limitar = (v, min, max) => Math.min(Math.max(v, min), max);
  vista.x = limitar(vista.x, vistaInicial.x, vistaInicial.x + vistaInicial.w - vista.w);
  vista.y = limitar(vista.y, vistaInicial.y, vistaInicial.y + vistaInicial.h - vista.h);
  svg.setAttribute('viewBox', [vista.x, vista.y, vista.w, vista.h].join(' '));
  if (modo === 'editor' && !probandoBoletos) {
    ajustarRejilla(anchoVistaPx / vista.w);
    if (arrastreTirador?.tipo !== 'hoja') colocarTiradoresHoja(salaActual.hoja, anchoVistaPx / vista.w);
    hojaEditor.classList.toggle('ampliada', vista.w < vistaInicial.w - 1e-7);
  }
  document.getElementById('escala-editor').textContent = Math.round(100 * vistaInicial.w / vista.w) + '%';
}

// Lo mas cerca que se deja llegar. No puede salir del encuadre inicial: ese encuadre se
// estira a la proporcion del hueco del plano, asi que cuanto mas alto es el recinto mas
// ancho es, y «seis veces mas cerca» acerca cada vez menos. En un recinto de 20.000
// butacas el tope dejaba 2,6 px por butaca, ilegible (paso). Topado en celdas, en
// cualquier recinto se llega a ver el ancho de una sala clasica: unos 40 px por butaca.
const VISTA_MINIMA = ANCHO_SALA * PASO;

// Devuelve si la vista cambio, para que la rueda sepa si debe ceder el scroll
// a la pagina.
function escalar(factor, centro) {
  // Si el recinto entero cabe en menos que eso, el tope es el propio encuadre.
  const minimo = Math.min(vistaInicial.w, VISTA_MINIMA);
  const nuevoAncho = Math.min(vistaInicial.w, Math.max(minimo, vista.w * factor));
  const razon = nuevoAncho / vista.w;
  if (Math.abs(razon - 1) < 1e-9) return false;
  const c = centro || { x: vista.x + vista.w / 2, y: vista.y + vista.h / 2 };
  vista.x = c.x - (c.x - vista.x) * razon;
  vista.y = c.y - (c.y - vista.y) * razon;
  vista.w = nuevoAncho;   // exacto, no w *= razon: asi el tope se alcanza sin error de redondeo
  vista.h *= razon;
  aplicarVista();
  return true;
}

function enUnidades(evento) {
  const caja = svg.getBoundingClientRect();
  return {
    x: vista.x + ((evento.clientX - caja.left) / caja.width) * vista.w,
    y: vista.y + ((evento.clientY - caja.top) / caja.height) * vista.h,
  };
}

svg.addEventListener('wheel', (e) => {
  if (arrastreTirador?.tipo === 'hoja') { e.preventDefault(); return; }
  // Proporcional al delta, no un paso fijo por evento: una muesca de rueda
  // (~100 px) da x1.15, y un trackpad, que manda muchos deltas pequenos, avanza
  // suave. El pellizco de trackpad llega como wheel con ctrlKey y deltas cortos.
  const porModo = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.002;
  const factor = Math.pow(2, e.deltaY * porModo * (e.ctrlKey ? 10 : 1));
  // En el tope del zoom la rueda vuelve a desplazar la pagina. Con ctrlKey se
  // bloquea siempre, o el navegador haria zoom de la pagina entera.
  if (escalar(factor, enUnidades(e)) || e.ctrlKey) e.preventDefault();
}, { passive: false });

// Punteros activos (raton, dedos, lapiz) por pointerId. Con uno se arrastra;
// con dos se arrastra y se pellizca a la vez.
const punteros = new Map();
let arrastre = null;
function cancelarPunteros() {
  for (const pointerId of [...punteros.keys()]) soltarPuntero({ pointerId }, true);
  if (insercionDiseno) terminarInsercion();
  if (ampliacionPendiente) cerrarColocacion();
}
window.addEventListener('blur', cancelarPunteros);
// Con la barra espaciadora pulsada, el arrastre siempre mueve el plano: es la salida
// para desplazarse mientras una herramienta de butacas se queda con el arrastre.
let espacioPulsado = false;
document.addEventListener('keydown', (e) => {
  // En un campo de texto, la barra escribe un espacio: ahi no es para el plano.
  if (e.code === 'Space' && !e.repeat && !e.target.closest('input, select, textarea')) espacioPulsado = true;
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space') espacioPulsado = false;
});
window.addEventListener('blur', () => { espacioPulsado = false; });

function centroDePunteros() {
  const [a, b] = punteros.values();
  if (!b) return { x: a.x, y: a.y, d: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
}

svg.addEventListener('pointerdown', (e) => {
  // El boton central siempre mueve el plano, tambien mientras se pinta por area.
  if (e.button !== 0 && e.button !== 1) return;   // el derecho no elige butaca
  const tactil = e.pointerType === 'touch' && modo === 'editor';
  const gesto = editorCompacto() && !probandoBoletos ? gestoTactil : 'elegir';
  const soloMover = e.button === 1 || espacioPulsado || gesto === 'mover';
  const suma = e.ctrlKey || e.metaKey || gesto === 'sumar';
  if (e.button === 1 || tactil || gesto !== 'elegir') e.preventDefault();
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  svg.setPointerCapture(e.pointerId);
  if (punteros.size === 1) {
    if (insercionDiseno?.manual && !soloMover) {
      e.preventDefault();
      insercionDiseno.pointerId = e.pointerId;
      preverInsercion(e);
      return;
    }
    if (insercionDiseno) terminarInsercion();
    // En el editor, agarrar una mesa la mueve; agarrar el fondo mueve el plano.
    if (arrastreMesa) terminarArrastreMesa(false);   // nunca dos arrastres de mesa a la vez
    // Un tirador se lleva el gesto: ni mueve el plano ni selecciona nada hasta soltar.
    if (usandoLazo && !soloMover) e.preventDefault();
    const tirador = !soloMover && !usandoLazo && !suma && modo === 'editor' && !conButacas() && e.target.closest('[data-tirador]');
    if (tirador) {
      const { tirador: tipo, banda, vertical } = tirador.dataset;
      if (tipo === 'hoja') {
        e.preventDefault();
        iniciarTiradorHoja(e, tirador);
        return;
      }
      arrastreTirador = { tipo, banda: banda || null, vertical: vertical || null, pointerId: e.pointerId };
      dibujarFantasma({});
      return;
    }
    const pieza = !soloMover && !usandoLazo && modo === 'editor' && e.target.closest('.pieza');
    if (pieza) {
      // Esperar al movimiento o a soltar. El primer dedo de un pellizco no selecciona.
      if (tactil || gesto === 'sumar') {
        arrastre = { pieza, inicio: e, x: e.clientX, y: e.clientY, movido: 0, suma, gesto, tactil };
        return;
      }
      // Ctrl (o Cmd) mete o saca la pieza de la selección en vez de arrastrarla.
      if (e.ctrlKey || e.metaKey) {
        alternarPiezaActiva(pieza.dataset.pieza);
        return;
      }
      arrastreMesa = iniciarArrastreMesa(pieza, e);
      return;
    }
    arrastre = {
      x: e.clientX, y: e.clientY, movido: 0, tactil, gesto, soloMover,
      // Con la herramienta de zona o de bloqueo, arrastrar dibuja un rectangulo en vez
      // de mover el plano; Alt lo deshace (zona de siempre, o desbloquear).
      area: modo === 'editor' && !probandoBoletos && ['zona', 'bloquear', 'seleccion'].includes(herramienta) && !soloMover
        ? { desde: celdaBajo(e), alt: e.altKey || gesto === 'restar', suma } : null,
      // Colocando piezas, arrastrar el fondo las selecciona; con Ctrl, se suman a las
      // que ya estaban.
      marco: modo === 'editor' && !conButacas() && !soloMover
        ? { desde: celdaBajo(e), suma, puntos: usandoLazo ? [puntoLazo(e)] : null } : null,
      // La butaca se anota AQUI, no en pointerup: setPointerCapture retargetea al
      // <svg> todos los eventos de puntero siguientes, asi que al soltar el boton
      // e.target ya es el <svg> y closest('.butaca') devuelve null.
      butaca: e.target.closest('.butaca'),
      tablero: modo === 'vista' ? e.target.closest('.mueble.completa')
        : herramienta === 'seleccion' && !soloMover ? e.target.closest('.mueble[data-pieza], .rotulo[data-pieza]') : null,
      celda: modo === 'editor' ? celdaBajo(e) : null,
    };
  } else {
    // Un segundo dedo convierte el toque en gesto de plano: si se movia una
    // mesa, se cancela y el pellizco sigue normal.
    if (insercionDiseno) terminarInsercion();
    if (arrastreMesa) terminarArrastreMesa(false);
    if (arrastreTirador) terminarArrastreTirador(false);
    if (arrastre?.area || arrastre?.marco) dibujarArea(null);
    arrastre = { x: e.clientX, y: e.clientY, movido: Infinity, soloMover: true };
  }
});
svg.addEventListener('pointermove', (e) => {
  if (insercionDiseno?.manual && !punteros.size && e.pointerType !== 'touch') return preverInsercion(e);
  if (!punteros.has(e.pointerId)) return;
  // Tambien durante una edicion: el segundo dedo necesita la posicion vigente.
  const antes = centroDePunteros();
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (insercionDiseno?.manual) return preverInsercion(e);
  if (arrastreTirador) {
    if (e.pointerId !== arrastreTirador.pointerId) return;
    if (arrastreTirador.tipo === 'hoja') preverHoja(medidasDeHoja(e, arrastreTirador), arrastreTirador);
    else dibujarFantasma(medidasDeTirador(e));
    return;
  }
  if (arrastreMesa) {
    if (e.pointerId === arrastreMesa.pointerId) moverSombra(e);
    return;
  }
  if (!arrastre) return;
  // Incremental: se compara el centro antes y despues de ESTE movimiento. Asi
  // poner o levantar un dedo no hace saltar el plano.
  const despues = centroDePunteros();

  if (punteros.size === 1) {
    if (arrastre.tactil && !arrastre.movido && Math.hypot(e.clientX - arrastre.x, e.clientY - arrastre.y) < 8) return;
    arrastre.movido = Math.max(arrastre.movido,
      Math.abs(e.clientX - arrastre.x) + Math.abs(e.clientY - arrastre.y));
  }
  if (arrastre.pieza) {
    if (arrastre.suma) return;
    const { pieza, inicio } = arrastre;
    arrastre = null;
    const seleccionPrevia = [...piezasActivas];
    arrastreMesa = iniciarArrastreMesa(pieza, inicio);
    if (arrastreMesa) {
      arrastreMesa.seleccionPrevia = seleccionPrevia;
      moverSombra(e);
    }
    return;
  }
  if (arrastre.movido > 4) svg.classList.add('arrastrando');
  if (arrastre.area) {
    arrastre.area.hasta = celdaBajo(e);
    dibujarArea(areaDeCeldas(arrastre.area.desde, arrastre.area.hasta), arrastre.area.alt);
    return;   // el plano se queda quieto: el gesto es del rectangulo
  }
  if (arrastre.marco) {
    arrastre.marco.hasta = celdaBajo(e);
    if (arrastre.marco.puntos) return trazarLazo(arrastre.marco.puntos, e);
    const marco = areaDeCeldas(arrastre.marco.desde, arrastre.marco.hasta);
    dibujarArea(marco, false, plural(piezasEnMarco(piezasDelPlano(), marco).length, 'pieza', 'piezas'));
    return;
  }

  const caja = svg.getBoundingClientRect();
  vista.x -= ((despues.x - antes.x) / caja.width) * vista.w;
  vista.y -= ((despues.y - antes.y) / caja.height) * vista.h;
  // Limitar despues de escalar: al empezar desde el encuadre completo, limitar
  // antes anularia el desplazamiento del centro entre ambos dedos.
  if (antes.d && despues.d && escalar(antes.d / despues.d, enUnidades({ clientX: despues.x, clientY: despues.y }))) return;
  aplicarVista();
});
function soltarPuntero(e, cancelado) {
  if (!punteros.delete(e.pointerId)) return;
  if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
  if (insercionDiseno?.manual) return terminarInsercion(cancelado ? undefined : e);
  if (arrastreTirador) {
    terminarArrastreTirador(!cancelado, e);
    return;
  }
  if (arrastreMesa) {
    terminarArrastreMesa(!cancelado);
    return;
  }
  if (punteros.size) return;   // queda un dedo: el gesto sigue
  svg.classList.remove('arrastrando');
  // Un rectangulo solo cuenta si hubo arrastre de verdad: un temblor de la mano al
  // hacer clic no puede comerse el clic (que selecciona la banda o toca la butaca).
  const rectangulo = arrastre && arrastre.movido > 4 &&
    ((arrastre.marco && arrastre.marco.hasta && 'marco') || (arrastre.area && arrastre.area.hasta && 'area'));
  if (arrastre && (arrastre.marco || arrastre.area)) dibujarArea(null);
  if (rectangulo) {
    const gesto = arrastre[rectangulo];
    const caja = areaDeCeldas(gesto.desde, gesto.hasta);
    if (!cancelado) {
      if (rectangulo === 'marco') aplicarMarco(gesto.puntos ? gesto : caja, gesto.suma);
      else aplicarArea(caja, gesto.alt, gesto.suma);
    }
    arrastre = null;
    return;
  }
  // Un arrastre no debe contar como clic sobre la butaca que quedo debajo.
  if (!cancelado && arrastre && !arrastre.soloMover && arrastre.movido <= 4) {
    // En el editor, un clic en el fondo selecciona la banda de debajo (y otro clic,
    // la que la contiene); con la herramienta de bloqueo, el clic en una butaca la
    // bloquea o desbloquea.
    if (arrastre.pieza) {
      const id = arrastre.pieza.dataset.pieza;
      if (arrastre.gesto === 'sumar') marcarActivas([...new Set([...piezasActivas, id])]);
      else if (arrastre.suma) alternarPiezaActiva(id);
      else marcarActiva(id);
    } else if (modo === 'editor' && !conButacas()) {
      if (arrastre.gesto !== 'sumar') seleccionarBandaEnPlano(arrastre.celda);
    } else if (arrastre.tablero && herramienta === 'seleccion') {
      const grupo = lugaresPorGrupo.get(arrastre.tablero.dataset.pieza);
      if (grupo) seleccionarLugares(grupo, arrastre.area?.suma, arrastre.area?.alt);
    } else if (arrastre.butaca && herramienta === 'seleccion' && ['sumar', 'restar'].includes(arrastre.gesto)) {
      seleccionarLugares([porNodo(arrastre.butaca)], true, arrastre.gesto === 'restar');
    } else if (arrastre.tablero && !arrastre.butaca) alternarMesaPorTablero(arrastre.tablero.dataset.pieza);
    else alternar(arrastre.butaca, e);
  }
  arrastre = null;
}
svg.addEventListener('pointerup', (e) => soltarPuntero(e, false));

function seleccionarBandaEnPlano(c) {
  const id = c && Number.isFinite(c.x) ? bandaEnCelda(salaActual, c.x, c.y, bandaActiva) : null;
  if (!id) {
    marcarActiva(null);
    marcarBandaActiva(null);
    return;
  }
  marcarBandaActiva(id);
  anunciar(bandaDe(salaActual, id).nombre + ' seleccionada.');
}

// Doble clic en un subtitulo: selecciona su banda y lleva a su nombre en el panel.
svg.addEventListener('dblclick', (e) => {
  if (modo !== 'editor' || conButacas()) return;
  const subtitulo = e.target.closest('[data-subtitulo]');
  if (!subtitulo) return;
  const id = subtitulo.dataset.subtitulo;
  marcarBandaActiva(id);
  mostrarBandaDiseno(true);
});
svg.addEventListener('pointercancel', (e) => soltarPuntero(e, true));
svg.addEventListener('lostpointercapture', e => {
  if (e.target === svg) soltarPuntero(e, true);
});

document.getElementById('acercar').addEventListener('click', () => escalar(1 / 1.3));
document.getElementById('alejar').addEventListener('click', () => escalar(1.3));
document.getElementById('ajustar').addEventListener('click', () => {
  vista = { ...vistaInicial };
  aplicarVista();
});

// ---------------------------------------------------------------------------
// Seleccion y teclado
// ---------------------------------------------------------------------------
const porNodo = (elemento) => porId.get(elemento.dataset.id);

function alternar(elemento, evento = {}) {
  if (modo === 'editor') {
    if (herramienta === 'seleccion' && elemento) elegirLugarEditor(porNodo(elemento), evento);
    if (herramienta === 'bloquear' && elemento) alternarBloqueo(elemento);
    if (herramienta === 'zona' && elemento) pintarZona(elemento);
    if (herramienta === 'numeracion' && elemento) elegirEtiquetaOficial(elemento);
    else if (herramienta === 'ajustar' && elemento) elegirLugarAjuste(elemento);
    else if (herramienta === 'fisica' && elemento) elegirLugarFisico(elemento);
    return;
  }
  const b = elemento && porNodo(elemento);
  if (eventoConectado) {
    if (b?.accesoGeneral) {
      explorarZona(b.zona);
      const input = document.getElementById('cantidad-general');
      if (!input.disabled) input.focus({ preventScroll: true });
      return;
    }
    const elegida = alternarLugarEvento(elegidas, b?.id, eventoConectado);
    if (elegida === null) return;
    const grupo = eventoConectado.grupos.get(b.grupo?.id);
    const afectados = grupo?.modalidad === 'completa' ? grupo.requeridos : [b.id];
    // Elegir no regenera geometria: conserva el coste de la compra por lugar/grupo.
    for (const id of afectados) {
      const x = porId.get(id);
      if (!x?.nodo) continue;
      if (elegida) ponerMarca(x);
      x.nodo.classList.toggle('elegida', elegida); x.nodo.setAttribute('aria-checked', String(elegida));
    }
    if (grupo?.modalidad === 'completa') marcarTableroElegido(grupo.id, elegida);
    actualizarResumen(); notificarSeleccionEvento(); return;
  }
  const elegida = alternarEleccion(elegidas, b, butacas, lugaresPorGrupo);
  if (elegida === null) return;
  // El DOM refleja el dato; nunca se lee de vuelta. En una mesa completa cambian todos
  // sus lugares y el tablero.
  const afectadas = b.grupo && b.grupo.completa ? lugaresDeMesa(b.grupo.id, butacas, lugaresPorGrupo).filter((x) => x.estado === 'libre') : [b];
  for (const x of afectadas) {
    // La palomita de una butaca libre no existe hasta que se elige.
    if (elegida) ponerMarca(x);
    x.nodo.classList.toggle('elegida', elegida);
    x.nodo.setAttribute('aria-checked', String(elegida));
  }
  if (b.grupo && b.grupo.completa) marcarTableroElegido(b.grupo.id, elegida);
  actualizarResumen();
}

function marcarTableroElegido(id, elegida) {
  for (const n of capaMuebles.querySelectorAll('.mueble[data-pieza="' + id + '"]')) n.classList.toggle('elegida', elegida);
}

// Clic en el tablero de una mesa completa: la elige como si fuera uno de sus lugares.
function alternarMesaPorTablero(id) {
  const primera = (lugaresPorGrupo.get(id) || []).find(b => b.grupo.completa && b.estado === 'libre');
  if (primera) alternar(primera.nodo);
}

function moverFoco(desde, dx, dy) {
  const origen = porNodo(desde);
  if (!origen) return;
  const destino = vecinoDeLugar(butacasVisibles(), origen, dx, dy);
  if (!destino) return;
  destino.nodo.focus();   // el tabindex y el encuadre los ajusta 'focusin'
}

// Desplaza el viewBox lo justo para que la caja (en celdas) quede dentro, con
// media celda de margen. Sin esto, con zoom, el foco podia irse fuera de vista.
function asegurarVisible({ x: cx, y: cy, w = 1, h = 1 }) {
  const margen = PASO / 2;
  const x = cx * PASO, y = cy * PASO, ancho = w * PASO, alto = h * PASO;
  if (x - margen < vista.x) vista.x = x - margen;
  else if (x + ancho + margen > vista.x + vista.w) vista.x = x + ancho + margen - vista.w;
  if (y - margen < vista.y) vista.y = y - margen;
  else if (y + alto + margen > vista.y + vista.h) vista.y = y + alto + margen - vista.h;
  aplicarVista();
}

// El foco puede llegar por flechas o por clic: en ambos casos el elemento
// enfocado pasa a ser el unico punto de tabulacion de su capa (butacas en la
// previsualizacion, mesas en el editor).
svg.addEventListener('focusin', (e) => {
  const elemento = e.target.closest('.butaca, .pieza');
  if (!elemento) return;
  for (const n of elemento.parentNode.querySelectorAll('[tabindex="0"]')) {
    if (n !== elemento) n.setAttribute('tabindex', '-1');
  }
  elemento.setAttribute('tabindex', '0');
  // Durante un clic no se reencuadra: moveria el plano bajo el puntero y el
  // arrastre, que parte de la vista anterior, lo haria saltar.
  const esPieza = elemento.classList.contains('pieza');
  // Tocar una pieza que ya está en la selección no la deshace: pasa a ser la principal,
  // que es lo que deja arrastrar el grupo desde cualquiera de las suyas.
  if (esPieza && piezasActivas.has(elemento.dataset.pieza)) {
    mesaActiva = elemento.dataset.pieza;
    actualizarControles();
  } else if (esPieza) {
    marcarActiva(elemento.dataset.pieza);
  }
  if (arrastre || arrastreMesa) return;
  const m = esPieza && piezaPorId(elemento.dataset.pieza);
  const caja = m ? { x: m.x, y: m.y, w: m.geo.ancho, h: m.geo.alto } : porNodo(elemento);
  if (caja) asegurarVisible(caja);
});

svg.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && arrastreTirador) {
    e.preventDefault();
    terminarArrastreTirador(false);
    anunciar('Cambio de tamaño cancelado.');
    return;
  }
  if (e.key === 'Escape' && arrastreMesa) {
    e.preventDefault();
    terminarArrastreMesa(false);
    anunciar('Movimiento cancelado.');
    return;
  }
  const pieza = e.target.closest('.pieza');
  if (pieza) {
    if (e.ctrlKey || e.metaKey) return;
    const id = pieza.dataset.pieza;
    const flecha = FLECHAS[e.key];
    const accion = ATAJOS[e.key];
    if (flecha) {
      e.preventDefault();
      moverMesaConTeclado(id, flecha);
    } else if (accion) {
      e.preventDefault();
      ejecutarAccion(accion, id);
      // El DOM se rehizo: el foco vuelve a la pieza activa (la copia, al duplicar), o
      // a la primera si se elimino.
      const destino = capaPiezas.querySelector('[data-pieza="' + (mesaActiva || id) + '"]') ||
                      capaPiezas.querySelector('.pieza');
      if (destino) destino.focus();
    }
    return;
  }
  const elemento = e.target.closest('.butaca');
  if (!elemento) return;
  const porArea = modo === 'editor' && !probandoBoletos && ['zona', 'bloquear', 'seleccion'].includes(herramienta);
  if (e.key === 'Escape' && areaTeclado) {
    e.preventDefault();
    limpiarArea();
    anunciar('Área cancelada.');
    return;
  }
  // Con una herramienta de butacas, la barra mueve el plano mientras se pinta por
  // area: ahi no activa la butaca enfocada, que se aplica con Enter.
  if (e.key === ' ' && porArea) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    // Con un área extendida con Mayús, Enter la aplica (Alt+Enter la deshace).
    if (areaTeclado && areaTeclado.hasta) {
      const area = areaDeCeldas(areaTeclado.desde, areaTeclado.hasta);
      const id = porNodo(elemento).id;
      limpiarArea();
      aplicarArea(area, e.altKey, e.ctrlKey || e.metaKey);
      const vuelta = porId.get(id);
      if (vuelta) vuelta.nodo.focus({ preventScroll: true });
      return;
    }
    alternar(elemento, e);
    return;
  }
  const flecha = FLECHAS[e.key];
  if (flecha && e.shiftKey && porArea) {
    e.preventDefault();
    extenderArea(elemento, flecha);
    return;
  }
  if (flecha) {
    e.preventDefault();
    if (areaTeclado) limpiarArea();
    moverFoco(elemento, flecha.dx, flecha.dy);
  }
});

const FLECHAS = {
  ArrowLeft:  { dx: -1, dy: 0, hacia: 'la izquierda' },
  ArrowRight: { dx: 1,  dy: 0, hacia: 'la derecha' },
  ArrowUp:    { dx: 0, dy: -1, hacia: 'arriba' },
  ArrowDown:  { dx: 0, dy: 1,  hacia: 'abajo' },
};
