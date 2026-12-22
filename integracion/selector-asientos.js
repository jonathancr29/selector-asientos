
const NS = 'http://www.w3.org/2000/svg';
const PASO = 12;        // distancia entre centros de celda, en unidades del viewBox
const GLIFO = 10;       // tamano dibujado de la butaca dentro de su celda
const ANCHO_SALA = 14;  // columnas de la sala. Constante: el pasillo se come una butaca,
                        // no ensancha el recinto.

// ---------------------------------------------------------------------------
// La rejilla de la sala.
//
// Unica fuente de verdad de las columnas. Todas las bandas del plano la
// consumen, asi que quedan alineadas por construccion: no es posible que dos
// bandas usen esquemas de columnas distintos y el plano quede descuadrado.
//
// El ancho es constante entre disposiciones. Lo que cambia es el aforo, igual
// que en un recinto real: el pasillo se lleva lugares que si no serian butacas.
// ---------------------------------------------------------------------------
// Una disposicion con nombre ('ambos', 'izquierda'...) repartida en un ancho fijo:
// devuelve la distribucion equivalente, con pasillos de una columna. Es lo que
// usan las plantillas; el editor puede luego cambiar bloques y pasillos a mano.
function distribucionDePasillos(pasillos = 'ninguno', ancho = ANCHO_SALA) {
  const reparto = {
    ninguno:   [1],        // sin cortes
    izquierda: [1, 2],     // un pasillo, escorado a la izquierda
    derecha:   [2, 1],     // un pasillo, escorado a la derecha
    ambos:     [1, 1, 1],  // dos pasillos
  }[pasillos];
  if (!reparto) throw new Error('Disposicion desconocida: ' + pasillos);

  const huecos = reparto.length - 1;
  const cuantas = ancho - huecos;
  const peso = reparto.reduce((s, p) => s + p, 0);

  const tamanos = reparto.map((p) => Math.floor((cuantas * p) / peso));
  // El sobrante va al bloque mas ancho, para que izquierda y derecha salgan simetricas.
  const mayor = reparto.indexOf(Math.max(...reparto));
  tamanos[mayor] += cuantas - tamanos.reduce((s, t) => s + t, 0);

  return { bloques: tamanos, pasillos: Array(huecos).fill(1) };
}

// La rejilla desde una distribucion libre: { bloques: [4, 6, 4], pasillos: [1, 2] }
// son tres bloques de 4, 6 y 4 butacas separados por pasillos de 1 y 2 columnas.
// El ancho de la sala sale de sumarlo todo.
function rejillaDeBloques({ bloques, pasillos }) {
  const columnasPorBloque = [];
  let columna = 1;
  bloques.forEach((tamano, i) => {
    columnasPorBloque.push(Array.from({ length: tamano }, () => columna++));
    if (i < bloques.length - 1) columna += pasillos[i];   // las columnas del pasillo quedan vacias
  });
  return { ancho: columna - 1, bloques: columnasPorBloque, columnas: columnasPorBloque.flat() };
}

// La distribucion de una rejilla ya calculada (el camino inverso).
const distribucionDeSala = (sala) => ({
  bloques: sala.bloques.map((b) => b.length),
  pasillos: sala.bloques.slice(1).map((b, i) => b[0] - sala.bloques[i].at(-1) - 1),
});

const BLOQUES_MAXIMOS = 20;
const BUTACAS_POR_BLOQUE = 60;
const PASILLO_MAXIMO = 10;
const ANCHO_MAXIMO = 300;
const esEntero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
// Aforo maximo de un plano: mas butacas hacen lento el dibujo (varios nodos SVG por
// butaca). Lo aplican validarMapa y el editor, asi que ningun mapa guardado lo supera.
const BUTACAS_MAXIMAS = 20000;
const ELEMENTOS_MAPA_MAXIMOS = 22000;
const numeroConMiles = (n) => n.toLocaleString('es-MX');
const motivoDeAforo = (n) => (n > BUTACAS_MAXIMAS
  ? 'la sala tendría ' + numeroConMiles(n) + ' butacas y el máximo es ' + numeroConMiles(BUTACAS_MAXIMAS) : null);

// null si la distribucion es valida, o el motivo en palabras.
function motivoDistribucion(d) {
  if (!d || !Array.isArray(d.bloques) || !Array.isArray(d.pasillos)) return 'faltan los bloques o los pasillos';
  const n = d.bloques.length;
  if (n < 1 || n > BLOQUES_MAXIMOS) return 'debe haber de 1 a ' + BLOQUES_MAXIMOS + ' bloques';
  if (!d.bloques.every((b) => esEntero(b, 1, BUTACAS_POR_BLOQUE))) {
    return 'cada bloque debe tener de 1 a ' + BUTACAS_POR_BLOQUE + ' butacas';
  }
  if (d.pasillos.length !== n - 1) {
    return n === 1 ? 'con un solo bloque no hay pasillos'
                   : 'con ' + n + ' bloques hacen falta ' + (n - 1) + ' anchos de pasillo';
  }
  if (!d.pasillos.every((a) => esEntero(a, 1, PASILLO_MAXIMO))) {
    return 'cada pasillo debe medir de 1 a ' + PASILLO_MAXIMO + ' columnas';
  }
  const ancho = [...d.bloques, ...d.pasillos].reduce((s, v) => s + v, 0);
  if (ancho > ANCHO_MAXIMO) return 'la sala mediría ' + ancho + ' columnas y el máximo es ' + ANCHO_MAXIMO;
  return null;
}

// Lee lo que se escribe en el editor: «4, 6, 4» y «1, 2». Sin anchos de pasillo,
// todos miden una columna. Devuelve { distribucion } o { motivo }.
function leerDistribucion(textoBloques, textoPasillos = '') {
  const numeros = (texto) => texto.split(/[\s,;]+/).filter(Boolean).map(Number);
  const bloques = numeros(textoBloques);
  if (!bloques.length) return { motivo: 'escribe cuántas butacas lleva cada bloque, separadas por comas' };
  const pasillos = textoPasillos.trim() ? numeros(textoPasillos) : Array(bloques.length - 1).fill(1);
  const motivo = motivoDistribucion({ bloques, pasillos });
  return motivo ? { motivo } : { distribucion: { bloques, pasillos } };
}

// Reparte mesas por los bloques, a prorrata de su tamano, y las espacia dentro
// de cada uno. Una mesa nunca cruza un pasillo porque solo se coloca DENTRO de
// un bloque, que es donde las columnas son contiguas.
function repartirMesas(sala, cuantas, ancho = 2) {
  const aptos = sala.bloques.filter((b) => b.length >= ancho);
  const capacidad = aptos.map((b) => Math.floor(b.length / ancho));
  const total = capacidad.reduce((s, c) => s + c, 0);
  if (!total) return [];
  cuantas = Math.min(cuantas, total);

  const cuota = capacidad.map((c) => Math.floor((cuantas * c) / total));
  let resto = cuantas - cuota.reduce((s, c) => s + c, 0);
  for (let i = 0; resto > 0; i = (i + 1) % cuota.length) {
    if (cuota[i] < capacidad[i]) { cuota[i]++; resto--; }
  }

  const arranques = [];
  aptos.forEach((bloque, i) => {
    const n = cuota[i];
    if (!n) return;
    const hueco = (bloque.length - n * ancho) / (n + 1);
    for (let k = 0; k < n; k++) {
      arranques.push(bloque[Math.round(hueco * (k + 1)) + k * ancho]);
    }
  });
  return arranques;
}

// ---------------------------------------------------------------------------
// Datos. Esto es lo que devolveria el servidor: una fila por butaca.
// ---------------------------------------------------------------------------
// Zonas fisicas: identidad y nombre. Las tarifas pertenecen al evento.
// 'zonas' es el indice por id de la sala generada (lo rellena generarPlano), asi que
// zonas[b.zona].nombre siempre es el de la sala actual.
// La zona 'mesas' es la de los lugares de mesa: no se elimina ni se asigna a filas.
const ZONAS_POR_DEFECTO = [
  { id: 'luneta', nombre: 'Luneta' },
  { id: 'mesas', nombre: 'Mesas' },
  { id: 'general', nombre: 'General' },
];
// Catalogo independiente del numero de bandas.
const ZONAS_MAXIMAS = 40;
const PRECIO_MAXIMO = 100000000;   // tarifas de evento y antecedentes; nunca precios del recinto
const zonas = {};

// Rellena el indice 'zonas' con una lista, en su orden.
function usarZonas(lista) {
  for (const id of Object.keys(zonas)) delete zonas[id];
  for (const { id, nombre, color } of lista) zonas[id] = color ? { nombre, color } : { nombre };
}
usarZonas(ZONAS_POR_DEFECTO);

const colorDeZonaValido = (color) => typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color);
const copiarZonas = (lista) => lista.map(({ id, nombre, color }) => color ? { id, nombre, color } : { id, nombre });
const zonasDe = (plano) => (plano && plano.zonas) || ZONAS_POR_DEFECTO;
// La zona con la que nacen filas, bloques y butacas sueltas: General si existe; si no,
// la primera que no sea la de mesas.
const zonaParaFilas = (lista) => (lista.some((z) => z.id === 'general') ? 'general'
  : (lista.find((z) => z.id !== 'mesas') || {}).id);
// La zona de una banda de mesas que no lleva la suya: la de mesas si existe. Se lee del
// indice, no de una lista, porque la usa disponerBandas al colocar el arbol.
const zonaDeMesasActual = () => (zonas.mesas ? 'mesas' : Object.keys(zonas)[0] || null);
// La zona efectiva de una banda: la suya y, en una zona de mesas sin zona propia, la de
// mesas. Es la que heredan las piezas que caen dentro (ver zonaEnCelda).
const zonaDeBanda = (banda) => banda.zona || (banda.tipo === 'mesas' ? zonaDeMesasActual() : null);

// Butacas. 'id' es estable: no cambia al mover piezas, y es lo que usan la
// seleccion, las reservas y las bloqueadas. 'fila', 'numero' y 'seccion' son la
// etiqueta visible («Luneta, fila B, butaca 3»), que se recalcula al generar.
const butacas = [];   // {id, fila, numero, seccion, banda|bloque, filaLocal, numeroLocal, x, y, mira, zona, grupo, estado}
const muebles = [];   // decorado: escenario y mesas. No se vende, solo se dibuja.

// ---------------------------------------------------------------------------
// Tipos de sala y bandas.
//
// Una sala es una lista de bandas horizontales, de arriba abajo, sobre la misma
// rejilla de columnas:
//   escenario   2 filas de rejilla, siempre la primera
//   filas       'filas' filas de butacas; cada banda empieza su secuencia en A
//   mesas       'alto' filas de rejilla libres, con 'filasDeMesas' automaticas
//   espacio     'alto' filas de rejilla vacias, para llenar con piezas; con
//               'guias', letras de referencia en cada fila (no son butacas)
// Cada tipo de sala define sus pasillos y sus bandas. Las mesas pueden ir en
// cualquier hueco libre de la sala, no solo en su banda.
//
// Como dos bandas pueden tener una fila A, el id de una butaca de fila lleva la
// banda delante: luneta-A1, general-A1.
// ---------------------------------------------------------------------------
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const FILAS_MAXIMAS = LETRAS.length;
const ALTO_MAXIMO = 40;
const ESCENARIO = { id: 'escenario', tipo: 'escenario' };

// Las cuatro salas mixtas son las disposiciones de pasillos de siempre.
const mixta = (pasillos, nombre) => ({
  nombre, grupo: 'Mixta', pasillos,
  mesasOcupadas: { M2: ['S1', 'S2'] },   // ocupacion de ejemplo; no es parte del diseño
  bandas: [
    ESCENARIO,
    { id: 'luneta', tipo: 'filas', zona: 'luneta', filas: 3, ocupadas: { B: [5, 6], C: [11] } },
    // Dos filas de mesas automaticas (filas 7 y 11 de la rejilla) y, debajo, una
    // franja libre donde el editor coloca las mesas nuevas.
    { id: 'mesas', tipo: 'mesas', alto: 13, filasDeMesas: 2 },
    { id: 'general', tipo: 'filas', zona: 'general', filas: 2,
      ocupadas: { A: [1, 2, 3] }, bloqueadasAlFinal: { B: 2 } },
  ],
});

// Un lienzo: sin pasillos (una sola columna de bloques; el pasillo es el hueco que
// se deja entre piezas), sin escenario y con un solo espacio vacio. Su ancho se
// cambia con cambiarAnchoLienzo.
const ANCHO_LIENZO = 30;
const ALTO_LIENZO = 20;
const LADO_MINIMO_HOJA = 5;
const LADO_MAXIMO_HOJA = 300;
const ladoDeHojaValido = n => esEntero(n, LADO_MINIMO_HOJA, LADO_MAXIMO_HOJA);
const datosHoja = p => p.hoja ? { hoja: { ancho: p.hoja.ancho, alto: p.hoja.alto } } : {};
const TIPOS_DE_SALA = {
  'mapa-en-blanco': {
    nombre: 'Mapa en blanco', grupo: 'Nuevo', lienzo: true,
    distribucion: { bloques: [ANCHO_LIENZO], pasillos: [] },
    bandas: [{ id: 'espacio', tipo: 'espacio', alto: ALTO_LIENZO }],
    escenario: null, mesas: [], bloquesFilas: [], siguienteBanda: 1,
  },
  'mixta-ambos':     mixta('ambos', 'Dos pasillos, al centro'),
  'mixta-izquierda': mixta('izquierda', 'Un pasillo, a la izquierda'),
  'mixta-derecha':   mixta('derecha', 'Un pasillo, a la derecha'),
  'mixta-ninguno':   mixta('ninguno', 'Sin pasillos'),
  'solo-filas': {
    nombre: 'Solo filas · dos pasillos', grupo: 'Otras', pasillos: 'ambos',
    bandas: [
      ESCENARIO,
      { id: 'platea', tipo: 'filas', zona: 'luneta', nombre: 'Platea', filas: 7,
        ocupadas: { B: [5, 6], D: [7, 8, 9] } },
      { id: 'general', tipo: 'filas', zona: 'general', filas: 5,
        ocupadas: { A: [1, 2] }, bloqueadasAlFinal: { E: 2 } },
    ],
  },
  'solo-mesas': {
    nombre: 'Solo mesas · sin pasillos', grupo: 'Otras', pasillos: 'ninguno',
    mesasOcupadas: { M2: ['S1', 'S2'] },
    bandas: [
      ESCENARIO,
      { id: 'salon', tipo: 'mesas', nombre: 'Salón', alto: 20, filasDeMesas: 4 },
    ],
  },
};

// Solo las plantillas iniciales crean recintos. Un mapa importado (incluso sin
// niveles) debe conservar su aspecto y la huella de la revision publicada.
for (const plantilla of Object.values(TIPOS_DE_SALA)) {
  plantilla.niveles = [{ id: 'n1', nombre: 'Planta baja', estiloAsiento: 'moderno' }];
}

// ---------------------------------------------------------------------------
// Franjas divididas y bandas verticales.
//
// Una banda de tipo 'division' (franja dividida) ocupa el ancho de la sala y lo
// reparte en bandas verticales, de izquierda a derecha:
//   { id, tipo: 'division', verticales: [{ id, ancho, bandas: [...] }, ..., { id, bandas }] }
// Cada vertical tiene 'ancho' en columnas, salvo la ultima, que ocupa el resto.
// Dentro, cada vertical apila bandas horizontales de filas o de mesas. El alto de
// la franja es el de su vertical mas alta; las demas dejan espacio libre abajo.
//
// Las filas de una banda dentro de una vertical usan las columnas de la sala que
// caen en su tramo: los pasillos siguen alineados con el resto de la sala.
// ---------------------------------------------------------------------------
const VERTICALES_MAXIMAS = 6;
const esDivision = (banda) => banda.tipo === 'division';

// Todas las bandas «hoja» (escenario, filas, mesas) de un arbol, en orden.
function hojasDe(bandas) {
  const hojas = [];
  for (const b of bandas) {
    if (esDivision(b)) for (const v of b.verticales) hojas.push(...hojasDe(v.bandas));
    else hojas.push(b);
  }
  return hojas;
}

// Busca una banda o vertical por id en un arbol (de un plano o de una sala ya
// dispuesta). Devuelve { item, lista, indice, padre, enVertical } o null.
function ubicar(bandas, id, padre = null) {
  for (let i = 0; i < bandas.length; i++) {
    const b = bandas[i];
    if (b.id === id) return { item: b, lista: bandas, indice: i, padre, enVertical: Boolean(padre) };
    if (!esDivision(b)) continue;
    for (let j = 0; j < b.verticales.length; j++) {
      const v = b.verticales[j];
      if (v.id === id) return { item: v, lista: b.verticales, indice: j, padre: b, esVertical: true };
      const dentro = ubicar(v.bandas, id, v);
      if (dentro) return dentro;
    }
  }
  return null;
}

// Todos los nodos del arbol: bandas, franjas y verticales. Las hojas no bastan cuando
// lo que se busca (una zona, por ejemplo) puede estar en cualquier nivel.
function nodosDeBandas(bandas) {
  const todos = [];
  for (const b of bandas) {
    todos.push(b);
    for (const v of b.verticales || []) todos.push(v, ...nodosDeBandas(v.bandas));
  }
  return todos;
}

// Los ids de una banda o vertical y de todo lo que tiene dentro.
function idsDentro(item) {
  const ids = [item.id, item.id + ':resto'];
  for (const v of item.verticales || []) ids.push(...idsDentro(v));
  for (const b of item.bandas || []) ids.push(...idsDentro(b));
  return ids;
}

const copiarBandas = (lista) => lista.map((b) => (esDivision(b)
  ? { ...b, verticales: b.verticales.map((v) => ({ ...v, bandas: copiarBandas(v.bandas) })) }
  : { ...b }));

// Coloca un arbol de bandas en la rejilla. Devuelve las bandas colocadas (con x,
// y, anchoOcupado, alto y nombre), las regiones (rectangulos con id y
// profundidad, para anclar piezas) y un error si las verticales no caben.
function disponerBandas(bandas, anchoSala) {
  const regiones = [];
  const vistos = {};
  let error = null;
  const nombreDe = (banda) => {
    if (banda.nombre) return banda.nombre;
    if (banda.tipo === 'escenario') return 'Escenario';
    // Una banda con zona se llama como su zona: son la misma cosa. Las que no tienen
    // (un espacio sin zona, una franja) toman el nombre de su tipo.
    const zona = zonaDeBanda(banda);
    const base = zona && zonas[zona] ? zonas[zona].nombre
      : banda.tipo === 'mesas' ? 'Zona de mesas' : banda.tipo === 'espacio' ? 'Espacio' : 'Franja dividida';
    vistos[base] = (vistos[base] || 0) + 1;
    return vistos[base] > 1 ? base + ' ' + vistos[base] : base;
  };
  const pila = (lista, x, y, ancho, profundidad) => {
    let cursor = y;
    const colocadas = lista.map((banda) => {
      const colocada = { ...banda, nombre: nombreDe(banda), nombrePropio: banda.nombre || null,
                         zona: zonaDeBanda(banda), zonaPropia: banda.zona || null,
                         x, y: cursor, anchoOcupado: ancho, profundidad };
      if (esDivision(banda)) {
        const n = banda.verticales.length;
        const resto = ancho - banda.verticales.slice(0, -1).reduce((s, v) => s + v.ancho, 0);
        if (resto < 1 && !error) error = 'las bandas verticales de ' + colocada.nombre + ' no caben en ' + ancho + ' columnas';
        let vx = x;
        colocada.verticales = banda.verticales.map((v, i) => {
          const w = i < n - 1 ? v.ancho : Math.max(1, resto);
          const interior = pila(v.bandas, vx, cursor, w, profundidad + 2);
          const colV = { ...v, nombre: v.nombre || 'Vertical ' + (i + 1), nombrePropio: v.nombre || null,
                         zona: v.zona || null, zonaPropia: v.zona || null,
                         x: vx, y: cursor, anchoOcupado: w,
                         profundidad: profundidad + 1, bandas: interior.colocadas, altoPila: interior.alto };
          vx += w;
          return colV;
        });
        colocada.alto = Math.max(1, ...colocada.verticales.map((v) => v.altoPila));
        for (const v of colocada.verticales) {
          v.alto = colocada.alto;
          regiones.push({ id: v.id, tipo: 'vertical', zona: v.zona, x: v.x, y: v.y, ancho: v.anchoOcupado, alto: v.alto, profundidad: v.profundidad });
          if (v.altoPila < v.alto) {
            regiones.push({ id: v.id + ':resto', tipo: 'resto', x: v.x, y: v.y + v.altoPila, ancho: v.anchoOcupado,
                            alto: v.alto - v.altoPila, profundidad: v.profundidad + 1 });
          }
        }
      } else {
        colocada.alto = altoDeBanda(banda);
      }
      regiones.push({ id: banda.id, tipo: 'banda', zona: colocada.zona, x, y: cursor, ancho, alto: colocada.alto, profundidad });
      cursor += colocada.alto;
      return colocada;
    });
    return { colocadas, alto: cursor - y };
  };
  const { colocadas, alto } = pila(bandas, 1, 0, anchoSala, 0);
  return { colocadas, regiones, alto, error };
}

// La zona que se hereda en una celda: la de la banda mas interna que la cubre y
// tiene zona, o null si ninguna la tiene (una mesa sobre un espacio sin zona).
// Es la referencia de herencia fisica inicial, no una asignacion de tarifa.
// Gana la mas profunda, no la primera: el orden de 'regiones' es cosa de
// disponerBandas y no debe decidir el precio de nadie.
function zonaEnCelda(sala, x, y) {
  let mejor = null;
  for (const r of sala.regiones) {
    if (!r.zona || x < r.x || x >= r.x + r.ancho || y < r.y || y >= r.y + r.alto) continue;
    if (!mejor || r.profundidad > mejor.profundidad) mejor = r;
  }
  return mejor && mejor.zona;
}

// Las columnas de la sala que caen en el tramo de una banda colocada.
const columnasDeBanda = (sala, banda) =>
  sala.columnas.filter((c) => c >= (banda.x || 1) && c < (banda.x || 1) + (banda.anchoOcupado || sala.ancho));

// Recoloca las piezas de 'nuevo' tras cambiar sus bandas. Cada pieza se ancla a la
// region mas profunda que contiene su esquina superior izquierda en 'antes' (una
// banda, el espacio libre bajo una vertical, la vertical...) y conserva su distancia
// a ella en 'nuevo'. Asi una mesa viaja con su banda, tanto en vertical como en
// horizontal. Las que estaban en una region de 'quitar' se eliminan (el escenario
// nunca: se queda donde esta).
// Las piezas que se guardan en listas del plano: su lista, el prefijo de su id y el
// contador que da ids nuevos (nunca se reutilizan). El escenario va aparte.
const LISTAS_DE_PIEZAS = [
  { lista: 'mesas', prefijo: 'M', contador: 'siguiente' },
  { lista: 'bloquesFilas', prefijo: 'F', contador: 'siguienteBloque' },
  { lista: 'formas', prefijo: 'P', contador: 'siguienteForma' },
  { lista: 'butacasSueltas', prefijo: 'B', contador: 'siguienteButaca' },
];
const listaDeId = (id) => LISTAS_DE_PIEZAS.find((l) => new RegExp('^' + l.prefijo + '\\d+$').test(id)) || null;
// Da el siguiente id de una lista y avanza su contador.
function nuevoIdDe(plano, { prefijo, contador }) {
  const n = plano[contador] || 1;
  plano[contador] = n + 1;
  return prefijo + n;
}

function reanclarPiezas(antes, nuevo, anchoAntes, anchoDespues, quitar = []) {
  const regionesAntes = disponerBandas(antes.bandas, anchoAntes).regiones;
  const despues = new Map(disponerBandas(nuevo.bandas, anchoDespues).regiones.map((r) => [r.id, r]));
  const fuera = new Set(quitar);
  const recolocar = (pieza, sePuedeQuitar = true) => {
    const cadena = regionesAntes
      .filter((r) => pieza.x >= r.x && pieza.x < r.x + r.ancho && pieza.y >= r.y && pieza.y < r.y + r.alto)
      .sort((a, b) => b.profundidad - a.profundidad);
    if (sePuedeQuitar && cadena.some((r) => fuera.has(r.id))) return false;
    const r = cadena.find((c) => despues.has(c.id));
    if (r) {
      const d = despues.get(r.id);
      pieza.x = d.x + (pieza.x - r.x);
      pieza.y = d.y + (pieza.y - r.y);
    }
    return true;
  };
  for (const { lista } of LISTAS_DE_PIEZAS) nuevo[lista] = (nuevo[lista] || []).filter((p) => recolocar(p));
  if (nuevo.escenario) recolocar(nuevo.escenario, false);
  return nuevo;
}

// Bandas cuyo alto es un dato propio (no sale de sus filas ni de lo de dentro).
const tieneAlto = (banda) => banda.tipo === 'mesas' || banda.tipo === 'espacio';

const altoDeBanda = (banda) =>
  (banda.tipo === 'escenario' ? 2 : banda.tipo === 'filas' ? banda.filas : banda.alto);

// La butaca n de la fila va a columnas[n-1]: nunca a la columna n a secas.
// Es lo que mantiene todas las bandas en la misma rejilla.
//
// Las butacas de fila miran al escenario. Con el escenario arriba (lo normal) se
// giran 180 grados: respaldo abajo, mirando hacia arriba. Si el escenario se mueve
// debajo de una banda, sus filas miran hacia abajo (0): ver miraHaciaEscenario.
const MIRA_ESCENARIO = 180;
const MIRA_ABAJO = 0;

function agregarFilas(banda, columnas, anchoSala = Infinity) {
  const { id, nombre, zona, y, filas, ocupadas = {} } = banda;
  for (let i = 0; i < filas; i++) {
    const fila = LETRAS[i];
    columnas.forEach((columna, indice) => {
      const numero = indice + 1;
      const estado = (ocupadas[fila] || []).includes(numero) ? 'ocupada' : 'libre';
      butacas.push({
        id: id + '-' + fila + numero, fila, numero, banda: id, bandaNombre: nombre,
        filaLocal: i, numeroLocal: numero,
        x: columna, y: y + i, mira: MIRA_ESCENARIO, zona, grupo: null, estado,
      });
    });
    // El texto del rotulo se pone al numerar: con la numeracion por zona, la fila
    // local A de una banda puede ser la C de su zona.
    // A la izquierda si la banda empieza en el borde izquierdo de la sala; a la
    // derecha si acaba en el derecho; en medio de una franja dividida, sin rotulo
    // (no hay columna libre segura a su lado).
    if (!columnas.length) continue;
    const bordeIzquierdo = (banda.x || 1) === 1;
    const bordeDerecho = (banda.x || 1) + (banda.anchoOcupado || anchoSala) - 1 >= anchoSala;
    const xRotulo = banda.ladoRotulo === 'izquierdo' || (!banda.ladoRotulo && bordeIzquierdo) ? columnas[0] - 1 :
      banda.ladoRotulo === 'derecho' || (!banda.ladoRotulo && bordeDerecho) ? columnas.at(-1) + 1 : null;
    if (xRotulo !== null) muebles.push({ tipo: 'rotulo', texto: fila, banda: id, filaLocal: i, x: xRotulo, y: y + i });
  }
}

// Letras de referencia en las filas de un espacio con 'guias': A, B, C... en el
// mismo sitio que los rotulos de fila. Solo ayudan a ubicarse; no son butacas.
function agregarGuias(banda, anchoSala) {
  const desde = banda.x || 1, ancho = banda.anchoOcupado || anchoSala;
  const x = banda.ladoRotulo === 'izquierdo' ? desde - 1 : banda.ladoRotulo === 'derecho' ? desde + ancho :
    desde === 1 ? 0 : desde + ancho - 1 >= anchoSala ? anchoSala + 1 : null;
  if (x === null) return;
  for (let i = 0; i < banda.alto; i++) {
    muebles.push({ tipo: 'guia', texto: letraDeFila(i), banda: banda.id, x, y: banda.y + i });
  }
}

// Pone o quita las guias de fila de un espacio.
function alternarGuias(plano, id) {
  const nuevo = copiarPlano(plano);
  const banda = ubicar(nuevo.bandas, id).item;
  if (banda.tipo !== 'espacio') return { motivo: 'las guías de fila son para los espacios' };
  if (banda.guias) delete banda.guias;
  else banda.guias = true;
  return nuevo;
}

// Ids bloqueados por las bandas de una plantilla: 'bloqueadasAlFinal: { B: 2 }'
// bloquea las dos ultimas butacas de la fila B. Solo se usa si el plano no trae
// su propia lista de bloqueadas.
function idsBloqueadosPorBandas(sala) {
  const ids = [];
  for (const banda of hojasDe(sala.bandas)) {
    const columnas = columnasDeBanda(sala, banda).length;
    for (const [fila, cuantas] of Object.entries(banda.bloqueadasAlFinal || {})) {
      for (let n = columnas - cuantas + 1; n <= columnas; n++) {
        ids.push(banda.id + '-' + fila + n);
      }
    }
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Mesas.
//
// Una mesa se describe con cuatro datos ademas de su posicion:
//   largo       celdas de tablero (1, 2, 3...)
//   cabeceras   si lleva un lugar en cada extremo
//   unLado      si solo tiene lugares en un lado largo (el sur, antes de girar)
//   giro        0, 90, 180 o 270 grados en sentido horario
// De ahi sale su geometria. Los estilos son el mismo modelo:
//   lados  largo 2        cruz  largo 1, cabeceras     barra  largo 4, un lado
//      N1 N2                    N1                       [    Mesa    ]
//     [ Mesa ]               C1 [4] C2                    S4 S3 S2 S1
//      S1 S2                    S1
// La huella es el rectangulo completo: las esquinas vacias quedan reservadas.
//
// Los lugares se identifican por lado, no por orden: M2-N1, M2-S2, M2-C1. Asi
// alargar solo anade lugares, girar no cambia ninguno y moverla tampoco.
// ---------------------------------------------------------------------------
const LARGO_MAXIMO = 8;
const ESTILOS = {
  lados:   { largo: 2, cabeceras: false, unLado: false },
  cruz:    { largo: 1, cabeceras: true,  unLado: false },
  barra:   { largo: 4, cabeceras: false, unLado: true },
  redonda: { tipo: 'redonda', lugares: 8 },
};

// ---------------------------------------------------------------------------
// Mesas redondas.
//
// Se describen con una sola medida: cuantos lugares tienen. El diametro del
// tablero sale de ahi, porque los lugares van en el anillo de celdas que lo
// rodea, que tiene 4 x (diametro + 1) celdas:
//   2 a 8 lugares    tablero de 1 celda, huella 3 x 3
//   9 a 12           tablero de 2,       huella 4 x 4
//   13 a 16          tablero de 3,       huella 5 x 5
// Los lugares se reparten por angulo desde arriba, en sentido horario, y cada
// uno toma la celda del anillo mas cercana a su angulo; los de las esquinas
// miran al centro en diagonal (45 grados). El id de un lugar es su posicion
// (M7-1, M7-2...), asi que girar o mover la mesa no lo cambia.
// ---------------------------------------------------------------------------
const LUGARES_MINIMOS_REDONDA = 2;
const LUGARES_MAXIMOS_REDONDA = 16;
const esMesaRedonda = (pieza) => Boolean(pieza) && pieza.tipo === 'redonda';
const esMesa = (pieza) => !pieza.tipo || esMesaRedonda(pieza);
// El diametro crece con los lugares: caben 'diametro' sillas por lado, sin usar las
// esquinas, asi que el diametro es los lugares entre cuatro, redondeando hacia arriba.
const diametroRedonda = (lugares) => Math.max(1, Math.ceil(lugares / 4));

// Cuantas sillas van en cada lado. Se reparten de cuatro en cuatro y, si sobran dos,
// van arriba y abajo: 8 lugares son dos por lado; 10, tres arriba, tres abajo y dos a
// cada costado.
function ladosDeRedonda(lugares) {
  const porLado = Math.floor(lugares / 4);
  const sobran = lugares - porLado * 4;   // 0 o 2, porque los lugares son pares
  return { arriba: porLado + (sobran ? 1 : 0), derecha: porLado,
           abajo: porLado + (sobran ? 1 : 0), izquierda: porLado };
}

// Las sillas de un lado, centradas en el: con 2 sillas en un lado de 3 celdas, quedan
// en las dos primeras.
const arranqueDeLado = (cuantas, diametro) => Math.floor((diametro - cuantas) / 2);

// Las sillas miran al centro: la de arriba hacia abajo (0), la derecha hacia la
// izquierda (90), la de abajo hacia arriba (180) y la izquierda hacia la derecha (270).
function geometriaMesaRedonda({ lugares, giro = 0 }) {
  const cuantos = lugaresValidosRedonda(lugares);
  const diametro = diametroRedonda(cuantos);
  const lado = diametro + 2;
  const { arriba, derecha, abajo, izquierda } = ladosDeRedonda(cuantos);
  const celdas = [];
  // En sentido horario: arriba de izquierda a derecha, la derecha de arriba abajo,
  // abajo de derecha a izquierda y la izquierda de abajo arriba.
  for (let i = 0; i < arriba; i++) celdas.push({ dx: 1 + arranqueDeLado(arriba, diametro) + i, dy: 0, mira: 0 });
  for (let i = 0; i < derecha; i++) celdas.push({ dx: lado - 1, dy: 1 + arranqueDeLado(derecha, diametro) + i, mira: 90 });
  for (let i = abajo - 1; i >= 0; i--) celdas.push({ dx: 1 + arranqueDeLado(abajo, diametro) + i, dy: lado - 1, mira: 180 });
  for (let i = izquierda - 1; i >= 0; i--) celdas.push({ dx: 0, dy: 1 + arranqueDeLado(izquierda, diametro) + i, mira: 270 });
  let geo = { ancho: lado, alto: lado, tablero: null,
              lugares: celdas.map((celda, i) => ({ lado: String(i + 1), ...celda })) };
  for (let g = 0; g < giro; g += 90) geo = girar90(geo);
  // El tablero redondo: centrado en la huella, con el diametro en celdas.
  return { ...geo, redonda: { dx: 1, dy: 1, diametro } };
}

// Los lugares de una mesa redonda son pares, de LUGARES_MINIMOS a LUGARES_MAXIMOS.
const lugaresValidosRedonda = (lugares) =>
  Math.min(Math.max(Math.round(lugares / 2) * 2, LUGARES_MINIMOS_REDONDA), LUGARES_MAXIMOS_REDONDA);

// Quita o pone sillas a una mesa redonda, de dos en dos ('pasos' de 1 o -1): dos
// sillas mas o dos menos. La esquina de la huella no se mueve.
function cambiarLugaresRedonda(mesa, pasos) {
  const lugares = mesa.lugares + pasos * 2;
  if (lugares < LUGARES_MINIMOS_REDONDA || lugares > LUGARES_MAXIMOS_REDONDA) return null;
  return { ...mesa, lugares };
}

const configDeRedonda = ({ id, x, y, lugares, giro }) => ({ id, tipo: 'redonda', x, y, lugares, giro });
// La configuracion guardable de cualquier mesa, redonda o rectangular.
// 'completa' solo se guarda si esta marcada: los mapas anteriores se leen como venta
// por lugares.
const configDeMesa = (mesa) => ({
  ...(esMesaRedonda(mesa) ? configDeRedonda(mesa)
    : { id: mesa.id, x: mesa.x, y: mesa.y, largo: mesa.largo, cabeceras: mesa.cabeceras,
        unLado: mesa.unLado, giro: mesa.giro }),
  ...(mesa.completa ? { completa: true } : {}),
  // Solo la zona puesta a mano se guarda: sin ella, la mesa hereda la de su banda.
  ...(mesa.zona ? { zona: mesa.zona } : {}),
});
const mesas = [];     // {id, nombre, x, y, largo, cabeceras, unLado, giro, geo}

// Geometria relativa a la esquina superior izquierda (dx, dy en celdas). Cada
// lugar lleva 'mira': cuanto girar su icono para que mire al tablero. El icono
// sin girar tiene el respaldo arriba, asi que mira hacia abajo.
function geometriaMesa({ largo, cabeceras, unLado = false, giro = 0 }) {
  const extremo = cabeceras ? 1 : 0;
  const ancho = largo + 2 * extremo;
  const alto = unLado ? 2 : 3;
  const filaTablero = unLado ? 0 : 1;
  // Primero sin girar. Los lugares van en sentido horario, que es el orden en que
  // se numeran para mostrar: norte, cabecera derecha, sur, cabecera izquierda.
  const lugares = [];
  if (!unLado) {
    for (let i = 0; i < largo; i++) lugares.push({ lado: 'N' + (i + 1), dx: extremo + i, dy: 0, mira: 0 });
  }
  if (cabeceras) lugares.push({ lado: 'C2', dx: ancho - 1, dy: filaTablero, mira: 90 });
  for (let i = largo - 1; i >= 0; i--) {
    lugares.push({ lado: 'S' + (i + 1), dx: extremo + i, dy: alto - 1, mira: 180 });
  }
  if (cabeceras) lugares.push({ lado: 'C1', dx: 0, dy: filaTablero, mira: 270 });
  let geo = { ancho, alto, tablero: { dx: extremo, dy: filaTablero, w: largo, h: 1 }, lugares };
  for (let g = 0; g < giro; g += 90) geo = girar90(geo);
  return geo;
}

// Un cuarto de vuelta en sentido horario: (dx, dy) -> (alto - 1 - dy, dx). El
// orden horario se conserva, asi que la numeracion no cambia al girar.
function girar90({ ancho, alto, tablero, lugares, redonda }) {
  return {
    ancho: alto, alto: ancho,
    ...(redonda ? { redonda } : {}),
    tablero: tablero && { dx: alto - tablero.dy - tablero.h, dy: tablero.dx, w: tablero.h, h: tablero.w },
    lugares: lugares.map((l) => ({ ...l, dx: alto - 1 - l.dy, dy: l.dx, mira: (l.mira + 90) % 360 })),
  };
}

// 'zona' es la que acaban teniendo sus lugares: la propia de la mesa si la lleva, o
// la que hereda de su banda (la resuelve generarPlano).
function agregarMesa(config, ocupadas = [], zona = zonaDeMesasActual()) {
  const { id, x, y } = config;
  const nombre = 'Mesa ' + id.slice(1);
  const geo = esMesaRedonda(config) ? geometriaMesaRedonda(config) : geometriaMesa(config);
  mesas.push({ ...config, nombre, zonaEfectiva: zona, geo });
  if (geo.redonda) {
    muebles.push({ tipo: 'mesa-redonda', mesa: id, x: x + geo.redonda.dx, y: y + geo.redonda.dy,
                   w: geo.redonda.diametro, h: geo.redonda.diametro, texto: nombre, numero: id.slice(1) });
  } else {
    muebles.push({ tipo: 'mesa', mesa: id, x: x + geo.tablero.dx, y: y + geo.tablero.dy,
                   w: geo.tablero.w, h: geo.tablero.h, texto: nombre, numero: id.slice(1) });
  }
  geo.lugares.forEach((l, i) => {
    butacas.push({
      id: id + '-' + l.lado, fila: id, numero: i + 1, x: x + l.dx, y: y + l.dy, mira: l.mira,
      zona, grupo: { id, nombre, completa: Boolean(config.completa) },
      estado: ocupadas.includes(l.lado) ? 'ocupada' : 'libre',
    });
  });
}

// ---------------------------------------------------------------------------
// Bloques de filas libres.
//
// Un bloque es un rectangulo de butacas que se coloca en cualquier hueco de la
// sala, como una mesa: 'ancho' butacas por fila, 'filas' filas, su 'zona' y su
// 'giro'. Sin girar, sus butacas miran al escenario (arriba) y la fila de delante
// es la de arriba. Girado 90 grados mira a la derecha (un lateral izquierdo);
// 270, a la izquierda (un lateral derecho).
//
// El id de cada butaca es posicion dentro del bloque: F2-1-3 es la fila 1,
// butaca 3 del bloque F2. No depende de donde este el bloque, asi que moverlo
// o girarlo no pierde la seleccion ni las bloqueadas.
// ---------------------------------------------------------------------------
const ANCHO_BLOQUE_MAXIMO = 40;
const bloquesFilas = [];   // {id, tipo: 'filas', x, y, ancho, filas, zona, giro, nombre, nombrePropio, geo}
const esBloqueFilas = (pieza) => Boolean(pieza) && pieza.tipo === 'filas';

function geometriaBloqueFilas(config) {
  const { ancho, filas, giro = 0 } = config;
  if (config.geometria) return geometriaFilasLibre(config);
  const lugares = [];
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < ancho; c++) lugares.push({ fila: f, columna: c, dx: c, dy: f, mira: MIRA_ESCENARIO });
  }
  let geo = { ancho, alto: filas, tablero: null, lugares };
  for (let g = 0; g < giro; g += 90) geo = girar90(geo);
  return geo;
}

const normalizarAngulo = (a) => ((a % 360) + 360) % 360;
const rotarPunto = (x, y, giro) => ({
  x: x * Math.cos(giro * Math.PI / 180) - y * Math.sin(giro * Math.PI / 180),
  y: x * Math.sin(giro * Math.PI / 180) + y * Math.cos(giro * Math.PI / 180),
});

// Las correcciones viven en coordenadas de fila: viajan y giran con ella.
function geometriaFilasLibre(config) {
  const { ancho, filas, giro = 0, geometria: g } = config;
  const lugares = [];
  for (let f = 0; f < filas; f++) for (let c = 0; c < ancho; c++) {
    let x = c * g.separacion, y = f * g.separacionFilas, mira = 0;
    if (g.tipo === 'arco') {
      const a = (ancho === 1 ? 0 : -g.apertura / 2 + c * g.apertura / (ancho - 1)) * Math.PI / 180;
      const r = g.radio + f * g.separacionFilas;
      x = r * Math.sin(a); y = r * Math.cos(a) - g.radio;
      mira = -a * 180 / Math.PI;
    }
    const ajuste = config.ajustes?.[(f + 1) + '-' + (c + 1)];
    x += ajuste?.dx || 0; y += ajuste?.dy || 0;
    const p = rotarPunto(x, y, giro);
    lugares.push({ fila: f, columna: c, dx: p.x, dy: p.y,
      mira: normalizarAngulo(MIRA_ESCENARIO + (g.orientacion === 'manual' ? g.anguloButacas : mira) + giro + (ajuste?.giro || 0)) });
  }
  const minX = Math.min(...lugares.map((l) => l.dx));
  const minY = Math.min(...lugares.map((l) => l.dy));
  for (const l of lugares) { l.dx -= minX; l.dy -= minY; }
  return { ancho: Math.max(...lugares.map((l) => l.dx)) + 1,
    alto: Math.max(...lugares.map((l) => l.dy)) + 1, tablero: null, lugares, libre: true };
}

const geometriaInicial = () => ({ tipo: 'recta', separacion: 1.5, separacionFilas: 1.5,
  radio: 8, apertura: 90, orientacion: 'fila', anguloButacas: 0 });

function cambiarGeometriaBloque(plano, sala, id, valores) {
  const bloque = plano.bloquesFilas.find((p) => p.id === id);
  if (!bloque) return { motivo: 'elige un bloque de filas' };
  const geometria = { ...geometriaInicial(), ...bloque.geometria, ...valores.geometria };
  const nuevo = { ...bloque, geometria, giro: normalizarAngulo(valores.giro ?? bloque.giro ?? 0),
    x: valores.x ?? bloque.x, y: valores.y ?? bloque.y };
  const motivo = motivoGeometria(nuevo) || motivoNoCabe(sala, celdasOcupadas(id), nuevo);
  if (motivo) return { motivo };
  const copia = copiarPlano(plano);
  copia.bloquesFilas = copia.bloquesFilas.map((p) => p.id === id ? nuevo : p);
  return copia;
}

function ajustarLugar(plano, sala, id, valores) {
  const b = butacas.find((p) => p.id === id && p.nivel === sala.nivel);
  if (!b?.bloque) return { motivo: 'elige una butaca de un bloque libre' };
  const bloque = plano.bloquesFilas.find((p) => p.id === b.bloque);
  if (!bloque?.geometria) return { motivo: 'activa primero la geometría libre del bloque' };
  if (![valores.dx, valores.dy, valores.giro].every((v) => Number.isFinite(v) && Math.abs(v) <= 360)) return { motivo: 'ajustes fuera de rango' };
  const ajustes = JSON.parse(JSON.stringify(bloque.ajustes || {}));
  ajustes[(b.filaLocal + 1) + '-' + b.numeroLocal] = { id, ...valores };
  const nuevo = { ...bloque, ajustes };
  const motivo = motivoNoCabe(sala, celdasOcupadas(b.bloque), nuevo);
  if (motivo) return { motivo };
  const copia = copiarPlano(plano);
  copia.bloquesFilas = copia.bloquesFilas.map((p) => p.id === b.bloque ? nuevo : p);
  return copia;
}

function motivoGeometria(p) {
  const g = p.geometria;
  if (!g || !['recta', 'arco'].includes(g.tipo) || !['fila', 'escenario', 'manual'].includes(g.orientacion) ||
      ![p.giro, p.x, p.y, g.separacion, g.separacionFilas, g.radio, g.apertura, g.anguloButacas].every(Number.isFinite) ||
      p.giro < 0 || p.giro >= 360 || g.separacion < 1 || g.separacion > 10 ||
      g.separacionFilas < 1 || g.separacionFilas > 10 || g.radio < 1 || g.radio > 300 ||
      g.apertura < 1 || g.apertura > 330 || Math.abs(g.anguloButacas) > 360) return 'geometría de filas inválida';
  return null;
}

// En una curva la siguiente butaca puede estar a la izquierda en coordenadas.
function vecinoDeLugar(lista, origen, dx, dy) {
  const visibles = lista.filter((b) => b.id !== origen.id && b.nivel === origen.nivel);
  if (origen.libre) {
    const local = visibles.find((b) => b.bloque === origen.bloque && b.filaLocal === origen.filaLocal + dy && b.numeroLocal === origen.numeroLocal + dx);
    if (local) return local;
  }
  const candidatas = visibles.filter((b) => dx ? Math.sign(b.x - origen.x) === dx &&
    (origen.libre || b.libre || Math.abs(b.y - origen.y) < .001) : Math.sign(b.y - origen.y) === dy);
  return candidatas.reduce((mejor, b) => {
    const d = Math.abs(b.x - origen.x) + Math.abs(b.y - origen.y) * 1.5;
    return d < mejor.d ? { b, d } : mejor;
  }, { b:null, d:Infinity }).b;
}

// La huella de cualquier pieza: mesa, bloque de filas, forma, butaca suelta o escenario.
const huellaDe = (pieza) => (esEscenario(pieza) || esForma(pieza)
  ? { ancho: pieza.ancho, alto: pieza.alto, tablero: null, lugares: [] }
  : esButacaSuelta(pieza)
  ? { ancho: 1, alto: 1, tablero: null, lugares: [{ dx: 0, dy: 0, mira: (MIRA_ESCENARIO + (pieza.giro || 0)) % 360 }] }
  : esBloqueFilas(pieza) ? geometriaBloqueFilas(pieza)
  : esMesaRedonda(pieza) ? geometriaMesaRedonda(pieza) : geometriaMesa(pieza));

// ---------------------------------------------------------------------------
// Formas: pista de baile y barra.
//
// Rectangulos con nombre que ocupan sus celdas (nada se les pone encima) y no
// tienen lugares: { id: 'P1', tipo: 'forma', forma, x, y, ancho, alto, nombre? }.
// Se mueven, giran (intercambian ancho y alto), cambian de tamaño y se duplican.
// Pueden cruzar pasillos.
// ---------------------------------------------------------------------------
const FORMAS = {
  pista: { nombre: 'Pista de baile', ancho: 4, alto: 4 },
  barra: { nombre: 'Barra', ancho: 4, alto: 1 },
};
const FORMA_ANCHO_MAXIMO = 40;
const FORMA_ALTO_MAXIMO = 20;
const formas = [];   // {id, tipo: 'forma', forma, x, y, ancho, alto, nombre, nombrePropio, geo}
const esForma = (pieza) => Boolean(pieza) && pieza.tipo === 'forma';
const esFormaConocida = (forma) => Object.prototype.hasOwnProperty.call(FORMAS, forma);

function agregarForma(config) {
  const nombre = config.nombre || FORMAS[config.forma].nombre + ' ' + config.id.slice(1);
  formas.push({ ...config, nombre, nombrePropio: config.nombre || null, geo: huellaDe(config) });
  muebles.push({ tipo: 'forma', forma: config.forma, pieza: config.id, x: config.x, y: config.y,
                 w: config.ancho, h: config.alto, texto: nombre });
}

function cambiarTamanoForma(f, dAncho, dAlto) {
  const ancho = f.ancho + dAncho, alto = f.alto + dAlto;
  if (ancho < 1 || ancho > FORMA_ANCHO_MAXIMO || alto < 1 || alto > FORMA_ALTO_MAXIMO) return null;
  return { ...f, ancho, alto };
}

const configDeForma = ({ id, forma, x, y, ancho, alto, nombrePropio }) =>
  ({ id, tipo: 'forma', forma, x, y, ancho, alto, ...(nombrePropio ? { nombre: nombrePropio } : {}) });

// ---------------------------------------------------------------------------
// Butacas sueltas.
//
// Una sola butaca que se coloca en cualquier hueco: { id: 'B1', tipo: 'butaca', x,
// y, zona, giro }. Su id de butaca es el de la pieza (B1). Se numera con las demas
// butacas de su zona, por altura y de izquierda a derecha, mire hacia donde mire.
// ---------------------------------------------------------------------------
const butacasSueltas = [];   // {id, tipo: 'butaca', x, y, zona, giro, nombre, geo}
const esButacaSuelta = (pieza) => Boolean(pieza) && pieza.tipo === 'butaca';

function agregarButacaSuelta(config, zona = config.zona) {
  const geo = huellaDe(config);
  butacasSueltas.push({ ...config, nombre: 'Butaca suelta ' + config.id.slice(1), zonaEfectiva: zona, geo });
  butacas.push({ id: config.id, fila: 'A', numero: 1, suelta: config.id, x: config.x, y: config.y,
                 mira: geo.lugares[0].mira, zona, grupo: null, estado: 'libre' });
}

const configDeButaca = ({ id, x, y, zona, giro }) => ({ id, tipo: 'butaca', x, y, giro, ...(zona ? { zona } : {}) });

function agregarBloqueFilas(config, zona = config.zona) {
  const geo = geometriaBloqueFilas(config);
  const nombre = config.nombre || 'Bloque ' + config.id.slice(1);
  bloquesFilas.push({ ...config, nombre, nombrePropio: config.nombre || null, zonaEfectiva: zona, geo });
  for (const l of geo.lugares) {
    butacas.push({
      id: config.id + '-' + (l.fila + 1) + '-' + (l.columna + 1),
      fila: LETRAS[l.fila], numero: l.columna + 1, seccion: nombre,
      bloque: config.id, filaLocal: l.fila, numeroLocal: l.columna + 1,
      x: config.x + l.dx, y: config.y + l.dy, mira: l.mira, libre: Boolean(config.geometria),
      zona, grupo: null, estado: 'libre',
    });
  }
}

// ---------------------------------------------------------------------------
// El escenario.
//
// Es una pieza: { x, y, ancho, alto } en celdas, que se mueve y cambia de tamaño
// como una mesa. Por defecto ocupa la franja de la banda «escenario» a todo el
// ancho de la sala. Las filas miran hacia el y la numeracion se mide desde el.
// ---------------------------------------------------------------------------
// Un escenario tiene que poder cruzar la sala entera, asi que va con ANCHO_MAXIMO.
const ESCENARIO_ANCHO_MAXIMO = ANCHO_MAXIMO;
const ESCENARIO_ALTO_MAXIMO = 10;
// Es opcional: un plano con 'escenario: null' no lo tiene ('ausente'). Sin escenario,
// su centro queda infinitamente arriba: las filas miran hacia arriba, la fila A es
// la de mas arriba de cada zona y los bloques nuevos no se giran.
const escenario = { id: 'escenario', tipo: 'escenario', nombre: 'Escenario', x: 1, y: 0, ancho: 1, alto: 2, ausente: false };
const esEscenario = (pieza) => Boolean(pieza) && pieza.tipo === 'escenario';
const centroDelEscenario = () => (escenario.ausente ? { x: 0, y: -Infinity }
  : { x: escenario.x + escenario.ancho / 2, y: escenario.y + escenario.alto / 2 });

// Hacia donde miran las butacas de una fila en la altura y: arriba si el escenario
// esta por encima (o a su altura), abajo si esta por debajo.
const miraHaciaEscenario = (y) => (centroDelEscenario().y > y + 1 ? MIRA_ABAJO : MIRA_ESCENARIO);

// Si una butaca mira al escenario de frente: su giro es vertical y apunta hacia el.
// Las que miran de lado (90 o 270) o de espaldas forman filas fisicas
// independientes, pero toman letras de la misma secuencia de su zona.
function miraDeFrente(butaca) {
  const centro = centroDelEscenario().y;
  if (butaca.mira === MIRA_ESCENARIO) return centro <= butaca.y + 0.5;
  if (butaca.mira === MIRA_ABAJO) return centro > butaca.y + 0.5;
  return false;
}

// Giro con el que un bloque nuevo en (x, y) mira hacia el escenario.
function giroHaciaEscenario(x, y) {
  const c = centroDelEscenario();
  const dx = c.x - x, dy = c.y - y;
  if (Math.abs(dy) >= Math.abs(dx)) return dy <= 0 ? 0 : 180;
  return dx > 0 ? 90 : 270;
}

// Gira el escenario 90 grados sobre su centro: intercambia ancho y alto. Con el
// mismo redondeo que las mesas, girar dos veces lo deja donde estaba.
function girarEscenario(e) {
  const despues = { ...e, ancho: e.alto, alto: e.ancho };
  const redondear = despues.alto > despues.ancho ? Math.floor : Math.ceil;
  return {
    ...despues,
    x: redondear(e.x + (e.ancho - despues.ancho) / 2),
    y: redondear(e.y + (e.alto - despues.alto) / 2),
  };
}

// Cambia el ancho o el alto del escenario desde su esquina superior izquierda.
function cambiarTamanoEscenario(e, dAncho, dAlto) {
  const ancho = e.ancho + dAncho, alto = e.alto + dAlto;
  if (ancho < 1 || ancho > ESCENARIO_ANCHO_MAXIMO || alto < 1 || alto > ESCENARIO_ALTO_MAXIMO) return null;
  return { ...e, ancho, alto };
}

// Letra de la fila n (0 = A). Despues de la Z siguen AA, AB... ZZ, AAA: como las
// columnas de una hoja de calculo, sin limite de filas.
function letraDeFila(n) {
  let letras = '';
  for (let k = n + 1; k > 0; k = Math.floor((k - 1) / LETRAS.length)) letras = LETRAS[(k - 1) % LETRAS.length] + letras;
  return letras;
}

// La etiqueta visible de las butacas de fila, como en un teatro:
// - Las que miran al escenario de frente (las bandas siempre; los bloques cuyo giro
//   apunta hacia el) se numeran por zona. En cada zona, la fila mas cercana al
//   escenario es la A; todas las butacas de esa zona a esa altura, de cualquier
//   banda o bloque, se numeran de izquierda a derecha: A1-A5 y A6-A7.
// - Las de un bloque que no mira al escenario de frente (girado de lado o de
//   espaldas) forman filas fisicas distintas y toman letra de la zona.
function numerarFilas(listaNivel = butacas, afectadas = null, cambios = null) {
  const porZona = new Map();
  const centro = centroDelEscenario().y;
  for (const b of listaNivel) {
    if (b.grupo || (afectadas && !afectadas.has(b.zona))) continue;
    if (!porZona.has(b.zona)) porZona.set(b.zona, new Map());
    // Las filas laterales o de espaldas no comparten letra con una fila horizontal
    // que pasa por la misma altura. El id del bloque solo separa sus filas fisicas.
    const clave = b.bloque && (b.libre || !miraDeFrente(b)) ? b.bloque + ':' + b.filaLocal : 'y:' + b.y;
    const filas = porZona.get(b.zona);
    if (!filas.has(clave)) filas.set(clave, []);
    filas.get(clave).push(b);
  }
  for (const [zona, filas] of porZona) {
    const distancia = (y) => centro === -Infinity ? y : Math.abs(y + 0.5 - centro);
    const grupos = [...filas.values()].map((lista) => ({
      lista,
      primera: lista.reduce((b, actual) => actual.y < b.y ||
        (actual.y === b.y && actual.x < b.x) ? actual : b),
    })).sort((a, c) => distancia(a.primera.y) - distancia(c.primera.y) ||
      a.primera.y - c.primera.y || a.primera.x - c.primera.x ||
      a.primera.id.localeCompare(c.primera.id));
    grupos.forEach(({ lista }, i) => {
      lista.sort((a, c) => a.bloque && !miraDeFrente(a) ? a.numeroLocal - c.numeroLocal
        : a.x - c.x || a.id.localeCompare(c.id));
      const fila = letraDeFila(i);
      const seccion = zonas[zona].nombre;
      lista.forEach((b, k) => {
        if (b.fila === fila && b.numero === k + 1 && b.seccion === seccion) return;
        Object.assign(b, { fila, numero: k + 1, seccion });
        cambios?.add(b);
      });
    });
  }
  // Los rotulos de las bandas muestran la letra de su zona: la de la primera butaca de
  // cada (banda, fila local), indexada una vez. Map anidado y no clave de texto, para
  // no confundir una butaca sin banda (undefined) con una banda llamada «undefined».
  const primeraDeFila = new Map();
  for (const b of listaNivel) {
    if (!primeraDeFila.has(b.banda)) primeraDeFila.set(b.banda, new Map());
    const filas = primeraDeFila.get(b.banda);
    if (!filas.has(b.filaLocal)) filas.set(b.filaLocal, b);
  }
  for (const m of muebles) {
    if (m.tipo !== 'rotulo') continue;
    const butaca = primeraDeFila.get(m.banda)?.get(m.filaLocal);
    if (butaca) m.texto = butaca.fila;
  }
}

// El numero visible de mesa depende de su zona y posicion; M... sigue siendo el id.
function numerarMesas() {
  const porZona = new Map();
  const lugares = new Map();
  const tablero = new Map(muebles.filter((m) => m.mesa).map((m) => [m.mesa, m]));
  for (const b of butacas) if (b.grupo) {
    if (!lugares.has(b.grupo.id)) lugares.set(b.grupo.id, []);
    lugares.get(b.grupo.id).push(b);
  }
  for (const mesa of mesas) {
    if (!porZona.has(mesa.zonaEfectiva)) porZona.set(mesa.zonaEfectiva, []);
    porZona.get(mesa.zonaEfectiva).push(mesa);
  }
  for (const lista of porZona.values()) {
    lista.sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id, 'es', { numeric: true }));
    lista.forEach((mesa, i) => {
      mesa.numeroVisible = i + 1;
      mesa.nombre = 'Mesa ' + mesa.numeroVisible;
      const mueble = tablero.get(mesa.id);
      if (mueble) {
        mueble.texto = mesa.nombre;
        mueble.numero = String(mesa.numeroVisible);
      }
      for (const b of lugares.get(mesa.id) || []) {
        b.grupo.nombre = mesa.nombre;
        b.numeroMesa = mesa.numeroVisible;
      }
    });
  }
}

// Posicion automatica: en cada banda de mesas, 'filasDeMesas' filas de tres mesas
// de estilo «lados», cada cuatro filas de rejilla empezando en la tercera. Los ids
// siguen el orden de lectura: M1, M2, M3 en la primera fila, M4... en la segunda.
function mesasAutomaticas(sala) {
  const lista = [];
  const base = { ...ESTILOS.lados, giro: 0 };
  for (const banda of hojasDe(sala.bandas)) {
    if (banda.tipo !== 'mesas') continue;
    const desde = banda.x || 1, hasta = desde + (banda.anchoOcupado || sala.ancho);
    const bloques = sala.bloques.map((b) => b.filter((c) => c >= desde && c < hasta)).filter((b) => b.length);
    const arranques = repartirMesas({ bloques }, 3);
    for (let k = 0; k < (banda.filasDeMesas || 0); k++) {
      const y = banda.y + 2 + 4 * k;
      if (y + geometriaMesa(base).alto > banda.y + banda.alto) break;
      for (const x of arranques) lista.push({ id: 'M' + (lista.length + 1), x, y, ...base });
    }
  }
  return lista;
}

// El nombre de cada banda como subtitulo del plano, sin pisar butacas:
// - Las de la sala (filas, mesas, franjas), en el margen izquierdo, a la altura de
//   su primera fila. 'x' y 'w' reservan su ancho aproximado para el encuadre.
// - Las verticales y las bandas de dentro, en su borde superior. La primera banda
//   de una vertical empieza en el mismo borde: comparten subtitulo («Vertical 1 ·
//   General 2»), que al editarse lleva a la banda.
const ANCHO_LETRA_SUBTITULO = 2.2;   // unidades del viewBox por caracter, aproximado
function agregarSubtitulos(bandas) {
  for (const banda of bandas) {
    if (banda.tipo === 'escenario') continue;
    const w = Math.ceil((banda.nombre.length * ANCHO_LETRA_SUBTITULO + 3) / PASO);
    muebles.push({ tipo: 'subtitulo', lugar: 'margen', banda: banda.id, texto: banda.nombre, x: -w, y: banda.y, w, h: 1 });
    for (const v of banda.verticales || []) {
      const [primera, ...resto] = v.bandas;
      muebles.push({ tipo: 'subtitulo', lugar: 'borde', banda: primera ? primera.id : v.id, vertical: v.id,
                     texto: v.nombre + (primera ? ' · ' + primera.nombre : ''), x: v.x, y: v.y });
      for (const b of resto) {
        muebles.push({ tipo: 'subtitulo', lugar: 'borde', banda: b.id, texto: b.nombre, x: b.x, y: b.y });
      }
    }
  }
}

// 'tipo' es la clave de TIPOS_DE_SALA o directamente una definicion. 'plano' es
// lo que guarda el editor para ese tipo: { bandas, mesas, bloquesFilas, bloqueadas,
// distribucion, siguiente, siguienteBanda, siguienteBloque }. Sin plano, se usan las bandas del tipo y sus mesas (las
// guardadas si es un mapa, las automaticas si es una plantilla).
const CAMPOS_DE_NIVEL = ['distribucion', 'bandas', 'mesas', 'bloquesFilas', 'formas', 'butacasSueltas', 'escenario', 'lienzo', 'regionesLibres', 'hoja'];
const copiarDatos = (dato) => JSON.parse(JSON.stringify(dato));
const geometriaDeNivel = (plano) => copiarDatos(Object.fromEntries(CAMPOS_DE_NIVEL.filter((k) => plano[k] !== undefined).map((k) => [k, plano[k]])));
const nivelesDe = (plano) => plano.niveles || [{ id: 'n1', nombre: 'Planta baja' }];
const ESTILOS_ASIENTO = ['clasico', 'amplio', 'moderno'];
const estiloDeNivel = n => n.estiloAsiento ?? (n.siluetaAmplia || n.butacasNumeradas ? 'amplio' : 'clasico');
let nivelGenerado = 'n1';
const butacasVisibles = () => butacas.filter((b) => !b.nivel || b.nivel === nivelGenerado);

// La vista no cambia el documento: al guardar se vuelve siempre al primer nivel.
function cambiarNivelPlano(plano, id) {
  const niveles = copiarDatos(nivelesDe(plano));
  if (!niveles.some((n) => n.id === id)) return { motivo: 'nivel desconocido' };
  const actual = plano.nivelEnEdicion || niveles[0].id;
  if (actual === id) return { ...copiarPlano(plano), niveles, nivelEnEdicion: id };
  niveles.find((n) => n.id === actual).plano = geometriaDeNivel(plano);
  const destino = niveles.find((n) => n.id === id);
  const nuevo = copiarPlano(plano);
  for (const k of CAMPOS_DE_NIVEL) delete nuevo[k];
  Object.assign(nuevo, destino.plano);
  delete destino.plano;
  return { ...nuevo, niveles, nivelEnEdicion: id };
}

function agregarNivel(plano, nombre) {
  const niveles = nivelesDe(plano);
  if (niveles.length >= 12 || typeof nombre !== 'string' || !nombre.trim() || nombre.trim().length > 40) return { motivo: 'nombre de nivel inválido o límite de 12 niveles' };
  if (niveles.some((n) => n.nombre.toLocaleUpperCase('es') === nombre.trim().toLocaleUpperCase('es'))) return { motivo: 'ese nombre de nivel ya existe' };
  const nuevo = copiarPlano(plano);
  nuevo.niveles = copiarDatos(niveles);
  const id = 'n' + (nuevo.siguienteNivel || 2);
  nuevo.siguienteNivel = (nuevo.siguienteNivel || 2) + 1;
  const banda = 'banda' + nuevo.siguienteBanda++;
  const origen = niveles.find(n => n.id === plano.nivelEnEdicion) || niveles[0];
  nuevo.niveles.push({ id, nombre: nombre.trim(), estiloAsiento: estiloDeNivel(origen), plano: { lienzo: true, distribucion: { bloques: [30], pasillos: [] },
    bandas: [{ id: banda, tipo: 'espacio', alto: 30 }], mesas: [], bloquesFilas: [], formas: [], butacasSueltas: [], escenario: null, regionesLibres: [] } });
  return cambiarNivelPlano(nuevo, id);
}

function renombrarNivel(plano, id, nombre) {
  if (!nivelesDe(plano).some((n) => n.id === id)) return { motivo: 'nivel desconocido' };
  if (typeof nombre !== 'string' || !nombre.trim() || nombre.trim().length > 40 || nivelesDe(plano).some((n) => n.id !== id && n.nombre.toLocaleUpperCase('es') === nombre.trim().toLocaleUpperCase('es'))) return { motivo: 'nombre de nivel inválido o repetido' };
  const nuevo = copiarPlano(plano);
  nuevo.niveles = copiarDatos(nivelesDe(plano)).map((n) => n.id === id ? { ...n, nombre: nombre.trim() } : n);
  return nuevo;
}
function mostrarButacasNumeradas(plano, id, mostrar) {
  if (typeof mostrar !== 'boolean' || !nivelesDe(plano).some((n) => n.id === id)) return { motivo: 'nivel u opción inválidos' };
  if (plano.revisionFisica?.estado === 'publicada') return { motivo: 'Crea un borrador antes de cambiar la presentación del nivel.' };
  const nuevo = copiarPlano(plano);
  nuevo.niveles ??= nivelesDe(plano);
  const nivel = nuevo.niveles.find((n) => n.id === id);
  // En mapas antiguos la etiqueta implicaba la silueta amplia. Fijar la
  // forma antes de cambiar la etiqueta evita cambiar ambas a la vez.
  nivel.estiloAsiento = estiloDeNivel(nivel);
  delete nivel.siluetaAmplia;
  if (mostrar) nivel.butacasNumeradas = true;
  else delete nivel.butacasNumeradas;
  return nuevo;
}
function cambiarEstiloAsiento(plano, id, estilo, todos = false) {
  if (!ESTILOS_ASIENTO.includes(estilo) || typeof todos !== 'boolean' || !nivelesDe(plano).some(n => n.id === id)) return { motivo: 'nivel o estilo de asiento inválidos' };
  if (plano.revisionFisica?.estado === 'publicada') return { motivo: 'Crea un borrador antes de cambiar la presentación del nivel.' };
  const nuevo = copiarPlano(plano);
  nuevo.niveles ??= nivelesDe(plano);
  for (const nivel of nuevo.niveles) {
    if (!todos && nivel.id !== id) continue;
    if (estiloDeNivel(nivel) === estilo) continue;
    nivel.estiloAsiento = estilo;
    delete nivel.siluetaAmplia;
  }
  return nuevo;
}
function eliminarNivel(plano, id) {
  const niveles = nivelesDe(plano);
  if (!niveles.some((n) => n.id === id)) return { motivo: 'nivel desconocido' };
  if (niveles.length === 1) return { motivo: 'el recinto necesita al menos un nivel' };
  const otro = niveles.find((n) => n.id !== id);
  const nuevo = cambiarNivelPlano(plano, otro.id);
  nuevo.niveles = nuevo.niveles.filter((n) => n.id !== id);
  for (const t of Object.values(TIPOS_FISICOS)) {
    nuevo.entidadesRetiradas.push(...nuevo[t.lista].filter((e) => e.nivel === id).map((e) => e.id));
    nuevo[t.lista] = nuevo[t.lista].filter((e) => e.nivel !== id);
  }
  return nuevo;
}

function generarPlano(tipo, plano = null) {
  const definicion = typeof tipo === 'string' ? TIPOS_DE_SALA[tipo] : tipo;
  const dato = plano || definicion;
  const niveles = nivelesDe(dato);
  const activo = dato.nivelEnEdicion || niveles[0].id;
  const lista = [];
  let sala;
  for (const n of [...niveles.filter((n) => n.id !== activo), niveles.find((n) => n.id === activo)]) {
    const local = n.id === activo ? dato : { ...dato, ...n.plano, hoja: n.plano?.hoja, lienzo: n.plano?.lienzo };
    nivelGenerado = n.id;
    sala = generarPlanoNivel(definicion, n.id === activo && !plano ? null : local);
    sala.nivel = n.id;
    sala.niveles = niveles.map(({ id, nombre }) => ({ id, nombre }));
    sala.estiloAsiento = estiloDeNivel(n);
    for (const b of butacas) {
      b.nivel = n.id; b.nombreNivel = n.nombre;
      b.butacaNumerada = n.butacasNumeradas === true;
      b.estiloAsiento = sala.estiloAsiento;
    }
    if (niveles.length > 1 || bloquesFilas.some((p) => p.geometria)) {
      const fallo = primeraPiezaQueNoCabe(sala);
      if (fallo) sala.errorDeGeometria = fallo;
    }
    lista.push(...butacas);
  }
  butacas.length = 0; butacas.push(...lista);
  aplicarEstructuraFisica(dato);
  nivelGenerado = activo;
  sala.datosNiveles = { ...datosHoja(dato), niveles: copiarDatos(niveles), nivelEnEdicion: activo,
    siguienteNivel: dato.siguienteNivel || 2, siguienteRegion: dato.siguienteRegion || 1,
    regionesLibres: copiarDatos(dato.regionesLibres || []) };
  sala.registroFisico = { ...(sala.registroFisico || {}), ...estructuraFisicaDe(dato) };
  return sala;
}

function generarPlanoNivel(tipo, plano = null) {
  const definicion = typeof tipo === 'string' ? TIPOS_DE_SALA[tipo] : tipo;
  if (!definicion) throw new Error('Tipo de sala desconocido: ' + tipo);
  butacas.length = 0;
  muebles.length = 0;
  mesas.length = 0;
  bloquesFilas.length = 0;
  formas.length = 0;
  butacasSueltas.length = 0;
  // Columnas: la distribucion editada, la de un mapa guardado o la de la plantilla.
  const sala = rejillaDeBloques((plano && plano.distribucion) || definicion.distribucion ||
                                distribucionDePasillos(definicion.pasillos));

  // Zonas: las del plano, las del mapa o las de siempre. Antes de disponer las bandas,
  // que toman de ellas su nombre por defecto.
  const listaDeZonas = (plano && plano.zonas) || definicion.zonas || ZONAS_POR_DEFECTO;
  usarZonas(listaDeZonas);

  // Las bandas se apilan: cada una empieza donde acaba la anterior. Las que no
  // traen nombre toman el de su zona, numerado si se repite: General, General 2.
  // Una franja dividida reparte su ancho en bandas verticales (ver disponerBandas).
  const disposicion = disponerBandas((plano && plano.bandas) || definicion.bandas, sala.ancho);
  sala.bandas = disposicion.colocadas;
  sala.regiones = disposicion.regiones;
  sala.alto = disposicion.alto;
  sala.errorDeBandas = disposicion.error;
  for (const banda of hojasDe(sala.bandas)) {
    if (banda.tipo === 'filas') agregarFilas(banda, columnasDeBanda(sala, banda), sala.ancho);
    if (banda.tipo === 'espacio' && banda.guias) agregarGuias(banda, sala.ancho);
  }
  sala.lienzo = Boolean((plano || definicion).lienzo);
  // La distribucion sigue definiendo filas, pasillos y escenario automaticos.
  sala.hoja = datosHoja(plano || definicion).hoja || { ancho: sala.ancho, alto: sala.alto };
  if (sala.ancho > sala.hoja.ancho || sala.alto > sala.hoja.alto) {
    sala.errorDeBandas ||= 'las bandas necesitan ' + sala.ancho + ' × ' + sala.alto + ' celdas. Amplía primero la hoja';
  }
  agregarSubtitulos(sala.bandas);

  // El escenario: el del plano o el del mapa; si no dicen nada, la franja de la
  // banda «escenario» a todo el ancho de la sala. 'null' es que no hay escenario.
  const franja = sala.bandas.find((b) => b.tipo === 'escenario');
  const configEscenario = plano && plano.escenario !== undefined ? plano.escenario : definicion.escenario;
  Object.assign(escenario, { x: 1, y: franja ? franja.y : 0, ancho: sala.ancho, alto: franja ? franja.alto : 2 },
                configEscenario || {}, { ausente: configEscenario === null });
  sala.escenarioPorDefecto = configEscenario === undefined;
  // Se dibuja con algo de aire abajo: con 2 celdas de alto, 1,2 de rectangulo.
  if (!escenario.ausente) {
    muebles.push({ tipo: 'escenario', x: escenario.x, y: escenario.y, w: escenario.ancho,
                   h: Math.max(0.8, escenario.alto - 0.8) });
  }
  escenario.geo = huellaDe(escenario);
  // Las filas de las bandas miran hacia donde este el escenario.
  for (const b of butacas) if (b.banda) b.mira = miraHaciaEscenario(b.y);

  // La zona fisica de una pieza: la propia si la lleva, la de la banda que la
  // contiene, o la de las filas como ultimo recurso (una pieza fuera de toda zona; el
  // editor obliga a elegirle una, ver zonasObligatorias).
  const respaldo = zonaParaFilas(listaDeZonas);
  const zonaDePieza = (config) => (zonas[config.zona] && config.zona) ||
    (plano?.regionesLibres || []).find((r) => r.id === config.region)?.zona ||
    zonaEnCelda(sala, config.x, config.y) || respaldo;

  const ocupadasDeMesas = definicion.mesasOcupadas || {};
  for (const config of plano ? plano.mesas : definicion.mesas || mesasAutomaticas(sala)) {
    agregarMesa(config, ocupadasDeMesas[config.id], zonaDePieza(config));
  }
  for (const config of (plano && plano.bloquesFilas) || definicion.bloquesFilas || []) {
    agregarBloqueFilas(config, zonaDePieza(config));
  }
  const porBloque = new Map(bloquesFilas.map((p) => [p.id, p]));
  for (const b of butacas) if (b.bloque) {
    const p = porBloque.get(b.bloque);
    if (p.geometria?.orientacion === 'escenario' && !escenario.ausente) {
      const centro = centroDelEscenario();
      const ajuste = p.ajustes?.[(b.filaLocal + 1) + '-' + b.numeroLocal];
      b.mira = normalizarAngulo(MIRA_ESCENARIO + Math.atan2(centro.x - b.x - .5, b.y + .5 - centro.y) * 180 / Math.PI + (ajuste?.giro || 0));
    }
  }
  for (const config of (plano && plano.formas) || definicion.formas || []) agregarForma(config);
  for (const config of (plano && plano.butacasSueltas) || definicion.butacasSueltas || []) {
    agregarButacaSuelta(config, zonaDePieza(config));
  }

  // Identidad fisica resuelta, antes de aplicar estados por ID.
  for (const b of butacas) b.zonaOriginal = b.zona;
  aplicarIdentidadFisica(plano || definicion);
  // Bloqueadas: la lista del plano o del mapa manda; si no hay, las de las bandas.
  const bloqueadas = new Set((plano && plano.bloqueadas) || definicion.bloqueadas ||
                             idsBloqueadosPorBandas(sala));
  for (const b of butacas) if (bloqueadas.has(b.id)) b.estado = 'bloqueada';
  const lugaresPorMesa = agruparLugaresPorGrupo(butacas);
  for (const mesa of mesas.filter((m) => m.completa)) {
    const lugares = lugaresPorMesa.get(mesa.id) || [];
    if (lugares.some((b) => b.estado === 'ocupada')) {
      for (const b of lugares) if (b.estado === 'libre') b.estado = 'ocupada';
    }
  }
  // La zona pintada determina ubicacion fisica y numeracion visible. El precio
  // sigue siendo solo una referencia de previsualizacion hasta integrar tarifas.
  const zonasDeAsiento = (plano && plano.zonasDeAsiento) || definicion.zonasDeAsiento || {};
  for (const b of butacas) {
    const zona = zonasDeAsiento[b.id];
    if ((plano || definicion).identidadFisica?.[b.claveDiseno] || !zona || !zonas[zona] || zona === b.zona) continue;
    b.zona = zona;
  }
  numerarFilas();
  numerarMesas();
  aplicarNumeracionOficial(plano || definicion);
  const fisico = plano || definicion;
  if (fisico.identidadFisica) sala.registroFisico = {
    identidadFisica: fisico.identidadFisica, idsRetirados: fisico.idsRetirados || [],
    zonasDeAsiento: fisico.zonasDeAsiento || {}, zonasFisicasConfirmadas: fisico.zonasFisicasConfirmadas || {},
    siguienteLugar: fisico.siguienteLugar, modoNumeracion: fisico.modoNumeracion, revisionFisica: fisico.revisionFisica,
  };

  // Filas de la rejilla donde puede haber piezas: toda la sala. El escenario
  // ocupa sus celdas, asi que nada se le pone encima.
  sala.filas = { min: 0, max: sala.hoja.alto - 1 };
  return sala;
}

// ---------------------------------------------------------------------------
// Editor: colocar mesas en la rejilla.
//
// La sala se trata como una tabla de celdas. Cada celda esta libre o la ocupa
// algo: una butaca de fila, una mesa (todo su rectangulo) o un pasillo. Una
// mesa cabe en (x, y) si todas las celdas de su huella estan dentro de la sala
// y libres. Las operaciones devuelven una configuracion nueva; no tocan la actual.
// ---------------------------------------------------------------------------
const celda = (x, y) => x + ',' + y;

// Celda -> quien la ocupa, en palabras para el aviso. 'excluir' es la pieza (mesa
// o bloque) que se esta editando: sus propias celdas no le estorban.
// 'excluir' es el id de la pieza que se esta editando o, al mover varias a la vez, un
// Set con todas: las celdas del grupo no se estorban entre ellas porque viajan juntas.
const excluida = (excluir, id) => (excluir instanceof Set ? excluir.has(id) : id === excluir);

function celdasOcupadas(excluir) {
  const ocupadas = new Map();
  for (const b of butacasVisibles()) {
    if ((b.grupo && b.grupo.tipo !== 'palco') || (b.bloque && excluida(excluir, b.bloque)) || (b.suelta && excluida(excluir, b.suelta))) continue;
    ocuparRectangulo(ocupadas, { x: b.x, y: b.y, ancho: 1, alto: 1 }, (b.suelta ? 'la butaca ' + b.fila + b.numero : 'la fila ' + b.fila) + ' de ' + b.seccion, b.bloque || b.suelta);
  }
  for (const m of mesas) {
    if (excluida(excluir, m.id)) continue;
    ocuparRectangulo(ocupadas, { x: m.x, y: m.y, ancho: m.geo.ancho, alto: m.geo.alto }, m.nombre, m.id);
  }
  for (const f of formas) {
    if (excluida(excluir, f.id)) continue;
    ocuparRectangulo(ocupadas, f, f.nombre, f.id);
  }
  if (!excluida(excluir, 'escenario') && !escenario.ausente) {
    ocuparRectangulo(ocupadas, escenario, 'el escenario', 'escenario');
  }
  return ocupadas;
}

const solapanRectangulos = (a, b) => a.x < b.x + b.ancho - 1e-7 && a.x + a.ancho > b.x + 1e-7 &&
  a.y < b.y + b.alto - 1e-7 && a.y + a.alto > b.y + 1e-7;
function celdasDeRectangulo(r) {
  const claves = [];
  for (let y = Math.floor(r.y + 1e-7); y < Math.ceil(r.y + r.alto - 1e-7); y++) {
    for (let x = Math.floor(r.x + 1e-7); x < Math.ceil(r.x + r.ancho - 1e-7); x++) claves.push(celda(x, y));
  }
  return claves;
}
function ocuparRectangulo(ocupadas, r, nombre, propietario) {
  if (!ocupadas.huellas) ocupadas.huellas = new Map();
  const huella = { ...r, nombre, propietario };
  for (const clave of celdasDeRectangulo(r)) {
    ocupadas.set(clave, nombre);
    if (!ocupadas.huellas.has(clave)) ocupadas.huellas.set(clave, []);
    ocupadas.huellas.get(clave).push(huella);
  }
}
function choqueDeRectangulo(ocupadas, r, ignorar = null) {
  for (const clave of celdasDeRectangulo(r)) {
    if (ocupadas.huellas?.has(clave)) {
      const choque = ocupadas.huellas.get(clave).find((a) =>
        (ignorar === null || a.propietario !== ignorar) && solapanRectangulos(r, a));
      if (choque) return choque.nombre;
    } else if (ocupadas.has(clave)) return ocupadas.get(clave);
  }
  return null;
}
function rectangulosDePieza(pieza) {
  const geo = huellaDe(pieza);
  return geo.libre ? geo.lugares.map((l) => ({ x: pieza.x + l.dx, y: pieza.y + l.dy, ancho: 1, alto: 1 }))
    : [{ x: pieza.x, y: pieza.y, ancho: geo.ancho, alto: geo.alto }];
}
function ocuparPieza(ocupadas, pieza, nombre) {
  for (const r of rectangulosDePieza(pieza)) ocuparRectangulo(ocupadas, r, nombre);
}

const anchoUtil = sala => sala.hoja?.ancho ?? sala.ancho;

// Devuelve null si la pieza (una configuracion con x, y) cabe, o el motivo por el
// que no. Una mesa nunca queda partida por un pasillo; un bloque de filas si puede
// ocupar columnas de pasillo: sus pasillos son el espacio que se deja entre bloques.
function motivoNoCabe(sala, ocupadas, pieza, ignorar = null) {
  if (pieza.geometria) {
    const propia = new Map();
    for (const r of rectangulosDePieza(pieza)) {
      if (r.x < 1 - 1e-7 || r.x + r.ancho > anchoUtil(sala) + 1 + 1e-7 || r.y < sala.filas.min - 1e-7 || r.y + r.alto > sala.filas.max + 1 + 1e-7) return 'se sale de la sala';
      if (choqueDeRectangulo(propia, r)) return 'sus butacas se solapan';
      const choque = choqueDeRectangulo(ocupadas, r, ignorar);
      if (choque) return 'choca con ' + choque;
      ocuparRectangulo(propia, r, 'otra butaca');
    }
    return null;
  }
  const { ancho, alto } = huellaDe(pieza);
  // Solo las mesas respetan los pasillos; el resto puede cruzarlos.
  const respetaPasillos = esMesa(pieza);
  for (let dy = 0; dy < alto; dy++) {
    for (let dx = 0; dx < ancho; dx++) {
      const cx = pieza.x + dx, cy = pieza.y + dy;
      if (cx < 1 || cx > anchoUtil(sala) || cy < sala.filas.min || cy > sala.filas.max) {
        return 'se sale de la sala';
      }
      if (respetaPasillos && cx <= sala.ancho && !sala.columnas.includes(cx)) return 'cae sobre un pasillo';
      const quien = choqueDeRectangulo(ocupadas, { x: cx, y: cy, ancho: 1, alto: 1 }, ignorar);
      if (quien) return 'choca con ' + quien;
    }
  }
  return null;
}

const fueraDeSala = (sala, x, y) =>
  x < 1 || x > anchoUtil(sala) || y < sala.filas.min || y > sala.filas.max;

// Para el teclado: el primer sitio donde cabe avanzando en (dx, dy). Salta por
// encima de pasillos y otras mesas, que con el raton se cruzan sin mas.
function buscarHueco(sala, ocupadas, mesa, dx, dy) {
  for (let paso = 1; ; paso++) {
    const x = mesa.x + dx * paso, y = mesa.y + dy * paso;
    if (fueraDeSala(sala, x, y)) return null;
    if (!motivoNoCabe(sala, ocupadas, { ...mesa, x, y })) return { x, y };
  }
}

// Coloca la configuracion en su sitio o, si ahi no cabe, en el mas cercano a
// una celda de distancia (primero en cruz, luego en diagonal). Si se sale por un
// borde (una barra larga girada junto a la pared), prueba tambien metida en la sala.
// Devuelve la configuracion colocada, o { motivo } con la razon del sitio original.
function colocarCerca(sala, ocupadas, mesa) {
  const desplazamientos = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1],
                           [-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [dx, dy] of desplazamientos) {
    const intento = { ...mesa, x: mesa.x + dx, y: mesa.y + dy };
    if (!motivoNoCabe(sala, ocupadas, intento)) return intento;
  }
  const { ancho, alto } = huellaDe(mesa);
  const dentro = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max));
  const metida = { ...mesa, x: dentro(mesa.x, 1, anchoUtil(sala) - ancho + 1),
                   y: dentro(mesa.y, sala.filas.min, sala.filas.max - alto + 1) };
  if ((metida.x !== mesa.x || metida.y !== mesa.y) && !motivoNoCabe(sala, ocupadas, metida)) return metida;
  return { motivo: motivoNoCabe(sala, ocupadas, mesa) };
}

// Gira 90 grados en sentido horario sobre el centro. Si el centro cae entre
// celdas, al quedar en vertical (90 o 270) se redondea hacia abajo y al volver a
// horizontal hacia arriba: cuatro giros dejan la pieza exactamente donde estaba.
function girarPieza(pieza) {
  const antes = huellaDe(pieza);
  const giro = ((pieza.giro || 0) + 90) % 360;
  const despues = huellaDe({ ...pieza, giro });
  const redondear = giro % 180 ? Math.floor : Math.ceil;
  return {
    ...pieza, giro,
    x: redondear(pieza.x + (antes.ancho - despues.ancho) / 2),
    y: redondear(pieza.y + (antes.alto - despues.alto) / 2),
  };
}

// Recoloca un bloque cambiado para que su primera butaca (fila de delante, butaca
// 1) siga en la misma celda: al crecer o encoger, el bloque no se desplaza.
function anclarPrimeraButaca(antes, despues) {
  const primera = (bloque) => huellaDe(bloque).lugares.find((l) => l.fila === 0 && l.columna === 0);
  const a = primera(antes), d = primera(despues);
  return { ...despues, x: antes.x + a.dx - d.dx, y: antes.y + a.dy - d.dy };
}

// Butacas por fila de un bloque: crecen por el final de cada fila.
function cambiarAncho(bloque, delta) {
  const ancho = bloque.ancho + delta;
  if (ancho < 1 || ancho > ANCHO_BLOQUE_MAXIMO) return null;
  return anclarPrimeraButaca(bloque, { ...bloque, ancho });
}

// Filas de un bloque: crecen por detras, lejos del escenario.
function cambiarFilasBloque(bloque, delta) {
  const filas = bloque.filas + delta;
  if (filas < 1 || filas > FILAS_MAXIMAS) return null;
  return anclarPrimeraButaca(bloque, { ...bloque, filas });
}

// Recoloca 'despues' para que su tablero empiece en la misma celda que el de
// 'antes'. Asi alargar, cabeceras y un lado cambian los lugares sin mover la mesa.
function anclarTablero(antes, despues) {
  const a = geometriaMesa(antes).tablero, d = geometriaMesa(despues).tablero;
  return { ...despues, x: antes.x + a.dx - d.dx, y: antes.y + a.dy - d.dy };
}

// Alarga o acorta una celda. El tablero crece desde su primera celda hacia la
// derecha, o hacia abajo si esta en vertical. Devuelve null fuera de los limites.
function cambiarLargo(mesa, delta) {
  const largo = mesa.largo + delta;
  if (largo < 1 || largo > LARGO_MAXIMO) return null;
  return anclarTablero(mesa, { ...mesa, largo });
}

// Pone o quita las cabeceras: la huella crece o encoge una celda por extremo.
const alternarCabeceras = (mesa) => anclarTablero(mesa, { ...mesa, cabeceras: !mesa.cabeceras });

// Pasa de lugares en los dos lados largos a solo uno (se quedan los del sur) o al revés.
const alternarUnLado = (mesa) => anclarTablero(mesa, { ...mesa, unLado: !mesa.unLado });

// Primer sitio libre para una mesa nueva, recorriendo la sala por filas.
function buscarSitioLibre(sala, ocupadas, config) {
  for (let y = sala.filas.min; y <= sala.filas.max; y++) {
    for (let x = 1; x <= anchoUtil(sala); x++) {
      if (!motivoNoCabe(sala, ocupadas, { ...config, x, y })) return { ...config, x, y };
    }
  }
  return null;
}

// Tras cambiar bandas o columnas, la primera pieza (mesa o bloque) que ya no cabe
// (se sale, choca con una fila u otra pieza), o null si todas caben.
function primeraPiezaQueNoCabe(sala) {
  const piezas = [...(escenario.ausente ? [] : [escenario]), ...mesas, ...bloquesFilas, ...formas, ...butacasSueltas];
  if (!piezas.length) return null;
  // Un indice por comprobacion. Conservar el orden de piezas y de huellas en cada celda.
  const ocupadas = celdasOcupadas(null);
  for (const pieza of piezas) {
    const motivo = motivoNoCabe(sala, ocupadas, pieza, pieza.id);
    if (motivo) return { pieza, motivo };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Editor de bandas. Cada operacion recibe el plano y la sala generada desde el
// (con 'y' y 'alto' de cada banda) y devuelve un plano nuevo, o { motivo }.
// Las mesas que quedan debajo de una banda que cambia de alto se desplazan con
// ella; las que estan dentro de una banda que se mueve, viajan con la banda.
// ---------------------------------------------------------------------------
const copiarPlano = (plano) => ({
  ...plano, ...estructuraFisicaDe(plano), bandas: copiarBandas(plano.bandas),
  ...(plano.niveles ? { niveles: copiarDatos(plano.niveles) } : {}),
  ...datosHoja(plano),
  regionesLibres: copiarDatos(plano.regionesLibres || []),
  ...(plano.zonas ? { zonas: copiarZonas(plano.zonas) } : {}),
  ...(plano.zonasDeAsiento ? { zonasDeAsiento: { ...plano.zonasDeAsiento } } : {}),
  ...(plano.zonasFisicasConfirmadas ? { zonasFisicasConfirmadas: { ...plano.zonasFisicasConfirmadas } } : {}),
  ...(plano.identidadFisica ? { identidadFisica: copiarIdentidad(plano) } : {}),
  ...(plano.idsRetirados ? { idsRetirados: [...plano.idsRetirados] } : {}),
  ...(plano.revisionFisica ? { revisionFisica: { ...plano.revisionFisica } } : {}),
  ...Object.fromEntries(LISTAS_DE_PIEZAS.map(({ lista }) => [lista, (plano[lista] || []).map((p) => ({ ...p }))])),
  ...(plano.escenario ? { escenario: { ...plano.escenario } } : {}),   // null (sin escenario) llega con ...plano
});
const piezasDe = (plano) => [...LISTAS_DE_PIEZAS.flatMap(({ lista }) => plano[lista] || []),
                             ...(plano.escenario ? [plano.escenario] : [])];
// Una banda o vertical de una sala ya dispuesta, por id (con nombre, x, y, alto...).
const bandaDe = (sala, id) => { const u = ubicar(sala.bandas, id); return u && u.item; };

// Alto de una banda de filas (sus filas) o de una zona de mesas (su alto).
function redimensionarBanda(plano, sala, id, delta) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  const banda = u.item;
  if (banda.tipo === 'escenario') return { motivo: 'la franja del escenario tiene un alto fijo; cambia el tamaño del escenario en el plano' };
  if (esDivision(banda) || u.esVertical) return { motivo: 'su alto depende de las bandas que tiene dentro' };
  const clave = banda.tipo === 'filas' ? 'filas' : 'alto';
  const valor = banda[clave] + delta;
  const maximo = banda.tipo === 'filas' ? FILAS_MAXIMAS : ALTO_MAXIMO;
  if (valor < 1) return { motivo: 'ya tiene el mínimo' };
  if (valor > maximo) return { motivo: 'ya tiene el máximo (' + maximo + ')' };
  banda[clave] = valor;
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// Sube o baja una banda dentro de su lista (la sala o una vertical), o mueve una
// vertical a izquierda (-1) o derecha (+1) dentro de su franja.
function moverBanda(plano, sala, id, sentido) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  const j = u.indice + sentido;
  if (u.esVertical) {
    if (j < 0 || j >= u.lista.length) {
      return { motivo: sentido < 0 ? 'ya está a la izquierda del todo' : 'ya está a la derecha del todo' };
    }
    // Los anchos se fijan desde lo que ocupan ahora; tras mover, la ultima ocupa el resto.
    const colocadas = bandaDe(sala, u.padre.id).verticales;
    u.lista.forEach((v, i) => { v.ancho = colocadas[i].anchoOcupado; });
    [u.lista[u.indice], u.lista[j]] = [u.lista[j], u.lista[u.indice]];
    delete u.lista.at(-1).ancho;
    return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
  }
  if (j < 0 || j >= u.lista.length || u.lista[j].tipo === 'escenario' || u.item.tipo === 'escenario') {
    return { motivo: sentido < 0 ? 'ya está arriba del todo' : 'ya está abajo del todo' };
  }
  [u.lista[u.indice], u.lista[j]] = [u.lista[j], u.lista[u.indice]];
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// Quita una banda, una vertical o una franja entera, con las piezas que empiezan
// dentro; lo de alrededor se recoloca.
function eliminarBanda(plano, sala, id) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  if (u.item.tipo === 'escenario') return { motivo: 'el escenario no se puede eliminar' };
  if (u.esVertical) {
    if (u.lista.length === 1) return { motivo: 'una franja dividida necesita al menos una banda vertical; elimina la franja' };
    u.lista.splice(u.indice, 1);
    delete u.lista.at(-1).ancho;   // la nueva ultima ocupa el resto
  } else {
    u.lista.splice(u.indice, 1);
  }
  // El catalogo fisico tiene vida propia; eliminar una banda no elimina su zona.
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho, idsDentro(u.item));
}

// Agrega al final de la sala una banda de filas, una zona de mesas, un espacio o una
// franja dividida en dos verticales, cada una con un espacio vacio de 4 filas (sin
// butacas: se llena despues). Los ids no reutilizan los de bandas eliminadas.
// Las bandas nuevas reutilizan zonas existentes. Crear zona es una accion explicita.
function agregarBanda(plano, tipo, anchoSala = ANCHO_SALA) {
  const nuevo = copiarPlano(plano);
  const nuevoId = () => 'banda' + nuevo.siguienteBanda++;
  const banda = nuevaBanda(tipo, nuevoId, anchoSala, zonaParaFilas(zonasDe(nuevo)));
  nuevo.bandas.push(banda);
  return nuevo;
}

function nuevaBanda(tipo, nuevoId, anchoSala, zona = 'general') {
  if (tipo === 'filas') return { id: nuevoId(), tipo: 'filas', zona, filas: 2 };
  if (tipo === 'mesas') return { id: nuevoId(), tipo: 'mesas', alto: 4 };
  if (tipo === 'espacio') return { id: nuevoId(), tipo: 'espacio', alto: 4 };
  const id = nuevoId();
  return {
    id, tipo: 'division',
    verticales: [
      { id: nuevoId(), ancho: Math.max(1, Math.floor(anchoSala / 2)), bandas: [nuevaBanda('espacio', nuevoId)] },
      { id: nuevoId(), bandas: [nuevaBanda('espacio', nuevoId)] },
    ],
  };
}

// Agrega una banda de filas o de mesas al final de una vertical.
function agregarBandaEnVertical(plano, sala, verticalId, tipo) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, verticalId);
  const banda = nuevaBanda(tipo, () => 'banda' + nuevo.siguienteBanda++, sala.ancho, zonaParaFilas(zonasDe(nuevo)));
  u.item.bandas.push(banda);
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// Agrega una vertical a la derecha de una franja: la que era la ultima pasa a
// ocupar la mitad de su ancho y la nueva, el resto.
function agregarVertical(plano, sala, divisionId) {
  const nuevo = copiarPlano(plano);
  const division = ubicar(nuevo.bandas, divisionId).item;
  if (division.verticales.length >= VERTICALES_MAXIMAS) {
    return { motivo: 'ya tiene el máximo de bandas verticales (' + VERTICALES_MAXIMAS + ')' };
  }
  const colocada = bandaDe(sala, divisionId).verticales.at(-1);
  const mitad = Math.floor(colocada.anchoOcupado / 2);
  if (mitad < 1) return { motivo: 'no queda ancho para otra banda vertical' };
  division.verticales.at(-1).ancho = mitad;
  division.verticales.push({ id: 'banda' + nuevo.siguienteBanda++, bandas: [] });
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// Cambia el ancho de una vertical; la ultima absorbe la diferencia.
function cambiarAnchoVertical(plano, sala, verticalId, delta) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, verticalId);
  if (u.indice === u.lista.length - 1) {
    return { motivo: 'la última banda vertical ocupa el resto; cambia el ancho de las demás' };
  }
  const ancho = u.item.ancho + delta;
  const ultima = bandaDe(sala, u.padre.id).verticales.at(-1).anchoOcupado - delta;
  if (ancho < 1) return { motivo: 'ya tiene el mínimo' };
  if (ultima < 1) return { motivo: 'la última banda vertical se quedaría sin ancho' };
  u.item.ancho = ancho;
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// ---------------------------------------------------------------------------
// Tiradores: redimensionar bandas con el raton.
//
// Los botones − / + del panel siguen siendo el camino accesible; esto es la
// comodidad del raton. Hay dos tiradores:
//
// - la **esquina** de una banda con alto propio (un espacio o una zona de mesas),
//   que cambia su alto y, si esta dentro de una vertical que no es la ultima,
//   tambien el ancho de esa vertical: el gesto de la esquina mueve las dos
//   medidas a la vez;
// - el **borde** entre dos verticales, que cambia el ancho de la de su izquierda.
//
// El ancho de una banda nunca es suyo: es el de lo que la contiene. Por eso
// «ensanchar un espacio» es, en realidad, ensanchar su vertical, y un espacio al
// nivel de la sala solo cambia de alto.
// ---------------------------------------------------------------------------
function tiradoresDeSala(sala) {
  const lista = [];
  const recorrer = (bandas, vertical) => {
    for (const b of bandas) {
      if (esDivision(b)) {
        b.verticales.forEach((v, i) => {
          // La ultima vertical ocupa el resto: su ancho no se agarra, se deduce.
          const ultima = i === b.verticales.length - 1;
          if (!ultima) {
            lista.push({ tipo: 'borde', vertical: v.id, banda: null,
                         x: v.x + v.anchoOcupado, y: v.y, alto: v.alto });
          }
          recorrer(v.bandas, ultima ? null : v);
        });
      } else if (tieneAlto(b)) {
        lista.push({ tipo: 'esquina', banda: b.id, vertical: vertical && vertical.id,
                     x: b.x + b.anchoOcupado, y: b.y + b.alto });
      }
    }
  };
  recorrer(sala.bandas, null);
  return lista;
}

// Aplica de una vez las medidas que ha dejado el tirador: el alto de la banda (en
// filas) y el ancho de su vertical (en columnas). Las dos son opcionales, y ninguna
// se escribe si la otra no cabe: o el gesto entero, o nada.
function redimensionarConTirador(plano, sala, { banda, vertical, alto, ancho }) {
  const nuevo = copiarPlano(plano);
  if (alto !== undefined && banda) {
    const u = ubicar(nuevo.bandas, banda);
    if (!u || !tieneAlto(u.item)) return { motivo: 'esa banda no tiene un alto propio' };
    if (alto < 1) return { motivo: 'ya tiene el mínimo' };
    if (alto > ALTO_MAXIMO) return { motivo: 'ya tiene el máximo (' + ALTO_MAXIMO + ')' };
    u.item.alto = alto;
  }
  if (ancho !== undefined && vertical) {
    const u = ubicar(nuevo.bandas, vertical);
    if (!u || !u.esVertical) return { motivo: 'esa banda vertical ya no existe' };
    if (u.indice === u.lista.length - 1) {
      return { motivo: 'la última banda vertical ocupa el resto; cambia el ancho de las demás' };
    }
    if (ancho < 1) return { motivo: 'ya tiene el mínimo' };
    // Lo que le queda a la ultima: el ancho de la franja menos el de las demas.
    const franja = bandaDe(sala, u.padre.id);
    const otras = u.lista.slice(0, -1).reduce((s, v, i) => s + (i === u.indice ? ancho : v.ancho), 0);
    if (franja.anchoOcupado - otras < 1) return { motivo: 'la última banda vertical se quedaría sin ancho' };
    u.item.ancho = ancho;
  }
  return reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
}

// El plano editable de una sala ya generada: bandas y mesas como datos. De cada
// banda se quitan lo calculado al generar (y, nombre por defecto) pero no los
// datos propios: el alto de una zona de mesas SI es un dato, el de las demas no.
// Las bloqueadas pasan a ser una lista de ids: asi se pueden editar una a una.
function planoDesdeSala(tipo, sala) {
  const definicion = { ...(typeof tipo === 'string' ? TIPOS_DE_SALA[tipo] : tipo), ...(sala.registroFisico || {}) };
  // Quita lo calculado al disponer (posicion, alto calculado, nombre por defecto).
  const limpiar = (lista) => lista.map(({ x, y, alto, anchoOcupado, profundidad, altoPila, nombre, nombrePropio,
                                          zona, zonaPropia, bloqueadasAlFinal, verticales, ...banda }) => ({
    ...banda,
    ...(tieneAlto(banda) ? { alto } : {}),
    ...(nombrePropio ? { nombre: nombrePropio } : {}),
    // Solo la zona puesta a mano: la de una zona de mesas sin zona propia se calcula.
    ...(zonaPropia ? { zona: zonaPropia } : {}),
    ...(verticales ? {
      verticales: verticales.map(({ x: _x, y: _y, alto: _a, anchoOcupado: _w, profundidad: _p, altoPila: _h,
                                   nombre: _n, nombrePropio: propioV, zona: _z, zonaPropia: propiaV, bandas, ...v }) => ({
        ...v, ...(propioV ? { nombre: propioV } : {}), ...(propiaV ? { zona: propiaV } : {}), bandas: limpiar(bandas),
      })),
    } : {}),
  }));
  return sincronizarIdentidad({
    ...estructuraFisicaDe(definicion),
    ...(sala.datosNiveles || {}),
    bandas: limpiar(sala.bandas),
    mesas: mesas.map(configDeMesa),
    bloquesFilas: bloquesFilas.map(configDeBloque),
    formas: formas.map(configDeForma),
    butacasSueltas: butacasSueltas.map(configDeButaca),
    escenario: escenario.ausente ? null : configDeEscenario(escenario),
    ...(sala.lienzo ? { lienzo: true } : {}),
    distribucion: distribucionDeSala(sala),
    bloqueadas: butacas.filter((b) => b.estado === 'bloqueada').map((b) => b.id),
    zonasDeAsiento: definicion.identidadFisica ? { ...(definicion.zonasDeAsiento || {}) }
      : Object.fromEntries(butacas.filter((b) => b.zona !== b.zonaOriginal).map((b) => [b.id, b.zona])),
    zonasFisicasConfirmadas: { ...(definicion.zonasFisicasConfirmadas || {}) },
    siguiente: Math.max(definicion.siguiente || 0, ...mesas.map((m) => Number(m.id.slice(1)) + 1), 1),
    siguienteBanda: Math.max(definicion.siguienteBanda || 1, 1),
    siguienteBloque: Math.max(definicion.siguienteBloque || 1, ...bloquesFilas.map((b) => Number(b.id.slice(1)) + 1), 1),
    siguienteForma: Math.max(definicion.siguienteForma || 1, ...formas.map((f) => Number(f.id.slice(1)) + 1), 1),
    siguienteButaca: Math.max(definicion.siguienteButaca || 1, ...butacasSueltas.map((b) => Number(b.id.slice(1)) + 1), 1),
    zonas: Object.entries(zonas).map(([id, datos]) => ({ id, ...datos })),
    ...(definicion.antecedentesComerciales ? { antecedentesComerciales: JSON.parse(JSON.stringify(definicion.antecedentesComerciales)) } : {}),
    siguienteZona: Math.max(definicion.siguienteZona || 1, 1),
    ...(definicion.identidadFisica ? { identidadFisica: copiarIdentidad(definicion), idsRetirados: [...definicion.idsRetirados], siguienteLugar: definicion.siguienteLugar,
      modoNumeracion: definicion.modoNumeracion, revisionFisica: { ...definicion.revisionFisica } } : {}),
  });
}

const configDeEscenario = ({ x, y, ancho, alto }) => ({ x, y, ancho, alto });

// Quita el escenario: las piezas ya no lo rodean ni se numeran desde el.
function quitarEscenario(plano) {
  const nuevo = copiarPlano(plano);
  nuevo.escenario = null;
  return nuevo;
}

// Pone un escenario de 2 filas de alto en el primer hueco libre: a todo el ancho si
// cabe, si no de 8 o de 4 columnas. Usa las celdas de la sala generada desde 'plano'.
function agregarEscenario(plano, sala) {
  const ocupadas = celdasOcupadas(null);
  for (const ancho of [...new Set([anchoUtil(sala), Math.min(8, anchoUtil(sala)), Math.min(4, anchoUtil(sala))])]) {
    const sitio = buscarSitioLibre(sala, ocupadas, { id: 'escenario', tipo: 'escenario', x: 0, y: 0, ancho, alto: 2 });
    if (sitio) {
      const nuevo = copiarPlano(plano);
      nuevo.escenario = configDeEscenario(sitio);
      return nuevo;
    }
  }
  return { motivo: 'no hay un hueco libre de 4 × 2 celdas para el escenario' };
}

// Un unico espacio sin guias ni zona es el fondo del lienzo en blanco.
const espacioRecortable = plano => plano.lienzo && plano.bandas.length === 1 &&
  plano.bandas[0].tipo === 'espacio' && !plano.bandas[0].guias && !plano.bandas[0].zona;

function extremosRegion(r) {
  const esquinas = [rotarPunto(r.ancho, 0, r.giro), rotarPunto(0, r.alto, r.giro), rotarPunto(r.ancho, r.alto, r.giro)];
  const xs = [0, ...esquinas.map(p => p.x)], ys = [0, ...esquinas.map(p => p.y)];
  return { x: r.x + Math.min(...xs), y: r.y + Math.min(...ys),
    derecha: r.x + Math.max(...xs) - 1, abajo: r.y + Math.max(...ys) };
}
function regionFueraDeHoja(r, hoja) {
  const e = extremosRegion(r);
  return e.x < 1 - 1e-7 || e.y < -1e-7 || e.derecha > hoja.ancho + 1e-7 || e.abajo > hoja.alto + 1e-7;
}

// La esquina superior izquierda permanece fija. Medir la huella real incluye
// las correcciones de las filas curvas y el giro de las regiones libres.
function minimoHoja(plano, sala) {
  let ancho = LADO_MINIMO_HOJA, alto = LADO_MINIMO_HOJA;
  function incluir(derecha, abajo) {
    ancho = Math.max(ancho, Math.ceil(derecha - 1e-7));
    alto = Math.max(alto, Math.ceil(abajo - 1e-7));
  }
  if (!espacioRecortable(plano)) incluir(sala.ancho, sala.alto);
  for (const pieza of piezasDe(plano)) {
    const p = pieza === plano.escenario ? { ...pieza, tipo: 'escenario' } : pieza;
    for (const r of rectangulosDePieza(p)) incluir(r.x + r.ancho - 1, r.y + r.alto);
  }
  for (const r of plano.regionesLibres || []) {
    const e = extremosRegion(r);
    incluir(e.derecha, e.abajo);
  }
  return { ancho, alto };
}

function motivoTamanoHoja(plano, minimo, ancho, alto) {
  if (plano.revisionFisica?.estado === 'publicada') return 'crea un borrador para cambiar la hoja';
  if (!ladoDeHojaValido(ancho) || !ladoDeHojaValido(alto)) {
    return 'usa números enteros de ' + LADO_MINIMO_HOJA + ' a ' + LADO_MAXIMO_HOJA + ' por lado';
  }
  if (ancho < minimo.ancho || alto < minimo.alto) {
    return 'el contenido necesita al menos ' + minimo.ancho + ' × ' + minimo.alto + ' celdas';
  }
  if (plano.regionesLibres?.some(r => regionFueraDeHoja(r, { ancho, alto }))) return 'hay una región fuera de la hoja';
  return null;
}

function cambiarTamanoHoja(plano, sala, ancho, alto) {
  const motivo = motivoTamanoHoja(plano, minimoHoja(plano, sala), ancho, alto);
  if (motivo) return { motivo };
  const nuevo = copiarPlano(plano);
  nuevo.hoja = { ancho, alto };
  if (espacioRecortable(plano)) {
    if (ancho < sala.ancho) nuevo.distribucion = { bloques: [ancho], pasillos: [] };
    if (alto < sala.alto) nuevo.bandas[0].alto = alto;
  }
  return nuevo;
}

// Cambia el ancho de un lienzo. Las piezas se quedan donde estan: solo cambia el
// ancho de la ultima vertical de cada franja, que no se desplaza. Si alguna pieza
// deja de caber, lo detecta aplicarBandas.
function cambiarAnchoLienzo(plano, sala, ancho) {
  if (!esEntero(ancho, 1, BUTACAS_POR_BLOQUE)) {
    return { motivo: 'el ancho del lienzo debe ser de 1 a ' + BUTACAS_POR_BLOQUE + ' columnas' };
  }
  const nuevo = copiarPlano(plano);
  nuevo.distribucion = { bloques: [ancho], pasillos: [] };
  // Un escenario a todo el ancho sigue a todo el ancho.
  if (nuevo.escenario && nuevo.escenario.x === 1 && nuevo.escenario.ancho === sala.ancho) {
    nuevo.escenario.ancho = Math.min(ancho, ESCENARIO_ANCHO_MAXIMO);
  }
  return nuevo;
}

// La configuracion guardable de un bloque: sin geometria ni nombre por defecto.
const configDeBloque = ({ id, x, y, ancho, filas, zona, giro, nombrePropio, geometria, ajustes, region }) =>
  ({ id, tipo: 'filas', x, y, ancho, filas, giro, ...(zona ? { zona } : {}),
     ...(geometria ? { geometria: { ...geometria }, ajustes: copiarDatos(ajustes || {}) } : {}),
     ...(region ? { region } : {}), ...(nombrePropio ? { nombre: nombrePropio } : {}) });

// Bloquea o desbloquea una butaca por id. Es parte del diseño del recinto (una
// butaca sin visibilidad), no de la venta: por eso se guarda con el mapa.
function alternarBloqueada(plano, id) {
  const nuevo = copiarPlano(plano);
  const lista = new Set(nuevo.bloqueadas || []);
  if (!lista.delete(id)) lista.add(id);
  nuevo.bloqueadas = [...lista];
  return nuevo;
}

// ---------------------------------------------------------------------------
// Trabajar por area.
//
// Asignar zona y bloquear van butaca a butaca, que es lo justo para retocar dos
// lugares pero imposible para «las tres primeras filas del bloque central». Un
// area es un rectangulo de celdas, con las esquinas en cualquier orden: lo que
// se arrastra en el plano o se extiende con Mayus y las flechas.
//
// Las dos operaciones devuelven { plano, cambiadas, ocupadas } para poder decir
// que paso: las ocupadas no cambian nunca, ni de zona ni de bloqueo.
// ---------------------------------------------------------------------------
const areaDeCeldas = (a, b) => ({ x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y),
                                  x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) });

const butacasEnArea = (lista, area) => lista.filter((b) =>
  b.x >= area.x1 && b.x <= area.x2 && b.y >= area.y1 && b.y <= area.y2);

// Mesas completas historicas con lugares de varias zonas: se devuelven sus nombres
// para avisar de pertenencias fisicas mezcladas, sin deducir ninguna tarifa.
function mesasConZonasMezcladas(plano, lista) {
  const porMesa = new Map();
  for (const b of lista) {
    if (!b.grupo || !b.grupo.completa) continue;
    if (!porMesa.has(b.grupo.id)) porMesa.set(b.grupo.id, { nombre: b.grupo.nombre, zonas: new Set() });
    porMesa.get(b.grupo.id).zonas.add((plano.zonasDeAsiento || {})[b.id] || b.zonaOriginal);
  }
  return [...porMesa.values()].filter((m) => m.zonas.size > 1).map((m) => m.nombre);
}

// Asigna una zona a todas las butacas libres de un area. Sin zona ('' o null) las
// devuelve a la suya de siempre, que es lo que hace Alt. Una butaca que ya esta en
// la zona de destino no cuenta como cambiada.
// El recorrido que comparten las dos operaciones por area: las butacas libres del
// rectangulo, una a una, apartando las ocupadas para poder avisar de ellas. 'aplicar'
// devuelve si la butaca cambio de verdad; las ocupadas nunca se tocan.
function recorrerArea(lista, area, aplicar) {
  const cambiadas = [], ocupadas = [];
  for (const b of butacasEnArea(lista, area)) {
    if (b.estado === 'ocupada') ocupadas.push(b.id);
    else if (aplicar(b)) cambiadas.push(b.id);
  }
  return { cambiadas, ocupadas };
}

function asignarZonaEnArea(plano, lista, area, zona) {
  const nuevo = copiarPlano(plano);
  nuevo.zonasDeAsiento = { ...(nuevo.zonasDeAsiento || {}) };
  const { cambiadas, ocupadas } = recorrerArea(lista, area, (b) => {
    const destino = zona || b.zonaOriginal;
    if (destino === b.zona) return false;
    // Solo se guarda lo que se aparta de su zona de siempre: asi el mapa no engorda
    // con lo que ya heredaba de su banda.
    if (destino === b.zonaOriginal) delete nuevo.zonasDeAsiento[b.id];
    else nuevo.zonasDeAsiento[b.id] = destino;
    const fisica = nuevo.identidadFisica?.[b.claveDiseno || b.id];
    if (fisica) fijarZonaInventario(nuevo, fisica, destino);
    return true;
  });
  return { plano: nuevo, cambiadas, ocupadas, mesas: mesasConZonasMezcladas(nuevo, lista) };
}

// Bloquea o desbloquea todas las butacas libres de un area.
function bloquearEnArea(plano, lista, area, bloquear) {
  const nuevo = copiarPlano(plano);
  const bloqueadas = new Set(nuevo.bloqueadas || []);
  const { cambiadas, ocupadas } = recorrerArea(lista, area, (b) => {
    if (bloquear === bloqueadas.has(b.id)) return false;
    if (bloquear) bloqueadas.add(b.id);
    else bloqueadas.delete(b.id);
    return true;
  });
  nuevo.bloqueadas = [...bloqueadas];
  return { plano: nuevo, cambiadas, ocupadas };
}

// ---------------------------------------------------------------------------
// Mapas guardados.
//
// Un mapa es el diseño de un recinto en JSON: nombre, columnas (bloques y
// pasillos), bandas, mesas y butacas bloqueadas. No guarda la ocupacion ni la seleccion, que son datos de
// venta. Se guarda en el navegador y se exporta o importa como archivo .json.
//
// Al importar, el archivo es un dato que no se ha visto nunca: se comprueba campo
// por campo, se descarta lo desconocido y se verifica que todas las mesas quepan.
//
// Version 2: 'distribucion' ({ bloques, pasillos }). La version 1 guardaba
// 'pasillos' con nombre ('ambos'...); al leerla se convierte a distribucion.
// Version 3: 'lienzo' (un bloque, sin pasillos), 'escenario: null' (sin escenario),
// bandas de tipo 'espacio' (con 'guias') y el escenario ya no es banda obligatoria.
// ---------------------------------------------------------------------------
const FORMATO_MAPA = 'selector-asientos/mapa';
// Version 9: dimensiones opcionales de hoja por nivel.
const VERSION_MAPA = 9;

// La ubicacion pertenece al inventario, nunca a un contenedor de dibujo.
const TIPOS_FISICOS = {
  sector: { lista: 'sectores', campo: 'sectorId', prefijo: 'sector', contador: 'siguienteSector' },
  fila: { lista: 'filasFisicas', campo: 'filaId', prefijo: 'fila', contador: 'siguienteFilaFisica' },
  palco: { lista: 'palcos', campo: 'grupoId', prefijo: 'palco', contador: 'siguientePalco' },
};
const estructuraFisicaDe = (p) => ({ sectores: copiarDatos(p.sectores || []), filasFisicas: copiarDatos(p.filasFisicas || []),
  palcos: copiarDatos(p.palcos || []), siguienteSector: p.siguienteSector || 1,
  siguienteFilaFisica: p.siguienteFilaFisica || 1, siguientePalco: p.siguientePalco || 1,
  entidadesRetiradas: [...(p.entidadesRetiradas || [])] });
const entidadFisicaDe = (p, tipo, id) => (p[TIPOS_FISICOS[tipo]?.lista] || []).find((e) => e.id === id);
const miembrosFisicos = (p, tipo, id) => Object.values(p.identidadFisica || {}).filter((f) => f[TIPOS_FISICOS[tipo]?.campo] === id).map((f) => f.id);
const nombreFisicoNormalizado = (s) => s.normalize('NFKC').trim().toLocaleUpperCase('es');

function agregarEntidadFisica(plano, tipo, nombre, nivel, zona) {
  const t = TIPOS_FISICOS[tipo];
  if (!t || !etiquetaOficialValida(nombre) || !nivelesDe(plano).some((n) => n.id === nivel) || !zonasDe(plano).some((z) => z.id === zona)) return { motivo: 'tipo, nombre, nivel o zona física inválidos' };
  const lista = plano[t.lista] || [];
  if (lista.length >= 1000 || lista.some((e) => e.nivel === nivel && e.zona === zona && nombreFisicoNormalizado(e.nombre) === nombreFisicoNormalizado(nombre))) return { motivo: 'nombre físico repetido o límite de 1.000 entidades por tipo' };
  const nuevo = copiarPlano(plano);
  let siguiente = nuevo[t.contador] || 1;
  const usados = new Set([...(nuevo.entidadesRetiradas || []), ...lista.map((e) => e.id)]);
  let id;
  do { id = t.prefijo + siguiente++; } while (usados.has(id));
  if (siguiente > 1e6) return { motivo: 'se agotaron los IDs de este tipo físico' };
  nuevo[t.lista] = [...lista, { id, nombre: nombre.trim(), nivel, zona }];
  nuevo[t.contador] = siguiente;
  return { plano: nuevo, id };
}

function mostrarFilasDeSector(plano, id, mostrar) {
  if (!entidadFisicaDe(plano, 'sector', id) || typeof mostrar !== 'boolean') return { motivo: 'sector o referencia visual inválidos' };
  const nuevo = copiarPlano(plano);
  const sector = nuevo.sectores.find(e => e.id === id);
  if (mostrar) sector.mostrarFilasEnVisor = true;
  else delete sector.mostrarFilasEnVisor;
  return nuevo;
}

function renombrarEntidadFisica(plano, tipo, id, nombre) {
  const t = TIPOS_FISICOS[tipo];
  const e = entidadFisicaDe(plano, tipo, id);
  if (!e || !etiquetaOficialValida(nombre) || (plano[t.lista] || []).some((otra) => otra.id !== id && otra.nivel === e.nivel && otra.zona === e.zona && nombreFisicoNormalizado(otra.nombre) === nombreFisicoNormalizado(nombre))) return { motivo: 'entidad desconocida o nombre físico inválido/repetido' };
  const nuevo = copiarPlano(plano);
  nuevo[t.lista].find((otra) => otra.id === id).nombre = nombre.trim();
  if (tipo === 'fila') for (const f of Object.values(nuevo.identidadFisica || {})) if (f.filaId === id && f.fila !== undefined) f.fila = nombre.trim();
  return nuevo;
}

function eliminarEntidadFisica(plano, tipo, id) {
  const t = TIPOS_FISICOS[tipo];
  if (!entidadFisicaDe(plano, tipo, id)) return { motivo: 'entidad física desconocida' };
  if (miembrosFisicos(plano, tipo, id).length) return { motivo: 'reasigna o desvincula sus lugares antes de eliminarla' };
  const nuevo = copiarPlano(plano);
  nuevo[t.lista] = nuevo[t.lista].filter((e) => e.id !== id);
  nuevo.entidadesRetiradas = [...new Set([...(nuevo.entidadesRetiradas || []), id])];
  return nuevo;
}

function asignarPertenenciaFisica(plano, ids, tipo, id) {
  const t = TIPOS_FISICOS[tipo];
  const e = id ? entidadFisicaDe(plano, tipo, id) : null;
  if (!t || (id && !e) || !Array.isArray(ids) || !ids.length) return { motivo: 'entidad física o selección inválida' };
  const nuevo = copiarPlano(plano);
  const porId = new Map(Object.entries(nuevo.identidadFisica || {}).map(([k,f]) => [f.id, { k, f }]));
  const elegidos = [...new Set(ids)].map((i) => porId.get(i));
  if (elegidos.some((p) => !p || (e && (p.f.nivel !== e.nivel || p.f.zona !== e.zona)) || (id && tipo !== 'sector' && p.k.startsWith('M')))) return { motivo: 'los lugares deben existir y compartir nivel y zona; una mesa no se convierte en fila o palco' };
  if (id && tipo === 'fila' && elegidos.some(({ f }) => f.grupoId)) return { motivo: 'desvincula el palco antes de asignar una fila' };
  if (id && tipo === 'palco' && elegidos.some(({ f }) => f.filaId)) return { motivo: 'desvincula la fila antes de asignar un palco' };
  let numero = 1;
  const usados = new Set(Object.values(nuevo.identidadFisica).filter((f) => f.grupoId === id).map((f) => f.numeroGrupo));
  for (const { f } of elegidos) {
    if (!id) { delete f[t.campo]; if (tipo === 'palco') delete f.numeroGrupo; }
    else {
      if (tipo === 'palco' && f.grupoId !== id) {
        while (usados.has(String(numero))) numero++;
        f.numeroGrupo = String(numero++); usados.add(f.numeroGrupo);
      }
      f[t.campo] = id;
      if (tipo === 'fila' && f.fila !== undefined) f.fila = e.nombre;
    }
  }
  return nuevo;
}

function editarNumeroPalco(plano, id, numero) {
  const nuevo = copiarPlano(plano);
  const f = Object.values(nuevo.identidadFisica || {}).find((p) => p.id === id);
  if (!f?.grupoId || !etiquetaOficialValida(numero)) return { motivo: 'lugar de palco o etiqueta inválidos' };
  if (Object.values(nuevo.identidadFisica).some((otra) => otra.id !== id && otra.grupoId === f.grupoId && nombreFisicoNormalizado(otra.numeroGrupo) === nombreFisicoNormalizado(numero))) return { motivo: 'número de lugar repetido en el palco' };
  f.numeroGrupo = numero.trim(); return nuevo;
}

function aplicarEstructuraFisica(plano) {
  const sectores = new Map((plano.sectores || []).map((e) => [e.id,e]));
  const filas = new Map((plano.filasFisicas || []).map((e) => [e.id,e]));
  const palcos = new Map((plano.palcos || []).map((e) => [e.id,e]));
  for (const b of butacas) {
    const f = plano.identidadFisica?.[b.claveDiseno];
    if (!f) continue;
    b.sectorFisico = sectores.get(f.sectorId) || null;
    b.filaFisica = filas.get(f.filaId) || null;
    if (b.filaFisica) b.fila = b.filaFisica.nombre;
    const palco = palcos.get(f.grupoId);
    if (palco) { b.grupo = { id: palco.id, nombre: 'Palco ' + palco.nombre, tipo: 'palco', completa: false }; b.numero = f.numeroGrupo; b.fila = null; b.numeroMesa = null; }
  }
}

// La clave del dibujo identifica una ranura del generador; el ID identifica un lugar.
// Al retirar una ranura su ID queda registrado y una ampliacion obtiene otro.
const idFisicoValido = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/.test(id);
const etiquetaOficialValida = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= 40 && !/[\u0000-\u001f]/.test(s);
// Cada ficha validada solo contiene campos escalares. Copiarla sin serializar
// todo el inventario en cada pincelada.
function copiarIdentidad(plano) {
  const origen = plano.identidadFisica || {};
  const copia = {};
  for (const clave of Object.keys(origen)) copia[clave] = { ...origen[clave] };
  return copia;
}
const nuevoRecintoId = () => 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

function sincronizarIdentidad(plano, lista = butacas) {
  const nuevo = copiarPlano(plano);
  const anteriores = plano.identidadFisica;
  const identidad = {};
  const retirados = new Set(plano.idsRetirados || []);
  const presentes = new Set(lista.map((b) => b.claveDiseno || b.id));
  for (const [clave, lugar] of Object.entries(anteriores || {})) {
    if (!presentes.has(clave)) retirados.add(lugar.id);
  }
  let siguiente = plano.siguienteLugar || 1;
  const usados = new Set([...retirados, ...Object.values(anteriores || {}).map((p) => p.id)]);
  for (const b of lista) {
    const clave = b.claveDiseno || b.id;
    if (anteriores?.[clave]) identidad[clave] = { ...anteriores[clave], nivel: anteriores[clave].nivel || b.nivel || 'n1' };
    else {
      let id = clave;
      if (usados.has(id)) {
        do { id = 'L' + siguiente++; } while (usados.has(id));
      }
      usados.add(id);
      identidad[clave] = { id, zona: b.zona, nivel: b.nivel || 'n1' };
    }
  }
  nuevo.identidadFisica = identidad;
  for (const local of [nuevo, ...nivelesDe(nuevo).filter((n) => n.plano).map((n) => n.plano)]) {
    for (const p of local.bloquesFilas || []) if (p.ajustes) {
      p.ajustes = Object.fromEntries(Object.entries(p.ajustes).filter(([clave, a]) => identidad[p.id + '-' + clave]?.id === a.id));
    }
  }
  const activos = new Set(Object.values(identidad).map((f) => f.id));
  nuevo.bloqueadas = (nuevo.bloqueadas || []).filter((id) => activos.has(id));
  nuevo.zonasDeAsiento = Object.fromEntries(Object.entries(nuevo.zonasDeAsiento || {}).filter(([id]) => activos.has(id)));
  nuevo.zonasFisicasConfirmadas = Object.fromEntries(Object.entries(nuevo.zonasFisicasConfirmadas || {}).filter(([id, zona]) => activos.has(id) && nuevo.zonasDeAsiento[id] === zona));
  nuevo.idsRetirados = [...retirados];
  nuevo.siguienteLugar = siguiente;
  nuevo.modoNumeracion = plano.modoNumeracion || 'automatica';
  nuevo.revisionFisica = { ...(plano.revisionFisica || { recintoId: nuevoRecintoId(), numero: 1, estado: 'borrador' }) };
  return nuevo;
}

function aplicarIdentidadFisica(dato) {
  for (const b of butacas) {
    b.claveDiseno = b.id;
    const fisica = dato.identidadFisica?.[b.claveDiseno];
    if (!fisica) continue;
    b.id = fisica.id;
    if (b.id !== b.claveDiseno && b.estado === 'ocupada') b.estado = 'libre';
    b.zona = fisica.zona;
  }
  const porPieza = new Map();
  for (const b of butacas) {
    const pieza = b.grupo?.id || b.bloque || b.suelta;
    if (pieza && !porPieza.has(pieza)) porPieza.set(pieza, b.zona);
  }
  for (const p of [...mesas, ...bloquesFilas, ...butacasSueltas]) if (porPieza.has(p.id)) p.zonaEfectiva = porPieza.get(p.id);
}

// Deshacer restaura los mismos lugares; una nueva accion no reutiliza lo descartado.
function conciliarIdentidadAlRestaurar(actual, destino) {
  const nuevo = copiarPlano(destino);
  const vivos = new Set(Object.values(nuevo.identidadFisica || {}).map((f) => f.id));
  const retirados = new Set([...(actual.idsRetirados || []), ...(nuevo.idsRetirados || []),
    ...Object.values(actual.identidadFisica || {}).map((f) => f.id)]);
  nuevo.idsRetirados = [...retirados].filter((id) => !vivos.has(id));
  const entidadesVivas = new Set(Object.values(TIPOS_FISICOS).flatMap((t) => (nuevo[t.lista] || []).map((e) => e.id)));
  nuevo.entidadesRetiradas = [...new Set([...(actual.entidadesRetiradas || []), ...(nuevo.entidadesRetiradas || []),
    ...Object.values(TIPOS_FISICOS).flatMap((t) => (actual[t.lista] || []).map((e) => e.id))])].filter((id) => !entidadesVivas.has(id));
  for (const t of Object.values(TIPOS_FISICOS)) nuevo[t.contador] = Math.max(actual[t.contador] || 1, nuevo[t.contador] || 1);
  for (const k of ['siguiente', 'siguienteBanda', 'siguienteBloque', 'siguienteButaca', 'siguienteForma', 'siguienteZona', 'siguienteLugar', 'siguienteNivel', 'siguienteRegion']) {
    nuevo[k] = Math.max(actual[k] || 1, nuevo[k] || 1);
  }
  return nuevo;
}

function aplicarNumeracionOficial(dato) {
  if (dato.modoNumeracion !== 'oficial') return;
  for (const b of butacas) {
    const f = dato.identidadFisica?.[b.claveDiseno];
    if (b.grupo && f?.mesa) b.numeroMesa = f.mesa;
    if (!f?.numero) continue;
    b.numero = f.numero;
    if (b.grupo) b.numeroMesa = f.mesa;
    else b.fila = f.fila;
    b.seccion = zonas[b.zona].nombre;
  }
  // Los rotulos de banda siguen la primera butaca, incluso con letras explicitas.
  const primeras = new Map();
  for (const b of butacas) if (b.banda) {
    const clave = b.banda + ':' + b.filaLocal;
    if (!primeras.has(clave)) primeras.set(clave, b);
  }
  for (const m of muebles) if (m.tipo === 'rotulo') {
    const b = primeras.get(m.banda + ':' + m.filaLocal);
    if (b) m.texto = b.fila;
  }
  const nombres = new Map();
  for (const b of butacas) if (b.grupo) {
    b.grupo.nombre = 'Mesa ' + b.numeroMesa;
    nombres.set(b.grupo.id, b.numeroMesa);
  }
  for (const m of muebles) if (m.mesa && nombres.has(m.mesa)) {
    m.numero = String(nombres.get(m.mesa)); m.texto = 'Mesa ' + m.numero;
  }
}

function cambiarNumeracion(plano, modo, lista = butacas) {
  if (!['automatica', 'oficial'].includes(modo)) return { motivo: 'modo de numeración desconocido' };
  const nuevo = sincronizarIdentidad(plano, lista);
  nuevo.modoNumeracion = modo;
  if (modo === 'oficial') for (const b of lista) {
    const f = nuevo.identidadFisica[b.claveDiseno || b.id];
    if (b.grupo?.tipo === 'palco') { delete f.numero; delete f.fila; delete f.mesa; continue; }
    f.numero = String(b.numero);
    if (b.grupo) f.mesa = String(b.numeroMesa);
    else f.fila = String(b.fila);
  }
  else for (const f of Object.values(nuevo.identidadFisica)) { delete f.numero; delete f.fila; delete f.mesa; }
  return nuevo;
}

const claveEtiquetaFisica = (f) => JSON.stringify([f.nivel || 'n1', f.zona, f.sectorId || '', f.grupoId || '', f.grupoId ? 'palco' : f.mesa ? 'mesa' : 'fila', f.grupoId || f.mesa || f.fila, f.grupoId ? f.numeroGrupo : f.numero]
  .map((s) => String(s).normalize('NFKC').trim().toLocaleUpperCase('es')));
function editarEtiquetaOficial(plano, id, valores) {
  if (plano.modoNumeracion !== 'oficial') return { motivo: 'activa la numeración oficial primero' };
  const nuevo = copiarPlano(plano);
  const lugar = Object.values(nuevo.identidadFisica || {}).find((f) => f.id === id);
  if (!lugar) return { motivo: 'ese lugar ya no existe' };
  if (lugar.grupoId) return editarNumeroPalco(plano, id, String(valores.numero ?? ''));
  if (lugar.filaId && valores.fila !== entidadFisicaDe(plano, 'fila', lugar.filaId)?.nombre) return { motivo: 'renombra la fila física desde su catálogo' };
  const claveLugar = Object.keys(nuevo.identidadFisica).find((k) => nuevo.identidadFisica[k] === lugar);
  const deMesa = claveLugar.startsWith('M');
  const fila = String(valores.fila ?? '').trim();
  const numero = String(valores.numero ?? '').trim();
  if (!etiquetaOficialValida(fila) || !etiquetaOficialValida(numero)) return { motivo: 'las etiquetas deben tener entre 1 y 40 caracteres, sin controles' };
  lugar.numero = numero;
  if (deMesa) {
    // El numero de mesa es comun a todos sus lugares, no solo al seleccionado.
    const clave = Object.keys(nuevo.identidadFisica).find((k) => nuevo.identidadFisica[k] === lugar);
    const mesaId = clave.split('-')[0];
    for (const [k, f] of Object.entries(nuevo.identidadFisica)) if (k.startsWith(mesaId + '-')) f.mesa = fila;
  } else lugar.fila = fila;
  const etiquetas = new Set();
  for (const f of Object.values(nuevo.identidadFisica)) if (f.numero) {
    const clave = claveEtiquetaFisica(f);
    if (etiquetas.has(clave)) return { motivo: 'esa etiqueta ya pertenece a otro lugar de la zona' };
    etiquetas.add(clave);
  }
  return nuevo;
}

function fijarZonaInventario(plano, f, zona) {
  f.zona = zona;
  for (const [tipo,t] of Object.entries(TIPOS_FISICOS)) if (f[t.campo] && entidadFisicaDe(plano,tipo,f[t.campo])?.zona !== zona) {
    delete f[t.campo]; if (tipo === 'palco') delete f.numeroGrupo;
  }
}

function nuevaRevisionFisica(plano) {
  const nuevo = copiarPlano(plano);
  nuevo.revisionFisica = { recintoId: plano.revisionFisica.recintoId, numero: plano.revisionFisica.numero + 1, estado: 'borrador' };
  return nuevo;
}

function identidadDeMapa(dato, errores, idsZona) {
  if (dato.identidadFisica === undefined && dato.version < 6) return {};
  const entrada = dato.identidadFisica;
  const resultado = {};
  const ids = new Set();
  const retirados = dato.idsRetirados;
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada) || Object.keys(entrada).length > BUTACAS_MAXIMAS) {
    errores.push('el inventario de identidad física no es válido'); return {};
  }
  if (!Array.isArray(retirados) || retirados.length > BUTACAS_MAXIMAS || !retirados.every(idFisicoValido) || new Set(retirados).size !== retirados.length) {
    errores.push('el registro de IDs retirados no es válido');
  }
  const retiradosSet = new Set(Array.isArray(retirados) ? retirados : []);
  const etiquetasMesa = new Map();
  for (const [clave, f] of Object.entries(entrada)) {
    if (!idFisicoValido(clave) || !f || typeof f !== 'object' || Array.isArray(f) || !idFisicoValido(f.id) || !idsZona.has(f.zona)) {
      errores.push('identidad física inválida en ' + clave.slice(0, 60)); continue;
    }
    if (ids.has(f.id) || retiradosSet.has(f.id)) errores.push('ID físico repetido o retirado: ' + f.id);
    ids.add(f.id);
    resultado[clave] = { id: f.id, zona: f.zona, ...(f.nivel ? { nivel: f.nivel } : {}),
      ...Object.fromEntries(['sectorId','filaId','grupoId','numeroGrupo'].filter((k) => f[k] !== undefined).map((k) => [k,f[k]])) };
    if (clave.startsWith('M') && f.mesa !== undefined) {
      const grupo = clave.split('-')[0];
      if (!etiquetaOficialValida(f.mesa)) errores.push('etiqueta de mesa inválida en ' + f.id);
      else {
        if (etiquetasMesa.has(grupo) && etiquetasMesa.get(grupo) !== f.mesa) errores.push('etiquetas oficiales contradictorias en la mesa ' + grupo);
        etiquetasMesa.set(grupo, f.mesa);
        resultado[clave].mesa = f.mesa;
      }
    }
    if (f.numero !== undefined) {
      const mesa = clave.startsWith('M');
      if (!etiquetaOficialValida(f.numero) || !etiquetaOficialValida(mesa ? f.mesa : f.fila)) errores.push('etiqueta oficial inválida en ' + f.id);
      else Object.assign(resultado[clave], { numero: f.numero, ...(mesa ? { mesa: f.mesa } : { fila: f.fila }) });
    }
  }
  if (!['automatica', 'oficial'].includes(dato.modoNumeracion)) errores.push('modo de numeración inválido');
  const r = dato.revisionFisica;
  if (!r || !idFisicoValido(r.recintoId) || !esEntero(r.numero, 1, 1e6) || !['borrador', 'publicada'].includes(r.estado)) errores.push('revisión física inválida');
  if (!esEntero(dato.siguienteLugar, 1, 1e6)) errores.push('contador de lugares inválido');
  return resultado;
}

// Comprobacion local de integridad, no firma de seguridad ni sustituto del servidor.
function huellaRevision(mapa) {
  const claves = ['niveles', 'regionesLibres', 'siguienteNivel', 'siguienteRegion', 'distribucion', 'bandas', 'mesas', 'bloquesFilas', 'formas', 'butacasSueltas', 'escenario', 'lienzo', 'hoja',
    'bloqueadas', 'zonasDeAsiento', 'zonasFisicasConfirmadas', 'zonas', 'identidadFisica', 'idsRetirados', 'siguienteLugar', 'modoNumeracion',
    'siguiente', 'siguienteBanda', 'siguienteBloque', 'siguienteForma', 'siguienteButaca', 'siguienteZona',
    'sectores', 'filasFisicas', 'palcos', 'siguienteSector', 'siguienteFilaFisica', 'siguientePalco', 'entidadesRetiradas'];
  const texto = JSON.stringify({ revision: { recintoId: mapa.revisionFisica.recintoId, numero: mapa.revisionFisica.numero },
    contenido: Object.fromEntries(claves.map((k) => [k, mapa[k]])) });
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < texto.length; i++) {
    a = Math.imul(a ^ texto.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ texto.charCodeAt(i);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

function publicarRevisionFisica(dato) {
  const { mapa, errores } = validarMapa(dato);
  if (errores) return { errores };
  const exportacion = exportarLugaresDeMapa(mapa);
  if (exportacion.errores) return exportacion;
  mapa.revisionFisica.estado = 'publicada';
  mapa.revisionFisica.huella = huellaRevision(mapa);
  return { mapa, catalogo: { ...exportacion.catalogo, revision: { ...mapa.revisionFisica } } };
}
const PASILLOS_VALIDOS = ['ninguno', 'izquierda', 'derecha', 'ambos'];
const GRUPO_MAPAS = 'Mis mapas';
const claveDeMapa = (nombre) => 'mapa:' + nombre;

// Se conservan para revision humana, nunca se consultan al seleccionar o cotizar.
function antecedentesDeMapa(dato, errores = []) {
  const previo = dato.antecedentesComerciales;
  if (previo !== undefined && (!previo || typeof previo !== 'object' || Array.isArray(previo))) {
    errores.push('los antecedentes comerciales no son válidos');
  }
  const precios = previo?.preciosPorZona ?? [];
  const completas = previo?.mesasCompletas ?? [];
  const resultado = { preciosPorZona: [], mesasCompletas: [] };
  if (!Array.isArray(precios) || precios.length > ZONAS_MAXIMAS ||
      !Array.isArray(completas) || completas.length > BUTACAS_MAXIMAS) {
    errores.push('las listas de antecedentes comerciales no son válidas');
    return resultado;
  }
  const vistos = new Set();
  // Los mapas antiguos sin catalogo usaban estas tarifas implicitas de ejemplo.
  const zonasAnteriores = Array.isArray(dato.zonas) ? dato.zonas : dato.zonas === undefined && dato.version < 5
    ? [{ id: 'luneta', precio: 35000 }, { id: 'mesas', precio: 50000 }, { id: 'general', precio: 20000 }] : [];
  for (const p of [...precios, ...zonasAnteriores.filter((z) => z && z.precio !== undefined)
    .map((z) => ({ zona: z.id, precio: z.precio }))]) {
    if (!p || typeof p.zona !== 'string' || !/^[a-z][a-z0-9]{0,30}$/.test(p.zona) || !esEntero(p.precio, 0, PRECIO_MAXIMO)) {
      errores.push('un precio anterior no es válido');
      continue;
    }
    if (!vistos.has(p.zona)) resultado.preciosPorZona.push({ zona: p.zona, precio: p.precio });
    vistos.add(p.zona);
  }
  for (const id of [...completas, ...(Array.isArray(dato.mesas) ? dato.mesas : []).filter((m) => m?.completa === true).map((m) => m.id)]) {
    if (typeof id !== 'string' || !/^M[1-9]\d{0,5}$/.test(id)) errores.push('una mesa completa anterior no es válida');
    else if (!resultado.mesasCompletas.includes(id)) resultado.mesasCompletas.push(id);
  }
  return resultado;
}

// El mapa de lo que hay ahora en un tipo de sala. 'idsExistentes' limpia las
// bloqueadas que ya no existen (de una banda o mesa eliminada).
function mapaDesdePlano(nombre, plano, guardado, idsExistentes = null) {
  plano = cambiarNivelPlano(plano, nivelesDe(plano)[0].id);
  generarPlano({ bandas: plano.bandas, distribucion: plano.distribucion, zonas: zonasDe(plano) }, plano);
  plano = sincronizarIdentidad(plano);
  return {
    formato: FORMATO_MAPA, version: VERSION_MAPA, nombre, guardado,
    ...estructuraFisicaDe(plano),
    niveles: copiarDatos(nivelesDe(plano)), siguienteNivel: plano.siguienteNivel || 2,
    regionesLibres: copiarDatos(plano.regionesLibres || []), siguienteRegion: plano.siguienteRegion || 1,
    distribucion: { bloques: [...plano.distribucion.bloques], pasillos: [...plano.distribucion.pasillos] },
    // Sin ocupacion de ejemplo, ni bloqueos por plantilla (ya van en la lista),
    // ni filas de mesas automaticas (las mesas van explicitas).
    bandas: limpiarBandasParaMapa(plano.bandas),
    mesas: plano.mesas.map((m) => { const { completa, ...fisica } = configDeMesa(m); return fisica; }),
    antecedentesComerciales: antecedentesDeMapa(plano),
    bloquesFilas: (plano.bloquesFilas || []).map((b) => ({ ...b })),
    formas: (plano.formas || []).map((f) => ({ ...f })),
    butacasSueltas: (plano.butacasSueltas || []).map((b) => ({ ...b })),
    ...(plano.escenario !== undefined ? { escenario: plano.escenario && { ...plano.escenario } } : {}),
    ...datosHoja(plano),
    ...(plano.lienzo ? { lienzo: true } : {}),
    bloqueadas: (plano.bloqueadas || []).filter((id) => !idsExistentes || idsExistentes.has(id)),
    zonasDeAsiento: Object.fromEntries(Object.entries(plano.zonasDeAsiento || {})
      .filter(([id]) => !idsExistentes || idsExistentes.has(id))),
    zonasFisicasConfirmadas: Object.fromEntries(Object.entries(plano.zonasFisicasConfirmadas || {})
      .filter(([id, zona]) => (!idsExistentes || idsExistentes.has(id)) && plano.zonasDeAsiento?.[id] === zona)),
    siguiente: plano.siguiente,
    siguienteBanda: plano.siguienteBanda,
    siguienteBloque: plano.siguienteBloque || 1,
    siguienteForma: plano.siguienteForma || 1,
    siguienteButaca: plano.siguienteButaca || 1,
    zonas: copiarZonas(zonasDe(plano)),
    siguienteZona: plano.siguienteZona || 1,
    identidadFisica: copiarIdentidad(plano), idsRetirados: [...plano.idsRetirados],
    siguienteLugar: plano.siguienteLugar, modoNumeracion: plano.modoNumeracion,
    revisionFisica: { ...plano.revisionFisica },
  };
}

// Sin ocupacion de ejemplo, bloqueos por plantilla ni mesas automaticas, en todo el arbol.
const limpiarBandasParaMapa = (lista) => lista.map(({ ocupadas, bloqueadasAlFinal, filasDeMesas, verticales, ...banda }) => ({
  ...banda,
  ...(verticales ? { verticales: verticales.map((v) => ({ ...v, bandas: limpiarBandasParaMapa(v.bandas) })) } : {}),
}));

const definicionDeMapa = (mapa) => ({
  ...estructuraFisicaDe(mapa),
  ...datosHoja(mapa), nombre: mapa.nombre, grupo: GRUPO_MAPAS, lienzo: Boolean(mapa.lienzo), distribucion: mapa.distribucion, bandas: mapa.bandas,
  mesas: mapa.mesas, bloquesFilas: mapa.bloquesFilas, formas: mapa.formas, butacasSueltas: mapa.butacasSueltas,
  escenario: mapa.escenario, bloqueadas: mapa.bloqueadas, zonasDeAsiento: mapa.zonasDeAsiento,
  zonasFisicasConfirmadas: mapa.zonasFisicasConfirmadas,
  siguiente: mapa.siguiente, siguienteBanda: mapa.siguienteBanda, siguienteBloque: mapa.siguienteBloque,
  siguienteForma: mapa.siguienteForma, siguienteButaca: mapa.siguienteButaca,
  zonas: mapa.zonas, siguienteZona: mapa.siguienteZona,
  antecedentesComerciales: mapa.antecedentesComerciales,
  identidadFisica: mapa.identidadFisica, idsRetirados: mapa.idsRetirados, siguienteLugar: mapa.siguienteLugar,
  modoNumeracion: mapa.modoNumeracion, revisionFisica: mapa.revisionFisica,
  niveles: mapa.niveles, regionesLibres: mapa.regionesLibres, siguienteNivel: mapa.siguienteNivel, siguienteRegion: mapa.siguienteRegion,
});

function registrarMapa(mapa) {
  const clave = claveDeMapa(mapa.nombre);
  TIPOS_DE_SALA[clave] = definicionDeMapa(mapa);
  return clave;
}

function nombreDeArchivo(nombre) {
  const base = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (base || 'mapa') + '.json';
}

// Validacion de un mapa, por partes.
//
// Cada parte recibe la lista de 'errores' y la va llenando; ninguna corta, para que un
// archivo malo diga de una vez todo lo que le pasa. El orden en que validarMapa las llama
// es el orden en que salen los errores.

// Lo que impide siquiera mirar el archivo. Devuelve el motivo, o null si se puede seguir.
function motivoRecursosMapa(dato) {
  let elementos = 0;
  const contar = (lista) => {
    if (!Array.isArray(lista)) return false;
    elementos += lista.length;
    return elementos > ELEMENTOS_MAPA_MAXIMOS;
  };
  const niveles = Array.isArray(dato.niveles) ? dato.niveles : [];
  if (niveles.length > 12) return 'se requieren de 1 a 12 niveles';
  for (const plano of [dato, ...niveles.slice(1).map((n) => n?.plano)]) {
    if (!plano || typeof plano !== 'object') continue;
    for (const campo of ['bandas', 'mesas', 'bloquesFilas', 'formas', 'butacasSueltas', 'regionesLibres']) {
      if (contar(plano[campo])) return 'el mapa supera el máximo de ' + ELEMENTOS_MAPA_MAXIMOS + ' elementos de dibujo';
    }
    for (const b of Array.isArray(plano.bandas) ? plano.bandas : []) {
      if (contar(b?.verticales)) return 'el mapa supera el máximo de ' + ELEMENTOS_MAPA_MAXIMOS + ' elementos de dibujo';
      for (const v of Array.isArray(b?.verticales) ? b.verticales : []) {
        if (contar(v?.bandas)) return 'el mapa supera el máximo de ' + ELEMENTOS_MAPA_MAXIMOS + ' elementos de dibujo';
      }
    }
  }
  return null;
}

// Validar no debe sustituir los objetos a los que apuntan el SVG y porId.
function conservarEscenaGenerada(calcular) {
  const listas = [butacas, muebles, mesas, bloquesFilas, formas, butacasSueltas];
  const anteriores = listas.map((lista) => lista.slice());
  const indice = { ...zonas }, referencia = { ...escenario }, nivel = nivelGenerado;
  try { return calcular(); }
  finally {
    listas.forEach((lista, i) => { lista.length = 0; for (const elemento of anteriores[i]) lista.push(elemento); });
    for (const k of Object.keys(zonas)) delete zonas[k];
    Object.assign(zonas, indice);
    for (const k of Object.keys(escenario)) delete escenario[k];
    Object.assign(escenario, referencia);
    nivelGenerado = nivel;
  }
}

function motivoDeCabecera(dato) {
  if (!dato || typeof dato !== 'object' || Array.isArray(dato)) return 'el archivo no contiene un mapa';
  if (dato.formato !== FORMATO_MAPA) return 'no es un mapa de este selector de asientos';
  if (![1, 2, 3, 4, 5, 6, 7, 8, VERSION_MAPA].includes(dato.version)) return 'versión de mapa no compatible (' + dato.version + ')';
  return motivoRecursosMapa(dato);
}

// Recorre una lista de piezas del mapa: comprueba el id contra su patron, aparta los
// repetidos y deja que 'limpiar' valide lo demas y devuelva la pieza limpia. 'como' es
// como se nombra la pieza mientras no hay id de fiar («mesa 2: id no válido»); pasado ese
// punto, el id ya sirve de etiqueta («M2: giro no válido»), salvo que 'etiqueta' diga otra
// cosa. Devuelve { limpias, ids }; las que fallan el id quedan como null, y para entonces
// ya hay errores y el mapa no se llega a montar.
function listaDeMapa(lista, { como, patron, errores, limpiar, etiqueta = (p) => p.id }) {
  const ids = new Set();
  const limpias = (Array.isArray(lista) ? lista : []).map((p, i) => {
    if (!p || typeof p.id !== 'string' || !patron.test(p.id) || ids.has(p.id)) {
      errores.push(como + ' ' + (i + 1) + ': id no válido o repetido');
      return null;
    }
    ids.add(p.id);
    return limpiar(p, (queja) => errores.push(etiqueta(p, i) + ': ' + queja));
  });
  return { limpias, ids };
}

// Una lista que los mapas anteriores no traian: sin ella, vacia; con algo que no es una
// lista, un error y vacia.
function listaOpcionalDeMapa(dato, campo, nombreLista, errores) {
  if (dato[campo] === undefined) return [];
  if (Array.isArray(dato[campo])) return dato[campo];
  errores.push('la lista de ' + nombreLista + ' no es válida');
  return [];
}

// Las columnas de toda la sala. La version 1 las guardaba como una disposicion con nombre.
function columnasDeMapa(dato, errores) {
  let distribucion = null;
  if (dato.version === 1) {
    if (PASILLOS_VALIDOS.includes(dato.pasillos)) distribucion = distribucionDePasillos(dato.pasillos);
    else errores.push('pasillos desconocidos');
  } else {
    const d = dato.distribucion;
    const motivo = motivoDistribucion(d);
    if (motivo) errores.push('columnas: ' + motivo);
    else distribucion = { bloques: [...d.bloques], pasillos: [...d.pasillos] };
  }
  const lienzo = dato.lienzo === true;
  if (dato.lienzo !== undefined && typeof dato.lienzo !== 'boolean') errores.push('lienzo debe ser true o false');
  if (lienzo && distribucion && distribucion.bloques.length !== 1) errores.push('un lienzo no tiene pasillos');
  return { distribucion, lienzo };
}

// Zonas: opcionales (sin ellas, las de siempre). Van antes que las bandas, que las usan.
function zonasDeMapa(dato, errores) {
  if (dato.zonas === undefined) return copiarZonas(ZONAS_POR_DEFECTO);
  const lista = Array.isArray(dato.zonas) ? dato.zonas : [];
  if (!Array.isArray(dato.zonas) || !lista.length || lista.length > ZONAS_MAXIMAS) {
    errores.push('debe haber de 1 a ' + ZONAS_MAXIMAS + ' zonas');
  }
  const nombres = new Set();
  const { limpias, ids } = listaDeMapa(lista, {
    como: 'zona', patron: /^[a-z][a-z0-9]{0,30}$/, errores,
    // Una zona se nombra por su sitio en la lista, no por su id: el id no se ve.
    etiqueta: (z, i) => 'zona ' + (i + 1),
    limpiar: (z, queja) => {
      const nombreZona = typeof z.nombre === 'string' ? z.nombre.trim() : '';
      if (!nombreZona || nombreZona.length > NOMBRE_MAXIMO) queja('el nombre debe tener entre 1 y ' + NOMBRE_MAXIMO + ' caracteres');
      else if (nombres.has(nombreZona.toLowerCase())) queja('nombre repetido');
      nombres.add(nombreZona.toLowerCase());
      if (dato.version < 5 && z.precio !== undefined && !esEntero(z.precio, 0, PRECIO_MAXIMO)) queja('precio no válido');
      if (z.color !== undefined && !colorDeZonaValido(z.color)) queja('color de zona no válido');
      return { id: z.id, nombre: nombreZona, ...(z.color ? { color: z.color } : {}) };
    },
  });
  if (Array.isArray(dato.zonas) && !ids.has('mesas')) errores.push('falta la zona de mesas');
  if (Array.isArray(dato.zonas) && ![...ids].some((id) => id !== 'mesas')) errores.push('falta una zona para filas');
  return limpias.filter(Boolean);
}

// El arbol de bandas: franjas de la sala, con sus verticales y las bandas de dentro.
function bandasDeMapa(dato, { errores, zonaDeFilas, zonaHeredable }) {
  const bandasDato = Array.isArray(dato.bandas) ? dato.bandas : [];
  // Hasta la version 2, el escenario era siempre la primera banda.
  if (dato.version < 3 && (!bandasDato.length || !bandasDato[0] || bandasDato[0].tipo !== 'escenario')) {
    errores.push('la primera banda debe ser el escenario');
  } else if (!bandasDato.length) {
    errores.push('el mapa necesita al menos una banda');
  }
  const ids = new Set();
  const idValido = (id) => typeof id === 'string' && /^[a-z][a-z0-9]{0,30}$/i.test(id) && !ids.has(id);
  // Una banda hoja (escenario, filas, mesas) o, en la sala, una franja dividida.
  const limpiarBanda = (b, donde, enVertical, indice) => {
    if (!b || !idValido(b.id)) {
      errores.push(donde + ': id no válido o repetido');
      return null;
    }
    ids.add(b.id);
    const limpia = { id: b.id, tipo: b.tipo };
    if (b.ladoRotulo !== undefined) {
      if (!['filas', 'espacio'].includes(b.tipo) || !['izquierdo', 'derecho'].includes(b.ladoRotulo)) errores.push(donde + ': lado de rótulo inválido');
      else limpia.ladoRotulo = b.ladoRotulo;
    }
    if (typeof b.nombre === 'string' && b.nombre.trim()) limpia.nombre = b.nombre.trim().slice(0, 40);
    if (b.tipo === 'escenario') {
      if (enVertical || indice > 0) errores.push(donde + ': el escenario solo puede ir primero');
    } else if (b.tipo === 'filas') {
      if (!esEntero(b.filas, 1, FILAS_MAXIMAS)) errores.push(donde + ': número de filas fuera de rango');
      if (!zonaDeFilas(b.zona)) errores.push(donde + ': zona desconocida');
      Object.assign(limpia, { zona: b.zona, filas: b.filas });
    } else if (b.tipo === 'mesas' || (b.tipo === 'espacio' && dato.version >= 3)) {
      if (!esEntero(b.alto, 1, ALTO_MAXIMO)) errores.push(donde + ': alto fuera de rango');
      limpia.alto = b.alto;
      if (!zonaHeredable(b.zona)) errores.push(donde + ': zona desconocida');
      else if (b.zona !== undefined) limpia.zona = b.zona;
      if (b.tipo === 'espacio' && b.guias === true) limpia.guias = true;
    } else if (b.tipo === 'division' && !enVertical) {
      const verticales = Array.isArray(b.verticales) ? b.verticales : [];
      if (verticales.length < 1 || verticales.length > VERTICALES_MAXIMAS) {
        errores.push(donde + ': debe tener de 1 a ' + VERTICALES_MAXIMAS + ' bandas verticales');
      }
      if (!zonaHeredable(b.zona)) errores.push(donde + ': zona desconocida');
      else if (b.zona !== undefined) limpia.zona = b.zona;
      limpia.verticales = verticales.map((v, k) => {
        const dondeV = donde + ', vertical ' + (k + 1);
        if (!v || !idValido(v.id)) {
          errores.push(dondeV + ': id no válido o repetido');
          return null;
        }
        ids.add(v.id);
        const limpiaV = { id: v.id };
        if (typeof v.nombre === 'string' && v.nombre.trim()) limpiaV.nombre = v.nombre.trim().slice(0, 40);
        if (!zonaHeredable(v.zona)) errores.push(dondeV + ': zona desconocida');
        else if (v.zona !== undefined) limpiaV.zona = v.zona;
        if (k < verticales.length - 1) {
          if (!esEntero(v.ancho, 1, ANCHO_MAXIMO)) errores.push(dondeV + ': ancho fuera de rango');
          limpiaV.ancho = v.ancho;
        }
        const interiores = Array.isArray(v.bandas) ? v.bandas : [];
        if (!Array.isArray(v.bandas)) errores.push(dondeV + ': falta la lista de bandas');
        limpiaV.bandas = interiores.map((bi, n) => {
          if (bi && !['filas', 'mesas', 'espacio'].includes(bi.tipo)) {
            errores.push(dondeV + ', banda ' + (n + 1) + ': dentro de una vertical solo van filas, mesas o espacios');
            return null;
          }
          return limpiarBanda(bi, dondeV + ', banda ' + (n + 1), true, n);
        });
        return limpiaV;
      });
    } else {
      errores.push(donde + ': tipo de banda desconocido');
    }
    return limpia;
  };
  return { bandas: bandasDato.map((b, i) => limpiarBanda(b, 'banda ' + (i + 1), false, i)), ids };
}

function mesasDeMapa(dato, { errores, zonaHeredable }) {
  if (!Array.isArray(dato.mesas)) errores.push('falta la lista de mesas');
  return listaDeMapa(dato.mesas, {
    como: 'mesa', patron: /^M[1-9]\d{0,5}$/, errores,
    limpiar: (m, queja) => {
      if (!esEntero(m.x, 0, 999) || !esEntero(m.y, 0, 999)) queja('posición no válida');
      if (![0, 90, 180, 270].includes(m.giro)) queja('giro no válido');
      if (m.completa !== undefined && typeof m.completa !== 'boolean') queja('completa debe ser true o false');
      const completa = {};
      // Sin zona propia, los lugares de la mesa heredan la de su banda.
      if (!zonaHeredable(m.zona)) queja('zona desconocida');
      const zonaPropia = zonaHeredable(m.zona) && m.zona !== undefined ? { zona: m.zona } : {};
      // Mesa redonda: solo lugares. Las rectangulares no llevan 'tipo' (mapas anteriores).
      if (m.tipo === 'redonda') {
        if (!esEntero(m.lugares, LUGARES_MINIMOS_REDONDA, LUGARES_MAXIMOS_REDONDA) || m.lugares % 2) {
          queja('los lugares de una mesa redonda deben ser un número par de ' +
                LUGARES_MINIMOS_REDONDA + ' a ' + LUGARES_MAXIMOS_REDONDA);
        }
        return { id: m.id, tipo: 'redonda', x: m.x, y: m.y, lugares: m.lugares, giro: m.giro, ...completa, ...zonaPropia };
      }
      if (m.tipo !== undefined) queja('tipo de mesa desconocido');
      if (!esEntero(m.largo, 1, LARGO_MAXIMO)) queja('largo fuera de rango');
      if (typeof m.cabeceras !== 'boolean' || typeof m.unLado !== 'boolean') {
        queja('cabeceras y unLado deben ser true o false');
      }
      return { id: m.id, x: m.x, y: m.y, largo: m.largo, cabeceras: m.cabeceras, unLado: m.unLado, giro: m.giro, ...completa, ...zonaPropia };
    },
  });
}

// Bloques de filas: opcionales (los mapas anteriores no los tienen).
function bloquesDeMapa(dato, { errores, zonaDeFilas }) {
  return listaDeMapa(listaOpcionalDeMapa(dato, 'bloquesFilas', 'bloques de filas', errores), {
    como: 'bloque', patron: /^F[1-9]\d{0,5}$/, errores,
    limpiar: (b, queja) => {
      if (![b.x, b.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 999 && (b.geometria || Number.isInteger(v)))) queja('posición no válida');
      if (!esEntero(b.ancho, 1, ANCHO_BLOQUE_MAXIMO)) queja('butacas por fila fuera de rango');
      if (!esEntero(b.filas, 1, FILAS_MAXIMAS)) queja('número de filas fuera de rango');
      if (b.zona !== undefined && !zonaDeFilas(b.zona)) queja('zona desconocida');
      if (b.geometria) { if (motivoGeometria(b)) queja('geometría no válida'); }
      else if (![0, 90, 180, 270].includes(b.giro)) queja('giro no válido');
      const limpio = { id: b.id, tipo: 'filas', x: b.x, y: b.y, ancho: b.ancho, filas: b.filas, giro: b.giro,
                       ...(b.zona !== undefined ? { zona: b.zona } : {}) };
      if (b.geometria) {
        limpio.geometria = Object.fromEntries(Object.keys(geometriaInicial()).map((k) => [k, b.geometria[k]]));
        limpio.ajustes = ajustesDeMapa(b, queja);
      }
      if (b.region !== undefined) { if (!idFisicoValido(b.region)) queja('región inválida'); else limpio.region = b.region; }
      if (typeof b.nombre === 'string' && b.nombre.trim()) limpio.nombre = b.nombre.trim().slice(0, 40);
      return limpio;
    },
  });
}

// Formas y butacas sueltas: opcionales (los mapas anteriores no las tienen).
function formasDeMapa(dato, { errores }) {
  return listaDeMapa(listaOpcionalDeMapa(dato, 'formas', 'formas', errores), {
    como: 'forma', patron: /^P[1-9]\d{0,5}$/, errores,
    limpiar: (f, queja) => {
      if (!esFormaConocida(f.forma)) queja('forma desconocida');
      if (!esEntero(f.x, 0, 999) || !esEntero(f.y, 0, 999)) queja('posición no válida');
      if (!esEntero(f.ancho, 1, FORMA_ANCHO_MAXIMO) || !esEntero(f.alto, 1, FORMA_ALTO_MAXIMO)) {
        queja('tamaño fuera de rango');
      }
      const limpia = { id: f.id, tipo: 'forma', forma: f.forma, x: f.x, y: f.y, ancho: f.ancho, alto: f.alto };
      if (typeof f.nombre === 'string' && f.nombre.trim()) limpia.nombre = f.nombre.trim().slice(0, NOMBRE_MAXIMO);
      return limpia;
    },
  });
}

function butacasSueltasDeMapa(dato, { errores, zonaDeFilas }) {
  return listaDeMapa(listaOpcionalDeMapa(dato, 'butacasSueltas', 'butacas sueltas', errores), {
    como: 'butaca suelta', patron: /^B[1-9]\d{0,5}$/, errores,
    limpiar: (b, queja) => {
      if (!esEntero(b.x, 0, 999) || !esEntero(b.y, 0, 999)) queja('posición no válida');
      if (b.zona !== undefined && !zonaDeFilas(b.zona)) queja('zona desconocida');
      if (![0, 90, 180, 270].includes(b.giro)) queja('giro no válido');
      return { id: b.id, tipo: 'butaca', x: b.x, y: b.y, giro: b.giro, ...(b.zona !== undefined ? { zona: b.zona } : {}) };
    },
  });
}

// Escenario: opcional (sin el, la franja de la banda «escenario» a todo el ancho; con
// null, desde la version 3, no hay escenario). Devuelve undefined si el mapa no lo trae,
// que no es lo mismo que null.
function escenarioDeMapa(dato, errores) {
  if (dato.escenario === null && dato.version >= 3) return null;
  if (dato.escenario === undefined) return undefined;
  const e = dato.escenario;
  if (!e || !esEntero(e.x, 0, 999) || !esEntero(e.y, 0, 999) ||
      !esEntero(e.ancho, 1, ESCENARIO_ANCHO_MAXIMO) || !esEntero(e.alto, 1, ESCENARIO_ALTO_MAXIMO)) {
    errores.push('el escenario no es válido');
    return undefined;
  }
  return { x: e.x, y: e.y, ancho: e.ancho, alto: e.alto };
}

// Zonas asignadas a asientos: opcional. Cada una debe ser una zona del mapa.
function zonasDeAsientoDeMapa(dato, errores, idsZona) {
  const limpias = {};
  if (dato.zonasDeAsiento === undefined) return limpias;
  const dz = dato.zonasDeAsiento;
  if (!dz || typeof dz !== 'object' || Array.isArray(dz)) {
    errores.push('las zonas de los asientos no son válidas');
    return limpias;
  }
  for (const [id, zona] of Object.entries(dz)) {
    if (id.length > 60 || typeof zona !== 'string' || !idsZona.has(zona)) {
      errores.push('asiento ' + id.slice(0, 60) + ': zona desconocida');
    } else {
      limpias[id] = zona;
    }
  }
  return limpias;
}

// Devuelve { mapa } limpio y valido, o { errores: [...] } en palabras. Genera el
// plano para comprobar que las mesas quepan: cambia butacas, muebles y mesas, asi
// que quien la llame debe volver a generar su sala despues.
function ajustesDeMapa(b, queja) {
  const ajustes = {};
  if (b.ajustes === undefined) return ajustes;
  if (!b.ajustes || typeof b.ajustes !== 'object' || Array.isArray(b.ajustes) || Object.keys(b.ajustes).length > b.ancho * b.filas) { queja('ajustes inválidos'); return ajustes; }
  for (const [clave, a] of Object.entries(b.ajustes)) {
    const partes = clave.split('-').map(Number);
    if (!/^\d+-\d+$/.test(clave) || partes[0] < 1 || partes[0] > b.filas || partes[1] < 1 || partes[1] > b.ancho ||
        !a || !idFisicoValido(a.id) || ![a.dx, a.dy, a.giro].every((v) => Number.isFinite(v) && Math.abs(v) <= 360)) { queja('corrección individual inválida'); continue; }
    ajustes[clave] = { id: a.id, dx: a.dx, dy: a.dy, giro: a.giro };
  }
  return ajustes;
}

function regionesDeMapa(lista, idsZona, errores) {
  if (lista === undefined) return [];
  if (!Array.isArray(lista) || lista.length > 100) { errores.push('lista de regiones inválida'); return []; }
  const ids = new Set();
  const regiones = [];
  for (const r of lista) {
    if (!r || !idFisicoValido(r.id) || ids.has(r.id) || typeof r.nombre !== 'string' || !r.nombre.trim() || r.nombre.length > 40 ||
        ![r.x, r.y, r.ancho, r.alto, r.giro].every(Number.isFinite) || r.x < 1 || r.y < 0 || r.ancho < 1 || r.ancho > 300 ||
        r.alto < 1 || r.alto > 999 || r.giro < 0 || r.giro >= 360 || (r.zona !== undefined && !idsZona.has(r.zona))) { errores.push('región inválida o repetida'); continue; }
    ids.add(r.id);
    regiones.push({ id: r.id, nombre: r.nombre.trim(), x: r.x, y: r.y, ancho: r.ancho, alto: r.alto, giro: r.giro,
      ...(r.zona ? { zona: r.zona } : {}) });
  }
  return regiones;
}

function validarEstructuraFisica(dato, errores) {
  const limpio = {};
  const niveles = new Set((Array.isArray(dato.niveles) ? dato.niveles : []).map((n) => n?.id));
  const zonasFisicas = new Set((Array.isArray(dato.zonas) ? dato.zonas : []).map((z) => z?.id));
  const retirados = dato.entidadesRetiradas;
  const patron = /^(sector|fila|palco)[1-9]\d{0,5}$/;
  if (!Array.isArray(retirados) || retirados.length > BUTACAS_MAXIMAS || !retirados.every((id) => typeof id === 'string' && patron.test(id)) || new Set(retirados).size !== retirados.length) errores.push('registro de entidades retiradas inválido');
  limpio.entidadesRetiradas = Array.isArray(retirados) ? [...retirados] : [];
  const idsRetirados = new Set(limpio.entidadesRetiradas);
  for (const [tipo,t] of Object.entries(TIPOS_FISICOS)) {
    const lista = dato[t.lista];
    limpio[t.lista] = [];
    if (!Array.isArray(lista) || lista.length > 1000) { errores.push('lista física inválida: ' + tipo); continue; }
    const ids = new Set();
    const nombres = new Set();
    for (const e of lista) {
      if (!e || typeof e.id !== 'string' || !new RegExp('^' + t.prefijo + '[1-9]\\d{0,5}$').test(e.id) || ids.has(e.id) || idsRetirados.has(e.id) || !etiquetaOficialValida(e.nombre) || !niveles.has(e.nivel) || !zonasFisicas.has(e.zona)) { errores.push('entidad física inválida o retirada: ' + tipo); continue; }
      ids.add(e.id);
      const nombre = JSON.stringify([e.nivel,e.zona,nombreFisicoNormalizado(e.nombre)]);
      if (nombres.has(nombre)) errores.push('nombre físico repetido: ' + tipo);
      nombres.add(nombre);
      if (e.mostrarFilasEnVisor !== undefined && (tipo !== 'sector' || typeof e.mostrarFilasEnVisor !== 'boolean')) errores.push('referencia visual de filas inválida: ' + e.id);
      limpio[t.lista].push({ id: e.id, nombre: e.nombre.trim(), nivel: e.nivel, zona: e.zona,
        ...(tipo === 'sector' && e.mostrarFilasEnVisor === true ? { mostrarFilasEnVisor: true } : {}) });
    }
    if (!esEntero(dato[t.contador],1,1e6)) errores.push('contador físico inválido: ' + tipo);
    limpio[t.contador] = Math.max(dato[t.contador] || 1, ...[...ids, ...limpio.entidadesRetiradas.filter((id) => id.startsWith(t.prefijo))].map((id) => Number(id.slice(t.prefijo.length)) + 1));
  }
  const porTipo = new Map(Object.entries(TIPOS_FISICOS).map(([tipo,t]) => [tipo,new Map(limpio[t.lista].map((e) => [e.id,e]))]));
  const etiquetasPalco = new Set();
  for (const [clave,f] of Object.entries(dato.identidadFisica || {})) {
    if (!f || typeof f !== 'object') continue;
    for (const [tipo,t] of Object.entries(TIPOS_FISICOS)) if (f[t.campo] !== undefined) {
      const e = porTipo.get(tipo).get(f[t.campo]);
      if (!e || e.nivel !== f.nivel || e.zona !== f.zona || (tipo !== 'sector' && clave.startsWith('M'))) errores.push('pertenencia física incompatible: ' + f.id + ' (' + tipo + ')');
      if (tipo === 'fila' && e && f.fila !== undefined && f.fila !== e.nombre) errores.push('etiqueta distinta de la fila física: ' + f.id);
    }
    if (f.filaId && f.grupoId) errores.push('un lugar de palco no pertenece también a una fila: ' + f.id);
    if (f.grupoId) {
      if (!etiquetaOficialValida(f.numeroGrupo)) errores.push('número de lugar de palco inválido: ' + f.id);
      else {
        const etiqueta = JSON.stringify([f.grupoId,nombreFisicoNormalizado(f.numeroGrupo)]);
        if (etiquetasPalco.has(etiqueta)) errores.push('número repetido en palco: ' + f.id);
        etiquetasPalco.add(etiqueta);
      }
    } else if (f.numeroGrupo !== undefined) errores.push('número de palco sin grupo: ' + f.id);
  }
  return limpio;
}

function validarMapa(dato) {
  const cabecera = motivoDeCabecera(dato);
  if (cabecera) return { errores: [cabecera] };
  if (dato.version < 8) {
    // Los formatos anteriores no pueden inyectar pertenencias futuras.
    const anterior = copiarDatos(dato);
    for (const t of Object.values(TIPOS_FISICOS)) { delete anterior[t.lista]; delete anterior[t.contador]; }
    delete anterior.entidadesRetiradas;
    for (const f of Object.values(anterior.identidadFisica || {})) if (f && typeof f === 'object') for (const k of ['sectorId','filaId','grupoId','numeroGrupo']) delete f[k];
    const r = validarMapaNiveles(anterior);
    if (r.errores) return r;
    Object.assign(r.mapa, estructuraFisicaDe({}));
    if (r.mapa.revisionFisica.estado === 'publicada') r.mapa.revisionFisica.huella = huellaRevision(r.mapa);
    generarPlano(definicionDeMapa(r.mapa));
    return r;
  }
  const errores = [];
  const estructura = validarEstructuraFisica(dato, errores);
  if (errores.length) return { errores };
  const entrada = { ...dato, version: 7, revisionFisica: { ...dato.revisionFisica, estado: 'borrador' } };
  // La revision completa se comprueba despues de limpiar tanto dibujo como pertenencias.
  const r = validarMapaNiveles(entrada, dato.version >= 9);
  if (r.errores) return r;
  Object.assign(r.mapa, estructura, { revisionFisica: { recintoId: dato.revisionFisica.recintoId,
    numero: dato.revisionFisica.numero, estado: dato.revisionFisica.estado,
    ...(dato.revisionFisica.estado === 'publicada' ? { huella: dato.revisionFisica.huella } : {}) } });
  if (!['borrador','publicada'].includes(r.mapa.revisionFisica.estado)) return { errores: ['revisión física inválida'] };
  if (r.mapa.revisionFisica.estado === 'publicada' && r.mapa.revisionFisica.huella !== huellaRevision(r.mapa)) return { errores: ['la revisión publicada fue modificada: crea un nuevo borrador'] };
  generarPlano(definicionDeMapa(r.mapa));
  return r;
}

function validarMapaNiveles(dato, admiteHoja = false) {
  const cabecera = motivoDeCabecera(dato);
  if (cabecera) return { errores: [cabecera] };
  if (dato.version < 7) {
    const resultado = validarMapaBase(dato);
    if (resultado.errores) return resultado;
    const m = resultado.mapa;
    m.niveles = [{ id: 'n1', nombre: 'Planta baja' }]; m.siguienteNivel = 2; m.siguienteRegion = 1; m.regionesLibres = [];
    for (const f of Object.values(m.identidadFisica)) f.nivel = 'n1';
    if (m.revisionFisica.estado === 'publicada') m.revisionFisica.huella = huellaRevision(m);
    generarPlano(definicionDeMapa(m));
    return resultado;
  }
  const errores = [];
  if (!Array.isArray(dato.niveles) || !dato.niveles.length || dato.niveles.length > 12) return { errores: ['se requieren de 1 a 12 niveles'] };
  if (!esEntero(dato.siguienteNivel, 2, 1e6) || !esEntero(dato.siguienteRegion, 1, 1e6)) errores.push('contadores de nivel o región inválidos');
  const idsNivel = new Set();
  const nombres = new Set();
  const idsDibujo = new Set();
  const identidad = {};
  const niveles = [];
  let principal;
  for (let i = 0; i < dato.niveles.length; i++) {
    const n = dato.niveles[i];
    if (n?.butacasNumeradas !== undefined && typeof n.butacasNumeradas !== 'boolean') errores.push('opción de butacas numeradas inválida');
    if (n?.siluetaAmplia !== undefined && typeof n.siluetaAmplia !== 'boolean') errores.push('opción de silueta amplia inválida');
    if (n?.estiloAsiento !== undefined && !ESTILOS_ASIENTO.includes(n.estiloAsiento)) errores.push('estilo de asiento inválido');
    if (!n || !/^n[1-9]\d{0,5}$/.test(n.id) || idsNivel.has(n.id) || typeof n.nombre !== 'string' || !n.nombre.trim() || n.nombre.length > 40 ||
        nombres.has(n.nombre.trim().toLocaleUpperCase('es')) || (i > 0 && (!n.plano || typeof n.plano !== 'object'))) { errores.push('nivel inválido o repetido'); continue; }
    idsNivel.add(n.id); nombres.add(n.nombre.trim().toLocaleUpperCase('es'));
    const fisica = Object.fromEntries(Object.entries(dato.identidadFisica || {}).filter(([,f]) => f?.nivel === n.id));
    const local = { ...dato };
    for (const k of CAMPOS_DE_NIVEL) delete local[k];
    Object.assign(local, geometriaDeNivel(i ? n.plano : dato), { niveles: undefined, version: 6,
      identidadFisica: fisica, revisionFisica: { ...dato.revisionFisica, estado: 'borrador' } });
    const resultado = validarMapaBase(local, admiteHoja);
    if (resultado.errores) { errores.push(...resultado.errores.map((e) => dato.niveles.length > 1 ? n.nombre + ': ' + e : e)); continue; }
    const m = resultado.mapa;
    m.regionesLibres = regionesDeMapa(local.regionesLibres, new Set(m.zonas.map((z) => z.id)), errores);
    if (m.hoja && m.regionesLibres.some(r => regionFueraDeHoja(r, m.hoja))) errores.push(n.nombre + ': región fuera de la hoja');
    const aforoAcumulado = motivoDeAforo(Object.keys(identidad).length + Object.keys(m.identidadFisica).length);
    if (aforoAcumulado) return { errores: [aforoAcumulado] };
    for (const p of m.bloquesFilas) {
      if (p.region && !m.regionesLibres.some((r) => r.id === p.region)) errores.push('región desconocida de ' + p.id);
      for (const [clave, a] of Object.entries(p.ajustes || {})) if (m.identidadFisica[p.id + '-' + clave]?.id !== a.id) errores.push('corrección de un ID retirado o distinto');
    }
    const dibujo = [...nodosDeBandas(m.bandas).map((p) => p.id), ...piezasDe(m).filter((p) => p.id).map((p) => p.id), ...m.regionesLibres.map((r) => r.id)];
    for (const id of dibujo) { if (idsDibujo.has(id)) errores.push('ID de dibujo repetido entre niveles: ' + id); idsDibujo.add(id); }
    for (const [k, f] of Object.entries(m.identidadFisica)) { if (identidad[k]) errores.push('clave de lugar repetida entre niveles'); identidad[k] = f; }
    const presentacion = { ...(n.butacasNumeradas ? { butacasNumeradas: true } : {}), ...(n.siluetaAmplia ? { siluetaAmplia: true } : {}) };
    if (n.estiloAsiento !== undefined) presentacion.estiloAsiento = n.estiloAsiento;
    if (!i) { principal = m; niveles.push({ id: n.id, nombre: n.nombre.trim(), ...presentacion }); }
    else niveles.push({ id: n.id, nombre: n.nombre.trim(), ...presentacion, plano: geometriaDeNivel(m) });
  }
  if (errores.length) return { errores };
  if (Object.keys(identidad).length !== Object.keys(dato.identidadFisica || {}).length) return { errores: ['nivel físico desconocido en el inventario'] };
  const ids = Object.values(identidad).map((f) => f.id);
  if (new Set(ids).size !== ids.length) return { errores: ['ID físico repetido entre niveles'] };
  const aforo = motivoDeAforo(ids.length);
  if (aforo) return { errores: [aforo] };
  const mapa = { ...principal, niveles, identidadFisica: identidad,
    siguienteNivel: Math.max(dato.siguienteNivel, ...niveles.map((n) => Number(n.id.slice(1)) + 1)),
    siguienteRegion: dato.siguienteRegion, revisionFisica: { ...dato.revisionFisica } };
  for (const k of ['siguiente', 'siguienteBanda', 'siguienteBloque', 'siguienteForma', 'siguienteButaca']) {
    mapa[k] = Math.max(mapa[k], ...niveles.filter((n) => n.plano).flatMap((n) => piezasDe(n.plano).map((p) => {
      const prefijo = { siguiente: 'M', siguienteBloque: 'F', siguienteForma: 'P', siguienteButaca: 'B' }[k];
      return prefijo && p.id?.startsWith(prefijo) ? Number(p.id.slice(1)) + 1 : 1;
    })));
  }
  mapa.siguienteBanda = Math.max(mapa.siguienteBanda, ...[...idsDibujo].map((id) => Number(id.match(/^banda(\d+)$/)?.[1] || 0) + 1));
  mapa.siguienteRegion = Math.max(mapa.siguienteRegion, ...[...idsDibujo].map((id) => Number(id.match(/^region(\d+)$/)?.[1] || 0) + 1));
  // Las reglas por asiento pertenecen al documento completo, no a la vista local.
  mapa.bloqueadas = [...new Set(dato.bloqueadas || [])]; mapa.zonasDeAsiento = { ...(dato.zonasDeAsiento || {}) };
  mapa.zonasFisicasConfirmadas = { ...(dato.zonasFisicasConfirmadas || {}) };
  if (mapa.revisionFisica.estado === 'publicada' && mapa.revisionFisica.huella !== huellaRevision(mapa)) return { errores: ['la revisión publicada fue modificada: crea un nuevo borrador'] };
  generarPlano(definicionDeMapa(mapa));
  return { mapa };
}

function agregarRegion(plano, nombre) {
  if ((plano.regionesLibres || []).length >= 100 || typeof nombre !== 'string' || !nombre.trim() || nombre.trim().length > 40) return { motivo: 'nombre de región inválido o límite de 100 regiones' };
  const nuevo = copiarPlano(plano);
  const id = 'region' + (nuevo.siguienteRegion || 1);
  nuevo.siguienteRegion = (nuevo.siguienteRegion || 1) + 1;
  nuevo.regionesLibres.push({ id, nombre: nombre.trim(), x: 1, y: 0,
    ancho: Math.min(6, plano.hoja?.ancho ?? 6), alto: Math.min(8, plano.hoja?.alto ?? 8), giro: 0 });
  return nuevo;
}

// Amplia solo el piso visible. Cada banda central conserva su ancho y sus IDs;
// las nuevas verticales vacias reservan el espacio lateral sin generar lugares.
function agregarLateral(plano, sala, lado) {
  if (!['izquierdo', 'derecho'].includes(lado)) return { motivo: 'lado desconocido' };
  if (plano.revisionFisica?.estado === 'publicada') return { motivo: 'crea un borrador para modificar una revisión publicada' };
  if (sala.alto > 999) return { motivo: 'la región lateral supera el alto máximo de 999 celdas' };
  if (plano.bandas.some((b) => esDivision(b) && b.verticales.length >= VERTICALES_MAXIMAS)) return { motivo: 'una franja ya tiene el máximo de bandas verticales (' + VERTICALES_MAXIMAS + ')' };
  const izquierda = lado === 'izquierdo';
  const ancho = 6;
  const margen = ancho + 1;
  if (plano.hoja && plano.hoja.ancho + margen > LADO_MAXIMO_HOJA) return { motivo: 'el lateral supera el ancho máximo de la hoja' };
  const distribucion = distribucionDeSala(sala);
  const nuevaDistribucion = sala.lienzo ? { bloques: [sala.ancho + margen], pasillos: [] } : {
    bloques: izquierda ? [ancho, ...distribucion.bloques] : [...distribucion.bloques, ancho],
    pasillos: izquierda ? [1, ...distribucion.pasillos] : [...distribucion.pasillos, 1],
  };
  const motivo = motivoDistribucion(nuevaDistribucion);
  if (motivo) return { motivo };
  const nuevo = agregarRegion(plano, 'Lateral ' + lado);
  if (nuevo.motivo) return nuevo;
  nuevo.distribucion = nuevaDistribucion;
  if (nuevo.hoja) nuevo.hoja.ancho += margen;
  const idBanda = () => 'banda' + nuevo.siguienteBanda++;
  for (const b of hojasDe(nuevo.bandas)) {
    if (b.ladoRotulo || !(b.tipo === 'filas' || (b.tipo === 'espacio' && b.guias))) continue;
    const colocada = bandaDe(sala, b.id);
    if (colocada.x === 1) b.ladoRotulo = 'izquierdo';
    else if (colocada.x + colocada.anchoOcupado - 1 >= sala.ancho) b.ladoRotulo = 'derecho';
  }
  nuevo.bandas = nuevo.bandas.map((b) => {
    if (b.tipo === 'escenario') return b;
    const lateral = { id: idBanda(), nombre: 'Lateral ' + lado, ancho: margen, bandas: [] };
    if (esDivision(b)) {
      const colocada = sala.bandas.find((p) => p.id === b.id);
      const centrales = b.verticales.map((v, i) => ({ ...v, ancho: colocada.verticales[i].anchoOcupado }));
      return { ...b, verticales: izquierda ? [lateral, ...centrales] : [...centrales, lateral] };
    }
    const central = { id: idBanda(), ancho: sala.ancho, bandas: [b] };
    return { id: idBanda(), tipo: 'division', verticales: izquierda ? [lateral, central] : [central, lateral] };
  });
  const dx = izquierda ? margen : 0;
  for (const { lista } of LISTAS_DE_PIEZAS) nuevo[lista] = nuevo[lista].map((p) => ({ ...p, x: p.x + dx }));
  const franja = sala.bandas.find((b) => b.tipo === 'escenario');
  const escenarioAnterior = plano.escenario === undefined ? { x: 1, y: franja?.y || 0, ancho: sala.ancho, alto: franja?.alto || 2 } : plano.escenario;
  nuevo.escenario = escenarioAnterior ? { ...escenarioAnterior, x: escenarioAnterior.x + dx } : null;
  const region = nuevo.regionesLibres.at(-1);
  nuevo.regionesLibres = nuevo.regionesLibres.map((r) => r.id === region.id ? {
    ...r, x: izquierda ? 1 : sala.ancho + 2, y: 0, ancho, alto: sala.alto,
  } : { ...r, x: r.x + dx });
  return nuevo;
}

// Region grafica: moverla transforma solo los bloques vinculados, no su zona oficial.
function cambiarRegion(plano, sala, id, valores) {
  const region = (plano.regionesLibres || []).find((r) => r.id === id);
  if (!region) return { motivo: 'región desconocida' };
  const r = { ...region, ...valores, giro: normalizarAngulo(valores.giro ?? region.giro) };
  const errores = [];
  regionesDeMapa([r], new Set(zonasDe(plano).map((z) => z.id)), errores);
  if (plano.hoja && regionFueraDeHoja(r, plano.hoja)) return { motivo: 'la región se sale de la hoja' };
  if (errores.length) return { motivo: errores[0] };
  const nuevo = copiarPlano(plano);
  nuevo.regionesLibres = nuevo.regionesLibres.map((p) => p.id === id ? r : p);
  const configs = plano.bloquesFilas.filter((p) => p.region === id).map((p) => {
    const nueva = { ...p, geometria: p.geometria || { ...geometriaInicial(), separacion: 1, separacionFilas: 1 }, giro: normalizarAngulo(p.giro + r.giro - region.giro) };
    const antes = huellaDe(p).lugares[0];
    const despues = huellaDe(nueva).lugares[0];
    const punto = rotarPunto(p.x + antes.dx - region.x, p.y + antes.dy - region.y, r.giro - region.giro);
    return { ...nueva, x: r.x + punto.x - despues.dx, y: r.y + punto.y - despues.dy };
  });
  if (!configs.length) return nuevo;
  // Las regiones no buscan un desplazamiento alternativo: respetan exactamente el gesto.
  const ocupadas = celdasOcupadas(new Set(configs.map((p) => p.id)));
  for (const p of configs) { const motivo = motivoNoCabe(sala, ocupadas, p); if (motivo) return { motivo }; ocuparPieza(ocupadas, p, p.id); }
  nuevo.bloquesFilas = nuevo.bloquesFilas.map((p) => configs.find((c) => c.id === p.id) || p);
  return nuevo;
}

function eliminarRegion(plano, id) {
  const nuevo = copiarPlano(plano);
  nuevo.regionesLibres = nuevo.regionesLibres.filter((r) => r.id !== id);
  nuevo.bloquesFilas = nuevo.bloquesFilas.map((p) => { const copia = { ...p }; if (copia.region === id) delete copia.region; return copia; });
  return nuevo;
}

function validarMapaBase(dato, admiteHoja = false) {
  const cabecera = motivoDeCabecera(dato);
  if (cabecera) return { errores: [cabecera] };
  const errores = [];

  const nombre = typeof dato.nombre === 'string' ? dato.nombre.trim() : '';
  if (!nombre || nombre.length > 80) errores.push('el nombre debe tener entre 1 y 80 caracteres');
  const { distribucion, lienzo } = columnasDeMapa(dato, errores);
  if (admiteHoja && dato.hoja !== undefined &&
      (!ladoDeHojaValido(dato.hoja?.ancho) || !ladoDeHojaValido(dato.hoja?.alto))) {
    errores.push('dimensiones de hoja inválidas: se requieren enteros de ' + LADO_MINIMO_HOJA + ' a ' + LADO_MAXIMO_HOJA);
  }
  const zonasLimpias = zonasDeMapa(dato, errores);
  const idsZona = new Set(zonasLimpias.map((z) => z.id));
  // Desde la version 4, una mesa, un bloque, una butaca suelta o una banda que no es de
  // filas pueden no traer zona: heredan la de la banda que las contiene. Si la traen,
  // tiene que ser una zona del mapa.
  const con = {
    errores,
    zonaDeFilas: (zona) => zona !== 'mesas' && idsZona.has(zona),
    zonaHeredable: (zona) => zona === undefined || idsZona.has(zona),
  };
  usarZonas(zonasLimpias);   // disponerBandas toma de aqui los nombres por defecto

  const { bandas, ids: idsBanda } = bandasDeMapa(dato, con);
  if (!errores.length && distribucion) {
    const { error } = disponerBandas(bandas, rejillaDeBloques(distribucion).ancho);
    if (error) errores.push(error);
  }
  const { limpias: mesasLimpias, ids: idsMesa } = mesasDeMapa(dato, con);
  const { limpias: bloquesLimpios, ids: idsBloque } = bloquesDeMapa(dato, con);
  const { limpias: formasLimpias, ids: idsForma } = formasDeMapa(dato, con);
  const { limpias: butacasLimpias, ids: idsButaca } = butacasSueltasDeMapa(dato, con);
  const escenarioLimpio = escenarioDeMapa(dato, errores);
  const antecedentesComerciales = antecedentesDeMapa(dato, errores);
  const identidadFisica = identidadDeMapa(dato, errores, idsZona);

  const bloqueadas = dato.bloqueadas === undefined ? [] : dato.bloqueadas;
  if (!Array.isArray(bloqueadas) || !bloqueadas.every((id) => typeof id === 'string' && id.length <= 60)) {
    errores.push('la lista de butacas bloqueadas no es válida');
  }
  const zonasDeAsiento = zonasDeAsientoDeMapa(dato, errores, idsZona);
  const confirmadas = zonasDeAsientoDeMapa({ zonasDeAsiento: dato.zonasFisicasConfirmadas }, errores, idsZona);
  for (const [id, zona] of Object.entries(confirmadas)) {
    if (zonasDeAsiento[id] !== zona) errores.push('asiento ' + id + ': confirmación de zona física desactualizada');
  }
  if (errores.length) return { errores };

  // Los contadores nunca por debajo de lo que ya existe: un id no se reutiliza.
  const maximo = (ids, patron) => [...ids].reduce((mayor, id) => Math.max(mayor, Number((id.match(patron) || [])[1]) || 0), 0);
  const contador = (valor, ids, patron) =>
    Math.max(esEntero(valor, 1, 1e6) ? valor : 1, maximo(ids, patron) + 1);
  const mapa = {
    formato: FORMATO_MAPA, version: VERSION_MAPA, nombre,
    guardado: typeof dato.guardado === 'string' ? dato.guardado.slice(0, 40) : null,
    ...(admiteHoja ? datosHoja(dato) : {}),
    ...(lienzo ? { lienzo: true } : {}),
    distribucion, bandas, mesas: mesasLimpias, bloquesFilas: bloquesLimpios,
    formas: formasLimpias, butacasSueltas: butacasLimpias,
    ...(escenarioLimpio !== undefined ? { escenario: escenarioLimpio } : {}),
    bloqueadas: [...new Set(bloqueadas)],
    zonasDeAsiento,
    zonasFisicasConfirmadas: confirmadas,
    siguiente: contador(dato.siguiente, idsMesa, /^M(\d+)$/),
    siguienteBanda: contador(dato.siguienteBanda, idsBanda, /^banda(\d+)$/),
    siguienteBloque: contador(dato.siguienteBloque, idsBloque, /^F(\d+)$/),
    siguienteForma: contador(dato.siguienteForma, idsForma, /^P(\d+)$/),
    zonas: zonasLimpias,
    antecedentesComerciales,
    siguienteZona: contador(dato.siguienteZona, idsZona, /^zona(\d+)$/),
    siguienteButaca: contador(dato.siguienteButaca, idsButaca, /^B(\d+)$/),
    ...(dato.version >= 6 ? { identidadFisica, idsRetirados: [...dato.idsRetirados], siguienteLugar: dato.siguienteLugar,
      modoNumeracion: dato.modoNumeracion, revisionFisica: { recintoId: dato.revisionFisica.recintoId, numero: dato.revisionFisica.numero, estado: dato.revisionFisica.estado,
        ...(dato.revisionFisica.estado === 'publicada' ? { huella: dato.revisionFisica.huella } : {}) } } : {}),
  };
  // Contar con las medidas limpias antes de crear miles de objetos de butaca.
  const rejilla = rejillaDeBloques(distribucion);
  const dispuesta = disponerBandas(bandas, rejilla.ancho);
  const aforoPrevio = hojasDe(dispuesta.colocadas).reduce((n, b) => n + (b.tipo === 'filas'
    ? b.filas * columnasDeBanda(rejilla, b).length : 0), 0)
    + bloquesLimpios.reduce((n, b) => n + b.ancho * b.filas, 0)
    + mesasLimpias.reduce((n, m) => n + (esMesaRedonda(m) ? m.lugares : m.largo * (m.unLado ? 1 : 2) + (m.cabeceras ? 2 : 0)), 0)
    + butacasLimpias.length;
  const exceso = motivoDeAforo(aforoPrevio);
  if (exceso) return { errores: [exceso] };
  const sala = generarPlano(definicionDeMapa(mapa));
  if (sala.errorDeBandas) return { errores: [sala.errorDeBandas] };
  const aforo = motivoDeAforo(butacas.length);
  if (aforo) return { errores: [aforo] };
  const fallo = primeraPiezaQueNoCabe(sala);
  if (fallo) return { errores: [fallo.pieza.nombre + ' ' + fallo.motivo] };
  if (dato.version >= 6) {
    const claves = new Set(butacas.map((b) => b.claveDiseno));
    if (claves.size !== Object.keys(identidadFisica).length || Object.keys(identidadFisica).some((k) => !claves.has(k))) return { errores: ['el inventario físico no coincide con los lugares del dibujo'] };
    const etiquetas = new Set();
    for (const f of Object.values(identidadFisica)) if (f.numero) {
      const clave = claveEtiquetaFisica(f);
      if (etiquetas.has(clave)) return { errores: ['etiqueta oficial repetida'] };
      etiquetas.add(clave);
    }
  } else {
    const migrado = sincronizarIdentidad(mapa);
    Object.assign(mapa, { identidadFisica: migrado.identidadFisica, idsRetirados: migrado.idsRetirados,
      siguienteLugar: migrado.siguienteLugar, modoNumeracion: migrado.modoNumeracion, revisionFisica: migrado.revisionFisica });
  }
  if (mapa.revisionFisica.estado === 'publicada' && mapa.revisionFisica.huella !== huellaRevision(mapa)) return { errores: ['la revisión publicada fue modificada: crea un nuevo borrador'] };
  return { mapa };
}

// Confirma expresamente que las zonas pintadas son ubicaciones fisicas. Los mapas
// antiguos no traen esta evidencia: pudieron usar la misma accion solo para precio.
function confirmarZonasFisicas(plano, lote = null) {
  if (plano.revisionFisica?.estado === 'publicada') return { motivo: 'Crea una revisión en borrador.' };
  const asignadas = plano.zonasDeAsiento || {};
  if (!lote) return { ...copiarPlano(plano), zonasFisicasConfirmadas: { ...asignadas } };
  const confirmadas = { ...plano.zonasFisicasConfirmadas };
  for (const id of lote.ids) {
    if (!asignadas[id] || asignadas[id] !== lote.zona || confirmadas[id] === lote.zona) {
      return { motivo: 'Las asignaciones cambiaron. Vuelve a revisar el grupo.' };
    }
    confirmadas[id] = lote.zona;
  }
  return { ...copiarPlano(plano), zonasFisicasConfirmadas: confirmadas };
}

// El editor necesita los IDs para navegar. El catalogo conserva los mensajes y su orden.
function problemasDeCatalogo(mapa, lista) {
  const problemas = [];
  const avisar = (tipo, ids, mensaje) => problemas.push({ tipo, ids, mensaje });
  const usados = new Map();
  const porZona = new Map();
  const porGrupo = new Map();
  for (const b of lista) {
    if (!porZona.has(b.zona)) porZona.set(b.zona, []);
    porZona.get(b.zona).push(b.id);
    if (b.grupo) {
      if (!porGrupo.has(b.grupo.id)) porGrupo.set(b.grupo.id, []);
      porGrupo.get(b.grupo.id).push(b);
    }
  }
  const normalizar = (s) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleUpperCase('es');
  const nombres = new Map();
  const indice = new Map(mapa.zonas.map(z => [z.id, z]));
  for (const z of mapa.zonas.filter((z) => porZona.has(z.id))) {
    const nombre = normalizar(z.nombre);
    if (/^ZONA(?: \d+)?$/.test(nombre)) avisar('provisional', porZona.get(z.id), 'la zona ' + z.id + ' necesita un nombre definitivo');
    if (nombres.has(nombre)) avisar('nombre', [...porZona.get(nombres.get(nombre)), ...porZona.get(z.id)], 'nombre de zona repetido: ' + z.nombre);
    nombres.set(nombre, z.id);
  }
  for (const [id, zona] of Object.entries(mapa.zonasDeAsiento || {})) {
    if (mapa.zonasFisicasConfirmadas?.[id] !== zona) {
      avisar('pendiente', [id], 'confirma la zona física de ' + id + ' (' + indice.get(zona)?.nombre + ')');
    }
  }
  if (mapa.modoNumeracion === 'oficial') for (const f of Object.values(mapa.identidadFisica)) {
    if (!f.numero && !f.grupoId) avisar('incompleta', [f.id], 'asigna una etiqueta oficial al lugar nuevo ' + f.id);
  }
  for (const [id, grupo] of porGrupo) if (grupo.some(b => b.zona !== grupo[0].zona)) {
    avisar('mixta', grupo.map(b => b.id), 'la mesa ' + id + ' tiene lugares en varias zonas físicas');
  }
  for (const b of lista) {
    const zona = indice.get(b.zona);
    if (!zona || !normalizar(zona.nombre)) {
      avisar('sinNombre', [b.id], 'el lugar ' + b.id + ' no tiene zona física con nombre');
      continue;
    }
    const palco = b.grupo?.tipo === 'palco';
    const mesa = Boolean(b.grupo) && !palco;
    const clave = claveEtiquetaFisica({ nivel: b.nivel, zona: b.zona, numero: b.numero,
      sectorId: b.sectorFisico?.id, filaId: b.filaFisica?.id, ...(palco ? { grupoId: b.grupo.id, numeroGrupo: b.numero } : mesa ? { mesa: b.numeroMesa } : { fila: b.fila }) });
    if (usados.has(clave)) avisar('repetida', [usados.get(clave), b.id], 'etiqueta repetida: ' + usados.get(clave) + ' y ' + b.id);
    usados.set(clave, b.id);
  }
  return problemas;
}

// Un lote por nivel y zona. Las mesas se revisan enteras, incluso si cruzan zonas.
function revisionDeLugares(plano, lista) {
  const porLugar = new Map(lista.map(b => [b.id, b]));
  const lotes = new Map();
  const avisos = new Map();
  for (const { tipo, ids } of problemasDeCatalogo(plano, lista)) for (const id of ids) {
    const b = porLugar.get(id);
    if (!b) continue;
    const grupo = tipo === 'mixta' ? b.grupo.id : null;
    const clave = JSON.stringify([tipo, b.nivel, grupo || b.zona]);
    if (!lotes.has(clave)) lotes.set(clave, { clave, tipo, nivel: b.nivel, zona: grupo ? null : b.zona,
      nombre: grupo ? b.grupo.nombre : null, ids: new Set() });
    lotes.get(clave).ids.add(id);
    if (!avisos.has(id)) avisos.set(id, new Set());
    avisos.get(id).add(tipo);
  }
  // El nivel visible se genera al final. Cambiar de piso no debe alterar el orden de revision.
  const orden = new Map(nivelesDe(plano).map((n, i) => [n.id, i]));
  const grupos = [...lotes.values()].sort((a, b) => orden.get(a.nivel) - orden.get(b.nivel));
  const advertencias = grupos.filter(l => l.tipo === 'pendiente').length;
  return { lotes: grupos, avisos, advertencias, errores: grupos.length - advertencias,
    utilizables: lista.filter(b => b.estado !== 'bloqueada').length };
}

// Catalogo de un borrador apto para publicar. El evento, la revision, la tarifa y
// el precio de venta los asignara Sin Taquilla; aqui solo hay identidad local y lugar.
function exportarLugaresDeMapa(dato) {
  const validacion = validarMapa(dato);
  if (validacion.errores) return { errores: validacion.errores };
  const mapa = validacion.mapa;
  const errores = problemasDeCatalogo(mapa, butacas).map(p => p.mensaje);
  if (errores.length) return { errores };
  const lugares = [];
  for (const b of butacas) {
    const zona = zonas[b.zona];
    const palco = b.grupo?.tipo === 'palco';
    const mesa = Boolean(b.grupo) && !palco;
    lugares.push({
      local_place_id: b.id,
      level: { id: b.nivel, name: b.nombreNivel },
      physical_zone: { id: b.zona, name: zona.nombre },
      sector: b.sectorFisico ? { id: b.sectorFisico.id, name: b.sectorFisico.nombre } : null,
      physical_row: b.filaFisica ? { id: b.filaFisica.id, name: b.filaFisica.nombre } : null,
      physical_group: b.grupo ? { id: b.grupo.id, type: palco ? 'box' : 'table', name: b.grupo.nombre } : null,
      group_place_number: b.grupo ? b.numero : null,
      kind: palco ? 'box_place' : mesa ? 'table_place' : 'row_seat',
      row: b.grupo ? null : b.fila,
      seat_number: b.grupo ? null : b.numero,
      table_id: mesa ? b.grupo.id : null,
      table_number: mesa ? b.numeroMesa : null,
      table_place_number: mesa ? b.numero : null,
      label: (mapa.niveles.length > 1 ? b.nombreNivel + ', ' : '') + (b.sectorFisico ? b.sectorFisico.nombre + ', ' : '') + (palco ? zona.nombre + ', ' + b.grupo.nombre + ', lugar ' + b.numero : mesa ? zona.nombre + ', mesa ' + b.numeroMesa + ', lugar ' + b.numero
        : zona.nombre + ', fila ' + b.fila + ', butaca ' + b.numero),
      x: b.x, y: b.y, orientation: b.mira, blocked: b.estado === 'bloqueada',
    });
  }
  return { catalogo: {
    formato: 'selector-asientos/lugares', version: 5, mapa: mapa.nombre,
    revision: { ...mapa.revisionFisica }, modoNumeracion: mapa.modoNumeracion, idsRetirados: [...mapa.idsRetirados],
    niveles: copiarDatos(mapa.niveles).map(({ id, nombre }) => ({ id, nombre })),
    sectores: copiarDatos(mapa.sectores), filas: copiarDatos(mapa.filasFisicas),
    grupos: gruposFisicosDelCatalogo(mapa, butacas), entidadesRetiradas: [...mapa.entidadesRetiradas], lugares,
  } };
}

function gruposFisicosDelCatalogo(plano, lista) {
  const grupos = new Map((plano.palcos || []).map((e) => [e.id, { ...e, tipo: 'palco', lugares: [] }]));
  for (const b of lista) if (b.grupo) {
    if (!grupos.has(b.grupo.id)) grupos.set(b.grupo.id, { id: b.grupo.id, tipo: 'mesa', nombre: b.grupo.nombre, nivel: b.nivel, zona: b.zona, lugares: [] });
    grupos.get(b.grupo.id).lugares.push(b.id);
  }
  return [...grupos.values()];
}

// Cambia los bloques y pasillos de toda la sala y recoloca las mesas:
// - Con el mismo numero de bloques, cada mesa se queda en su bloque y a la misma
//   distancia de su inicio.
// - Si cambia el numero de bloques, conserva su posicion relativa en el ancho de
//   la sala y se ajusta al bloque mas cercano. Asi, al quitar o poner pasillos,
//   las mesas ni se amontonan ni se quedan todas en el primer bloque.
// En ambos casos no se sale de su bloque si cabe. Si aun asi no cabe, lo detecta
// primeraPiezaQueNoCabe al aplicar.
function cambiarDistribucion(plano, sala, distribucion) {
  const nueva = rejillaDeBloques(distribucion);
  const nuevo = copiarPlano(plano);
  nuevo.distribucion = { bloques: [...distribucion.bloques], pasillos: [...distribucion.pasillos] };
  // Un escenario a todo el ancho sigue a todo el ancho.
  if (nuevo.escenario && nuevo.escenario.x === 1 && nuevo.escenario.ancho === sala.ancho) {
    nuevo.escenario.ancho = nueva.ancho;
  }
  const dentro = (bloque, x, ancho) => bloque[0] + Math.max(0, Math.min(x - bloque[0], bloque.length - ancho));
  for (const m of nuevo.mesas) {
    const i = sala.bloques.findIndex((b) => b.includes(m.x));
    if (i < 0) continue;
    const ancho = huellaDe(m).ancho;
    if (nueva.bloques.length === sala.bloques.length) {
      const destino = nueva.bloques[i];
      m.x = dentro(destino, destino[0] + (m.x - sala.bloques[i][0]), ancho);
      continue;
    }
    const objetivo = Math.round(((m.x - 1) / sala.ancho) * nueva.ancho) + 1;
    const distancia = (b) => (objetivo < b[0] ? b[0] - objetivo : objetivo > b.at(-1) ? objetivo - b.at(-1) : 0);
    const cercano = nueva.bloques.reduce((mejor, b) => (distancia(b) < distancia(mejor) ? b : mejor));
    m.x = dentro(cercano, objetivo, ancho);
  }
  return nuevo;
}

// Cambia la zona de una banda. Sin zona ('' o null) se la quita: un espacio o una
// franja sin zona no da precio a nada y lo de dentro hereda de mas afuera.
function cambiarZonaBanda(plano, id, zona) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  if (!u) return { motivo: 'esa banda ya no existe' };
  if (zona && !zonasDe(nuevo).some((z) => z.id === zona)) return { motivo: 'esa zona ya no existe' };
  if (u.item.tipo === 'filas' && !zona) return { motivo: 'una banda de filas necesita una zona' };
  if (zona) u.item.zona = zona;   // un nombre puesto a mano se queda; el de por defecto sigue a la zona
  else delete u.item.zona;
  return nuevo;
}

// Crear una zona explicitamente no cambia el nombre propio de la banda.
// El hueco de una zona nueva: el primer id «zonaN» libre y un nombre que no choque,
// numerado a partir del que se pida («General 2»). No toca el plano, lo devuelve, y es
// el unico sitio donde se decide como se llama y que id lleva una zona recien nacida.
function zonaNueva(lista, siguiente, nombreBase) {
  const base = String(nombreBase || '').trim().slice(0, NOMBRE_MAXIMO) || 'Zona';
  let nombre = base;
  for (let n = 2; lista.some((z) => z.nombre.toLowerCase() === nombre.toLowerCase()); n++) nombre = base + ' ' + n;
  let k = siguiente || 1;
  while (lista.some((z) => z.id === 'zona' + k)) k++;
  return { zona: { id: 'zona' + k, nombre }, siguiente: k + 1 };
}

function zonaNuevaParaBanda(plano, id, nombre) {
  if (!ubicar(plano.bandas, id)) return { motivo: 'esa banda ya no existe' };
  const nuevo = agregarZona(plano, nombre);
  if (nuevo.motivo) return nuevo;
  ubicar(nuevo.bandas, id).item.zona = nuevo.zonas.at(-1).id;
  return nuevo;
}

// Las mesas que caen dentro de una banda, franja o vertical (tambien las de sus bandas
// interiores: su region esta dentro). Es lo que permite vender de golpe toda una zona de
// mesas por mesa o por lugares.
function mesasDeBanda(sala, id, lista = mesas) {
  const region = sala.regiones.find((r) => r.id === id && r.tipo !== 'resto');
  if (!region) return [];
  return lista.filter((m) => m.x >= region.x && m.x < region.x + region.ancho &&
                             m.y >= region.y && m.y < region.y + region.alto).map((m) => m.id);
}

// El unico sitio donde se escribe 'completa'. Las cuatro formas de marcar la venta
// (una mesa, varias, las de una banda o todas) solo cambian en que mesas eligen, asi
// que lo unico que las separa es el filtro que reciben.
function marcarVenta(plano, completa, quiere) {
  const nuevo = copiarPlano(plano);
  for (const mesa of nuevo.mesas || []) {
    if (!quiere(mesa)) continue;
    if (completa) mesa.completa = true;
    else delete mesa.completa;
  }
  return nuevo;
}

// Pone o quita la venta por mesa en todas las mesas de una banda.
function marcarMesasDeBanda(plano, sala, id, completa) {
  const dentro = new Set(mesasDeBanda(sala, id, plano.mesas || []));
  if (!dentro.size) return { motivo: 'esa banda no tiene mesas' };
  return marcarVenta(plano, completa, (m) => dentro.has(m.id));
}

// ---------------------------------------------------------------------------
// Nombres, duplicar y capas.
//
// Cada banda, vertical y franja puede llevar un nombre propio: se dibuja como
// subtitulo en el plano, pero la etiqueta de las butacas sigue siendo la de su
// zona («Luneta, fila C»). Duplicar crea ids nuevos para todo lo copiado; nunca
// copia la ocupacion, si las bloqueadas (son parte del diseño).
// ---------------------------------------------------------------------------
const NOMBRE_MAXIMO = 40;
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const SUFIJO_COPIA = ' (copia)';
const nombreDeCopia = (nombre) => nombre.slice(0, NOMBRE_MAXIMO - SUFIJO_COPIA.length) + SUFIJO_COPIA;

// Pone o quita (con texto vacio) el nombre propio de una banda, vertical o franja.
function renombrarBanda(plano, id, nombre) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  if (!u) return { motivo: 'esa banda ya no existe' };
  if (u.item.tipo === 'escenario') return { motivo: 'la franja del escenario no lleva nombre' };
  const limpio = String(nombre).trim().slice(0, NOMBRE_MAXIMO);
  if (limpio) u.item.nombre = limpio;
  else delete u.item.nombre;
  return nuevo;
}

// Copia las butacas bloqueadas de unas piezas o bandas a sus copias. 'ids' es un
// Map de id original -> id de la copia; el id de una butaca empieza por el suyo.
function copiarBloqueadas(bloqueadas = [], ids) {
  const copias = [];
  for (const id of bloqueadas) {
    // Una butaca suelta no lleva guion: su id es el de la pieza.
    const guion = id.indexOf('-');
    const corte = guion > 0 ? guion : id.length;
    const nuevo = ids.get(id.slice(0, corte));
    if (nuevo) copias.push(nuevo + id.slice(corte));
  }
  return [...bloqueadas, ...copias];
}

// Lo mismo para las zonas asignadas a asientos: la copia lleva la zona del original.
function copiarZonasDeAsiento(zonasDeAsiento = {}, ids) {
  const copia = { ...zonasDeAsiento };
  for (const [id, zona] of Object.entries(zonasDeAsiento)) {
    const [nuevo] = copiarBloqueadas([id], ids).slice(1);
    if (nuevo) copia[nuevo] = zona;
  }
  return copia;
}

function copiarIdentidadesDePiezas(plano, ids, origen = plano) {
  if (!plano.identidadFisica) return plano;
  const copia = copiarPlano(plano);
  const usados = new Set([...Object.values(copia.identidadFisica).map((f) => f.id), ...copia.idsRetirados]);
  const bloqueadas = new Set(origen.bloqueadas);
  const nuevas = new Set(copia.bloqueadas);
  for (const [clave, f] of Object.entries(origen.identidadFisica)) {
    const [nueva] = copiarBloqueadas([clave], ids).slice(1);
    if (!nueva) continue;
    let id = nueva;
    if (usados.has(id)) do { id = 'L' + copia.siguienteLugar++; } while (usados.has(id));
    usados.add(id);
    copia.identidadFisica[nueva] = { id, zona: f.zona, nivel: f.nivel || 'n1', ...(f.sectorId ? { sectorId: f.sectorId } : {}) };
    if (bloqueadas.has(f.id)) nuevas.add(id);
    if (origen.zonasDeAsiento?.[f.id]) copia.zonasDeAsiento[id] = origen.zonasDeAsiento[f.id];
    if (origen.zonasFisicasConfirmadas?.[f.id]) copia.zonasFisicasConfirmadas[id] = origen.zonasFisicasConfirmadas[f.id];
  }
  copia.bloqueadas = [...nuevas];
  const destinos = new Set(ids.values());
  for (const p of copia.bloquesFilas) if (destinos.has(p.id) && p.ajustes) {
    p.ajustes = Object.fromEntries(Object.entries(p.ajustes).map(([clave, a]) => [clave, { ...a, id: copia.identidadFisica[p.id + '-' + clave]?.id }]));
  }
  return copia;
}

// Asigna una zona a un asiento. Si es su zona de siempre ('original'), se quita la
// asignacion. Devuelve el plano nuevo.
function asignarZonaAsiento(plano, id, zona, original, clave = id) {
  const nuevo = copiarPlano(plano);
  nuevo.zonasDeAsiento = { ...(nuevo.zonasDeAsiento || {}) };
  if (zona === original) delete nuevo.zonasDeAsiento[id];
  else nuevo.zonasDeAsiento[id] = zona;
  const directa = nuevo.identidadFisica?.[clave];
  const fisica = directa?.id === id ? directa : Object.values(nuevo.identidadFisica || {}).find((f) => f.id === id);
  if (fisica) fijarZonaInventario(nuevo, fisica, zona);
  return nuevo;
}

// La copia de una mesa, bloque, forma o butaca suelta, con id nuevo, junto a la
// original: a su derecha, si no debajo, y si no en el sitio libre mas cercano. Usa
// las celdas de la sala generada desde 'plano'. Devuelve el plano nuevo (el id de
// la copia es el del contador de su lista antes de llamar) o { motivo }.
function duplicarPieza(plano, sala, id) {
  if (id === 'escenario') return { motivo: 'el escenario no se puede duplicar' };
  const tipoDeLista = listaDeId(id);
  const nuevo = copiarPlano(plano);
  const lista = tipoDeLista && nuevo[tipoDeLista.lista];
  const original = lista && lista.find((p) => p.id === id);
  if (!original) return { motivo: 'esa pieza ya no existe' };
  const copia = { ...original, id: nuevoIdDe(nuevo, tipoDeLista) };
  if (copia.nombre) copia.nombre = nombreDeCopia(copia.nombre);
  const sitio = sitioParaCopia(sala, celdasOcupadas(null), copia);
  if (!sitio) return { motivo: 'no hay sitio libre para la copia' };
  lista.push(sitio);
  nuevo.bloqueadas = copiarBloqueadas(nuevo.bloqueadas, new Map([[id, copia.id]]));
  nuevo.zonasDeAsiento = copiarZonasDeAsiento(nuevo.zonasDeAsiento, new Map([[id, copia.id]]));
  return copiarIdentidadesDePiezas(nuevo, new Map([[id, copia.id]]));
}

// ---------------------------------------------------------------------------
// Varias piezas a la vez.
//
// El editor puede tener seleccionadas varias piezas (mesas, bloques, formas y
// butacas sueltas; el escenario no entra: es unico y no se duplica ni se elimina).
// Mover, duplicar y eliminar trabajan con la lista entera, y mover es **todo o
// nada**: si una sola no cabe, no se mueve ninguna y se dice cual.
// ---------------------------------------------------------------------------
// Las piezas que atrapa un marco de seleccion: entra la que tiene la mitad o mas de
// su huella dentro. Asi no hace falta rodear una mesa entera para llevarsela.
function piezasEnMarco(piezas, marco) {
  return piezas.filter((p) => {
    const { ancho, alto } = huellaDe(p);
    const dentroX = Math.min(marco.x2 + 1, p.x + ancho) - Math.max(marco.x1, p.x);
    const dentroY = Math.min(marco.y2 + 1, p.y + alto) - Math.max(marco.y1, p.y);
    if (dentroX <= 0 || dentroY <= 0) return false;
    return dentroX * dentroY * 2 >= ancho * alto;
  }).map((p) => p.id);
}

// La caja que ocupan varias piezas, en celdas.
function cajaDePiezas(piezas) {
  const cajas = piezas.map((p) => ({ p, geo: huellaDe(p) }));
  const x = Math.min(...cajas.map((c) => c.p.x));
  const y = Math.min(...cajas.map((c) => c.p.y));
  return { x, y,
    ancho: Math.max(...cajas.map((c) => c.p.x + c.geo.ancho)) - x,
    alto: Math.max(...cajas.map((c) => c.p.y + c.geo.alto)) - y };
}

// El nombre de una pieza a partir de su configuracion: el mismo que le pone la sala al
// generarse, para que los avisos digan «Mesa 3» y no «M3».
const nombreDeConfig = (c) => c.nombre || (esBloqueFilas(c) ? 'Bloque ' + c.id.slice(1)
  : esForma(c) ? FORMAS[c.forma].nombre + ' ' + c.id.slice(1)
  : esButacaSuelta(c) ? 'Butaca suelta ' + c.id.slice(1) : 'Mesa ' + c.id.slice(1));

// La configuracion guardada de una pieza dentro de un plano, por id.
const configEnPlano = (plano, id) => {
  const tipoDeLista = listaDeId(id);
  const lista = tipoDeLista && plano[tipoDeLista.lista];
  return (lista && lista.find((p) => p.id === id)) || null;
};

// Centrar la plantilla en la celda indicada. En los bordes, apoyar toda la
// huella dentro del papel. El exterior conserva sus coordenadas para que
// soltar fuera nunca acabe colocando una pieza dentro por accidente.
function origenDeInsercion(sala, geo, celda) {
  function inicio(valor, primero, lado, largo) {
    if (valor < primero || valor >= primero + lado) return valor;
    return Math.max(primero, Math.min(valor - Math.floor(largo / 2), primero + lado - largo));
  }
  return { x: inicio(celda.x, 1, sala.hoja.ancho, geo.ancho),
    y: inicio(celda.y, 0, sala.hoja.alto, geo.alto) };
}

// Una ampliacion solo es util si elimina TODOS los impedimentos. Probar el
// destino exacto en la hoja propuesta, sin buscar otro hueco ni gastar IDs.
function ampliacionParaColocar(plano, sala, destinos, nueva) {
  if (nueva && motivoDeAforo(butacas.length + huellaDe(destinos[0]).lugares.length)) return null;
  let { ancho, alto } = sala.hoja;
  for (const pieza of destinos) {
    for (const r of rectangulosDePieza(pieza)) {
      ancho = Math.max(ancho, Math.ceil(r.x + r.ancho - 1 - 1e-7));
      alto = Math.max(alto, Math.ceil(r.y + r.alto - 1e-7));
    }
  }
  if (ancho === sala.hoja.ancho && alto === sala.hoja.alto) return null;
  const ampliado = cambiarTamanoHoja(plano, sala, ancho, alto);
  if (ampliado.motivo) return null;
  const mayor = { ...sala, hoja: ampliado.hoja, filas: { min: 0, max: alto - 1 } };
  const ocupadas = celdasOcupadas(nueva ? null : new Set(destinos.map(p => p.id)));
  for (const destino of destinos) {
    if (motivoNoCabe(mayor, ocupadas, destino)) return null;
    ocuparPieza(ocupadas, destino, nombreDeConfig(destino));
  }
  return ampliado;
}

function moverPiezas(plano, sala, ids, dx, dy) {
  if (ids.some((id) => id === 'escenario')) return { motivo: 'el escenario se mueve por su cuenta' };
  const nuevo = copiarPlano(plano);
  const ocupadas = celdasOcupadas(new Set(ids));
  const destinos = [];
  for (const id of ids) {
    const config = configEnPlano(nuevo, id);
    if (!config) return { motivo: 'esa pieza ya no existe' };
    const destino = { ...config, x: config.x + dx, y: config.y + dy };
    const motivo = motivoNoCabe(sala, ocupadas, destino);
    if (motivo) return { motivo: nombreDeConfig(config) + ' ' + motivo };
    destinos.push({ config, destino });
  }
  for (const { config, destino } of destinos) Object.assign(config, { x: destino.x, y: destino.y });
  return nuevo;
}

// Duplica varias piezas conservando las distancias entre ellas: el grupo entero se
// copia a la derecha de su caja y, si ahi no cabe entero, debajo.
function duplicarPiezas(plano, sala, ids) {
  if (ids.some((id) => id === 'escenario')) return { motivo: 'el escenario no se puede duplicar' };
  const piezas = ids.map((id) => configEnPlano(plano, id)).filter(Boolean);
  if (piezas.length !== ids.length) return { motivo: 'esa pieza ya no existe' };
  const caja = cajaDePiezas(piezas);
  const ocupadas = celdasOcupadas(null);
  const desplazamiento = [[caja.ancho, 0], [0, caja.alto]].find(([dx, dy]) =>
    piezas.every((p) => !motivoNoCabe(sala, ocupadas, { ...p, x: p.x + dx, y: p.y + dy })));
  if (!desplazamiento) return { motivo: 'no hay sitio libre para las copias' };
  const [dx, dy] = desplazamiento;
  const nuevo = copiarPlano(plano);
  const copias = new Map();
  for (const id of ids) {
    const tipoDeLista = listaDeId(id);
    const original = configEnPlano(nuevo, id);
    const copia = { ...original, id: nuevoIdDe(nuevo, tipoDeLista), x: original.x + dx, y: original.y + dy };
    if (copia.nombre) copia.nombre = nombreDeCopia(copia.nombre);
    nuevo[tipoDeLista.lista].push(copia);
    copias.set(id, copia.id);
  }
  nuevo.bloqueadas = copiarBloqueadas(nuevo.bloqueadas, copias);
  nuevo.zonasDeAsiento = copiarZonasDeAsiento(nuevo.zonasDeAsiento, copias);
  return { plano: copiarIdentidadesDePiezas(nuevo, copias), ids: [...copias.values()] };
}

// El lazo toma el centro de cada pieza, incluidas las formas sin butacas.
function piezasEnLazo(piezas, puntos) {
  return piezas.filter(p => {
    const geo = p.geo || huellaDe(p);
    const x = p.x + geo.ancho / 2;
    const y = p.y + geo.alto / 2;
    let dentro = false;
    let a = puntos.at(-1);
    for (const b of puntos) {
      if ((a.y > y) !== (b.y > y) && x < a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)) dentro = !dentro;
      a = b;
    }
    return dentro;
  }).map(p => p.id);
}

// Alinear por borde inicial o repartir el espacio libre entre extremos fijos.
// La rejilla admite una diferencia de una celda cuando la division no es exacta.
function ordenarPiezas(plano, sala, ids, eje, repartir) {
  if (ids.length < (repartir ? 3 : 2)) return { motivo: 'selecciona más piezas' };
  const piezas = ids.map(id => configEnPlano(plano, id));
  if (piezas.some(p => !p)) return { motivo: 'elige piezas del nivel sin el escenario' };
  piezas.sort((a,b) => a[eje] - b[eje]);
  const medida = eje === 'x' ? 'ancho' : 'alto';
  const largos = piezas.map(p => huellaDe(p)[medida]);
  const inicio = piezas[0][eje];
  const fin = piezas.at(-1)[eje] + largos.at(-1);
  const hueco = (fin - inicio - largos.reduce((n, l) => n + l, 0)) / (piezas.length - 1);
  if (repartir && hueco < 0) return { motivo: 'separa más los extremos' };
  let posicion = inicio;
  const configs = piezas.map((p, i) => {
    const valor = repartir ? posicion + i * hueco : inicio;
    posicion += largos[i];
    return { ...p, [eje]: repartir && i === piezas.length - 1 ? p[eje] : p.geometria ? valor : Math.round(valor) };
  });
  return aplicarConfigs(plano, sala, configs, true);
}

// Las copias se construyen en un candidato. Los IDs y los bloqueos se confirman
// solo si caben todas, sin compartir ajustes ni etiquetas oficiales con el origen.
function repetirPiezas(plano, sala, origen, ids, cantidad, eje, separacion, destino) {
  if (!esEntero(cantidad, 1, 50) || !esEntero(separacion, 0, ANCHO_MAXIMO) || !ids.length) {
    return { motivo: 'usa de 1 a 50 copias y una separación de 0 a ' + ANCHO_MAXIMO };
  }
  const piezas = ids.map(id => configEnPlano(origen, id));
  if (piezas.some(p => !p)) return { motivo: 'selecciona piezas copiables' };
  const caja = cajaDePiezas(piezas);
  const motivo = motivoDeAforo(butacas.length + cantidad * piezas.reduce((n,p) => n + huellaDe(p).lugares.length, 0));
  if (motivo) return { motivo };
  const ocupadas = celdasOcupadas(null);
  let nuevo = copiarPlano(plano);
  const creadas = [];
  for (let i = 1; i <= cantidad; i++) {
    const dx = destino ? destino.x - caja.x : eje === 'x' ? i * (Math.ceil(caja.ancho) + separacion) : 0;
    const dy = destino ? destino.y - caja.y : eje === 'y' ? i * (Math.ceil(caja.alto) + separacion) : 0;
    const copias = new Map();
    for (const p of piezas) {
      const tipo = listaDeId(p.id);
      const c = { ...p, id: nuevoIdDe(nuevo, tipo), x: p.x + dx, y: p.y + dy };
      if (!c.geometria && (!Number.isInteger(c.x) || !Number.isInteger(c.y))) return { motivo: 'ajusta el destino a la rejilla' };
      const fallo = motivoNoCabe(sala, ocupadas, c);
      if (fallo) return { motivo: 'copia ' + i + ' de ' + nombreDeConfig(p) + ' ' + fallo };
      ocuparPieza(ocupadas, c, nombreDeConfig(c));
      if (c.nombre) c.nombre = nombreDeCopia(c.nombre);
      nuevo[tipo.lista].push(c);
      copias.set(p.id, c.id);
      creadas.push(c.id);
    }
    nuevo = copiarIdentidadesDePiezas(nuevo, copias, origen);
  }
  return { plano: nuevo, ids: creadas };
}

// Numeracion inicial opcional del asistente. Se calcula una sola vez por lote.
function numerarBloqueNuevo(plano, bloque, fila, numero) {
  if (plano.modoNumeracion !== 'oficial' || !/^[A-Z]{1,4}$/.test(fila) || !/^\d{1,8}$/.test(numero)) {
    return { motivo: 'usa numeración oficial, de 1 a 4 letras de fila y de 1 a 8 dígitos de butaca' };
  }
  const nuevo = copiarPlano(plano);
  const inicial = [...fila].reduce((n, c) => n * 26 + LETRAS.indexOf(c) + 1, 0);
  const ocupadas = new Set(Object.values(nuevo.identidadFisica).map(claveEtiquetaFisica));
  for (let i = 0; i < bloque.filas; i++) for (let j = 0; j < bloque.ancho; j++) {
    const f = nuevo.identidadFisica[bloque.id + '-' + (i + 1) + '-' + (j + 1)];
    f.fila = letraDeFila(inicial - 1 + i);
    f.numero = String(Number(numero) + j).padStart(numero.length, '0');
    const clave = claveEtiquetaFisica(f);
    if (ocupadas.has(clave)) return { motivo: 'ya existe la etiqueta ' + f.fila + ' · ' + f.numero + ' en la zona' };
    ocupadas.add(clave);
  }
  return { plano: nuevo };
}

// Los desplazamientos que se prueban para que un grupo transformado quepa, de menos a
// mas: primero sin moverlo, luego una celda, luego dos.
const DESPLAZAMIENTOS_DE_GRUPO = (() => {
  const lista = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) lista.push({ dx, dy });
  return lista.sort((a, b) => Math.abs(a.dx) + Math.abs(a.dy) - (Math.abs(b.dx) + Math.abs(b.dy)));
})();

// Escribe configuraciones nuevas de varias piezas a la vez: todas o ninguna. Si el grupo
// transformado no cabe donde esta, se prueba desplazarlo **entero** unas celdas, igual que
// colocarCerca con una sola pieza, para que las distancias entre ellas no cambien.
// Devuelve { plano, dx, dy } o { motivo } (el de quedarse en su sitio, que es el util).
function aplicarConfigs(plano, sala, configs, exacto = false) {
  const ocupadas = celdasOcupadas(new Set(configs.map((c) => c.id)));
  const primerMotivo = (dx, dy) => {
    const destinoOcupado = new Map();
    for (const c of configs) {
      const destino = { ...c, x: c.x + dx, y: c.y + dy };
      const motivo = motivoNoCabe(sala, ocupadas, destino) || motivoNoCabe(sala, destinoOcupado, destino);
      if (motivo) return nombreDeConfig(c) + ' ' + motivo;
      ocuparPieza(destinoOcupado, destino, nombreDeConfig(c));
    }
    return null;
  };
  let motivo = null;
  for (const { dx, dy } of DESPLAZAMIENTOS_DE_GRUPO) {
    if (exacto && (dx || dy)) break;
    const fallo = primerMotivo(dx, dy);
    if (fallo) {
      if (!dx && !dy) motivo = fallo;
      continue;
    }
    const nuevo = copiarPlano(plano);
    const porId = new Map(configs.map(c => [c.id, { ...c, x: c.x + dx, y: c.y + dy }]));
    for (const { lista } of LISTAS_DE_PIEZAS) nuevo[lista] = nuevo[lista].map(p => porId.get(p.id) || p);
    return { plano: nuevo, dx, dy };
  }
  return { motivo };
}

// Un palco organiza lugares, pero su geometria sigue siendo la del bloque o butaca.
const piezaDeButaca = (b) => b.grupo?.tipo === 'palco' ? b.bloque || b.suelta : b.grupo?.id || b.bloque || b.suelta;
// La zona propia de varias piezas: sin zona ('' o null) vuelven a heredar la de su banda.
function cambiarZonaDePiezas(plano, ids, zona) {
  const nuevo = copiarPlano(plano);
  for (const id of ids) {
    const config = configEnPlano(nuevo, id);
    if (!config || esForma(config)) continue;   // una forma no tiene butacas ni zona
    if (zona) config.zona = zona;
    else delete config.zona;
  }
  const elegidas = new Set(ids);
  const disposicion = disponerBandas(nuevo.bandas, rejillaDeBloques(nuevo.distribucion).ancho);
  const destinos = new Map(ids.map((id) => {
    const p = configEnPlano(nuevo, id);
    return [id, zona || (p && zonaEnCelda(disposicion, p.x, p.y)) || zonaParaFilas(zonasDe(nuevo))];
  }));
  for (const b of butacas) if (elegidas.has(piezaDeButaca(b))) {
    const f = nuevo.identidadFisica?.[b.claveDiseno || b.id];
    if (f) fijarZonaInventario(nuevo, f, destinos.get(piezaDeButaca(b)));
  }
  return nuevo;
}

// Venta por mesa o por butacas en varias mesas a la vez.
const marcarVentaDeMesas = (plano, ids, completa) =>
  marcarVenta(plano, completa, (m) => ids.includes(m.id));

// Quita varias piezas del plano. El escenario no se elimina: se quita con su boton.
function eliminarPiezas(plano, ids) {
  const nuevo = copiarPlano(plano);
  for (const id of ids) {
    const tipoDeLista = listaDeId(id);
    if (!tipoDeLista) continue;
    nuevo[tipoDeLista.lista] = (nuevo[tipoDeLista.lista] || []).filter((p) => p.id !== id);
  }
  return nuevo;
}

function sitioParaCopia(sala, ocupadas, pieza) {
  const { ancho, alto } = huellaDe(pieza);
  const cabe = (x, y) => !motivoNoCabe(sala, ocupadas, { ...pieza, x, y });
  if (cabe(pieza.x + ancho, pieza.y)) return { ...pieza, x: pieza.x + ancho };
  if (cabe(pieza.x, pieza.y + alto)) return { ...pieza, y: pieza.y + alto };
  let mejor = null;
  for (let y = sala.filas.min; y <= sala.filas.max; y++) {
    for (let x = 1; x <= anchoUtil(sala); x++) {
      const d = Math.abs(x - pieza.x) + Math.abs(y - pieza.y);
      if ((!mejor || d < mejor.d) && cabe(x, y)) mejor = { x, y, d };
    }
  }
  return mejor && { ...pieza, x: mejor.x, y: mejor.y };
}

// Duplica una banda, una vertical o una franja entera, con todo lo que tiene
// dentro (bandas, verticales, mesas y bloques) y ids nuevos. La copia va justo
// despues de la original: debajo, o a su derecha si es una vertical. El id de la
// copia es 'banda' + el contador de antes. Devuelve el plano nuevo o { motivo }.
function duplicarBanda(plano, sala, id) {
  const nuevo = copiarPlano(plano);
  const u = ubicar(nuevo.bandas, id);
  if (!u) return { motivo: 'esa banda ya no existe' };
  if (u.item.tipo === 'escenario') return { motivo: 'la franja del escenario no se puede duplicar' };
  const ids = new Map();
  const nuevoId = (viejo) => {
    const n = 'banda' + nuevo.siguienteBanda++;
    ids.set(viejo, n);
    return n;
  };
  // Sin ocupacion de ejemplo ni mesas automaticas: solo el diseño.
  const copiar = ({ ocupadas, bloqueadasAlFinal, filasDeMesas, ...b }) => ({
    ...b, id: nuevoId(b.id),
    ...(b.verticales ? { verticales: b.verticales.map(copiar) } : {}),
    ...(b.bandas ? { bandas: b.bandas.map(copiar) } : {}),
  });
  const copia = copiar(u.item);
  if (copia.nombre) copia.nombre = nombreDeCopia(copia.nombre);

  if (u.esVertical) {
    if (u.lista.length >= VERTICALES_MAXIMAS) {
      return { motivo: 'ya tiene el máximo de bandas verticales (' + VERTICALES_MAXIMAS + ')' };
    }
    // Los anchos se fijan desde lo que ocupan ahora. La copia mide lo mismo que la
    // original si la ultima vertical puede cederle ese ancho; si no (o si la
    // original es la ultima), la original se parte por la mitad entre las dos.
    const colocadas = bandaDe(sala, u.padre.id).verticales;
    u.lista.forEach((v, i) => { v.ancho = colocadas[i].anchoOcupado; });
    const ancho = colocadas[u.indice].anchoOcupado;
    const esUltima = u.indice === u.lista.length - 1;
    if (!esUltima && u.lista.at(-1).ancho - ancho >= 1) {
      copia.ancho = ancho;
    } else {
      if (ancho < 2) return { motivo: 'no queda ancho para la copia: ' + colocadas[u.indice].nombre + ' mide 1 columna' };
      u.item.ancho = Math.floor(ancho / 2);
      copia.ancho = ancho - u.item.ancho;
    }
    u.lista.splice(u.indice + 1, 0, copia);
    delete u.lista.at(-1).ancho;   // la ultima ocupa el resto
  } else {
    u.lista.splice(u.indice + 1, 0, copia);
  }

  const resultado = reanclarPiezas(plano, nuevo, sala.ancho, sala.ancho);
  // Las piezas que empezaban dentro de la original se copian a la misma distancia
  // de la copia.
  const antes = disponerBandas(plano.bandas, sala.ancho).regiones.find((r) => r.id === id);
  const destino = disponerBandas(resultado.bandas, sala.ancho).regiones.find((r) => r.id === copia.id);
  const dentro = (p) => p.x >= antes.x && p.x < antes.x + antes.ancho && p.y >= antes.y && p.y < antes.y + antes.alto;
  const trasladar = (p, nuevoIdPieza) => {
    ids.set(p.id, nuevoIdPieza);
    return { ...p, id: nuevoIdPieza, x: destino.x + (p.x - antes.x), y: destino.y + (p.y - antes.y),
             ...(p.nombre ? { nombre: nombreDeCopia(p.nombre) } : {}) };
  };
  for (const tipoDeLista of LISTAS_DE_PIEZAS) {
    for (const p of (plano[tipoDeLista.lista] || []).filter(dentro)) {
      resultado[tipoDeLista.lista].push(trasladar(p, nuevoIdDe(resultado, tipoDeLista)));
    }
  }
  resultado.bloqueadas = copiarBloqueadas(resultado.bloqueadas, ids);
  resultado.zonasDeAsiento = copiarZonasDeAsiento(resultado.zonasDeAsiento, ids);
  return copiarIdentidadesDePiezas(resultado, ids);
}

// ---------------------------------------------------------------------------
// Zonas editables. Devuelven un plano nuevo o { motivo }.
// ---------------------------------------------------------------------------
// Cuantas veces usan una zona las bandas y las piezas con zona propia. Una pieza que
// hereda no cuenta: su zona ya la sujeta la banda.
function usosDeZona(plano, id) {
  const locales = [plano, ...nivelesDe(plano).filter((n) => n.plano).map((n) => n.plano)];
  const bandas = locales.flatMap((p) => nodosDeBandas(p.bandas)).filter((b) => zonaDeBanda(b) === id).length;
  const piezas = [...(plano.mesas || []), ...(plano.bloquesFilas || []), ...(plano.butacasSueltas || [])]
    .filter((p) => p.zona === id).length;
  const asientos = Object.values(plano.zonasDeAsiento || {}).filter((z) => z === id).length;
  const fisicos = Object.values(plano.identidadFisica || {}).filter((f) => f.zona === id).length;
  const otrasPiezas = locales.slice(1).flatMap((p) => piezasDe(p)).filter((p) => p.zona === id).length;
  const regiones = locales.flatMap((p) => p.regionesLibres || []).filter((r) => r.zona === id).length;
  const entidades = Object.values(TIPOS_FISICOS).flatMap((t) => plano[t.lista] || []).filter((e) => e.zona === id).length;
  return entidades + bandas + piezas + otrasPiezas + regiones + asientos + (fisicos && !bandas && !piezas && !asientos ? 1 : 0);
}

// Agrega una zona fisica con nombre unico, por defecto «Zona», al final de la lista.
// No la ata a ninguna banda: para eso esta zonaNuevaParaBanda, que delega aqui.
function agregarZona(plano, nombre = 'Zona') {
  const nuevo = copiarPlano(plano);
  const lista = copiarZonas(zonasDe(nuevo));
  if (lista.length >= ZONAS_MAXIMAS) return { motivo: 'ya hay el máximo de zonas (' + ZONAS_MAXIMAS + ')' };
  const { zona, siguiente } = zonaNueva(lista, nuevo.siguienteZona, nombre);
  lista.push(zona);
  nuevo.zonas = lista;
  nuevo.siguienteZona = siguiente;
  return nuevo;
}

// Cambia el nombre fisico; rechaza tarifas para evitar reintroducirlas en el mapa.
function editarZona(plano, id, { nombre, precio, color }) {
  if (precio !== undefined) return { motivo: 'las tarifas se configuran por evento en Sin Taquilla' };
  const nuevo = copiarPlano(plano);
  const lista = copiarZonas(zonasDe(nuevo));
  const zona = lista.find((z) => z.id === id);
  if (!zona) return { motivo: 'esa zona ya no existe' };
  if (color !== undefined) {
    if (!colorDeZonaValido(color)) return { motivo: 'color de zona no válido' };
    zona.color = color;
  }
  if (nombre !== undefined) {
    const limpio = String(nombre).trim();
    if (!limpio || limpio.length > NOMBRE_MAXIMO) return { motivo: 'el nombre de la zona debe tener entre 1 y ' + NOMBRE_MAXIMO + ' caracteres' };
    if (lista.some((z) => z.id !== id && z.nombre.toLowerCase() === limpio.toLowerCase())) {
      return { motivo: 'ya hay una zona llamada «' + limpio + '»' };
    }
    zona.nombre = limpio;
  }
  nuevo.zonas = lista;
  return nuevo;
}

// La vista previa y la confirmacion usan exactamente las mismas reglas. No copiar
// el inventario en cada clic ni dejar que un cambio parcial rompa un grupo.
function preverZonaDeLugares(plano, lista, ids, zona) {
  if (plano.revisionFisica?.estado === 'publicada') return { motivo: 'Crea una revisión en borrador.' };
  if (!zonasDe(plano).some((z) => z.id === zona)) return { motivo: 'Elige una zona de destino.' };
  const cambios = [];
  let ocupadas = 0;
  const mesasAfectadas = new Set();
  const otrasMesas = new Set();
  const etiquetas = new Set();
  for (const b of lista) {
    const seleccionada = ids.has(b.id);
    if (seleccionada && b.estado === 'ocupada') ocupadas++;
    const cambia = seleccionada && b.estado !== 'ocupada' && b.zona !== zona;
    const f = plano.identidadFisica?.[b.claveDiseno || b.id];
    if (cambia) {
      if (f?.sectorId || f?.filaId || f?.grupoId) {
        return { motivo: 'Hay lugares vinculados a un sector, fila física o palco. Revisa su pertenencia en Diseño del recinto.' };
      }
      cambios.push(b);
      if (b.grupo) mesasAfectadas.add(b.grupo.id);
    } else if (b.grupo && b.zona !== zona) otrasMesas.add(b.grupo.id);
    if (plano.modoNumeracion === 'oficial' && f?.numero && (cambia || b.zona === zona)) {
      const clave = claveEtiquetaFisica({ ...f, zona });
      if (etiquetas.has(clave)) return { motivo: 'Se repetiría una etiqueta oficial en la zona de destino.' };
      etiquetas.add(clave);
    }
  }
  for (const id of mesasAfectadas) if (otrasMesas.has(id)) {
    return { motivo: 'La mesa quedaría dividida. Selecciona la mesa completa o exclúyela si tiene lugares ocupados.' };
  }
  return { cambios, ocupadas };
}

function asignarZonaDeLugares(plano, lista, ids, zona) {
  const resultado = preverZonaDeLugares(plano, lista, ids, zona);
  if (resultado.motivo || !resultado.cambios.length) return { ...resultado, plano };
  const nuevo = copiarPlano(plano);
  nuevo.zonasDeAsiento ||= {};
  nuevo.zonasFisicasConfirmadas ||= {};
  for (const b of resultado.cambios) {
    const f = nuevo.identidadFisica?.[b.claveDiseno || b.id];
    if (f) fijarZonaInventario(nuevo, f, zona);
    if (zona === b.zonaOriginal) {
      delete nuevo.zonasDeAsiento[b.id];
      delete nuevo.zonasFisicasConfirmadas[b.id];
    } else {
      nuevo.zonasDeAsiento[b.id] = zona;
      nuevo.zonasFisicasConfirmadas[b.id] = zona;
    }
  }
  return { ...resultado, plano: nuevo };
}

// Solo al desplegar la prevision. Usar el generador real contempla mesas,
// filas oficiales y vecinos que se renumeran sin pertenecer a la seleccion.
function preverNumeracionDeZona(tipo, plano, visibles, ids, zona) {
  const resultado = asignarZonaDeLugares(plano, visibles, ids, zona);
  if (resultado.motivo) return { motivo: resultado.motivo };
  if (!resultado.cambios.length) return { cambios: [] };
  const anteriores = new Map(visibles.map(b => [b.id, b]));
  return conservarEscenaGenerada(() => {
    generarPlano(tipo, resultado.plano);
    const cambios = [];
    for (const b of butacasVisibles()) {
      const antes = anteriores.get(b.id);
      if (antes.fila === b.fila && antes.numero === b.numero && antes.numeroMesa === b.numeroMesa) continue;
      const etiqueta = lugar => lugar.grupo ? 'Mesa ' + lugar.numeroMesa + ' · ' + lugar.numero
        : 'Fila ' + lugar.fila + ' · ' + lugar.numero;
      cambios.push({ id: b.id, antes: etiqueta(antes), despues: etiqueta(b) });
    }
    return { cambios };
  });
}

// Elimina una zona que nadie usa. La de mesas y la ultima zona de filas se quedan.
function motivoEliminarZona(plano, id) {
  const lista = zonasDe(plano);
  const zona = lista.find((z) => z.id === id);
  if (!zona) return 'esa zona ya no existe';
  if (id === 'mesas') return 'la zona de mesas no se puede eliminar';
  if (!lista.some((z) => z.id !== id && z.id !== 'mesas')) return 'debe quedar al menos una zona para filas';
  const usos = usosDeZona(plano, id);
  if (usos) return zona.nombre + ' está en uso (' + plural(usos, 'banda o pieza', 'bandas o piezas') + '); cámbialas de zona antes';
}

function eliminarZona(plano, id) {
  const motivo = motivoEliminarZona(plano, id);
  if (motivo) return { motivo };
  const nuevo = copiarPlano(plano);
  nuevo.zonas = copiarZonas(zonasDe(plano).filter((z) => z.id !== id));
  return nuevo;
}

// Una pieza con butacas fuera de toda banda con zona no tiene de quien heredar,
// asi que se le escribe la propia: el editor no guarda una pieza sin zona.
// Devuelve { plano, fijadas } con los ids a los que hubo que ponersela (el plano es el
// mismo objeto si no hizo falta ninguna).
const LISTAS_CON_BUTACAS = ['mesas', 'bloquesFilas', 'butacasSueltas'];
function fijarZonasSueltas(plano, sala) {
  const fijadas = [];
  for (const lista of LISTAS_CON_BUTACAS) {
    for (const pieza of plano[lista] || []) {
      if (zonas[pieza.zona] || zonaEnCelda(sala, pieza.x, pieza.y)) continue;
      fijadas.push(pieza.id);
    }
  }
  if (!fijadas.length) return { plano, fijadas };
  const zona = zonaParaFilas(zonasDe(plano));
  const nuevo = copiarPlano(plano);
  for (const lista of LISTAS_CON_BUTACAS) {
    for (const pieza of nuevo[lista] || []) if (fijadas.includes(pieza.id)) pieza.zona = zona;
  }
  return { plano: nuevo, fijadas, zona };
}

// ---------------------------------------------------------------------------
// Mesas completas.
//
// Compatibilidad de mapas autonomos: conservan 'completa' y la seleccion conjunta
// historica. En eventos conectados, Sin Taquilla decide modalidad y tarifas;
// alternarLugarEvento exige el conjunto utilizable completo, sin recortarlo.
// ---------------------------------------------------------------------------
// Marca o desmarca una mesa como completa. Devuelve el plano nuevo o { motivo }.
function marcarMesaCompleta(plano, id, completa) {
  if (!(plano.mesas || []).some((m) => m.id === id)) return { motivo: 'esa mesa ya no existe' };
  return marcarVenta(plano, completa, (m) => m.id === id);
}

// Lo mismo para todas las mesas del plano.
const marcarTodasLasMesas = (plano, completa) => marcarVenta(plano, completa, () => true);

// Los lugares de una mesa, en orden.
function agruparLugaresPorGrupo(lista) {
  const grupos = new Map();
  for (const b of lista) if (b.grupo) {
    if (!grupos.has(b.grupo.id)) grupos.set(b.grupo.id, []);
    grupos.get(b.grupo.id).push(b);
  }
  return grupos;
}
const lugaresDeMesa = (id, lista, grupos = null) => grupos ? grupos.get(id) || [] : lista.filter((b) => b.grupo && b.grupo.id === id);

// Elige o suelta una butaca. En una mesa completa, elige o suelta todos sus lugares
// libres a la vez. Devuelve si quedo elegida (o null si no se puede elegir).
function alternarEleccion(ids, butaca, lista, grupos = null) {
  if (!butaca || butaca.estado !== 'libre') return null;
  if (!butaca.grupo || !butaca.grupo.completa) {
    if (ids.delete(butaca.id)) return false;
    ids.add(butaca.id);
    return true;
  }
  const libres = lugaresDeMesa(butaca.grupo.id, lista, grupos).filter((b) => b.estado === 'libre');
  const elegida = libres.some((b) => ids.has(b.id));
  for (const b of libres) {
    if (elegida) ids.delete(b.id);
    else ids.add(b.id);
  }
  return !elegida;
}

// Tras regenerar, una mesa completa con solo parte de sus lugares elegidos (porque se
// marco completa despues, o se agrego un lugar) pasa a tenerlos todos. Devuelve los
// nombres de las mesas que se completaron, para avisar.
function completarMesasElegidas(ids, lista) {
  const completadas = [];
  const grupos = agruparLugaresPorGrupo(lista);
  const mesasCompletas = new Map();
  for (const b of lista) {
    if (b.grupo && b.grupo.completa) mesasCompletas.set(b.grupo.id, b.grupo.nombre);
  }
  for (const [id, nombre] of mesasCompletas) {
    const libres = lugaresDeMesa(id, lista, grupos).filter((b) => b.estado === 'libre');
    const elegidos = libres.filter((b) => ids.has(b.id)).length;
    if (elegidos && elegidos < libres.length) {
      for (const b of libres) ids.add(b.id);
      completadas.push(nombre);
    }
  }
  return completadas;
}

// Las capas de la sala: franjas, verticales y bandas (sin el escenario), en orden
// de arbol. Cada capa tiene su color de seleccion por su posicion en esta lista.
function capasDe(bandas) {
  const ids = [];
  for (const b of bandas) {
    if (b.tipo === 'escenario') continue;
    ids.push(b.id);
    for (const v of b.verticales || []) {
      ids.push(v.id);
      ids.push(...capasDe(v.bandas));
    }
  }
  return ids;
}

// Que banda se selecciona con un clic en la celda (x, y): la mas concreta que la
// contiene. Si esa ya estaba seleccionada (o una de dentro), la que la contiene;
// despues de la de fuera, ninguna. Asi, clic a clic, se sube por el arbol.
function bandaEnCelda(sala, x, y, actual = null) {
  const cadena = sala.regiones
    .filter((r) => r.tipo !== 'resto' && r.id !== 'escenario' &&
                   x >= r.x && x < r.x + r.ancho && y >= r.y && y < r.y + r.alto)
    .sort((a, b) => b.profundidad - a.profundidad)
    .map((r) => r.id);
  const i = cadena.indexOf(actual);
  return i < 0 ? cadena[0] || null : cadena[i + 1] || null;
}

// ---------------------------------------------------------------------------
// Seleccion. Es estado de datos, no del DOM: un conjunto de identificadores.
// Asi sobrevive a redibujar sin leer clases de nodos que van a desaparecer.
// ---------------------------------------------------------------------------
const elegidas = new Set();

// La identidad es banda + fila + numero y es estable entre salas mixtas: solo
// cambia la columna. Lo unico que no sobrevive es una butaca que la nueva sala
// ya no tiene (el pasillo se llevo su lugar, o se quito la banda o la mesa), o
// una que sigue existiendo pero ahi no esta libre. Ambas se devuelven para
// avisar, nunca en silencio.
function conciliarSeleccion(ids, lista) {
  const indice = new Map(lista.map((b) => [b.id, b]));
  const ausentes = [], noLibres = [];
  for (const id of ids) {
    const b = indice.get(id);
    if (!b) ausentes.push(id);
    else if (b.estado !== 'libre') noLibres.push(id);
  }
  for (const id of [...ausentes, ...noLibres]) ids.delete(id);
  return { ausentes, noLibres };
}

// Texto retenido, en unidades UTF-16 de dos bytes: no equivale al heap del motor.
const HISTORIAL_ESTADOS_MAXIMOS = 51;
const HISTORIAL_BYTES_MAXIMOS = 16 * 1024 * 1024;
const bytesDeEstadoHistorial = (estado) => 2 * ((estado.plano?.length || 0) + estado.firma.length);

// En documentos grandes, una edicion de pocos lugares suele dejar casi todo el
// inventario igual. Compartir texto exacto, sin encadenar versiones ni perder el
// orden de las claves. El separador solo orienta el corte, no interpreta el JSON.
function almacenDeHistorial() {
  const bloques = new Map();
  let bytes = 0;
  function retener(texto) {
    if (!texto || texto.length < 65536) {
      bytes += 2 * (texto?.length || 0);
      return texto;
    }
    const partes = [];
    // El mapa de excepciones puede crecer justo antes del inventario. Empezar
    // este en un corte propio mantiene alineados los lugares de cada version.
    const inventario = texto.indexOf('"identidadFisica":{');
    for (let i = 0; i < texto.length;) {
      // Contar registros, no caracteres: cambiar «luneta» por un nombre mas
      // largo no debe desplazar todos los cortes del resto del inventario.
      const limite = Math.min(i + 4096, i < inventario ? inventario : texto.length);
      const ventana = texto.slice(i, limite);
      let fin = i;
      for (let n = 0; n < 32; n++) {
        const cierre = ventana.indexOf('},', fin - i);
        if (cierre < 0) { fin = limite; break; }
        fin = i + cierre + 2;
      }
      const tramo = texto.slice(i, fin);
      let bloque = bloques.get(tramo);
      if (!bloque) {
        // Evitar que una vista de pocos caracteres retenga la cadena completa.
        bloque = { texto: JSON.parse(JSON.stringify(tramo)), usos: 0 };
        bloques.set(bloque.texto, bloque);
        bytes += 2 * tramo.length;
      }
      bloque.usos++;
      partes.push(bloque);
      i = fin;
    }
    return partes;
  }
  function soltar(texto) {
    if (!Array.isArray(texto)) { bytes -= 2 * (texto?.length || 0); return; }
    for (const bloque of texto) if (--bloque.usos === 0) {
      bloques.delete(bloque.texto);
      bytes -= 2 * bloque.texto.length;
    }
  }
  const leer = valor => Array.isArray(valor) ? valor.map(b => b.texto).join('') : valor;
  return {
    guardar(estado) {
      const plano = retener(estado.plano);
      const firma = retener(estado.firma);
      return plano === estado.plano && firma === estado.firma ? estado : { plano, firma };
    },
    liberar(estado) { soltar(estado.plano); soltar(estado.firma); },
    recuperar(estado) {
      return Array.isArray(estado.plano) || Array.isArray(estado.firma)
        ? { plano: leer(estado.plano), firma: leer(estado.firma) } : estado;
    },
    firma: estado => leer(estado.firma),
    bytes: () => bytes,
  };
}

// Conserva el actual y la firma guardada. Si juntos no caben, el exceso es deliberado:
// descartarlos para cumplir el presupuesto impediria restaurar o reconocer el guardado.
function crearHistorial(inicial, maximo = HISTORIAL_ESTADOS_MAXIMOS, maxBytes = HISTORIAL_BYTES_MAXIMOS) {
  const almacen = almacenDeHistorial();
  const estados = [almacen.guardar(inicial)];
  let indice = 0;
  let guardado = inicial.firma;
  const bytes = () => almacen.bytes() + 2 * guardado.length;
  const recortar = () => {
    while (estados.length > 1 && (estados.length > maximo || bytes() > maxBytes)) {
      // Primero las versiones mas antiguas; si el actual es el primero, el redo mas lejano.
      if (indice > 0) {
        almacen.liberar(estados.shift()); indice--;
      } else {
        almacen.liberar(estados.pop());
      }
    }
  };
  return {
    registrar(estado) {
      if (estado.firma === almacen.firma(estados[indice])) return false;
      for (const descartado of estados.splice(indice + 1)) almacen.liberar(descartado);
      estados.push(almacen.guardar(estado));
      indice = estados.length - 1;
      recortar();
      return true;
    },
    deshacer() { return indice ? almacen.recuperar(estados[--indice]) : null; },
    rehacer() { return indice < estados.length - 1 ? almacen.recuperar(estados[++indice]) : null; },
    puedeDeshacer() { return indice > 0; },
    puedeRehacer() { return indice < estados.length - 1; },
    actualizarActual(estado) {
      const anterior = estados[indice];
      estados[indice] = almacen.guardar(estado);
      almacen.liberar(anterior);
      recortar();
    },
    marcarGuardado() { guardado = almacen.firma(estados[indice]); recortar(); },
    tieneCambios() { return almacen.firma(estados[indice]) !== guardado; },
    medidas() { return { estados: estados.length, bytes: bytes(), maximo, maxBytes, excedido: bytes() > maxBytes }; },
  };
}

// El evento vive aparte: nunca se escribe en planos, mapas ni localStorage.
let eventoConectado = null;
const cantidadesGenerales = new Map();

const TIPOS_REFERENCIA_EVENTO = ['nivel', 'zona', 'sector', 'fila', 'grupo', 'lugar'];
const ESTADOS_EVENTO = ['libre', 'reservado', 'vendido', 'desconocido'];
const idDeEventoValido = (id) => typeof id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{2,99}$/.test(id);

function categoriaValida(c) {
  return c && idDeEventoValido(c.id) && typeof c.nombre === 'string' && c.nombre.trim() &&
    c.nombre.length <= 80 && typeof c.activa === 'boolean' && esEntero(c.precioCentavos, 0, PRECIO_MAXIMO);
}

function referenciasDeLugar(p) {
  return { nivel: p.level.id, zona: p.physical_zone.id, sector: p.sector?.id,
    fila: p.physical_row?.id, grupo: p.physical_group?.id, lugar: p.local_place_id };
}

// Sin prioridad implicita: dos categorias distintas sobre un mismo lugar son error.
// El resultado materializa pertenencias cruzadas, sin suponer que forman un arbol.
function resolverEventoDeMapa(datoMapa, dato) {
  const preparado = prepararRecintoEvento(datoMapa);
  return preparado.errores ? preparado : resolverEventoDeRecinto(preparado.recinto, dato);
}

// El token no expone el catalogo ni sus indices. Se retira con la sesion y es recolectable.
const RECINTOS_PREPARADOS = new WeakMap();
function congelarDatos(dato) {
  if (!dato || typeof dato !== 'object' || Object.isFrozen(dato)) return dato;
  for (const valor of Object.values(dato)) congelarDatos(valor);
  return Object.freeze(dato);
}
function prepararRecintoEvento(datoMapa) {
  const exportacion = exportarLugaresDeMapa(datoMapa);
  if (exportacion.errores) return exportacion;
  const catalogo = congelarDatos(exportacion.catalogo);
  if (catalogo.revision.estado !== 'publicada') return { errores: ['el evento requiere una revisión física publicada'] };
  const zonasFisicas = congelarDatos(copiarZonas(datoMapa.zonas));
  const indices = Object.fromEntries(TIPOS_REFERENCIA_EVENTO.map((t) => [t, new Set()]));
  const referencias = new Map();
  for (const p of catalogo.lugares) {
    const refs = referenciasDeLugar(p);
    referencias.set(p.local_place_id, refs);
    for (const [t, id] of Object.entries(refs)) if (id) indices[t].add(id);
  }
  for (const z of zonasFisicas) indices.zona.add(z.id);
  for (const n of catalogo.niveles) indices.nivel.add(n.id);
  for (const s of catalogo.sectores) indices.sector.add(s.id);
  for (const f of catalogo.filas) indices.fila.add(f.id);
  for (const g of catalogo.grupos) indices.grupo.add(g.id);
  const recinto = Object.freeze({});
  RECINTOS_PREPARADOS.set(recinto, { catalogo, zonasFisicas, indices, referencias,
    catalogoPorId: new Map(catalogo.lugares.map(p => [p.local_place_id, p])),
    nombresZona: new Map(zonasFisicas.map(z => [z.id, z.nombre])) });
  return { recinto };
}
function resolverEventoDeRecinto(recinto, dato) {
  const fisico = RECINTOS_PREPARADOS.get(recinto);
  if (!fisico) return { errores: ['el recinto no fue preparado por el selector'] };
  const { catalogo, zonasFisicas, indices, referencias, catalogoPorId, nombresZona } = fisico;
  const r = catalogo.revision;
  const error = (mensaje) => ({ errores: [mensaje] });
  if (!dato || dato.formato !== 'sintaquilla/evento-asientos' || ![1, 2].includes(dato.version)) return error('formato de evento no compatible');
  const e = dato.evento;
  if (!e || !idDeEventoValido(e.id) || typeof e.nombre !== 'string' || !e.nombre.trim() || e.nombre.length > 180 ||
      e.moneda !== 'MXN' || !Number.isSafeInteger(e.versionEstado) || e.versionEstado < 0) return error('cabecera del evento inválida');
  if (!e.revision || e.revision.recintoId !== r.recintoId || e.revision.numero !== r.numero || e.revision.huella !== r.huella) return error('el evento corresponde a otra revisión del recinto');
  const lista = (v, max) => Array.isArray(v) && v.length <= max;
  if (!lista(dato.categorias, 20) || !lista(dato.asignaciones, BUTACAS_MAXIMAS * 6) ||
      !lista(dato.grupos, BUTACAS_MAXIMAS) || !lista(dato.lugares, BUTACAS_MAXIMAS)) return error('listas del evento inválidas');
  const categorias = new Map();
  for (const c of dato.categorias) {
    if (!categoriaValida(c) || categorias.has(c.id)) return error('categoría o precio del evento inválido');
    categorias.set(c.id, { id: c.id, nombre: c.nombre, activa: c.activa, precioCentavos: c.precioCentavos });
  }
  const exclusiones = Object.create(null);
  for (const t of TIPOS_REFERENCIA_EVENTO) {
    const v = dato.exclusiones?.[t];
    if (!lista(v, BUTACAS_MAXIMAS) || new Set(v).size !== v.length || v.some((id) => !indices[t].has(id))) return error('exclusiones de ' + t + ' inválidas');
    exclusiones[t] = new Set(v);
  }
  const asignaciones = Object.fromEntries(TIPOS_REFERENCIA_EVENTO.map((t) => [t, new Map()]));
  for (const a of dato.asignaciones) {
    if (!a || !TIPOS_REFERENCIA_EVENTO.includes(a.tipo) || !indices[a.tipo].has(a.id) || !categorias.has(a.categoriaId) ||
        asignaciones[a.tipo].has(a.id)) return error('asignación de tarifa inválida o repetida');
    asignaciones[a.tipo].set(a.id, a.categoriaId);
  }
  const grupos = new Map();
  const idsPublicos = new Set();
  const zonasEvento = new Map();
  if (dato.version === 2) {
    if (!lista(dato.zonas, zonasFisicas.length) || dato.zonas.length !== zonasFisicas.length) return error('faltan modalidades de zonas del evento');
    for (const z of dato.zonas) {
      if (!z || !indices.zona.has(z.id) || zonasEvento.has(z.id) || !['asignada','general'].includes(z.modalidad)) return error('modalidad de zona inválida o repetida');
      if (z.modalidad === 'general' && (!idDeEventoValido(z.event_zone_id) || idsPublicos.has(z.event_zone_id) ||
          !categorias.has(z.categoriaId) || !esEntero(z.cupo,0,BUTACAS_MAXIMAS) ||
          !(z.disponibles === null || esEntero(z.disponibles,0,z.cupo)))) return error('cupo, tarifa o identidad general inválidos');
      if (z.modalidad === 'general') idsPublicos.add(z.event_zone_id);
      zonasEvento.set(z.id, { ...z, nombre: nombresZona.get(z.id) });
    }
  }
  const esGeneral = (p) => zonasEvento.get(p.physical_zone.id)?.modalidad === 'general';
  if (catalogo.lugares.some(p => esGeneral(p) && p.physical_group)) return error('acceso general no admite mesas o palcos físicos en esta versión');
  for (const g of dato.grupos) {
    if (!g || !indices.grupo.has(g.id) || grupos.has(g.id) || !idDeEventoValido(g.event_group_id) ||
        idsPublicos.has(g.event_group_id) || !['individual', 'completa'].includes(g.modalidad)) return error('grupo del evento inválido');
    idsPublicos.add(g.event_group_id);
    grupos.set(g.id, { id: g.id, event_group_id: g.event_group_id, modalidad: g.modalidad, requeridos: [], comprable: false });
  }
  if (grupos.size !== catalogo.grupos.length) return error('falta la modalidad de un grupo físico');
  const estados = new Map();
  for (const p of dato.lugares) {
    if (!p || !indices.lugar.has(p.local_place_id) || estados.has(p.local_place_id) || !idDeEventoValido(p.event_place_id) ||
        idsPublicos.has(p.event_place_id) || (p.estado !== undefined && !ESTADOS_EVENTO.includes(p.estado))) return error('identidad o estado de un lugar del evento inválido');
    if (esGeneral(catalogoPorId.get(p.local_place_id))) return error('una zona general no recibe identidades de butacas del evento');
    idsPublicos.add(p.event_place_id);
    estados.set(p.local_place_id, { event_place_id: p.event_place_id, estado: p.estado ?? 'desconocido' });
  }
  if (estados.size !== catalogo.lugares.filter(p => !esGeneral(p)).length) return error('faltan identidades de lugares del evento');
  const lugares = new Map();
  for (const p of catalogo.lugares) {
    const refs = referencias.get(p.local_place_id);
    const excluido = Object.entries(refs).some(([t, id]) => exclusiones[t].has(id));
    const tarifas = new Set(Object.entries(refs).map(([t, id]) => asignaciones[t].get(id)).filter(Boolean));
    if (tarifas.size > 1) return error('tarifas contradictorias para ' + p.label);
    const categoria = categorias.get([...tarifas][0]);
    const habilitado = !p.blocked && !excluido;
    const general = esGeneral(p);
    if (!general && habilitado && (!categoria || !categoria.activa)) return error('falta una categoría activa para ' + p.label);
    if (general && tarifas.size) return error('la tarifa general debe asignarse a la zona, sin tarifas por butaca');
    const estado = estados.get(p.local_place_id) || { event_place_id: null, estado: 'desconocido' };
    const disponible = !general && habilitado && estado.estado === 'libre';
    lugares.set(p.local_place_id, { ...p, ...estado, categoria: categoria || null, habilitado, disponible,
      comprable: disponible, accesoGeneral: general, motivo: general ? 'acceso general, sin asiento asignado' : p.blocked ? 'físicamente inutilizable' : excluido ? 'no habilitado para esta función' :
        estado.estado === 'desconocido' ? 'disponibilidad sin confirmar' : estado.estado === 'reservado' ? 'reservado' : estado.estado === 'vendido' ? 'vendido' : '' });
    if (p.physical_group && !p.blocked) grupos.get(p.physical_group.id).requeridos.push(p.local_place_id);
  }
  const generales = new Map();
  const capacidades = new Map();
  for (const p of lugares.values()) if (p.habilitado) capacidades.set(p.physical_zone.id, (capacidades.get(p.physical_zone.id) || 0) + 1);
  for (const z of zonasEvento.values()) if (z.modalidad === 'general') {
    const capacidad = capacidades.get(z.id) || 0;
    const categoria = categorias.get(z.categoriaId);
    if (z.cupo > capacidad || (z.cupo && !categoria.activa)) return error('cupo general superior a capacidad habilitada o tarifa inactiva');
    generales.set(z.id, { ...z, categoria, capacidad, comprable: z.cupo > 0 && z.disponibles !== null && z.disponibles > 0 });
  }
  for (const g of grupos.values()) {
    g.comprable = g.requeridos.length > 0 && g.requeridos.every((id) => lugares.get(id).disponible);
    if (g.modalidad === 'completa' && !g.comprable) for (const id of g.requeridos) {
      const p = lugares.get(id); p.comprable = false;
      if (p.disponible) p.motivo = 'conjunto completo no disponible';
    }
  }
  return { evento: { cabecera: { id: e.id, nombre: e.nombre, moneda: e.moneda, versionEstado: e.versionEstado,
    revision: { ...r } }, version: dato.version, lugares, grupos, categorias, catalogo, generales, zonasEvento } };
}

function conteosDeEvento(evento) {
  const todos = [...evento.lugares.values()], lista = todos.filter(p => !p.accesoGeneral);
  const generales = [...(evento.generales?.values() || [])];
  return { inventariados: todos.length, utilizables: todos.filter((p) => !p.blocked).length,
    habilitados: lista.filter((p) => p.habilitado).length + generales.reduce((s,z)=>s+z.cupo,0), disponibles: lista.filter((p) => p.disponible).length + generales.reduce((s,z)=>s+(z.disponibles || 0),0),
    comprables: lista.filter((p) => p.comprable).length + generales.reduce((s,z)=>s+(z.comprable ? z.disponibles : 0),0),
    conjuntosComprables: [...evento.grupos.values()].filter((g) => g.modalidad === 'completa' && g.comprable).length };
}

function firmaDeEvento(evento) {
  const ordenar = (lista) => lista.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({ cabecera: evento.cabecera,
    lugares: ordenar([...evento.lugares.values()].map((p) => [p.local_place_id, p.event_place_id, p.estado,
      p.habilitado, p.categoria?.id ?? null, p.categoria?.precioCentavos ?? null])),
    grupos: ordenar([...evento.grupos.values()].map((g) => [g.id, g.event_group_id, g.modalidad])),
    zonas: ordenar([...(evento.zonasEvento?.values() || [])].map(z=>[z.id,z.modalidad,z.event_zone_id,z.cupo,z.disponibles,z.categoriaId,evento.categorias.get(z.categoriaId)?.precioCentavos])) });
}

function motivoCambioDeEvento(actual, nuevo) {
  if (nuevo.cabecera.id !== actual.cabecera.id) return 'La respuesta pertenece a otro evento.';
  if (actual.version !== nuevo.version) return 'Cambió la versión del contrato del evento.';
  for (const [id,z] of actual.zonasEvento || []) {
    const otra = nuevo.zonasEvento.get(id);
    if (otra?.modalidad !== z.modalidad || otra?.event_zone_id !== z.event_zone_id) return 'Cambió la modalidad o identidad de una zona; vuelve a cargar el evento.';
  }
  for (const [id, p] of actual.lugares) if (nuevo.lugares.get(id)?.event_place_id !== p.event_place_id) return 'Cambió la identidad de un lugar del evento.';
  for (const [id, g] of actual.grupos) if (nuevo.grupos.get(id)?.event_group_id !== g.event_group_id) return 'Cambió la identidad de un grupo del evento.';
  return null;
}

function alternarLugarEvento(ids, id, evento) {
  const p = evento.lugares.get(id);
  if (!p?.comprable) return null;
  const g = evento.grupos.get(p.physical_group?.id);
  const afectados = g?.modalidad === 'completa' ? g.requeridos : [id];
  const quitar = afectados.some((x) => ids.has(x));
  for (const x of afectados) if (quitar) ids.delete(x); else ids.add(x);
  return !quitar;
}

// No completa selecciones parciales tras un cambio comercial: exige elegir de nuevo.
function conciliarSeleccionEvento(ids, evento) {
  const quitados = new Set([...ids].filter((id) => !evento.lugares.get(id)?.comprable));
  for (const g of evento.grupos.values()) if (g.modalidad === 'completa') {
    const parcial = g.requeridos.some((id) => ids.has(id)) && !g.requeridos.every((id) => ids.has(id));
    if (!g.comprable || parcial) for (const id of g.requeridos) if (ids.has(id)) quitados.add(id);
  }
  for (const id of quitados) ids.delete(id);
  return [...quitados];
}

function conciliarCantidadesGenerales(cantidades, evento) {
  const quitadas = [];
  for (const [id,cantidad] of cantidades) {
    const z = evento.generales?.get(id);
    if (!z?.comprable || !esEntero(cantidad,1,z.disponibles)) { cantidades.delete(id); quitadas.push(id); }
  }
  return quitadas;
}

function cambiarCantidadGeneral(cantidades, id, cantidad, evento) {
  const zona = evento.generales?.get(id);
  if (!zona || !esEntero(cantidad, 0, BUTACAS_MAXIMAS) || (cantidad && (!zona.comprable || cantidad > zona.disponibles))) return { motivo: 'Cantidad general no disponible o inválida.' };
  if (cantidad) cantidades.set(id, cantidad);
  else cantidades.delete(id);
  return { cantidad };
}

function solicitudDeSeleccionEvento(ids, evento, cantidades = new Map()) {
  const lugares = [], grupos = new Set();
  let totalCentavos = 0;
  for (const id of ids) {
    const p = evento.lugares.get(id);
    if (!p?.comprable) return { errores: ['la selección incluye un lugar no comprable'] };
    const g = evento.grupos.get(p.physical_group?.id);
    if (g?.modalidad === 'completa') {
      if (!grupos.has(g.event_group_id) && !g.requeridos.every((x) => ids.has(x))) return { errores: ['la selección contiene un conjunto parcial'] };
      grupos.add(g.event_group_id);
    } else lugares.push(p.event_place_id);
    totalCentavos += p.categoria.precioCentavos;
  }
  const generales = [];
  let cantidadGeneral = 0;
  for (const [id,cantidad] of cantidades) {
    const z = evento.generales?.get(id);
    if (!z?.comprable || !esEntero(cantidad,1,z.disponibles)) return { errores: ['cantidad general no disponible o inválida'] };
    generales.push({event_zone_id:z.event_zone_id,cantidad});
    cantidadGeneral += cantidad; totalCentavos += cantidad * z.categoria.precioCentavos;
  }
  if (!Number.isSafeInteger(totalCentavos)) return { errores: ['importe fuera de rango'] };
  return { solicitud: { event_id: evento.cabecera.id, revision: { ...evento.cabecera.revision },
    state_version: evento.cabecera.versionEstado, event_place_ids: lugares, event_group_ids: [...grupos],
    ...(evento.version === 2 ? { accesos_generales: generales } : {}) },
    cantidad: ids.size + cantidadGeneral, totalCentavos };
}

// ---- Borrador comercial. Nunca habilita compra ni reservas.
function precioEnCentavos(texto) {
  const partes = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  if (!partes) return null;
  const valor = Number(partes[1]) * 100 + Number((partes[2] || '').padEnd(2, '0'));
  return esEntero(valor, 0, PRECIO_MAXIMO) ? valor : null;
}

function cambiarCategoria(datos, id, tipo, reemplazo) {
  const categorias = new Map(datos.categorias);
  if (id !== null && !categorias.has(id)) return { motivo: 'Elige un tipo existente.' };
  if (tipo) {
    if (!categoriaValida(tipo) || (id !== null && id !== tipo.id)) return { motivo: 'Revisa el nombre y el precio en MXN.' };
    if (id === null && categorias.has(tipo.id)) return { motivo: 'El identificador ya existe.' };
    const nombre = tipo.nombre.trim().toLowerCase();
    if ([...categorias.values()].some(c => c.id !== id && c.nombre.trim().toLowerCase() === nombre)) {
      return { motivo: 'Ya existe un tipo con ese nombre.' };
    }
    categorias.set(tipo.id, tipo);
  } else categorias.delete(id);
  if (categorias.size > 20) return { motivo: 'Se admiten hasta 20 tipos de boleto.' };
  if (![...categorias.values()].some(c => c.activa)) return { motivo: 'Conserva al menos un tipo activo.' };
  const resultado = { categorias };
  if (id === null || tipo?.activa) return resultado;
  const asignaciones = new Map(datos.asignaciones);
  const generales = new Map(datos.generales);
  for (const [lugar, actual] of asignaciones) if (actual === id) {
    if (!categorias.get(reemplazo)?.activa) return { motivo: 'Elige un reemplazo para los lugares asignados.' };
    asignaciones.set(lugar, reemplazo);
  }
  for (const [zona, general] of generales) if (general.categoriaId === id) {
    if (!categorias.get(reemplazo)?.activa) return { motivo: 'Elige un reemplazo para el acceso general.' };
    generales.set(zona, { ...general, categoriaId: reemplazo });
  }
  return { categorias, asignaciones, generales };
}

function admiteAsignacion(datos, b) {
  return b?.estado === 'libre' && !datos.exclusiones?.has(b.id) && !datos.generales?.has(b.zona);
}

function motivoGeneral(datos, zona, general) {
  if (!zona) return 'La zona ya no tiene lugares. Retira el acceso general.';
  if (zona.conGrupos) return 'La zona contiene mesas o palcos. Usa venta por lugar o por grupo.';
  if (!datos.categorias.get(general.categoriaId)?.activa) return 'Elige un tipo activo para el acceso general.';
  if (!esEntero(general.cupo, 0, zona.libres)) return 'El cupo debe ser un entero entre 0 y ' + zona.libres + '.';
}

// Una sola proyeccion para el balance y la simulacion. El cupo se comparte entre niveles.
function resumenComercial(datos, lista) {
  const zonasVenta = new Map();
  const grupos = new Map();
  const disponibles = new Map();
  const porTipo = new Map();
  const conflictos = new Map();
  let excluidos = 0;
  let pendientes = 0;
  let aforo = 0;
  let totalCentavos = 0;
  function sumar(tipo, n) {
    porTipo.set(tipo.id, (porTipo.get(tipo.id) || 0) + n);
    aforo += n;
    totalCentavos += tipo.precioCentavos * n;
  }
  for (const b of lista) {
    if (!zonasVenta.has(b.zona)) zonasVenta.set(b.zona, { libres: 0, conGrupos: false });
    const zona = zonasVenta.get(b.zona);
    if (b.grupo) {
      zona.conGrupos = true;
      if (!grupos.has(b.grupo.id)) grupos.set(b.grupo.id, { zona: b.zona, ids: [], mixta: false });
      const grupo = grupos.get(b.grupo.id);
      if (grupo.zona !== b.zona) grupo.mixta = true;
      if (b.estado !== 'bloqueada') grupo.ids.push(b.id);
    }
    if (b.estado !== 'libre') continue;
    if (datos.exclusiones.has(b.id)) { excluidos++; continue; }
    zona.libres++;
    if (datos.generales.has(b.zona)) continue;
    const tipo = datos.categorias.get(datos.asignaciones.get(b.id));
    if (tipo?.activa) disponibles.set(b.id, tipo);
    else pendientes++;
  }
  const incompletos = new Set();
  for (const id of datos.gruposCompletos) {
    const grupo = grupos.get(id);
    if (!grupo) continue;
    if (grupo.mixta || !grupo.ids.length || grupo.ids.some(lugar => !disponibles.has(lugar))) {
      incompletos.add(id);
      for (const lugar of grupo.ids) disponibles.delete(lugar);
    }
  }
  for (const tipo of disponibles.values()) sumar(tipo, 1);
  for (const [zona, general] of datos.generales) {
    const motivo = motivoGeneral(datos, zonasVenta.get(zona), general);
    if (motivo) conflictos.set(zona, motivo);
    else sumar(datos.categorias.get(general.categoriaId), general.cupo);
  }
  return { zonasVenta, grupos, disponibles, porTipo, conflictos, incompletos, excluidos, pendientes, aforo, totalCentavos };
}

// Las recomendaciones comerciales nunca forman parte de los errores del catalogo.
function revisionDeBoletos(plano, lista, borrador) {
  const niveles = new Map(nivelesDe(plano).map(n => [n.id, new Map()]));
  const pendientes = new Set();
  let libres = 0;
  for (const b of lista) {
    if (!admiteAsignacion(borrador, b)) continue;
    libres++;
    if (borrador.categorias.get(borrador.asignaciones.get(b.id))?.activa) continue;
    pendientes.add(b.id);
    const zonasNivel = niveles.get(b.nivel);
    if (!zonasNivel.has(b.zona)) zonasNivel.set(b.zona, {
      clave: JSON.stringify(['sinBoleto', b.nivel, b.zona]), tipo: 'sinBoleto',
      nivel: b.nivel, zona: b.zona, ids: new Set(),
    });
    zonasNivel.get(b.zona).ids.add(b.id);
  }
  return { libres, pendientes, lotes: [...niveles.values()].flatMap(grupos => [...grupos.values()]) };
}

function leerBorradorBoletos(dato, revision, lugares) {
  const e = dato?.evento;
  if (dato?.formato !== 'sintaquilla/borrador-boletos' || ![1, 2].includes(dato.version) ||
      !idDeEventoValido(e?.id) || typeof e.nombre !== 'string' || !e.nombre.trim() || e.nombre.length > 180 ||
      e.moneda !== 'MXN' || (e.fecha !== undefined && (typeof e.fecha !== 'string' || e.fecha.length > 80))) {
    return { motivo: 'Borrador de boletos inválido.' };
  }
  if (e.revision?.recintoId !== revision.recintoId || e.revision.numero !== revision.numero) {
    return { motivo: 'El borrador corresponde a otro recinto o revisión.' };
  }
  if (!Array.isArray(dato.categorias) || dato.categorias.length > 20 ||
      !Array.isArray(dato.asignaciones) || dato.asignaciones.length > BUTACAS_MAXIMAS) {
    return { motivo: 'Listas de boletos inválidas.' };
  }
  const categorias = new Map();
  for (const c of dato.categorias) {
    if (!categoriaValida(c) || categorias.has(c.id)) return { motivo: 'Tipo de boleto inválido o repetido.' };
    categorias.set(c.id, { id: c.id, nombre: c.nombre, precioCentavos: c.precioCentavos, activa: c.activa });
  }
  if (![...categorias.values()].some(c => c.activa)) return { motivo: 'No hay tipos de boleto activos.' };
  const ids = new Set(lugares.map(b => b.id));
  const asignaciones = new Map();
  for (const a of dato.asignaciones) {
    if (a?.tipo !== 'lugar' || !ids.has(a.id) || asignaciones.has(a.id) || !categorias.get(a.categoriaId)?.activa) {
      return { motivo: 'Revisa los lugares, los tipos activos y las asignaciones repetidas.' };
    }
    asignaciones.set(a.id, a.categoriaId);
  }
  const datos = { evento: { id: e.id, nombre: e.nombre, moneda: e.moneda, fecha: e.fecha,
    revision: { recintoId: revision.recintoId, numero: revision.numero } }, categorias, asignaciones,
    exclusiones: new Set(), gruposCompletos: new Set(), generales: new Map() };
  const campos = ['exclusiones', 'gruposCompletos', 'generales'];
  if (dato.version === 1) return campos.some(k => k in dato) ? { motivo: 'Las modalidades requieren la versión 2.' } : datos;
  if (campos.some(k => !Array.isArray(dato[k]) || dato[k].length > lugares.length)) {
    return { motivo: 'Listas de modalidades inválidas.' };
  }
  const grupos = new Set(lugares.filter(b => b.grupo).map(b => b.grupo.id));
  for (const [campo, validos] of [['exclusiones', ids], ['gruposCompletos', grupos]]) {
    for (const id of dato[campo]) {
      if (!validos.has(id) || datos[campo].has(id)) return { motivo: 'Lugar o grupo desconocido o repetido.' };
      datos[campo].add(id);
    }
  }
  for (const g of dato.generales) {
    if (typeof g?.zona !== 'string' || datos.generales.has(g.zona)) return { motivo: 'Zona general inválida o repetida.' };
    datos.generales.set(g.zona, { zona: g.zona, cupo: g.cupo, categoriaId: g.categoriaId });
  }
  const { conflictos } = resumenComercial(datos, lugares);
  return conflictos.size ? { motivo: conflictos.values().next().value } : datos;
}

function documentoBoletos(borrador, lugares) {
  const asignaciones = [];
  for (const { id } of lugares) {
    const categoriaId = borrador.asignaciones.get(id);
    if (categoriaId) asignaciones.push({ tipo: 'lugar', id, categoriaId });
  }
  const dato = { formato: 'sintaquilla/borrador-boletos', version: 1, evento: borrador.evento,
    categorias: [...borrador.categorias.values()], asignaciones };
  if (!borrador.exclusiones.size && !borrador.gruposCompletos.size && !borrador.generales.size) return dato;
  const ids = new Set(lugares.map(b => b.id));
  const grupos = new Set(lugares.map(b => b.grupo?.id));
  return { ...dato, version: 2, exclusiones: [...borrador.exclusiones].filter(id => ids.has(id)),
    gruposCompletos: [...borrador.gruposCompletos].filter(id => grupos.has(id)), generales: [...borrador.generales.values()] };
}

// La vista previa y la confirmacion usan los mismos IDs visibles. null quita el boleto.
function preverBoletos(borrador, visibles, seleccion, destino) {
  const tipo = borrador.categorias.get(destino);
  if (destino !== null && !tipo?.activa) return { motivo: 'Elige un tipo de boleto activo.' };
  const cambios = [];
  const actuales = new Set();
  let omitidos = 0;
  let reemplazos = 0;
  for (const id of seleccion) {
    if (!admiteAsignacion(borrador, visibles.get(id))) { omitidos++; continue; }
    const anterior = borrador.asignaciones.get(id) ?? null;
    actuales.add(anterior);
    if (anterior === destino) continue;
    if (anterior !== null) reemplazos++;
    cambios.push(id);
  }
  const cantidad = seleccion.size - omitidos;
  return { cambios, actuales, omitidos, reemplazos, cantidad, totalCentavos: cantidad * (tipo?.precioCentavos ?? 0) };
}

function asignarBoletos(borrador, visibles, seleccion, destino) {
  const previa = preverBoletos(borrador, visibles, seleccion, destino);
  if (!previa.cambios?.length) return previa;
  const asignaciones = new Map(borrador.asignaciones);
  for (const id of previa.cambios) {
    if (destino === null) asignaciones.delete(id);
    else asignaciones.set(id, destino);
  }
  return { ...previa, asignaciones };
}

// Exploración visual: nunca modifica pertenencias, selección ni datos del evento.
function resumenDeZona(lista, evento = null) {
  const resumen = { inventariados: lista.length, utilizables: lista.filter((b) => b.estado !== 'bloqueada').length,
    habilitados: null, comprables: null, desconocidos: null, preciosIndividuales: [], conjuntos: [] };
  if (!evento) return resumen;
  const lugares = lista.map((b) => evento.lugares.get(b.id)).filter(Boolean);
  resumen.utilizables = lugares.filter((p) => !p.blocked).length;
  resumen.habilitados = lugares.filter((p) => p.habilitado).length;
  resumen.comprables = lugares.filter((p) => p.comprable).length;
  resumen.desconocidos = lugares.filter((p) => p.habilitado && p.estado === 'desconocido').length;
  const precios = new Set();
  const grupos = new Set();
  for (const p of lugares) {
    const grupo = evento.grupos.get(p.physical_group?.id);
    if (grupo?.modalidad === 'completa') grupos.add(grupo.id);
    else if (p.habilitado && p.categoria) precios.add(p.categoria.precioCentavos);
  }
  resumen.preciosIndividuales = [...precios].sort((a, b) => a - b);
  for (const id of grupos) {
    const g = evento.grupos.get(id);
    const miembros = g.requeridos.map((k) => evento.lugares.get(k));
    resumen.conjuntos.push({ id, nombre: miembros[0]?.physical_group?.name || 'Conjunto',
      tipo: miembros[0]?.physical_group?.type || 'table', comprable: g.comprable,
      precioCentavos: miembros.length && miembros.every((p) => p.habilitado && p.categoria)
        ? miembros.reduce((s, p) => s + p.categoria.precioCentavos, 0) : null });
  }
  return resumen;
}

// Tiras por fila y tramos separados por huecos: evitan rellenar la herradura
// o el pasillo entre bloques de una misma fila física. Coordenadas de celdas.
function contornosDeZona(lista) {
  const filas = new Map();
  for (const b of lista) {
    const clave = JSON.stringify([b.nivel, b.sectorFisico?.id, b.grupo?.id,
      b.grupo ? '' : b.filaFisica?.id || b.fila || b.id]);
    if (!filas.has(clave)) filas.set(clave, []);
    filas.get(clave).push({ x: b.x + .5, y: b.y + .5, grupo: Boolean(b.grupo) });
  }
  const contornos = [];
  const trazar = (puntos) => {
    if (puntos.length === 1) {
      const { x, y } = puntos[0];
      contornos.push([{ x: x - .7, y: y - .7 }, { x: x + .7, y: y - .7 },
        { x: x + .7, y: y + .7 }, { x: x - .7, y: y + .7 }]); return;
    }
    // Ajuste ortogonal: el contorno no reproduce el ruido de un trazado manual.
    const cx = puntos.reduce((s, p) => s + p.x, 0) / puntos.length;
    const cy = puntos.reduce((s, p) => s + p.y, 0) / puntos.length;
    let xx = 0, yy = 0, xy = 0;
    for (const p of puntos) { xx += (p.x - cx) ** 2; yy += (p.y - cy) ** 2; xy += (p.x - cx) * (p.y - cy); }
    const angulo = Math.atan2(2 * xy, xx - yy) / 2;
    let dx = Math.cos(angulo), dy = Math.sin(angulo);
    // Los tramos casi verticales u horizontales comparten una referencia recta.
    if (Math.abs(dx) < .06) { dx = 0; dy = 1; }
    else if (Math.abs(dy) < .06) { dx = 1; dy = 0; }
    const desvio = Math.max(...puntos.map((p) => Math.abs(-(p.x - cx) * dy + (p.y - cy) * dx)));
    const primero = puntos[0], segundo = puntos[1], ultimo = puntos.at(-1), penultimo = puntos.at(-2);
    const giro = Math.abs(Math.atan2((segundo.x - primero.x) * (ultimo.y - penultimo.y) -
      (segundo.y - primero.y) * (ultimo.x - penultimo.x), (segundo.x - primero.x) * (ultimo.x - penultimo.x) +
      (segundo.y - primero.y) * (ultimo.y - penultimo.y)));
    if (desvio <= .2 && (desvio <= .08 || giro <= Math.PI / 22.5)) {
      const proyecciones = puntos.map((p) => (p.x - cx) * dx + (p.y - cy) * dy);
      const desde = Math.min(...proyecciones) - .7, hasta = Math.max(...proyecciones) + .7;
      const margen = .7 + desvio;
      contornos.push([[desde, margen], [hasta, margen], [hasta, -margen], [desde, -margen]]
        .map(([t, n]) => ({ x: cx + dx * t - dy * n, y: cy + dy * t + dx * n })));
      return;
    }
    // Curva cuadrática continua por los puntos medios: evita quiebres entre butacas.
    const suaves = [primero];
    let inicio = primero;
    for (let i = 1; i < puntos.length - 1; i++) {
      const control = puntos[i], siguiente = puntos[i + 1];
      const fin = i === puntos.length - 2 ? siguiente : { x: (control.x + siguiente.x) / 2, y: (control.y + siguiente.y) / 2 };
      for (let j = 1; j <= 8; j++) {
        const t = j / 8, u = 1 - t;
        suaves.push({ x: u * u * inicio.x + 2 * u * t * control.x + t * t * fin.x,
          y: u * u * inicio.y + 2 * u * t * control.y + t * t * fin.y });
      }
      inicio = fin;
    }
    puntos = suaves;
    const lados = [[], []];
    puntos.forEach((p, i) => {
      const antes = puntos[Math.max(0, i - 1)], despues = puntos[Math.min(puntos.length - 1, i + 1)];
      const largo = Math.hypot(despues.x - antes.x, despues.y - antes.y) || 1;
      const dx = (despues.x - antes.x) / largo, dy = (despues.y - antes.y) / largo;
      const extremo = i === 0 ? -.7 : i === puntos.length - 1 ? .7 : 0;
      lados[0].push({ x: p.x + dx * extremo - dy * .7, y: p.y + dy * extremo + dx * .7 });
      lados[1].push({ x: p.x + dx * extremo + dy * .7, y: p.y + dy * extremo - dx * .7 });
    });
    contornos.push([...lados[0], ...lados[1].reverse()]);
  };
  for (const puntos of filas.values()) {
    if (puntos[0].grupo) {
      const xs = puntos.map((p) => p.x), ys = puntos.map((p) => p.y);
      const x = Math.min(...xs) - .7, y = Math.min(...ys) - .7;
      const w = Math.max(...xs) + .7, h = Math.max(...ys) + .7;
      contornos.push([{ x, y }, { x: w, y }, { x: w, y: h }, { x, y: h }]); continue;
    }
    let tramo = [];
    for (const p of puntos) {
      const anterior = tramo.at(-1);
      if (anterior && Math.hypot(p.x - anterior.x, p.y - anterior.y) > 2.5) { trazar(tramo); tramo = []; }
      tramo.push(p);
    }
    if (tramo.length) trazar(tramo);
  }
  return contornos;
}

// Envolvente ajustada a las butacas, en vez de su rectángulo horizontal.
function envolventeDePalco(lista) {
  const puntos = lista.flatMap((b) => [-.7, .7].flatMap((dx) => [-.7, .7].map((dy) => ({ x: b.x + .5 + dx, y: b.y + .5 + dy }))));
  puntos.sort((a, b) => a.x - b.x || a.y - b.y);
  const giro = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const mitad = (ps) => {
    const borde = [];
    for (const p of ps) {
      while (borde.length > 1 && giro(borde.at(-2), borde.at(-1), p) <= 0) borde.pop();
      borde.push(p);
    }
    return borde.slice(0, -1);
  };
  return puntos.length ? [...mitad(puntos), ...mitad([...puntos].reverse())] : [];
}

// Franja radial para un conjunto de palcos dispuesto alrededor del escenario.
// No impone una herradura a mapas con uno/dos palcos o una disposición recta.
function contornosDePalcos(lista, centro) {
  const grupos = new Map();
  for (const b of lista) {
    if (!grupos.has(b.grupo.id)) grupos.set(b.grupo.id, []);
    grupos.get(b.grupo.id).push(b);
  }
  const separados = () => [...grupos.values()].map(envolventeDePalco);
  if (grupos.size < 3 || !Number.isFinite(centro.x) || !Number.isFinite(centro.y)) return separados();
  const esquinas = lista.flatMap((b) => [-.85, .85].flatMap((dx) => [-.85, .85].map((dy) => {
    const x = b.x + .5 + dx - centro.x, y = b.y + .5 + dy - centro.y;
    return { angulo: Math.atan2(y, x), radio: Math.hypot(x, y) };
  })));
  const min = Math.min(...esquinas.map((p) => p.angulo)), max = Math.max(...esquinas.map((p) => p.angulo));
  if (max - min < 1 || max - min > Math.PI * 1.5) return separados();
  const cantidad = Math.ceil((max - min) / .035);
  const paso = (max - min) / cantidad;
  const bandas = Array.from({ length: cantidad + 1 }, () => ({ interior: Infinity, exterior: -Infinity }));
  for (let i = 0; i < esquinas.length; i += 4) {
    const ps = esquinas.slice(i, i + 4);
    const desde = Math.max(0, Math.floor((Math.min(...ps.map((p) => p.angulo)) - min) / paso));
    const hasta = Math.min(cantidad, Math.ceil((Math.max(...ps.map((p) => p.angulo)) - min) / paso));
    const interior = Math.min(...ps.map((p) => p.radio)), exterior = Math.max(...ps.map((p) => p.radio));
    for (let j = desde; j <= hasta; j++) {
      bandas[j].interior = Math.min(bandas[j].interior, interior);
      bandas[j].exterior = Math.max(bandas[j].exterior, exterior);
    }
  }
  for (let i = 0; i <= cantidad; i++) if (!Number.isFinite(bandas[i].interior)) {
    let antes = i - 1, despues = i + 1;
    while (antes >= 0 && !Number.isFinite(bandas[antes].interior)) antes--;
    while (despues <= cantidad && !Number.isFinite(bandas[despues].interior)) despues++;
    if (antes < 0 || despues > cantidad || (despues - antes) * paso > .45) return separados();
    const t = (i - antes) / (despues - antes);
    bandas[i] = { interior: bandas[antes].interior * (1 - t) + bandas[despues].interior * t,
      exterior: bandas[antes].exterior * (1 - t) + bandas[despues].exterior * t };
  }
  const internos = [], externos = [];
  // Suavizar la franja completa y compensar hacia fuera conserva todas las butacas
  // sin trasladar al borde cada salto entre compartimentos.
  const suavizar = (campo) => bandas.map((_, i) => {
    let total = 0, peso = 0;
    for (let j = Math.max(0, i - 12); j <= Math.min(cantidad, i + 12); j++) {
      const w = Math.exp(-((j - i) ** 2) / 32);
      total += bandas[j][campo] * w; peso += w;
    }
    return total / peso;
  });
  const interiorSuave = suavizar('interior'), exteriorSuave = suavizar('exterior');
  const margenInterior = Math.max(0, ...bandas.map((b, i) => interiorSuave[i] - b.interior)) + .2;
  const margenExterior = Math.max(0, ...bandas.map((b, i) => b.exterior - exteriorSuave[i])) + .2;
  for (let i = 0; i <= cantidad; i++) {
    const interior = Math.max(.1, interiorSuave[i] - margenInterior);
    const exterior = exteriorSuave[i] + margenExterior;
    const angulo = min + i * paso;
    internos.push({ x: centro.x + Math.cos(angulo) * interior, y: centro.y + Math.sin(angulo) * interior });
    externos.push({ x: centro.x + Math.cos(angulo) * exterior, y: centro.y + Math.sin(angulo) * exterior });
  }
  return [[...externos, ...internos.reverse()]];
}

// Separadores entre compartimentos vecinos: perpendiculares al recorrido y
// recortados contra la franja, sin añadir cajas ni límites de compra.
function divisionesDePalcos(lista, centro) {
  const grupos = new Map();
  for (const b of lista) {
    if (!grupos.has(b.grupo.id)) grupos.set(b.grupo.id, []);
    grupos.get(b.grupo.id).push(b);
  }
  if (grupos.size < 3) return [];
  const contornos = contornosDePalcos(lista, centro);
  if (contornos.length !== 1) return [];
  const orden = [...grupos.entries()].map(([id, lugares]) => {
    const x = lugares.reduce((s, b) => s + b.x + .5, 0) / lugares.length;
    const y = lugares.reduce((s, b) => s + b.y + .5, 0) / lugares.length;
    return { id, lugares, x, y, angulo: Math.atan2(y - centro.y, x - centro.x) };
  }).sort((a, b) => a.angulo - b.angulo);
  const resultado = [];
  for (let i = 1; i < orden.length; i++) {
    const a = orden[i - 1], b = orden[i];
    const distancia = Math.hypot(b.x - a.x, b.y - a.y);
    if (distancia < .01) continue;
    const nx = (b.x - a.x) / distancia, ny = (b.y - a.y) / distancia;
    const proyeccion = (p) => (p.x + .5) * nx + (p.y + .5) * ny;
    const finA = Math.max(...a.lugares.map(proyeccion)), inicioB = Math.min(...b.lugares.map(proyeccion));
    // Si no hay una separación legible, no atravesar una butaca para inventarla.
    if (inicioB - finA < 1) continue;
    const mitad = (inicioB + finA) / 2;
    const ajuste = mitad - ((a.x + b.x) / 2 * nx + (a.y + b.y) / 2 * ny);
    const p = { x: (a.x + b.x) / 2 + ajuste * nx, y: (a.y + b.y) / 2 + ajuste * ny };
    const dx = -ny, dy = nx, cruces = [];
    const borde = contornos[0];
    for (let j = 0; j < borde.length; j++) {
      const v = borde[j], w = borde[(j + 1) % borde.length];
      const ex = w.x - v.x, ey = w.y - v.y, determinante = dx * ey - dy * ex;
      if (Math.abs(determinante) < 1e-8) continue;
      const vx = v.x - p.x, vy = v.y - p.y;
      const t = (vx * ey - vy * ex) / determinante;
      const u = (vx * dy - vy * dx) / determinante;
      if (u >= 0 && u < 1) cruces.push(t);
    }
    cruces.sort((x, y) => x - y);
    // Escoger el tramo dentro de la franja que queda junto a estos dos palcos,
    // aunque la recta también cruce el otro lateral de la herradura.
    let tramo = null, cercania = Infinity;
    for (let j = 0; j + 1 < cruces.length; j += 2) {
      const desde = cruces[j], hasta = cruces[j + 1];
      const distanciaTramo = desde > 0 ? desde : hasta < 0 ? -hasta : 0;
      if (distanciaTramo < cercania) { tramo = [desde, hasta]; cercania = distanciaTramo; }
    }
    if (tramo) resultado.push({ palcos: [a.id, b.id], desde: { x: p.x + dx * tramo[0], y: p.y + dy * tramo[0] }, hasta: { x: p.x + dx * tramo[1], y: p.y + dy * tramo[1] } });
  }
  return resultado;
}

// Rótulo visual hacia el exterior del palco; no cambia su nombre físico.
function rotuloDePalco(lista, centro, divisiones = [], lineasExplicitas = null) {
  if (!lista.length) return null;
  const nombre = lista[0].grupo.nombre.replace(/^Palco\s+/i, '');
  const lineas = lineasExplicitas || (/^presidencial$/i.test(nombre) ? ['PALCO', 'PRESIDENCIAL'] : [nombre]);
  const cx = lista.reduce((s, b) => s + b.x + .5, 0) / lista.length;
  const cy = lista.reduce((s, b) => s + b.y + .5, 0) / lista.length;
  const finito = Number.isFinite(centro.x) && Number.isFinite(centro.y);
  const distancia = finito ? Math.hypot(cx - centro.x, cy - centro.y) : 0;
  const nx = distancia > .01 ? (cx - centro.x) / distancia : 0;
  const ny = distancia > .01 ? (cy - centro.y) / distancia : -1;
  const exterior = Math.max(...lista.map(b => (b.x + .5 - cx) * nx + (b.y + .5 - cy) * ny));
  const semiancho = Math.max(...lineas.map(l => l.length)) * .17;
  const semialto = lineas.length === 2 ? .5 : .3;
  const margen = .7 + Math.abs(nx) * semiancho + Math.abs(ny) * semialto;
  const posicion = { x: cx + nx * (exterior + margen), y: cy + ny * (exterior + margen), lineas };
  const limites = divisiones.filter(d => d.palcos.includes(lista[0].grupo.id)).map(d => {
    const dx = d.hasta.x - d.desde.x, dy = d.hasta.y - d.desde.y, largo = Math.hypot(dx, dy);
    const signo = (cx - d.desde.x) * -dy + (cy - d.desde.y) * dx >= 0 ? 1 : -1;
    return { x: d.desde.x, y: d.desde.y, nx: -dy / largo * signo, ny: dx / largo * signo };
  });
  limites.push({ x: cx + nx * (exterior + .7), y: cy + ny * (exterior + .7), nx, ny });
  for (let i = 0; i < 32; i++) for (const l of limites) {
    const espacio = (posicion.x - l.x) * l.nx + (posicion.y - l.y) * l.ny;
    const requerido = Math.abs(l.nx) * semiancho + Math.abs(l.ny) * semialto + .15;
    if (espacio < requerido) {
      posicion.x += l.nx * (requerido - espacio); posicion.y += l.ny * (requerido - espacio);
    }
  }
  return posicion;
}

// Referencias optativas de filas de un sector lateral, independientes de compra.
function referenciasDeFilasLaterales(lista, centro) {
  const sectores = new Map();
  for (const b of lista) {
    if (!b.sectorFisico?.mostrarFilasEnVisor || !b.filaFisica || b.grupo) continue;
    const id = b.sectorFisico.id;
    if (!sectores.has(id)) sectores.set(id, new Map());
    const filas = sectores.get(id);
    if (!filas.has(b.filaFisica.id)) filas.set(b.filaFisica.id, []);
    filas.get(b.filaFisica.id).push({ ...b, grupo: { id: b.filaFisica.id, nombre: b.filaFisica.nombre } });
  }
  const rotulos = [], divisiones = [];
  for (const filas of sectores.values()) {
    const orden = [...filas.values()].map(lugares => ({ lugares,
      x: lugares.reduce((s, b) => s + b.x + .5, 0) / lugares.length,
      y: lugares.reduce((s, b) => s + b.y + .5, 0) / lugares.length }));
    orden.sort((a, b) => Number.isFinite(centro.y) ? Math.atan2(a.y - centro.y, a.x - centro.x) - Math.atan2(b.y - centro.y, b.x - centro.x) : a.y - b.y);
    const limites = [];
    for (let i = 1; i < orden.length; i++) {
      const a = orden[i - 1], b = orden[i], largo = Math.hypot(b.x - a.x, b.y - a.y);
      if (largo < .01) continue;
      const nx = (b.x - a.x) / largo, ny = (b.y - a.y) / largo, dx = -ny, dy = nx;
      const proyectar = p => (p.x + .5) * nx + (p.y + .5) * ny;
      const fin = Math.max(...a.lugares.map(proyectar)), inicio = Math.min(...b.lugares.map(proyectar));
      if (inicio - fin < 1) continue;
      const mitad = (fin + inicio) / 2, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      const ajuste = mitad - x * nx - y * ny;
      const origen = { x: x + ajuste * nx, y: y + ajuste * ny };
      const posiciones = [...a.lugares, ...b.lugares].map(p => (p.x + .5 - origen.x) * dx + (p.y + .5 - origen.y) * dy);
      const desde = Math.min(...posiciones) - .7, hasta = Math.max(...posiciones) + .7;
      limites.push({ palcos: [a.lugares[0].grupo.id, b.lugares[0].grupo.id],
        desde: { x: origen.x + dx * desde, y: origen.y + dy * desde }, hasta: { x: origen.x + dx * hasta, y: origen.y + dy * hasta } });
    }
    for (const fila of orden) rotulos.push({ fila: fila.lugares[0].grupo.id,
      ...rotuloDePalco(fila.lugares, centro, limites, [fila.lugares[0].filaFisica.nombre]) });
    divisiones.push(...limites.map(d => ({ filas: d.palcos, desde: d.desde, hasta: d.hasta })));
  }
  return { rotulos, divisiones };
}

// === Fin de la parte sin DOM. pruebas.mjs evalua todo lo anterior en Node. ===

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

// ---------------------------------------------------------------------------
// Modo editor: colocar, girar, alargar, agregar y eliminar mesas.
// ---------------------------------------------------------------------------
let modo = 'vista';        // 'vista' (previsualizar, como quien compra) o 'editor'
let arrastreMesa = null;
let mesaActiva = null;     // id de la mesa sobre la que actuan los botones y atajos
// Varias piezas a la vez: 'piezasActivas' las tiene todas y 'mesaActiva' es la principal
// (la ultima que se toco), que es la que mandan los controles de una sola pieza.
const piezasActivas = new Set();
let herramienta = 'mesas'; // en el editor: 'mesas' (colocar), 'bloquear' o 'zona' (butacas)
// Las herramientas que trabajan sobre butacas: las butacas responden y se recorren.
const conButacas = () => ['bloquear', 'zona', 'numeracion', 'ajustar', 'fisica', 'seleccion'].includes(herramienta);
let bandaActiva = null;    // id de la banda, vertical o franja seleccionada (excluye a mesaActiva)
let tipoActual, salaActual;
// Plano guardado por tipo de sala: { 'mixta-ambos': { bandas, mesas, siguiente,
// siguienteBanda } }. Cada tipo tiene el suyo; editar uno no toca los otros.
// 'siguiente' y 'siguienteBanda' solo crecen: un id nuevo nunca reutiliza el de
// una mesa o banda eliminada.
const planos = {};
const historiales = Object.create(null);
let restaurandoHistorial = false;

// 'mesaActiva' guarda el id de la pieza activa: mesa (M3), bloque (F2), forma (P1),
// butaca suelta (B4) o el escenario.
const piezaPorId = (id) => (id === 'escenario' ? (escenario.ausente ? null : escenario)
  : [...mesas, ...bloquesFilas, ...formas, ...butacasSueltas].find((p) => p.id === id) || null);
const anunciar = (mensaje) => { document.getElementById('estado').textContent = mensaje; };
const configDePieza = (p) => (esEscenario(p) ? { id: 'escenario', tipo: 'escenario', ...configDeEscenario(p) }
  : esBloqueFilas(p) ? configDeBloque(p) : esForma(p) ? configDeForma(p)
  : esButacaSuelta(p) ? configDeButaca(p) : configDeMesa(p));
// Concordancia: «Mesa 3 movida», «Bloque 2 movido».
const genero = (p) => (esBloqueFilas(p) || esEscenario(p) ? 'o' : 'a');
const resumenDePieza = (p) => (esEscenario(p) || esForma(p) ? p.ancho + ' × ' + p.alto + ' celdas'
  : esMesaRedonda(p) ? 'redonda, ' + plural(p.lugares, 'lugar', 'lugares')
  : esButacaSuelta(p) ? 'zona ' + zonas[p.zonaEfectiva].nombre : esBloqueFilas(p)
  ? p.filas + ' × ' + p.ancho + ' butacas'
  : p.geo.lugares.length + ' lugares');

// Sombra del destino: contorno de la huella, tablero y lugares. Se rehace con la
// forma de la mesa al empezar cada arrastre y se desplaza con transform.
const sombra = nodo('g', { class: 'sombra oculta', 'aria-hidden': 'true' });
svg.appendChild(sombra);

// La sombra del destino. Recibe una lista de { geo, dx, dy }: al arrastrar varias
// piezas, cada una va en su sitio relativo a la que se agarró, así que el grupo entero
// se ve donde va a caer.
function construirSombra(piezas) {
  sombra.textContent = '';
  for (const { geo, dx: cx = 0, dy: cy = 0 } of piezas) {
    const { ancho, alto, tablero, lugares, redonda } = geo;
    const g = nodo('g', { transform: 'translate(' + cx * PASO + ' ' + cy * PASO + ')' });
    g.appendChild(nodo('rect', { class: 'contorno', x: 0.5, y: 0.5,
      width: ancho * PASO - 1, height: alto * PASO - 1, rx: 3 }));
    if (redonda) {
      g.appendChild(nodo('circle', { class: 'tablero', cx: (redonda.dx + redonda.diametro / 2) * PASO,
        cy: (redonda.dy + redonda.diametro / 2) * PASO, r: (redonda.diametro * PASO) / 2 - 1 }));
    }
    if (tablero) {   // los bloques de filas no tienen tablero
      g.appendChild(nodo('rect', { class: 'tablero', x: tablero.dx * PASO + 1, y: tablero.dy * PASO + 1,
        width: tablero.w * PASO - 2, height: tablero.h * PASO - 2, rx: 4 }));
    }
    for (const { dx, dy, mira } of lugares) g.appendChild(glifoButaca(dx, dy, mira, salaActual.estiloAsiento));
    sombra.appendChild(g);
  }
}

// Marca la pieza activa sin redibujar: solo clases, aria-pressed y botones.
function marcarActiva(id) {
  marcarActivas(id ? [id] : []);
}

// Marca varias: la ultima de la lista es la principal.
function marcarActivas(ids) {
  const anteriores = new Set(piezasActivas);
  piezasActivas.clear();
  for (const id of ids) piezasActivas.add(id);
  mesaActiva = ids.length ? ids[ids.length - 1] : null;
  if (mesaActiva && bandaActiva) marcarBandaActiva(null);
  pintarActivas(anteriores);
  actualizarControles();
}

// Ctrl (o Cmd) + clic: mete o saca una pieza de la seleccion sin tocar las demas.
function alternarPiezaActiva(id) {
  const ids = [...piezasActivas];
  const fuera = ids.filter((x) => x !== id);
  marcarActivas(piezasActivas.has(id) ? fuera : [...ids, id]);
  const pieza = piezaPorId(id);
  anunciar(pieza.nombre + (piezasActivas.has(id) ? ' añadida a la selección: ' : ' fuera de la selección: ') +
           (piezasActivas.size ? plural(piezasActivas.size, 'pieza seleccionada', 'piezas seleccionadas') + '.'
                               : 'ninguna pieza seleccionada.'));
}

function pintarActivas(anteriores) {
  for (const p of capaPiezas.querySelectorAll('.pieza')) {
    const activa = piezasActivas.has(p.dataset.pieza);
    p.classList.toggle('activa', activa);
    p.setAttribute('aria-pressed', String(activa));
  }
  // Las butacas de la pieza se marcan con ella: una mesa y sus lugares son una sola cosa.
  for (const id of new Set([...anteriores, ...piezasActivas])) {
    if (anteriores.has(id) === piezasActivas.has(id)) continue;
    for (const b of indiceEditor?.porPieza.get(id) || []) {
      b.nodo.classList.toggle('de-pieza-activa', piezasActivas.has(id));
      b.nodo._apariencia = null;
    }
  }
}

const botonesDeMesa = () => document.querySelectorAll('#herramientas-editor [data-accion]');

// Que acciones tiene cada tipo de pieza.
const ACCIONES_DE = {
  mesa: new Set(['girar', 'alargar', 'acortar', 'cabeceras', 'unlado', 'duplicar', 'eliminar']),
  bloque: new Set(['girar', 'alargar', 'acortar', 'masfilas', 'menosfilas', 'duplicar', 'eliminar']),
  escenario: new Set(['girar', 'alargar', 'acortar', 'masfilas', 'menosfilas']),
  forma: new Set(['girar', 'alargar', 'acortar', 'masfilas', 'menosfilas', 'duplicar', 'eliminar']),
  butaca: new Set(['girar', 'duplicar', 'eliminar']),
  redonda: new Set(['girar', 'alargar', 'acortar', 'duplicar', 'eliminar']),
};
const tipoDePieza = (p) => (esEscenario(p) ? 'escenario' : esBloqueFilas(p) ? 'bloque'
  : esForma(p) ? 'forma' : esButacaSuelta(p) ? 'butaca' : esMesaRedonda(p) ? 'redonda' : 'mesa');
const aplica = (accion, p) => ACCIONES_DE[tipoDePieza(p)].has(accion);

function actualizarControles() {
  actualizarIdentidadControles();
  actualizarControlesGeometria();
  actualizarControlesFisicos();
  const m = mesaActiva && piezaPorId(mesaActiva);
  const varias = piezasActivas.size > 1;
  const todas = [...piezasActivas].map((id) => piezaPorId(id)).filter(Boolean);
  // Lo que comparten todas: si no coinciden, el control lo dice con «—» o «mixta».
  const comun = (valor) => {
    const valores = new Set(todas.map(valor));
    return valores.size === 1 ? [...valores][0] : undefined;
  };
  document.getElementById('mesa-activa').textContent = varias
    ? plural(piezasActivas.size, 'pieza seleccionada', 'piezas seleccionadas') + ': mover, duplicar o eliminar'
    : m ? m.nombre + ' · ' + resumenDePieza(m) : 'Ninguna pieza seleccionada';
  const bloque = esBloqueFilas(m), forma = esForma(m), suelta = esButacaSuelta(m), redonda = esMesaRedonda(m);
  for (const boton of botonesDeMesa()) {
    const accion = boton.dataset.accion;
    const deEscenario = esEscenario(m);
    // Largo: ancho del escenario, de una forma o de un bloque; lugares en una mesa redonda.
    const largo = bloque || deEscenario || forma ? m.ancho : redonda ? m.lugares : m && m.largo;
    const minimo = redonda ? LUGARES_MINIMOS_REDONDA : 1;
    const maximo = deEscenario ? ESCENARIO_ANCHO_MAXIMO : forma ? FORMA_ANCHO_MAXIMO
      : bloque ? ANCHO_BLOQUE_MAXIMO : redonda ? LUGARES_MAXIMOS_REDONDA : LARGO_MAXIMO;
    const filas = deEscenario || forma ? m.alto : m && m.filas;
    const filasMaximas = deEscenario ? ESCENARIO_ALTO_MAXIMO : forma ? FORMA_ALTO_MAXIMO : FILAS_MAXIMAS;
    // Con varias seleccionadas, una acción solo se ofrece si todas la admiten.
    boton.disabled = !m || !aplica(accion, m) ||
      (varias && !todas.every((p) => aplica(accion, p))) ||
      (accion === 'alargar' && largo >= maximo) ||
      (accion === 'acortar' && largo <= minimo) ||
      (accion === 'masfilas' && filas >= filasMaximas) ||
      (accion === 'menosfilas' && filas <= 1);
    if (accion === 'cabeceras') boton.setAttribute('aria-pressed', String(Boolean(m && m.cabeceras)));
    if (accion === 'unlado') boton.setAttribute('aria-pressed', String(Boolean(m && m.unLado)));
  }
  const botonEscenario = document.getElementById('alternar-escenario');
  const textoEscenario = escenario.ausente ? 'Agregar escenario' : 'Quitar escenario';
  botonEscenario.setAttribute('aria-label', textoEscenario);
  botonEscenario.dataset.tooltip = textoEscenario;
  botonEscenario.querySelector('use').setAttribute('href', escenario.ausente ? '#i-escenario-agregar' : '#i-escenario-quitar');
  // Venta por mesa o por butacas: solo para mesas. Con varias, «Venta mixta» cuando no
  // coinciden; elegir una opción la aplica a todas.

  const soloMesas = todas.length > 0 && todas.every((p) => esMesa(p) && !esEscenario(p));
  const deMesa = varias ? soloMesas : Boolean(m) && esMesa(m) && !esEscenario(m);
  // Zona: mesas, bloques y butacas sueltas (lo que tiene butacas). Nombre: bloques y
  // formas. No se pisa lo que se esta escribiendo.
  const zona = document.getElementById('zona-pieza');
  const nombre = document.getElementById('nombre-pieza');
  // Zona: con varias, la de todas si coinciden y «—» si no. El nombre es de cada pieza,
  // así que con varias no se edita.
  const conZona = varias
    ? todas.length > 0 && todas.every((p) => !esForma(p) && !esEscenario(p))
    : Boolean(m) && (bloque || suelta || deMesa);
  zona.disabled = !conZona;
  nombre.disabled = varias || !(bloque || forma);
  const propia = varias ? comun((p) => p.zona || '') : conZona ? m.zona || '' : null;
  const heredada = varias ? comun((p) => zonaEnCelda(salaActual, p.x, p.y))
    : conZona ? zonaEnCelda(salaActual, m.x, m.y) : null;
  llenarZonasDeFilas(zona, propia || null, { heredada: heredada || null, conMesas: deMesa,
                                             mezcla: propia === undefined });
  if (document.activeElement !== nombre) {
    nombre.value = !varias && (bloque || forma) ? m.nombrePropio || '' : '';
    nombre.placeholder = varias ? 'El nombre es de cada pieza' : 'Ej.: Lateral izquierdo';
  }
  actualizarDiseno();
  actualizarBarraTactil();
}

// Atenua la mesa original (tablero, rotulo y lugares) mientras se arrastra.
// Al soltar se limpia todo el plano, no solo esa mesa: no pueden quedar restos.
function levantar(id, si) {
  const selector = si ? '[data-pieza="' + id + '"]:not(.pieza)' : '.levantada';
  for (const n of svg.querySelectorAll(selector)) n.classList.toggle('levantada', si);
}

const celdaBajo = (e) => {
  const u = enUnidades(e);
  return { x: Math.floor(u.x / PASO), y: Math.floor(u.y / PASO) };
};

function iniciarArrastreMesa(pieza, e) {
  const mesa = piezaPorId(pieza.dataset.pieza);
  const agarrada = celdaBajo(e);
  // Agarrar una pieza del grupo arrastra el grupo; agarrar otra empieza de cero.
  const grupo = piezasActivas.size > 1 && piezasActivas.has(mesa.id)
    ? [...piezasActivas].map((id) => piezaPorId(id)).filter(Boolean) : [mesa];
  if (grupo.length === 1) marcarActiva(mesa.id);
  if (hayFijas()) { anunciar('Libera la posición para mover la selección.'); return null; }
  construirSombra(grupo.map((p) => ({ geo: p.geo, dx: p.x - mesa.x, dy: p.y - mesa.y })));
  for (const p of grupo) levantar(p.id, true);
  return {
    mesa, grupo, guias: referenciasDiseno(piezasActivas), pointerId: e.pointerId, x: e.clientX, y: e.clientY, movido: 0, destino: null,
    // En que celda de la mesa se agarro: asi no salta a la esquina del puntero.
    agarre: { dx: agarrada.x - mesa.x, dy: agarrada.y - mesa.y },
    ocupadas: celdasOcupadas(new Set(grupo.map((p) => p.id))),
  };
}

function moverSombra(e) {
  const a = arrastreMesa;
  a.movido = Math.max(a.movido, Math.abs(e.clientX - a.x) + Math.abs(e.clientY - a.y));
  if (a.movido <= 4) return;   // un clic no es un arrastre
  const c = celdaBajo(e);
  desplazarEnBorde(e, moverSombra);
  const { x, y } = alinearSombra(a.guias, a.mesa.geo, c.x - a.agarre.dx, c.y - a.agarre.dy);
  // Con el plano sin tamaño (oculto) la celda no se puede calcular: nunca se
  // guarda una posicion que no sea un numero.
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (a.destino && a.destino.x === x && a.destino.y === y) return;
  // Con varias, el destino solo vale si caben todas: la sombra se pone roja en cuanto
  // una estorba, y el aviso dice cuál.
  const dx = x - a.mesa.x, dy = y - a.mesa.y;
  let motivo = null;
  for (const p of a.grupo) {
    const suyo = motivoNoCabe(salaActual, a.ocupadas, { ...configDePieza(p), x: p.x + dx, y: p.y + dy });
    if (!suyo) continue;
    motivo = a.grupo.length > 1 ? p.nombre + ' ' + suyo : suyo;
    break;
  }
  a.destino = { x, y, motivo };
  sombra.setAttribute('transform', 'translate(' + x * PASO + ' ' + y * PASO + ')');
  sombra.classList.toggle('invalida', Boolean(a.destino.motivo));
  sombra.classList.remove('oculta');
  svg.classList.add('moviendo-mesa');
  levantar(a.mesa.id, true);
}

function terminarArrastreMesa(confirmar) {
  detenerGuias();
  const a = arrastreMesa;
  arrastreMesa = null;
  sombra.classList.add('oculta');
  svg.classList.remove('moviendo-mesa');
  levantar(null, false);
  if (!confirmar && a.seleccionPrevia) marcarActivas(a.seleccionPrevia);
  // Un clic seco (sin arrastrar) en una pieza del grupo deja seleccionada solo esa: es
  // la forma de salir de la selección múltiple sin tener que ir al fondo.
  if (confirmar && !a.destino && a.grupo.length > 1) {
    marcarActiva(a.mesa.id);
    anunciar(a.mesa.nombre + ' seleccionada, sola.');
  }
  if (!confirmar || !a.destino) return;
  const { x, y, motivo } = a.destino;
  if (x === a.mesa.x && y === a.mesa.y) return;
  if (motivo) {
    const destinos = a.grupo.map(p => ({ ...configDePieza(p),
      x: p.x + (x - a.mesa.x), y: p.y + (y - a.mesa.y) }));
    if (ofrecerAmpliacion(destinos, false)) {
      sombra.classList.remove('oculta');
      return;
    }
    anunciar((a.grupo.length > 1 ? 'No se movieron: ' : a.mesa.nombre + ' no se movió: ') + motivo + '.');
    return;
  }
  if (a.grupo.length > 1) {
    moverPiezasActivas({ dx: x - a.mesa.x, dy: y - a.mesa.y, hacia: 'donde se soltó' });
    return;
  }
  moverMesa(a.mesa.id, x, y);
}

function moverMesaConTeclado(id, flecha) {
  if (posicionesFijas.has(id) || hayFijas()) return anunciar('Libera la posición para mover la selección.');
  if (piezasActivas.size > 1 && piezasActivas.has(id)) {
    moverPiezasActivas(flecha);
    return;
  }
  const { dx, dy, hacia } = flecha;
  const m = piezaPorId(id);
  const hueco = buscarHueco(salaActual, celdasOcupadas(id), configDePieza(m), dx, dy);
  if (!hueco) {
    anunciar(m.nombre + ' no tiene hueco libre hacia ' + hacia + '.');
    return;
  }
  moverMesa(id, hueco.x, hueco.y);
  // El DOM se rehizo: el foco vuelve a la misma mesa, y 'focusin' la encuadra.
  capaPiezas.querySelector('[data-pieza="' + id + '"]').focus();
}

// El plano del tipo de sala actual, creado desde lo que se ve la primera vez
// que se edita.
function ordenarParaFirma(valor) {
  if (!valor || typeof valor !== 'object') return valor;
  if (Array.isArray(valor)) return valor.map(ordenarParaFirma);
  const ordenado = Object.create(null);
  for (const key of Object.keys(valor).sort()) ordenado[key] = ordenarParaFirma(valor[key]);
  return ordenado;
}

function fotoDelPlano() {
  const plano = planos[tipoActual] || null;
  // El inventario es comun a todos los niveles. Para firmar basta leerlo una vez.
  const canonico = plano ? cambiarNivelPlano({ ...plano, identidadFisica: undefined }, nivelesDe(plano)[0].id) : null;
  if (canonico) {
    canonico.identidadFisica = plano.identidadFisica;
    delete canonico.nivelEnEdicion;
  }
  return { plano: plano ? JSON.stringify(plano) : null,
           firma: JSON.stringify(ordenarParaFirma(canonico || planoDesdeSala(tipoActual, salaActual))) };
}

function actualizarEstadoEdicion() {
  const historial = historiales[tipoActual];
  const activo = editandoBoletos ? borradorBoletos.historial : historial;
  document.getElementById('borrador-editor').textContent = probandoBoletos ? 'Vista previa'
    : activo?.tieneCambios() ? (editandoBoletos ? 'Sin descargar' : 'Sin guardar') : 'Borrador';
  document.getElementById('deshacer').disabled = !activo?.puedeDeshacer();
  document.getElementById('rehacer').disabled = !activo?.puedeRehacer();
  document.getElementById('estado-guardado').textContent = historial && historial.tieneCambios()
    ? 'Cambios sin guardar en este plano.' : 'Sin cambios pendientes.';
}

function restaurarEdicion(accion) {
  if (probandoBoletos) return;
  if (editandoBoletos) return restaurarBoletos(accion);
  const actual = planoEditable();
  const historial = historiales[tipoActual];
  const estado = historial && historial[accion]();
  if (!estado) return;
  cancelarPunteros();
  reiniciarLugares();
  if (estado.plano === null) delete planos[tipoActual];
  else planos[tipoActual] = conciliarIdentidadAlRestaurar(actual, JSON.parse(estado.plano));
  restaurandoHistorial = true;
  try {
    regenerar(accion === 'deshacer' ? 'Último cambio deshecho.' : 'Cambio rehecho.');
    if (planos[tipoActual]) {
      historial.actualizarActual(fotoDelPlano()); actualizarEstadoEdicion();
    }
  } finally {
    restaurandoHistorial = false;
  }
  calcularEncuadre();
}

function planoEditable() {
  if (!planos[tipoActual]) planos[tipoActual] = planoDesdeSala(tipoActual, salaActual);
  return planos[tipoActual];
}

// Las configuraciones son datos: se guardan y el plano se regenera desde ellas.
// Si al regenerar desaparecen lugares (acortar, quitar cabeceras, eliminar, bandas),
// se avisa de los elegidos que se soltaron y de los ocupados que se quitaron.
const fotoDeButacas = () => butacas.map((b) => ({ id: b.id, estado: b.estado,
  sectorId: b.sectorFisico?.id, filaId: b.filaFisica?.id, grupoId: b.grupo?.tipo === 'palco' ? b.grupo.id : undefined }));

// El pincel y los lotes simples solo cambian el inventario de filas automaticas.
// Comprobar todo antes de tocar la escena: las piezas, vinculos y numeraciones
// especiales siguen el recorrido completo, incluidos sus avisos y validaciones.
function actualizarFilasDeZona(plano, lista) {
  if (!lista.length || !indiceEditor || capaEditor !== 'zonas' || plano.modoNumeracion !== 'automatica' ||
      plano.filasFisicas?.length || plano.palcos?.length || fijarZonasSueltas(plano, salaActual).fijadas.length) return false;
  const afectadas = new Set();
  for (const b of lista) {
    if (!b || b.grupo || b.bloque || b.suelta || b.sectorFisico || porId.get(b.id) !== b) return false;
    const f = plano.identidadFisica?.[b.claveDiseno];
    if (f?.id !== b.id || !zonas[f.zona]) return false;
    afectadas.add(b.zona);
    afectadas.add(f.zona);
  }
  for (const b of lista) {
    b.zona = plano.identidadFisica[b.claveDiseno].zona;
    if (plano.zonasFisicasConfirmadas[b.id] !== plano.zonasDeAsiento[b.id]) delete plano.zonasFisicasConfirmadas[b.id];
  }
  const { identidadFisica, zonasDeAsiento, zonasFisicasConfirmadas, idsRetirados, siguienteLugar, modoNumeracion, revisionFisica } = plano;
  Object.assign(salaActual.registroFisico, { identidadFisica, zonasDeAsiento, zonasFisicasConfirmadas,
    idsRetirados, siguienteLugar, modoNumeracion, revisionFisica });
  const cambios = new Set(lista);
  const { visibles, porZona } = indiceEditor;
  numerarFilas(visibles, afectadas, cambios);
  for (const zona of afectadas) porZona.set(zona, []);
  for (const b of visibles) if (afectadas.has(b.zona)) porZona.get(b.zona).push(b);
  for (const [m, rotulo] of rotulosDeFila) if (rotulo.textContent !== m.texto) rotulo.textContent = m.texto;
  dibujarButacas(cambios);
  dibujarZonas();
  if (herramienta === 'seleccion') dibujarEditorZonas();
  return true;
}

function terminarRegeneracion(mensaje, avisos) {
  actualizarResumen();
  actualizarAforo(salaActual);
  actualizarControles();
  if (!restaurandoHistorial) historiales[tipoActual].registrar(fotoDelPlano());
  actualizarEstadoEdicion();
  anunciar(mensaje);
  if (butacas.some((b) => b.zona !== b.zonaOriginal)) {
    avisos.push('Hay lugares con zona física distinta de su región de dibujo. Mover conserva la ubicación; usa Asignar zona para reasignarla.');
  }
  document.getElementById('aviso').textContent = avisos.filter(Boolean).join(' ');
}

// 'antes' se puede pasar hecho cuando el plano ya se genero para validarlo.
function regenerar(mensaje, antes, { lugares, movimiento, zonaEditada } = {}) {
  if (lugares && actualizarFilasDeZona(planos[tipoActual], lugares)) return terminarRegeneracion(mensaje, []);
  antes ??= fotoDeButacas();
  salaActual = generarPlano(tipoActual, planos[tipoActual]);
  // Una traslacion o un cambio de nombre/color no crean ni retiran lugares.
  if (planos[tipoActual] && !movimiento && !zonaEditada) {
    planos[tipoActual] = sincronizarIdentidad(planos[tipoActual]);
    salaActual = generarPlano(tipoActual, planos[tipoActual]);
  }
  // Una pieza que quedo fuera de toda banda con zona no tiene de quien heredar: se le
  // escribe la suya y se anuncia la ubicacion fisica resuelta.
  let sueltas = { fijadas: [] };
  if (planos[tipoActual]) {
    sueltas = fijarZonasSueltas(planos[tipoActual], salaActual);
    if (sueltas.fijadas.length) {
      planos[tipoActual] = sueltas.plano;
      salaActual = generarPlano(tipoActual, sueltas.plano);
    }
  }
  const existe = new Set(butacas.map((b) => b.id));
  const porIdFisico = new Map(butacas.map((b) => [b.id,b]));
  const desvinculadas = antes.filter((a) => {
    const b = porIdFisico.get(a.id);
    return b && ((a.sectorId && a.sectorId !== b.sectorFisico?.id) || (a.filaId && a.filaId !== b.filaFisica?.id) || (a.grupoId && a.grupoId !== b.grupo?.id));
  }).map((a) => a.id);
  const { ausentes, noLibres } = conciliarSeleccion(elegidas, butacas);
  const completadas = completarMesasElegidas(elegidas, butacas);
  const ocupadasQuitadas = antes.filter((b) => b.estado === 'ocupada' && !existe.has(b.id))
                                .map((b) => b.id);
  for (const id of [...piezasActivas]) if (!piezaPorId(id)) piezasActivas.delete(id);
  if (!piezaPorId(mesaActiva)) mesaActiva = [...piezasActivas].pop() || null;
  if (bandaActiva && !ubicar(salaActual.bandas, bandaActiva)) bandaActiva = null;
  dibujarTodo(movimiento || zonaEditada ? { zonaEditada } : null);
  terminarRegeneracion(mensaje, [
    desvinculadas.length ? 'Pertenencias físicas desvinculadas o reasignadas: ' + desvinculadas.join(', ') + '.' : '',
    frase(ausentes, 'ya no existe en el plano', 'ya no existen en el plano'),
    frase(noLibres, 'ya no está libre', 'ya no están libres'),
    ocupadasQuitadas.length
      ? 'Atención: se quitaron lugares ocupados: ' + ocupadasQuitadas.join(', ') + '.' : '',
    completadas.length ? 'Se venden completas, así que se eligieron todos sus lugares: ' + completadas.join(', ') + '.' : '',
    sueltas.fijadas.length
      ? 'Fuera de toda zona, así que se les asignó ' + zonas[sueltas.zona].nombre + ': ' +
        sueltas.fijadas.join(', ') + '.' : '',
  ]);
}

function reemplazarMesa(config) {
  const plano = planoEditable();
  if (esEscenario(config)) {
    plano.escenario = configDeEscenario(config);
    return;
  }
  const { lista } = listaDeId(config.id);
  plano[lista] = plano[lista].map((c) => (c.id === config.id ? config : c));
}

// Los lugares conservan su id al mover, asi que la seleccion y las reservas no se pierden.
function moverMesa(id, x, y) {
  const m = piezaPorId(id);
  reemplazarMesa({ ...configDePieza(m), x, y });
  regenerar(m.nombre + ' movid' + genero(m) + ' a columna ' + x + ', fila ' + y + '.', undefined, { movimiento: true });
}

const posicionTexto = (antes, despues) =>
  (antes.x === despues.x && antes.y === despues.y ? ''
    : ' Se desplazó a columna ' + despues.x + ', fila ' + despues.y + ' para caber.');

// Girar, alargar, acortar y cabeceras: se calcula la configuracion nueva, se
// coloca en su sitio o en el mas cercano, y si no cabe se anuncia por que.
const TRANSFORMACIONES = {
  girar:     { calcular: (c) => (esEscenario(c) || esForma(c) ? girarEscenario(c) : girarPieza(c)),
               fallo: (m) => 'No se pudo girar ' + m.nombre,
               hecho: (m) => (esEscenario(m) || esForma(m) ? 'girad' + genero(m) + ' 90°'
                 : m.giro ? 'girad' + genero(m) + ' ' + m.giro + '°' : 'de vuelta a su posición original') },
  alargar:   { calcular: (c) => (esEscenario(c) ? cambiarTamanoEscenario(c, 1, 0) : esForma(c) ? cambiarTamanoForma(c, 1, 0)
                 : esMesaRedonda(c) ? cambiarLugaresRedonda(c, 1)
                 : esBloqueFilas(c) ? cambiarAncho(c, 1) : cambiarLargo(c, 1)),
               tope: (m) => (esMesaRedonda(m) ? 'el máximo de lugares (' + LUGARES_MAXIMOS_REDONDA + ')' : 'el largo máximo'),
               fallo: (m) => 'No se pudo alargar ' + m.nombre,
               hecho: (m) => (esMesaRedonda(m) ? 'con dos lugares más' : 'alargad' + genero(m)) },
  acortar:   { calcular: (c) => (esEscenario(c) ? cambiarTamanoEscenario(c, -1, 0) : esForma(c) ? cambiarTamanoForma(c, -1, 0)
                 : esMesaRedonda(c) ? cambiarLugaresRedonda(c, -1)
                 : esBloqueFilas(c) ? cambiarAncho(c, -1) : cambiarLargo(c, -1)),
               tope: (m) => (esMesaRedonda(m) ? 'el mínimo de lugares (' + LUGARES_MINIMOS_REDONDA + ')' : 'el largo mínimo'),
               fallo: (m) => 'No se pudo acortar ' + m.nombre,
               hecho: (m) => (esMesaRedonda(m) ? 'con dos lugares menos' : 'acortad' + genero(m)) },
  masfilas:  { calcular: (c) => (esEscenario(c) ? cambiarTamanoEscenario(c, 0, 1)
                 : esForma(c) ? cambiarTamanoForma(c, 0, 1) : cambiarFilasBloque(c, 1)),
               tope: 'el máximo de filas',
               fallo: (m) => 'No se pudo agregar una fila a ' + m.nombre,
               hecho: () => 'con una fila más' },
  menosfilas:{ calcular: (c) => (esEscenario(c) ? cambiarTamanoEscenario(c, 0, -1)
                 : esForma(c) ? cambiarTamanoForma(c, 0, -1) : cambiarFilasBloque(c, -1)),
               tope: 'una sola fila',
               fallo: (m) => 'No se pudo quitar una fila a ' + m.nombre,
               hecho: () => 'con una fila menos' },
  cabeceras: { calcular: alternarCabeceras,
               fallo: (m) => (m.cabeceras ? 'No se pudieron quitar las cabeceras de '
                                          : 'No se pudieron poner cabeceras a ') + m.nombre,
               hecho: (m) => (m.cabeceras ? 'con cabeceras' : 'sin cabeceras') },
  unlado:    { calcular: alternarUnLado,
               fallo: (m) => 'No se pudieron poner lugares en el otro lado de ' + m.nombre,
               hecho: (m) => (m.unLado ? 'con lugares en un solo lado' : 'con lugares en los dos lados') },
};

// Como queda el grupo, en femenino plural: «2 piezas giradas». Los textos de una sola
// pieza concuerdan con ella («girada», «alargado»), asi que no sirven para varias.
const HECHO_EN_GRUPO = {
  girar: 'giradas 90°', alargar: 'alargadas', acortar: 'acortadas',
  masfilas: 'con una fila más', menosfilas: 'con una fila menos',
  cabeceras: 'con las cabeceras cambiadas', unlado: 'con los lados cambiados',
};

// Transforma todas las seleccionadas a la vez: cada una sobre su propio sitio (girar
// sobre su centro, alargar desde su ancla), y todo o nada. Aquí ninguna se desplaza para
// caber: mover una del grupo desbarataría su distancia con las demás.
function confirmarRetiroDeFilas(configs) {
  const retiradas = [];
  for (const c of configs.filter((c) => c.tipo === 'filas' && c.geometria)) {
    const claves = new Set(geometriaBloqueFilas(c).lugares.map((l) => c.id + '-' + (l.fila + 1) + '-' + (l.columna + 1)));
    retiradas.push(...butacasVisibles().filter((b) => b.bloque === c.id && !claves.has(b.claveDiseno)));
  }
  return !retiradas.length || confirm('Se retirarán ' + retiradas.length + ' lugares: ' + retiradas.slice(0, 5).map((b) => b.id + ' (' + etiquetaDe(b) + ')').join('; ') + '. Sus IDs no se reutilizarán. ¿Continuar?');
}

function transformarPiezasActivas(accion) {
  const t = TRANSFORMACIONES[accion];
  const piezas = [...piezasActivas].map((id) => piezaPorId(id)).filter(Boolean);
  const configs = [];
  for (const m of piezas) {
    const nueva = t.calcular(configDePieza(m));
    if (!nueva) {
      anunciar(m.nombre + ' ya tiene ' + (typeof t.tope === 'function' ? t.tope(m) : t.tope) + '.');
      return;
    }
    configs.push(nueva);
  }
  if (!confirmarRetiroDeFilas(configs)) return;
  const resultado = aplicarConfigs(planoEditable(), salaActual, configs);
  if (resultado.motivo) {
    anunciar('No se pudo: ' + resultado.motivo + '.');
    return;
  }
  planos[tipoActual] = resultado.plano;
  regenerar(plural(configs.length, 'pieza', 'piezas') + ' ' + HECHO_EN_GRUPO[accion] + '.' +
            (resultado.dx || resultado.dy ? ' El grupo se desplazó para caber.' : ''));
  const destino = capaPiezas.querySelector('[data-pieza="' + mesaActiva + '"]');
  if (destino) destino.focus();
}

function transformarMesa(id, accion) {
  const m = piezaPorId(id);
  const t = TRANSFORMACIONES[accion];
  const nueva = t.calcular(configDePieza(m));
  if (!nueva) {
    // 'tope' puede depender de la pieza (una mesa redonda cuenta lugares, no largo).
    anunciar(m.nombre + ' ya tiene ' + (typeof t.tope === 'function' ? t.tope(m) : t.tope) + '.');
    return;
  }
  if (!confirmarRetiroDeFilas([nueva])) return;
  const colocada = colocarCerca(salaActual, celdasOcupadas(id), nueva);
  if (colocada.motivo) {
    anunciar(t.fallo(m) + ': ' + colocada.motivo + '.');
    return;
  }
  reemplazarMesa(colocada);
  regenerar('');
  const despues = piezaPorId(id);
  anunciar(despues.nombre + ' ' + t.hecho(despues) + ': ' + resumenDePieza(despues) + '.' +
           posicionTexto(nueva, colocada));
}

// El camino que comparten las cuatro formas de agregar una pieza: el id y el contador de
// su lista (de LISTAS_DE_PIEZAS, nunca a mano), el primer hueco libre y, si cabe, a su
// lista y seleccionada. Lo unico propio de cada tipo es 'colocar', que recibe el hueco
// encontrado y devuelve la pieza que se guarda; 'buscarCon' le deja volver a buscar con
// otra configuracion, que es lo que necesita un bloque al girarse hacia el escenario.
// Devuelve { id, sitio } o null si no cabia, y entonces ya lo ha dicho.
function agregarPiezaNueva(prefijo, base, sinSitio, colocar = (sitio) => sitio) {
  const plano = planoEditable();
  const tipoDeLista = listaDeId(prefijo + '1');
  const id = prefijo + (plano[tipoDeLista.contador] || 1);
  const config = { id, x: 0, y: 0, ...base };
  const ocupadas = celdasOcupadas(null);
  const buscarCon = (extra) => buscarSitioLibre(salaActual, ocupadas, { ...config, ...extra });
  const hueco = buscarCon({});
  if (!hueco) {
    anunciar(sinSitio);
    return null;
  }
  const sitio = registrarPiezaNueva(plano, colocar(hueco, buscarCon));
  marcarActivas([id]);
  return { id, sitio };
}

function registrarPiezaNueva(plano, destino) {
  const tipo = listaDeId(destino.id);
  const sitio = { ...destino, id: nuevoIdDe(plano, tipo) };
  plano[tipo.lista] = [...(plano[tipo.lista] || []), sitio];
  return sitio;
}

// Donde quedo, para el aviso.
const columnaYFila = (sitio) => 'columna ' + sitio.x + ', fila ' + sitio.y;

// Lleva a la vista la pieza recien agregada. Va despues de regenerar, que es cuando la
// pieza existe con su huella calculada.
function mostrarPiezaNueva(id) {
  cerrarPanelTactil();
  const p = piezaPorId(id);
  if (p) asegurarVisible({ x: p.x, y: p.y, w: p.geo.ancho, h: p.geo.alto });
}

function agregarMesaNueva(estilo) {
  const nueva = agregarPiezaNueva('M', { ...ESTILOS[estilo], giro: 0 },
    'No hay sitio libre para otra mesa. Mueve o acorta alguna antes.');
  if (!nueva) return;
  regenerar('Mesa ' + nueva.id.slice(1) + (estilo === 'redonda' ? ' (redonda, 8 lugares)' : '') +
            ' agregada en ' + columnaYFila(nueva.sitio) + '.');
  mostrarPiezaNueva(nueva.id);
}

// Agrega un bloque de filas de 5 × 2 en el primer hueco libre, mirando al escenario.
function agregarBloqueNuevo() {
  // Sin zona: hereda la de la banda donde caiga (si no hay, regenerar le pone una).
  const nueva = agregarPiezaNueva('F', { tipo: 'filas', ancho: 5, filas: 2, giro: 0 },
    'No hay sitio libre para un bloque de 5 × 2. Haz espacio o agrega una zona de mesas.',
    // Se orienta hacia el escenario desde donde cupo derecho y se vuelve a buscar con ese
    // giro. Si girado no cabe en ningun sitio, se queda sin girar.
    (hueco, buscarCon) => {
      const giro = giroHaciaEscenario(hueco.x + 2.5, hueco.y + 1);
      return (giro && buscarCon({ giro })) || hueco;
    });
  if (!nueva) return;
  regenerar('Bloque ' + nueva.id.slice(1) + ' agregado en ' + columnaYFila(nueva.sitio) + '.');
  mostrarPiezaNueva(nueva.id);
}

// Duplica una mesa o bloque junto al original; la copia queda activa.
function duplicarPiezaPorId(id) {
  const m = piezaPorId(id);
  const plano = planoEditable();
  const tipoDeLista = listaDeId(id);
  const nuevoId = tipoDeLista.prefijo + (plano[tipoDeLista.contador] || 1);
  const resultado = duplicarPieza(plano, salaActual, id);
  if (resultado.motivo) {
    anunciar('No se pudo duplicar ' + m.nombre + ': ' + resultado.motivo + '.');
    return;
  }
  planos[tipoActual] = resultado;
  marcarActivas([nuevoId]);
  regenerar('');
  const copia = piezaPorId(nuevoId);
  anunciar(m.nombre + ' duplicad' + genero(m) + ': ' + copia.nombre + ' en columna ' + copia.x + ', fila ' + copia.y + '.');
  asegurarVisible({ x: copia.x, y: copia.y, w: copia.geo.ancho, h: copia.geo.alto });
}

// Butaca suelta de la zona General en el primer hueco libre, mirando al escenario.
function agregarButacaNueva() {
  const nueva = agregarPiezaNueva('B', { tipo: 'butaca', giro: 0 },
    'No hay sitio libre para otra butaca. Haz espacio o agrega un espacio.',
    // Una butaca ocupa una celda, asi que girarla nunca la deja sin caber: no hay que
    // volver a buscar, solo mirar al escenario desde donde quedo.
    (hueco) => ({ ...hueco, giro: giroHaciaEscenario(hueco.x + 0.5, hueco.y + 0.5) }));
  if (!nueva) return;
  // La zona se dice despues de regenerar: es la que hereda de la banda donde cayo.
  regenerar('');
  anunciar('Butaca suelta ' + nueva.id.slice(1) + ' agregada en ' + columnaYFila(nueva.sitio) +
           ', zona ' + zonas[piezaPorId(nueva.id).zonaEfectiva].nombre + '.');
  mostrarPiezaNueva(nueva.id);
}

// Pista de baile (4 × 4) o barra (4 × 1) en el primer hueco libre.
function agregarFormaNueva(forma) {
  const { nombre, ancho, alto } = FORMAS[forma];
  const nueva = agregarPiezaNueva('P', { tipo: 'forma', forma, ancho, alto },
    'No hay sitio libre para ' + nombre.toLowerCase() + ' de ' + ancho + ' × ' + alto + ' celdas.');
  if (!nueva) return;
  regenerar(nombre + ' ' + nueva.id.slice(1) + ' agregada en ' + columnaYFila(nueva.sitio) + '.');
  mostrarPiezaNueva(nueva.id);
}

// Las piezas que puede atrapar la marquesina: todo menos el escenario, que es único y
// ni se duplica ni se elimina.
const piezasDelPlano = () => [...mesas, ...bloquesFilas, ...formas, ...butacasSueltas];

// Aplica la marquesina: lo que atrapa pasa a estar seleccionado (o se suma a lo que ya
// había, con Ctrl). Un marco vacío sin Ctrl deselecciona.
function aplicarMarco(marco, suma) {
  const dentro = marco.puntos ? piezasEnLazo(piezasDelPlano(), marco.puntos) : piezasEnMarco(piezasDelPlano(), marco);
  const ids = suma ? [...new Set([...piezasActivas, ...dentro])] : dentro;
  marcarActivas(ids);
  // El foco va a la principal: así las flechas mueven el grupo sin tener que tabular.
  const destino = mesaActiva && capaPiezas.querySelector('[data-pieza="' + mesaActiva + '"]');
  if (destino) destino.focus({ preventScroll: true });
  anunciar(ids.length ? plural(ids.length, 'pieza seleccionada', 'piezas seleccionadas') + '.'
                      : 'Ninguna pieza seleccionada.');
}

// Duplicar y eliminar el grupo entero. Las copias quedan seleccionadas, como al
// duplicar una sola.
function duplicarPiezasActivas() {
  const ids = [...piezasActivas];
  const resultado = duplicarPiezas(planoEditable(), salaActual, ids);
  if (resultado.motivo) {
    anunciar('No se pudo duplicar: ' + resultado.motivo + '.');
    return;
  }
  planos[tipoActual] = resultado.plano;
  regenerar('');
  marcarActivas(resultado.ids);
  anunciar(plural(ids.length, 'pieza duplicada', 'piezas duplicadas') + '. Las copias quedan seleccionadas.');
}

function eliminarPiezasActivas() {
  const ids = [...piezasActivas];
  planos[tipoActual] = eliminarPiezas(planoEditable(), ids);
  marcarActivas([]);
  regenerar(plural(ids.length, 'pieza eliminada', 'piezas eliminadas') + '.');
}

// Mueve el grupo una celda: todas o ninguna.
function moverPiezasActivas({ dx, dy, hacia }) {
  const ids = [...piezasActivas];
  const resultado = moverPiezas(planoEditable(), salaActual, ids, dx, dy);
  if (resultado.motivo) {
    anunciar('No se movieron: ' + resultado.motivo + ' hacia ' + hacia + '.');
    return;
  }
  planos[tipoActual] = resultado;
  regenerar(plural(ids.length, 'pieza movida', 'piezas movidas') + ' hacia ' + hacia + '.', undefined, { movimiento: true });
  const destino = capaPiezas.querySelector('[data-pieza="' + mesaActiva + '"]');
  if (destino) destino.focus();
}

function eliminarMesa(id) {
  const m = piezaPorId(id);
  const plano = planoEditable();
  const { lista } = listaDeId(id);
  plano[lista] = plano[lista].filter((c) => c.id !== id);
  regenerar(m.nombre + ' eliminad' + genero(m) + '.');
}

// Aplica un cambio de piezas y lo deshace si la sala pasa del aforo maximo. Las
// piezas se editan sobre el plano guardado, asi que se copia antes.
function conTopeDeAforo(cambio) {
  const previo = planos[tipoActual] && copiarPlano(planos[tipoActual]);
  const activas = [...piezasActivas];
  cambio();
  const motivo = motivoDeAforo(butacas.length);
  if (!motivo) return;
  if (previo) planos[tipoActual] = previo;
  else delete planos[tipoActual];
  marcarActivas(activas);   // la seleccion vuelve a la de antes (no a una copia deshecha)
  regenerar('No se pudo: ' + motivo + '.');
}

function ejecutarAccion(accion, id = mesaActiva) {
  const pieza = id && piezaPorId(id);
  if (!pieza) return;
  if (accion !== 'duplicar' && (posicionesFijas.has(id) || hayFijas())) return anunciar('Libera la posición para modificar la pieza.');
  if (piezasActivas.has('escenario') && piezasActivas.size > 1) return anunciar('Edita el escenario por separado.');
  if (piezasActivas.size > 1 && piezasActivas.has(id)) {
    // Una acción de grupo solo se ofrece si todas la admiten (lo comprueba el panel).
    const todas = [...piezasActivas].map((x) => piezaPorId(x)).filter(Boolean);
    if (accion === 'eliminar') eliminarPiezasActivas();
    else if (accion === 'duplicar') conTopeDeAforo(duplicarPiezasActivas);
    else if (todas.every((p) => aplica(accion, p))) conTopeDeAforo(() => transformarPiezasActivas(accion));
    else anunciar('Esa acción no la admiten todas las piezas seleccionadas.');
    return;
  }
  if (!aplica(accion, pieza)) {
    anunciar(esEscenario(pieza) ? 'El escenario no admite esa acción.'
      : 'Esa acción no es para ' + { mesa: 'mesas', bloque: 'bloques de filas', forma: 'formas',
                                     butaca: 'butacas sueltas' }[tipoDePieza(pieza)] + '.');
    return;
  }
  if (accion === 'eliminar') eliminarMesa(id);
  else if (accion === 'duplicar') conTopeDeAforo(() => duplicarPiezaPorId(id));
  else conTopeDeAforo(() => transformarMesa(id, accion));
}

// La zona de una pieza con butacas. Vacia es heredar la de su banda: se quita la propia.
document.getElementById('zona-pieza').addEventListener('change', (e) => {
  if (e.target.value === 'mezcla') return;
  if (piezasActivas.size > 1) {
    const ids = [...piezasActivas];
    planos[tipoActual] = cambiarZonaDePiezas(planoEditable(), ids, e.target.value);
    regenerar('');
    const zona = zonas[e.target.value];
    anunciar(plural(ids.length, 'pieza', 'piezas') +
             (zona ? ' a la zona ' + zona.nombre + '.'
                   : ' heredan la zona de su banda.'));
    return;
  }
  const pieza = piezaPorId(mesaActiva);
  if (!pieza || esForma(pieza) || esEscenario(pieza)) return;
  planos[tipoActual] = cambiarZonaDePiezas(planoEditable(), [pieza.id], e.target.value);
  regenerar('');
  const despues = piezaPorId(pieza.id);
  const zona = zonas[e.target.value] || zonas[zonaEnCelda(salaActual, despues.x, despues.y)];
  anunciar(pieza.nombre + (e.target.value ? ' pasa a la zona ' : ' hereda la zona de su banda: ') +
           zona.nombre + '.');
});
function aplicarNombreDeBloque() {
  const b = piezaPorId(mesaActiva);
  if (!esBloqueFilas(b) && !esForma(b)) return;
  const nombre = document.getElementById('nombre-pieza').value.trim().slice(0, 40);
  if (nombre === (b.nombrePropio || '')) return;
  const cambio = { ...configDePieza(b) };
  if (nombre) cambio.nombre = nombre;
  else delete cambio.nombre;
  reemplazarMesa(cambio);
  regenerar(nombre ? b.nombre + ' se llama ahora «' + nombre + '».' : b.nombre + ' vuelve a su nombre por defecto.');
}
document.getElementById('nombre-pieza').addEventListener('change', aplicarNombreDeBloque);
document.getElementById('nombre-pieza').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') aplicarNombreDeBloque();
});

// ---------------------------------------------------------------------------
// Tooltip de los botones de icono. Un solo elemento con position: fixed, para que el
// scroll de los laterales no lo recorte. Se muestra al pasar el raton (tambien sobre
// botones desactivados, que no reciben eventos: por eso elementFromPoint) o al llegar
// con Tab. Va a la derecha del control; si no cabe, a la izquierda o debajo.
// ---------------------------------------------------------------------------
const tooltip = document.createElement('div');
tooltip.className = 'tooltip';
tooltip.setAttribute('aria-hidden', 'true');   // el nombre ya esta en aria-label
tooltip.hidden = true;
document.body.appendChild(tooltip);
let conTooltip = null;

function mostrarTooltip(elemento) {
  conTooltip = elemento;
  tooltip.textContent = elemento.dataset.tooltip || elemento.getAttribute('aria-label');
  tooltip.hidden = false;
  const r = elemento.getBoundingClientRect();
  const t = tooltip.getBoundingClientRect();
  let x = r.right + 8, y = r.top + (r.height - t.height) / 2;
  if (x + t.width > innerWidth - 4) x = r.left - 8 - t.width;
  if (x < 4) {
    x = Math.min(Math.max(4, r.left + (r.width - t.width) / 2), innerWidth - t.width - 4);
    y = r.bottom + 6;
  }
  tooltip.style.left = Math.round(x) + 'px';
  tooltip.style.top = Math.round(Math.max(4, Math.min(y, innerHeight - t.height - 4))) + 'px';
}
function ocultarTooltip() {
  conTooltip = null;
  tooltip.hidden = true;
}
document.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || e.buttons) return;
  const debajo = document.elementFromPoint(e.clientX, e.clientY);
  const elemento = debajo && debajo.closest('[data-tooltip], .en-zonas .butaca');
  if (elemento === conTooltip) return;
  if (elemento) mostrarTooltip(elemento);
  else ocultarTooltip();
});
document.addEventListener('focusin', (e) => {
  const elemento = e.target.closest('[data-tooltip], .en-zonas .butaca');
  if (elemento && e.target.matches(':focus-visible')) mostrarTooltip(elemento);
  else ocultarTooltip();
});
document.addEventListener('focusout', ocultarTooltip);
document.addEventListener('pointerdown', ocultarTooltip);
document.addEventListener('scroll', ocultarTooltip, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  ocultarTooltip();
  // Si el foco estaba en las hojas de informacion, vuelve a su boton al cerrarlas.
  if (hojasInfo.contains(document.activeElement)) document.getElementById('boton-info').focus();
  cerrarPlegables();
});

// Ctrl+D (Cmd+D en Mac) duplica lo seleccionado: la banda o, si no, la pieza activa.
// En los campos de texto de fuera del panel de bandas no se intercepta.
document.addEventListener('keydown', (e) => {
  if (modo !== 'editor' || !(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'd') return;
  if (e.target.closest && e.target.closest('input, select, textarea') && !listaBandas.contains(e.target)) return;
  if (bandaActiva) {
    e.preventDefault();
    duplicarBandaPorId(bandaActiva);
  } else if (mesaActiva) {
    e.preventDefault();
    const enPlano = svg.contains(document.activeElement);
    ejecutarAccion('duplicar');
    const destino = enPlano && capaPiezas.querySelector('[data-pieza="' + mesaActiva + '"]');
    if (destino) destino.focus();
  }
});

const ATAJOS = {
  r: 'girar', R: 'girar',
  '+': 'alargar', '=': 'alargar',
  '-': 'acortar',
  c: 'cabeceras', C: 'cabeceras',
  u: 'unlado', U: 'unlado',
  ']': 'masfilas', '[': 'menosfilas',
  Delete: 'eliminar', Backspace: 'eliminar',
};

const PISTAS = {
  zona: 'Elige una zona y haz clic en una butaca, o Enter sobre ella, para asignársela · otro clic la ' +
        'devuelve a su zona · arrastra para pintar un área entera, con Alt para devolverla a su zona · ' +
        'con teclado, Mayús y flechas extienden el área y Enter la aplica · el plano se mueve con la barra ' +
        'espaciadora, el botón central o dos dedos · las marcadas con la palomita ya son de la zona elegida',
  bloquear: 'Haz clic en una butaca, o Enter sobre ella, para bloquearla o desbloquearla · arrastra para ' +
            'bloquear un área entera, con Alt para desbloquearla · con teclado, Mayús y flechas extienden ' +
            'el área y Enter la aplica · el plano se mueve con la barra espaciadora, el botón central o ' +
            'dos dedos · las bloqueadas se guardan con el mapa',
  vista: 'Rueda o pellizco para acercar · arrastra para mover · flechas para recorrer',
  editor: 'Arrastra el escenario, una mesa, un bloque, una butaca o una forma para moverlo · con teclado, Tab ' +
          'hasta la pieza: flechas la mueven, R la gira, + y − cambian su largo (o ancho), ] y [ agregan o ' +
          'quitan filas (o alto, en el escenario y las formas), C pone o quita cabeceras, U alterna uno o dos ' +
          'lados (en una mesa redonda, + y − quitan y ponen lugares), Ctrl+D la duplica, Supr la elimina · Esc cancela un arrastre · clic en el fondo ' +
          'selecciona una banda (otro clic, la que la contiene) y Ctrl+D la duplica · doble clic en ' +
          'un subtítulo para renombrar su banda · arrastra el fondo para seleccionar varias piezas (Ctrl ' +
          'para sumarlas) y Ctrl+clic para meter o sacar una · arrastra el tirador de la esquina de un espacio o de ' +
          'una zona de mesas para cambiar su alto (y su ancho, si está en una banda vertical), o el ' +
          'borde entre verticales para repartir las columnas',
};

function cambiarModo(nuevo) {
  if (eventoConectado && nuevo === 'editor') { anunciar('La compra utiliza una revisión fija. Abre el editor fuera del evento.'); return; }
  if (nuevo === 'editor' && TIPOS_DE_SALA[tipoActual].revisionFisica?.estado === 'publicada') {
    anunciar('Esta revisión está publicada. Crea una nueva revisión en borrador para editar.'); return;
  }
  if (nuevo === modo) return;
  reiniciarGestos();
  limpiarArea();
  modo = nuevo;
  const editando = modo === 'editor';
  svg.classList.toggle('editando', editando);
  document.getElementById('modo-vista').setAttribute('aria-pressed', String(!editando));
  document.getElementById('modo-editor').setAttribute('aria-pressed', String(editando));
  document.getElementById('herramientas-editor').hidden = !editando;
  document.getElementById('lateral-configuracion').hidden = !editando;
  document.getElementById('app').classList.toggle('editando', editando);
  document.getElementById('panel-bandas').hidden = !editando;
  // El tipo de sala se ve siempre (es como se cambia de recinto o se abre un mapa
  // guardado); el resto del grupo Mapa, solo al editar.
  document.getElementById('grupo-mapa').hidden = !editando;
  document.getElementById('pista').textContent = PISTAS[modo];
  document.getElementById('herramienta-numeracion').setAttribute('aria-pressed', 'false');
  document.getElementById('herramienta-ajustar').setAttribute('aria-pressed', 'false');
  herramienta = 'mesas';
  reiniciarLugares();
  seleccionFisica.clear();
  svg.classList.remove('bloqueando', 'pintando', 'numerando');
  document.getElementById('herramienta-bloquear').setAttribute('aria-pressed', 'false');
  document.getElementById('herramienta-zona').setAttribute('aria-pressed', 'false');
  document.getElementById('pincel-zona').hidden = true;
  actualizarAccesoButacas();
  marcarActivas([]);
  bandaActiva = null;
  dibujarTodo();
  actualizarControles();
  anunciar(editando
    ? editorCompacto() ? 'Toca Piezas para agregar. Usa dos dedos para mover y acercar.' : 'Selecciona una pieza o arrástrala desde la biblioteca.'
    : 'Previsualización: el plano como lo verá quien compra.');
  // La pista y los laterales cambian el hueco del plano: se vuelve a ajustar.
  reencuadrar();
}

// Colocando mesas, las butacas son decorado y el lector de pantalla recorre mesas.
// Bloqueando, o en la previsualizacion, las butacas son lo que se recorre.
function actualizarAccesoButacas() {
  if (modo === 'editor' && !conButacas()) capaButacas.setAttribute('aria-hidden', 'true');
  else capaButacas.removeAttribute('aria-hidden');
}

function cambiarHerramienta(nueva) {
  reiniciarGestos();
  limpiarArea();
  if (herramienta === 'seleccion') reiniciarLugares();
  herramienta = nueva;
  const bloqueando = herramienta === 'bloquear';
  const pintando = herramienta === 'zona';
  svg.classList.toggle('numerando', ['numeracion', 'ajustar', 'fisica', 'seleccion'].includes(herramienta));
  document.getElementById('herramienta-fisica').setAttribute('aria-pressed', String(herramienta === 'fisica'));
  document.getElementById('herramienta-numeracion').setAttribute('aria-pressed', String(herramienta === 'numeracion'));
  document.getElementById('herramienta-ajustar').setAttribute('aria-pressed', String(herramienta === 'ajustar'));
  svg.classList.toggle('bloqueando', bloqueando);
  svg.classList.toggle('pintando', pintando);
  document.getElementById('herramienta-bloquear').setAttribute('aria-pressed', String(bloqueando));
  document.getElementById('herramienta-zona').setAttribute('aria-pressed', String(pintando));
  document.getElementById('pincel-zona').hidden = !pintando;
  if (pintando) llenarPincel();
  document.getElementById('pista').textContent = herramienta === 'numeracion'
    ? 'Haz clic en un lugar o pulsa Enter para editar su etiqueta oficial. Las flechas recorren los lugares.'
    : herramienta === 'fisica' ? 'Haz clic o pulsa Enter para añadir o quitar un lugar de la selección física; después aplica la pertenencia.'
    : herramienta === 'ajustar' ? 'Haz clic o pulsa Enter en una butaca de bloque libre para ajustar su posición y orientación.'
    : PISTAS[bloqueando ? 'bloquear' : pintando ? 'zona' : modo];
  actualizarAccesoButacas();
  marcarActivas([]);
  bandaActiva = null;
  dibujarTodo();
  actualizarControles();
  anunciar(herramienta === 'seleccion' ? ayudaSeleccionLugares() : bloqueando
    ? 'Bloquear butacas: haz clic en una butaca para bloquearla o desbloquearla.'
    : pintando
    ? 'Asignar zona: elige la zona y haz clic en las butacas. Las marcadas con la palomita ya son de esa zona.'
    : herramienta === 'fisica' ? 'Seleccionar lugares para asignar su pertenencia física; la selección de compra se conserva.'
    : herramienta === 'numeracion' || herramienta === 'ajustar' ? controlZona('pista').textContent : 'Selecciona una pieza o arrastra sobre el fondo.');
}

function alternarBloqueo(elemento) {
  const b = porNodo(elemento);
  if (!b) return;
  if (b.estado === 'ocupada') {
    anunciar(etiquetaDe(b) + ' está ocupada: no se puede bloquear.');
    return;
  }
  planos[tipoActual] = alternarBloqueada(planoEditable(), b.id);
  const bloqueada = planos[tipoActual].bloqueadas.includes(b.id);
  regenerar(etiquetaDe(b) + (bloqueada ? ' bloqueada.' : ' desbloqueada.'));
  // El DOM se rehizo: el foco vuelve a la misma butaca.
  const nueva = porId.get(b.id);
  if (nueva) nueva.nodo.focus({ preventScroll: true });
}

document.getElementById('herramienta-bloquear').addEventListener('click', () =>
  cambiarHerramienta(herramienta === 'bloquear' ? 'mesas' : 'bloquear'));
document.getElementById('herramienta-zona').addEventListener('click', () => {
  cambiarHerramienta(herramienta === 'zona' ? 'mesas' : 'zona');
  if (editorCompacto() && herramienta === 'zona') {
    abrirPanelTactil(botonHerramientas);
    controlZona('zona-pincel').focus();
  }
});

// Las opciones del pincel: todas las zonas fisicas de la sala. Conserva la
// elegida si sigue existiendo; si no, General o la primera.
let zonaDelPincel;
function llenarPincel() {
  const select = document.getElementById('zona-pincel');
  const antes = select.value;
  select.textContent = '';
  for (const [id, { nombre }] of Object.entries(zonas)) select.appendChild(new Option(nombre, id));
  select.value = zonas[antes] ? antes : zonas.general ? 'general' : Object.keys(zonas)[0];
  zonaDelPincel = select.value;
}
document.getElementById('zona-pincel').addEventListener('change', (e) => {
  const nueva = e.target.value;
  if (modo !== 'editor' || herramienta !== 'zona' || nueva === zonaDelPincel) return;
  for (const zona of [zonaDelPincel, nueva]) {
    const activa = zona === nueva;
    for (const b of indiceEditor.porZona.get(zona)) {
      const g = b.nodo;
      g.setAttribute('aria-checked', String(activa));
      g._apariencia = null;
      if (activa && b.estado === 'libre' && !pincelSimple(b)) ponerMarca(b);
    }
  }
  zonaDelPincel = nueva;
  anunciar('Pincel: ' + zonas[nueva].nombre + '.');
});

// Toca una butaca con el pincel: pasa a la zona elegida, o vuelve a la suya si ya lo era.
function pintarZona(elemento) {
  const b = porNodo(elemento);
  if (!b) return;
  if (b.estado === 'ocupada') {
    anunciar(etiquetaDe(b) + ' está ocupada: no cambia de zona.');
    return;
  }
  const pincel = document.getElementById('zona-pincel').value;
  const zona = b.zona === pincel ? b.zonaOriginal : pincel;
  planos[tipoActual] = asignarZonaAsiento(planoEditable(), b.id, zona, b.zonaOriginal, b.claveDiseno);
  regenerar('', undefined, { lugares: [b] });
  const nueva = porId.get(b.id);
  anunciar(etiquetaDe(nueva) + ': zona ' + zonas[nueva.zona].nombre +
           (nueva.zona === nueva.zonaOriginal ? ' (la de siempre).' : '.'));
  if (nueva) nueva.nodo.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Tiradores en el plano.
//
// Se dibujan solo colocando piezas (con las herramientas de butacas el plano es
// otra cosa). El gesto no aplica nada hasta soltar: mientras se arrastra solo se
// ve el fantasma del tamaño nuevo, y al soltar pasa por aplicarBandas, que es
// quien comprueba que todo siga cabiendo.
// ---------------------------------------------------------------------------
const capaTiradores = document.getElementById('tiradores');
const capaFantasma = document.getElementById('fantasma');
const LADO_TIRADOR = 4;   // en unidades del viewBox: un tercio de celda

let arrastreTirador = null;

function dibujarTiradores() {
  capaTiradores.textContent = '';
  if (modo !== 'editor' || conButacas()) return;
  for (const t of tiradoresDeSala(salaActual)) {
    if (t.tipo === 'borde') {
      const agarre = nodo('rect', { class: 'tirador borde', x: t.x * PASO - 1.5, y: t.y * PASO,
                                    width: 3, height: t.alto * PASO, rx: 1 });
      agarre.dataset.tirador = 'borde';
      agarre.dataset.vertical = t.vertical;
      agarre.setAttribute('aria-hidden', 'true');
      capaTiradores.appendChild(agarre);
      continue;
    }
    const agarre = nodo('rect', { class: 'tirador esquina' + (t.vertical ? '' : ' solo-alto'),
                                  x: t.x * PASO - LADO_TIRADOR, y: t.y * PASO - LADO_TIRADOR,
                                  width: LADO_TIRADOR, height: LADO_TIRADOR, rx: 1 });
    agarre.dataset.tirador = 'esquina';
    agarre.dataset.banda = t.banda;
    if (t.vertical) agarre.dataset.vertical = t.vertical;
    agarre.setAttribute('aria-hidden', 'true');
    capaTiradores.appendChild(agarre);
  }
}

// El tamaño que tendría al soltar, en celdas, a partir de la celda bajo el puntero.
function medidasDeTirador(e, gesto = arrastreTirador) {
  const { banda, vertical, tipo } = gesto;
  const celda = celdaBajo(e);
  const medidas = {};
  if (tipo === 'esquina') {
    const b = bandaDe(salaActual, banda);
    medidas.alto = Math.min(ALTO_MAXIMO, Math.max(1, celda.y - b.y + 1));
  }
  if (vertical) {
    const v = bandaDe(salaActual, vertical);
    // El tope es dejarle al menos una columna a la ultima vertical, que ocupa el resto:
    // asi el fantasma nunca ensena un tamano que al soltar se iba a rechazar.
    const u = ubicar(salaActual.bandas, vertical);
    const franja = bandaDe(salaActual, u.padre.id);
    const otras = u.lista.slice(0, -1).reduce((s, x, i) => s + (i === u.indice ? 0 : x.anchoOcupado), 0);
    const maximo = Math.max(1, franja.anchoOcupado - otras - 1);
    medidas.ancho = Math.min(maximo, Math.max(1, celda.x - v.x + 1));
  }
  return medidas;
}

function dibujarFantasma(medidas, gesto = arrastreTirador) {
  capaFantasma.textContent = '';
  if (!medidas || !gesto) return;
  const { banda, vertical, tipo } = gesto;
  const base = bandaDe(salaActual, tipo === 'esquina' ? banda : vertical);
  const v = vertical && bandaDe(salaActual, vertical);
  const x = tipo === 'esquina' && vertical ? v.x : base.x;
  const ancho = medidas.ancho !== undefined ? medidas.ancho : base.anchoOcupado;
  const alto = medidas.alto !== undefined ? medidas.alto : base.alto;
  capaFantasma.appendChild(nodo('rect', { x: x * PASO, y: base.y * PASO,
                                          width: ancho * PASO, height: alto * PASO, rx: 2 }));
  const etiqueta = texto('', x * PASO + (ancho * PASO) / 2, base.y * PASO - 2,
                         ancho + ' × ' + alto + (tipo === 'borde' ? ' columnas' : ''));
  etiqueta.setAttribute('text-anchor', 'middle');
  capaFantasma.appendChild(etiqueta);
}

function terminarArrastreTirador(aplicar, e) {
  const gesto = arrastreTirador;
  arrastreTirador = null;
  capaFantasma.textContent = '';
  if (!gesto) return;
  if (gesto.tipo === 'hoja') return terminarTiradorHoja(gesto, aplicar, e);
  if (!aplicar) {
    dibujarTiradores();
    return;
  }
  const medidas = e ? medidasDeTirador(e, gesto) : {};
  const base = bandaDe(salaActual, gesto.tipo === 'esquina' ? gesto.banda : gesto.vertical);
  const v = gesto.vertical && bandaDe(salaActual, gesto.vertical);
  const mismoAlto = medidas.alto === undefined || !base || medidas.alto === base.alto;
  const mismoAncho = medidas.ancho === undefined || !v || medidas.ancho === v.anchoOcupado;
  if (mismoAlto && mismoAncho) {
    // Sin cambio de medidas, el gesto vale como clic: selecciona su banda.
    marcarBandaActiva(gesto.banda || gesto.vertical);
    anunciar(base.nombre + ' seleccionada.');
    return;
  }
  const nombre = base.nombre;
  aplicarBandas(redimensionarConTirador(planoEditable(), salaActual, {
    banda: gesto.banda, vertical: gesto.vertical,
    ...(mismoAlto ? {} : { alto: medidas.alto }),
    ...(mismoAncho ? {} : { ancho: medidas.ancho }),
  }), nombre + ': ' + [mismoAncho ? '' : plural(medidas.ancho, 'columna', 'columnas'),
                       mismoAlto ? '' : plural(medidas.alto, 'fila', 'filas') + ' de alto'].filter(Boolean).join(' y ') + '.');
}

// ---------------------------------------------------------------------------
// Pintar y bloquear por area.
//
// Con una herramienta de butacas, arrastrar por el plano dibuja un rectangulo y
// al soltar se aplica a todo lo que abarca; con Alt se deshace (vuelve a su zona
// de siempre, o desbloquea). Con el teclado, Mayus y las flechas lo extienden
// desde la butaca enfocada y Enter lo aplica.
//
// Mientras se pinta, el arrastre deja de mover el plano: para eso estan la barra
// espaciadora, el boton central del raton y, en tactil, dos dedos.
// ---------------------------------------------------------------------------
let areaTeclado = null;   // { desde, hasta } en celdas, mientras se extiende con Mayus

// Las butacas de un area que la operacion puede tocar (las ocupadas nunca).
const libresEnArea = (area) => lugaresEnMarco(area).filter((b) => b.estado !== 'ocupada');

// 'etiqueta' cambia el conteo: con las herramientas de butacas son las butacas que
// abarca, y con la marquesina de piezas, las piezas.
function dibujarArea(area, quitando = false, etiqueta = null) {
  capaArea.textContent = '';
  capaArea.classList.toggle('quitando', Boolean(quitando));
  if (!area) return;
  const ancho = (area.x2 - area.x1 + 1) * PASO, alto = (area.y2 - area.y1 + 1) * PASO;
  capaArea.appendChild(nodo('rect', { x: area.x1 * PASO, y: area.y1 * PASO, width: ancho, height: alto, rx: 2 }));
  const cuantas = etiqueta || (herramienta === 'seleccion' ? lugaresEnMarco(area) : libresEnArea(area)).length;
  if (!cuantas) return;
  // El conteo va debajo del rectangulo, y encima si el area llega al borde de la sala:
  // ahi abajo se saldria del plano.
  const y = area.y2 + 1 >= salaActual.hoja.alto ? area.y1 * PASO - 2 : area.y1 * PASO + alto + 4;
  const rotulo = texto('', area.x1 * PASO + ancho / 2, y,
                       etiqueta || plural(cuantas, 'butaca', 'butacas'));
  rotulo.setAttribute('text-anchor', 'middle');
  capaArea.appendChild(rotulo);
}

// Aplica el area con la herramienta activa. 'devolver' es lo que hace Alt: la zona
// de siempre, o desbloquear.
function aplicarArea(area, devolver, suma = false) {
  if (herramienta === 'seleccion') {
    seleccionarLugares(lugaresEnMarco(area), suma, devolver);
    return;
  }
  const plano = planoEditable();
  const pincel = document.getElementById('zona-pincel').value;
  const pintando = herramienta === 'zona';
  const resultado = pintando
    ? asignarZonaEnArea(plano, indiceEditor.visibles, area, devolver ? '' : pincel)
    : bloquearEnArea(plano, lugaresEnMarco(area), area, !devolver);
  const { cambiadas, ocupadas } = resultado;
  if (!cambiadas.length && !ocupadas.length) {
    anunciar('El área no tiene butacas.');
    return;
  }
  planos[tipoActual] = resultado.plano;
  const zona = pintando && !devolver && zonas[pincel];
  // El participio concuerda: «1 butaca bloqueada», no «1 butaca bloqueadas».
  const una = cambiadas.length === 1;
  regenerar(!cambiadas.length ? 'Ninguna butaca del área cambió.'
    : plural(cambiadas.length, 'butaca', 'butacas') + (pintando
      ? (zona ? ' a la zona ' + zona.nombre + '.' : ' de vuelta a su zona de siempre.')
      : (devolver ? (una ? ' desbloqueada.' : ' desbloqueadas.')
                  : (una ? ' bloqueada.' : ' bloqueadas.'))), undefined,
    { lugares: pintando ? cambiadas.map(id => porId.get(id)) : null });
  const aviso = document.getElementById('aviso');
  aviso.textContent = [aviso.textContent,
    ocupadas.length ? plural(ocupadas.length, 'butaca ocupada', 'butacas ocupadas') + ' del área no cambiaron.' : '',
    resultado.mesas && resultado.mesas.length
      ? 'Se venden completas y quedan con lugares de más de una zona: ' + resultado.mesas.join(', ') + '.' : '',
  ].filter(Boolean).join(' ');
}

// Extiende el area con el teclado desde la butaca enfocada y mueve el foco.
function extenderArea(elemento, flecha) {
  const desde = porNodo(elemento);
  if (!desde) return;
  if (!areaTeclado) areaTeclado = { desde: { x: desde.x, y: desde.y } };
  moverFoco(elemento, flecha.dx, flecha.dy);
  const hasta = porNodo(document.activeElement.closest('.butaca') || elemento);
  areaTeclado.hasta = { x: hasta.x, y: hasta.y };
  const area = areaDeCeldas(areaTeclado.desde, areaTeclado.hasta);
  dibujarArea(area);
  if (herramienta === 'seleccion') anunciar(plural(lugaresEnMarco(area).length, 'lugar', 'lugares') +
    ' en el área. Enter selecciona, Ctrl+Enter suma y Alt+Enter resta.');
  else anunciar(plural(libresEnArea(area).length, 'butaca', 'butacas') + ' en el área. Enter para aplicar, Alt+Enter para deshacer.');
}

function limpiarArea() {
  areaTeclado = null;
  dibujarArea(null);
}

document.getElementById('modo-vista').addEventListener('click', () => cambiarModo('vista'));
document.getElementById('modo-editor').addEventListener('click', () => cambiarModo('editor'));
document.getElementById('deshacer').addEventListener('click', () => restaurarEdicion('deshacer'));
document.getElementById('rehacer').addEventListener('click', () => restaurarEdicion('rehacer'));
document.addEventListener('keydown', (e) => {
  if (modo !== 'editor' || !(e.ctrlKey || e.metaKey) || e.altKey ||
      e.target.closest('dialog, input:not([name="tipo-boleto"]), textarea, select, [contenteditable]')) return;
  const tecla = e.key.toLowerCase();
  const accion = tecla === 'z' ? (e.shiftKey ? 'rehacer' : 'deshacer')
    : tecla === 'y' && !e.shiftKey ? 'rehacer' : null;
  if (!accion) return;
  e.preventDefault();
  restaurarEdicion(accion);
});
document.getElementById('restablecer').addEventListener('click', () => {
  if (historiales[tipoActual].tieneCambios() &&
      !confirm('Hay cambios sin guardar en este plano. ¿Restablecerlo? Puedes deshacer esta acción.')) return;
  delete planos[tipoActual];
  marcarActivas([]);
  bandaActiva = null;
  regenerar('Sala restablecida: bandas y mesas como en su tipo.');
  calcularEncuadre();
});
// Sin escenario, las filas miran hacia arriba y se numeran desde la de mas arriba.
document.getElementById('alternar-escenario').addEventListener('click', e => {
  if (escenario.ausente) return;
  // Al regenerar, el mismo boton vuelve a ofrecer la insercion.
  e.stopPropagation();
  planos[tipoActual] = quitarEscenario(planoEditable());
  regenerar('Escenario quitado: las filas miran hacia arriba y la fila A es la de más arriba de cada zona.');
});
function buscarHuecoEscenario() {
  const resultado = agregarEscenario(planoEditable(), salaActual);
  if (resultado.motivo) {
    anunciar('No se pudo agregar el escenario: ' + resultado.motivo + '.');
    return;
  }
  planos[tipoActual] = resultado;
  marcarActivas(['escenario']);
  regenerar('');
  anunciar('Escenario agregado en columna ' + escenario.x + ', fila ' + escenario.y + ', de ' +
           escenario.ancho + ' × ' + escenario.alto + ' celdas. Arrástralo o cambia su tamaño.');
  asegurarVisible({ x: escenario.x, y: escenario.y, w: escenario.ancho, h: escenario.alto });
}
for (const boton of botonesDeMesa()) {
  boton.addEventListener('click', () => ejecutarAccion(boton.dataset.accion));
}

const vistasDeNiveles = Object.create(null);
function cambiarNivelVista(id) {
  if (id === salaActual.nivel) return;
  const plano = planoEditable();
  const clave = tipoActual + ':' + salaActual.nivel;
  vistasDeNiveles[clave] = vistaRelativa();
  const nuevo = cambiarNivelPlano(plano, id);
  if (nuevo.motivo) { anunciar(nuevo.motivo); return; }
  reiniciarGestos();
  limpiarArea(); marcarActivas([]); bandaActiva = null;
  reiniciarLugares();
  seleccionFisica.clear();
  planos[tipoActual] = nuevo;
  salaActual = generarPlano(tipoActual, nuevo);
  dibujarTodo(); actualizarResumen(); actualizarAforo(salaActual); actualizarControles();
  reencuadrar();
  recuperarZoom(vistasDeNiveles[tipoActual + ':' + id]);
  historiales[tipoActual]?.actualizarActual(fotoDelPlano()); actualizarEstadoEdicion();
  anunciar('Nivel ' + salaActual.niveles.find((n) => n.id === id).nombre + '. Se conserva la selección de todo el recinto.');
}
const pestanasNiveles = document.getElementById('nivel-vista');
pestanasNiveles.addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) cambiarNivelVista(tab.dataset.nivel);
});
pestanasNiveles.addEventListener('keydown', (e) => {
  const tabs = [...pestanasNiveles.querySelectorAll('[role="tab"]')];
  const i = tabs.indexOf(e.target);
  if (i >= 0 && ['Enter', ' '].includes(e.key)) { e.preventDefault(); tabs[i].click(); return; }
  if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const destino = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 :
    (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  for (const tab of tabs) tab.tabIndex = -1;
  tabs[destino].tabIndex = 0;
  tabs[destino].focus();
  tabs[destino].scrollIntoView({ block: 'nearest', inline: 'nearest' });
});

function actualizarPestanasNiveles() {
  const ids = new Set(salaActual.niveles.map((n) => n.id));
  for (const tab of [...pestanasNiveles.children]) if (!ids.has(tab.dataset.nivel)) tab.remove();
  for (const [i, n] of salaActual.niveles.entries()) {
    let tab = [...pestanasNiveles.children].find((t) => t.dataset.nivel === n.id);
    if (!tab) {
      tab = document.createElement('button'); tab.type = 'button'; tab.setAttribute('role', 'tab');
      tab.dataset.nivel = n.id; tab.id = 'pestana-' + n.id; tab.setAttribute('aria-controls', 'panel-nivel');
      pestanasNiveles.appendChild(tab);
    }
    if (pestanasNiveles.children[i] !== tab) pestanasNiveles.insertBefore(tab, pestanasNiveles.children[i]);
    tab.textContent = n.nombre;
    tab.setAttribute('aria-selected', String(n.id === salaActual.nivel));
    tab.tabIndex = n.id === salaActual.nivel ? 0 : -1;
  }
  document.getElementById('panel-nivel').setAttribute('aria-labelledby', 'pestana-' + salaActual.nivel);
}
// La presentacion no cambia el inventario ni la geometria. Mantener los
// objetos de todos los pisos conserva el indice y los destinos de teclado.
function confirmarPresentacion(nuevo, mensaje) {
  if (nuevo.motivo) { anunciar(nuevo.motivo); actualizarControlesGeometria(); return; }
  planos[tipoActual] = nuevo;
  const niveles = new Map(nuevo.niveles.map(n => [n.id, n]));
  salaActual.datosNiveles.niveles = copiarDatos(nuevo.niveles);
  salaActual.estiloAsiento = estiloDeNivel(niveles.get(salaActual.nivel));
  for (const b of butacas) {
    const nivel = niveles.get(b.nivel);
    b.estiloAsiento = estiloDeNivel(nivel);
    b.butacaNumerada = nivel.butacasNumeradas === true;
  }
  dibujarButacas();
  actualizarControlesGeometria();
  historiales[tipoActual].registrar(fotoDelPlano());
  actualizarEstadoEdicion();
  anunciar(mensaje);
}
document.getElementById('butacas-numeradas').addEventListener('change', (e) => {
  if (modo !== 'editor') return;
  const nuevo = mostrarButacasNumeradas(planoEditable(), salaActual.nivel, e.target.checked);
  confirmarPresentacion(nuevo, e.target.checked ? 'Números visibles en este nivel.' : 'Números ocultos en este nivel.');
});
function aplicarEstiloAsiento(estilo, todos = false) {
  if (modo !== 'editor') return;
  if (!todos && estilo === salaActual.estiloAsiento) return;
  const nuevo = cambiarEstiloAsiento(planoEditable(), salaActual.nivel, estilo, todos);
  confirmarPresentacion(nuevo, todos ? 'Estilo aplicado a todos los niveles.' : 'Estilo aplicado al nivel actual.');
}
const botonesEstilo = document.querySelectorAll('[data-estilo-asiento]');
for (const boton of botonesEstilo) {
  const estilo = boton.dataset.estiloAsiento;
  const muestra = boton.querySelector('svg');
  muestra.classList.add(estilo);
  const numero = nodo('text', { class: 'numero-muestra' });
  numero.textContent = '12';
  const mira = estilo === 'moderno' ? 180 : 0;
  centrarEnAsiento(numero, { x: 0, y: 0, mira, estiloAsiento: estilo });
  muestra.append(glifoButaca(0, 0, mira, estilo), numero);
  boton.addEventListener('click', () => aplicarEstiloAsiento(estilo));
}
document.getElementById('estilo-todos').addEventListener('click', () => aplicarEstiloAsiento(salaActual.estiloAsiento, true));
document.getElementById('ver-colores-zonas').addEventListener('click', () => {
  abrirSeccionEditor('seleccion');
  document.getElementById('modo-zonas').focus();
});
document.getElementById('agregar-nivel').addEventListener('click', () => {
  const nuevo = agregarNivel(planoEditable(), document.getElementById('nombre-nivel').value);
  if (nuevo.motivo) { anunciar(nuevo.motivo); return; }
  planos[tipoActual] = nuevo; marcarActivas([]); limpiarArea(); regenerar('Nivel agregado.'); reencuadrar();
});
document.getElementById('renombrar-nivel').addEventListener('click', () => {
  const nuevo = renombrarNivel(planoEditable(), salaActual.nivel, document.getElementById('nombre-nivel').value);
  if (nuevo.motivo) { anunciar(nuevo.motivo); return; }
  planos[tipoActual] = nuevo; regenerar('Nivel renombrado.');
});
document.getElementById('eliminar-nivel').addEventListener('click', () => {
  const afectados = butacasVisibles();
  if (afectados.length && !confirm('Se retirarán ' + afectados.length + ' lugares de este nivel: ' + afectados.slice(0, 5).map(etiquetaDe).join('; ') + '. ¿Eliminarlo?')) return;
  const nuevo = eliminarNivel(planoEditable(), salaActual.nivel);
  if (nuevo.motivo) { anunciar(nuevo.motivo); return; }
  planos[tipoActual] = nuevo; marcarActivas([]); limpiarArea(); regenerar('Nivel eliminado; sus IDs quedan retirados.'); reencuadrar();
});

function actualizarControlesGeometria() {
  if (!salaActual) return;
  const plano = planos[tipoActual] || TIPOS_DE_SALA[tipoActual];
  const niveles = nivelesDe(plano);
  const nivel = niveles.find(n => n.id === salaActual.nivel);
  const bloqueado = modo !== 'editor' || plano.revisionFisica?.estado === 'publicada';
  const numeros = document.getElementById('butacas-numeradas');
  numeros.checked = nivel?.butacasNumeradas === true;
  numeros.disabled = bloqueado;
  document.getElementById('estilos-asiento').classList.toggle('con-numeros', numeros.checked);
  for (const boton of botonesEstilo) {
    boton.setAttribute('aria-pressed', String(boton.dataset.estiloAsiento === salaActual.estiloAsiento));
    boton.disabled = bloqueado;
  }
  const todos = document.getElementById('estilo-todos');
  todos.hidden = niveles.length === 1;
  todos.disabled = bloqueado || niveles.every(n => estiloDeNivel(n) === salaActual.estiloAsiento);
  actualizarPestanasNiveles();
  document.getElementById('eliminar-nivel').disabled = salaActual.niveles.length === 1;
  const p = piezaPorId(mesaActiva);
  const bloque = piezasActivas.size === 1 && esBloqueFilas(p) ? p : null;
  const g = { ...geometriaInicial(), ...bloque?.geometria };
  for (const campo of document.getElementById('formulario-geometria').elements) campo.disabled = !bloque;
  for (const [k,v] of Object.entries(g)) document.getElementById('geometria-' + k).value = v;
  for (const k of ['x','y','giro']) document.getElementById('geometria-' + k).value = bloque?.[k] ?? 0;
  const regionBloque = document.getElementById('geometria-region');
  regionBloque.textContent = ''; regionBloque.appendChild(new Option('Sin región', ''));
  const regionActiva = document.getElementById('region-activa');
  const activa = regionActiva.value;
  regionActiva.textContent = '';
  for (const r of plano.regionesLibres || []) { regionBloque.appendChild(new Option(r.nombre,r.id)); regionActiva.appendChild(new Option(r.nombre,r.id)); }
  regionBloque.value = bloque?.region || '';
  if ([...regionActiva.options].some((o) => o.value === activa)) regionActiva.value = activa;
  llenarRegionActiva();
  document.getElementById('herramienta-ajustar').disabled = !bloque?.geometria && herramienta !== 'ajustar';
  const existe = butacasVisibles().some((b) => b.id === document.getElementById('id-lugar-ajuste').value && b.bloque);
  for (const campo of document.getElementById('formulario-ajuste').elements) campo.disabled = !existe;
}
function llenarRegionActiva() {
  const r = planos[tipoActual]?.regionesLibres?.find((r) => r.id === document.getElementById('region-activa').value);
  for (const campo of document.getElementById('formulario-region').elements) campo.disabled = !r;
  document.getElementById('eliminar-region').disabled = !r;
  if (!r) return;
  document.getElementById('nombre-region').value = r.nombre;
  for (const k of ['x','y','ancho','alto','giro']) document.getElementById('region-' + k).value = r[k];
}
document.getElementById('region-activa').addEventListener('change', llenarRegionActiva);
document.getElementById('agregar-region').addEventListener('click', () => {
  const nuevo = agregarRegion(planoEditable(), document.getElementById('nombre-region').value || 'Región ' + (planoEditable().siguienteRegion || 1));
  if (nuevo.motivo) { anunciar(nuevo.motivo); return; }
  planos[tipoActual] = nuevo; regenerar('Región agregada.');
  document.getElementById('region-activa').value = nuevo.regionesLibres.at(-1).id; llenarRegionActiva();
});

for (const lado of ['izquierdo', 'derecho']) {
  document.getElementById('agregar-lateral-' + lado).addEventListener('click', () => {
    const nuevo = agregarLateral(planoEditable(), salaActual, lado);
    if (nuevo.motivo) { anunciar('No se agregó el lateral: ' + nuevo.motivo); return; }
    planos[tipoActual] = nuevo;
    regenerar('Lateral ' + lado + ' agregado. Se conservan el escenario y las pertenencias físicas.');
    document.getElementById('region-activa').value = nuevo.regionesLibres.at(-1).id;
    llenarRegionActiva(); reencuadrar();
  });
}
document.getElementById('formulario-region').addEventListener('submit', (e) => {
  e.preventDefault(); const valores = { nombre: document.getElementById('nombre-region').value };
  for (const k of ['x','y','ancho','alto','giro']) valores[k] = Number(document.getElementById('region-' + k).value);
  const nuevo = cambiarRegion(planoEditable(), salaActual, document.getElementById('region-activa').value, valores);
  if (nuevo.motivo) { anunciar('No se cambió la región: ' + nuevo.motivo); return; }
  planos[tipoActual] = nuevo; regenerar('Región y bloques vinculados actualizados.'); calcularEncuadre();
});
document.getElementById('eliminar-region').addEventListener('click', () => {
  planos[tipoActual] = eliminarRegion(planoEditable(), document.getElementById('region-activa').value);
  regenerar('Región eliminada; sus bloques y lugares se conservan.');
});
document.getElementById('formulario-geometria').addEventListener('submit', (e) => {
  e.preventDefault(); const geometria = {};
  if (posicionesFijas.has(mesaActiva)) return anunciar('Libera la posición para cambiar la geometría.');
  for (const k of Object.keys(geometriaInicial())) geometria[k] = ['tipo','orientacion'].includes(k) ? document.getElementById('geometria-' + k).value : Number(document.getElementById('geometria-' + k).value);
  const valores = { geometria };
  for (const k of ['x','y','giro']) valores[k] = Number(document.getElementById('geometria-' + k).value);
  const nuevo = cambiarGeometriaBloque(planoEditable(), salaActual, mesaActiva, valores);
  if (nuevo.motivo) { anunciar('No se cambió la geometría: ' + nuevo.motivo); return; }
  const bloque = nuevo.bloquesFilas.find((p) => p.id === mesaActiva);
  const region = document.getElementById('geometria-region').value;
  if (region) bloque.region = region; else delete bloque.region;
  planos[tipoActual] = nuevo; regenerar('Geometría aplicada; IDs y etiquetas oficiales conservados.'); calcularEncuadre();
});
document.getElementById('herramienta-ajustar').addEventListener('click', () => cambiarHerramienta(herramienta === 'ajustar' ? 'mesas' : 'ajustar'));
function elegirLugarAjuste(elemento) {
  const b = porNodo(elemento);
  if (!b?.bloque || !piezaPorId(b.bloque)?.geometria) { anunciar('Elige una butaca de un bloque con geometría libre.'); return; }
  const ajuste = piezaPorId(b.bloque).ajustes?.[(b.filaLocal + 1) + '-' + b.numeroLocal] || { dx:0, dy:0, giro:0 };
  document.getElementById('id-lugar-ajuste').value = b.id;
  actualizarControlesGeometria();
  for (const k of ['dx','dy','giro']) document.getElementById('ajuste-' + k).value = ajuste[k];
  abrirPanelTactil(botonPropiedades);
  controlZona('grupo-geometria').open = true;
  document.getElementById('ajuste-dx').focus(); anunciar('Ajuste relativo de ' + etiquetaDe(b));
}
document.getElementById('formulario-ajuste').addEventListener('submit', (e) => {
  e.preventDefault(); const valores = {};
  const id = document.getElementById('id-lugar-ajuste').value;
  if (posicionesFijas.has(porId.get(id)?.bloque)) return anunciar('Libera la posición del bloque para ajustar sus lugares.');
  for (const k of ['dx','dy','giro']) valores[k] = Number(document.getElementById('ajuste-' + k).value);
  const nuevo = ajustarLugar(planoEditable(), salaActual, id, valores);
  if (nuevo.motivo) { anunciar('No se aplicó el ajuste: ' + nuevo.motivo); return; }
  planos[tipoActual] = nuevo; regenerar('Ajuste guardado. Viajará y girará con su fila.');
});

function actualizarIdentidadControles() {
  const plano = planos[tipoActual];
  const r = plano?.revisionFisica || TIPOS_DE_SALA[tipoActual].revisionFisica;
  const publicada = r?.estado === 'publicada';
  document.getElementById('revision-fisica').textContent = r ? 'Revisión ' + r.numero + ' · ' + r.estado : 'Revisión 1 · borrador';
  document.getElementById('revision-publicada').hidden = !publicada || Boolean(eventoConectado);
  document.getElementById('nuevo-borrador').disabled = Boolean(eventoConectado);
  document.getElementById('modo-editor').disabled = Boolean(publicada || eventoConectado);
  document.getElementById('modo-numeracion').value = plano?.modoNumeracion || TIPOS_DE_SALA[tipoActual].modoNumeracion || 'automatica';
  const oficial = document.getElementById('modo-numeracion').value === 'oficial';
  document.getElementById('herramienta-numeracion').disabled = !oficial;
  const id = document.getElementById('id-lugar-oficial').value;
  const existe = oficial && butacas.some((b) => b.id === id);
  for (const campo of ['fila-oficial', 'numero-oficial', 'guardar-etiqueta']) document.getElementById(campo).disabled = !existe;
  const lugar = butacas.find((b) => b.id === id);
  if (lugar?.filaFisica || lugar?.grupo?.tipo === 'palco') document.getElementById('fila-oficial').disabled = true;
}

document.getElementById('modo-numeracion').addEventListener('change', (e) => {
  const plano = planoEditable();
  const modoNuevo = e.target.value;
  const ejemplos = butacas.slice(0, 3).map((b) => etiquetaDe(b)).join('; ');
  if (!confirm('Cambiar a numeración ' + (modoNuevo === 'oficial' ? 'oficial explícita' : 'automática por posición') +
      ' afecta las etiquetas de ' + butacas.length + ' lugares. ' +
      (modoNuevo === 'oficial' ? 'Se conservarán como oficiales las etiquetas visibles actuales.' : 'Las etiquetas volverán a calcularse por zona y posición.') +
      '\nEtiquetas actuales afectadas (ejemplos): ' + ejemplos + '\n\n¿Aplicar el cambio?')) {
    e.target.value = plano.modoNumeracion; return;
  }
  planos[tipoActual] = cambiarNumeracion(plano, modoNuevo);
  regenerar('Numeración ' + modoNuevo + ' aplicada.');
  if (modoNuevo !== 'oficial' && herramienta === 'numeracion') cambiarHerramienta('mesas');
});
document.getElementById('herramienta-numeracion').addEventListener('click', () =>
  cambiarHerramienta(herramienta === 'numeracion' ? 'mesas' : 'numeracion'));

function elegirEtiquetaOficial(elemento) {
  const b = porNodo(elemento);
  if (!b) return;
  abrirPanelTactil(botonPropiedades);
  controlZona('grupo-numeracion').open = true;
  document.getElementById('id-lugar-oficial').value = b.id;
  document.getElementById('fila-oficial').value = b.grupo?.tipo === 'palco' ? b.grupo.nombre : b.grupo ? b.numeroMesa : b.fila;
  document.getElementById('numero-oficial').value = b.numero;
  actualizarIdentidadControles();
  document.getElementById(document.getElementById('fila-oficial').disabled ? 'numero-oficial' : 'fila-oficial').focus();
  anunciar('Etiqueta de ' + etiquetaDe(b) + '. El ID ' + b.id + ' se conserva.');
}
document.getElementById('formulario-numeracion').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('id-lugar-oficial').value;
  const resultado = editarEtiquetaOficial(planoEditable(), id, { fila: document.getElementById('fila-oficial').value,
    numero: document.getElementById('numero-oficial').value });
  if (resultado.motivo) { anunciar('No se cambió la etiqueta: ' + resultado.motivo + '.'); return; }
  planos[tipoActual] = resultado;
  regenerar('Etiqueta oficial guardada para ' + id + '.');
});

// Esta seleccion edita pertenencias; nunca cambia la seleccion de compra.
const seleccionFisica = new Set();
function llenarOpcionesFisicas(id, opciones, inicial = '') {
  const s = document.getElementById(id);
  const previo = s.value;
  s.textContent = '';
  for (const [valor,nombre] of opciones) {
    const o = document.createElement('option'); o.value = valor; o.textContent = nombre; s.appendChild(o);
  }
  s.value = opciones.some(([valor]) => valor === previo) ? previo : inicial;
}
function actualizarControlesFisicos() {
  const plano = planos[tipoActual] || TIPOS_DE_SALA[tipoActual];
  const visibles = new Set(butacasVisibles().map((b) => b.id));
  for (const id of seleccionFisica) if (!visibles.has(id) || modo !== 'editor') seleccionFisica.delete(id);
  const tipo = document.getElementById('tipo-fisico').value;
  llenarOpcionesFisicas('zona-fisica-entidad', zonasDe(plano).map((z) => [z.id,z.nombre]), zonaParaFilas(zonasDe(plano)));
  const zona = document.getElementById('zona-fisica-entidad').value;
  const lista = (plano[TIPOS_FISICOS[tipo].lista] || []).filter((e) => e.nivel === salaActual.nivel && e.zona === zona);
  llenarOpcionesFisicas('entidad-fisica', [['','— crear o elegir —'], ...lista.map((e) => [e.id,e.nombre])]);
  const id = document.getElementById('entidad-fisica').value;
  const entidad = entidadFisicaDe(plano,tipo,id);
  document.getElementById('opcion-filas-visor').hidden = tipo !== 'sector' || !entidad;
  const filasVisor = document.getElementById('mostrar-filas-visor');
  filasVisor.checked = tipo === 'sector' && entidad?.mostrarFilasEnVisor === true;
  filasVisor.disabled = modo !== 'editor' || plano.revisionFisica?.estado === 'publicada' || !entidad;
  document.getElementById('detalle-entidad-fisica').textContent = entidad ? entidad.id + ' · ' + miembrosFisicos(plano,tipo,id).length + ' lugares · ' + salaActual.niveles.find((n) => n.id === entidad.nivel).nombre : 'Las entidades vacías no añaden aforo.';
  for (const boton of ['renombrar-entidad-fisica','eliminar-entidad-fisica','fisica-miembros']) document.getElementById(boton).disabled = !entidad;
  document.getElementById('asignar-entidad-fisica').disabled = !entidad || !seleccionFisica.size;
  document.getElementById('desvincular-entidad-fisica').disabled = !seleccionFisica.size;
  document.getElementById('detalle-seleccion-fisica').textContent = seleccionFisica.size + ' lugares para asignar: ' + [...seleccionFisica].slice(0,5).join(', ');
  const f = seleccionFisica.size === 1 ? Object.values(plano.identidadFisica || {}).find((p) => p.id === [...seleccionFisica][0]) : null;
  document.getElementById('numero-lugar-palco').disabled = !f?.grupoId;
  document.getElementById('guardar-numero-palco').disabled = !f?.grupoId;
  document.getElementById('numero-lugar-palco').value = f?.numeroGrupo || '';
  document.getElementById('herramienta-fisica').setAttribute('aria-pressed', String(herramienta === 'fisica'));
}
function elegirLugarFisico(elemento) {
  const b = porNodo(elemento);
  if (!b) return;
  if (seleccionFisica.has(b.id)) seleccionFisica.delete(b.id); else seleccionFisica.add(b.id);
  actualizarControlesFisicos(); dibujarTodo();
  porId.get(b.id)?.nodo.focus();
  anunciar(seleccionFisica.size + ' lugares en la selección física.');
}
function aplicarResultadoFisico(resultado, mensaje) {
  if (modo !== 'editor' || planoEditable().revisionFisica?.estado === 'publicada') { anunciar('Crea un borrador editable antes de cambiar la estructura física.'); return false; }
  if (resultado.motivo) { anunciar('No se aplicó: ' + resultado.motivo + '.'); return false; }
  planos[tipoActual] = resultado.plano || resultado; regenerar(mensaje); return true;
}
for (const id of ['tipo-fisico','zona-fisica-entidad','entidad-fisica']) document.getElementById(id).addEventListener('change', () => {
  actualizarControlesFisicos();
  const e = entidadFisicaDe(planoEditable(),document.getElementById('tipo-fisico').value,document.getElementById('entidad-fisica').value);
  document.getElementById('nombre-entidad-fisica').value = e?.nombre || '';
});
document.getElementById('mostrar-filas-visor').addEventListener('change', () => {
  if (document.getElementById('tipo-fisico').value === 'sector') aplicarResultadoFisico(
    mostrarFilasDeSector(planoEditable(), document.getElementById('entidad-fisica').value, document.getElementById('mostrar-filas-visor').checked),
    'Referencias visuales de filas actualizadas; lugares conservados.');
  actualizarControlesFisicos();
});
document.getElementById('agregar-entidad-fisica').addEventListener('click', () => {
  const resultado = agregarEntidadFisica(planoEditable(),document.getElementById('tipo-fisico').value,document.getElementById('nombre-entidad-fisica').value,salaActual.nivel,document.getElementById('zona-fisica-entidad').value);
  if (aplicarResultadoFisico(resultado,'Entidad física creada sin mover ni añadir lugares.')) {
    document.getElementById('entidad-fisica').value = resultado.id; actualizarControlesFisicos();
  }
});
document.getElementById('formulario-entidad-fisica').addEventListener('submit', (e) => {
  e.preventDefault(); aplicarResultadoFisico(renombrarEntidadFisica(planoEditable(),document.getElementById('tipo-fisico').value,document.getElementById('entidad-fisica').value,document.getElementById('nombre-entidad-fisica').value),'Nombre físico actualizado; IDs conservados.');
});
document.getElementById('eliminar-entidad-fisica').addEventListener('click', () => aplicarResultadoFisico(eliminarEntidadFisica(planoEditable(),document.getElementById('tipo-fisico').value,document.getElementById('entidad-fisica').value),'Entidad vacía eliminada; su ID queda retirado.'));
document.getElementById('herramienta-fisica').addEventListener('click', () => cambiarHerramienta(herramienta === 'fisica' ? 'mesas' : 'fisica'));
document.getElementById('fisica-desde-piezas').addEventListener('click', () => {
  const ids = butacasVisibles().filter((b) => piezasActivas.has(piezaDeButaca(b))).map((b) => b.id);
  seleccionFisica.clear(); ids.forEach((id) => seleccionFisica.add(id)); cambiarHerramienta('fisica');
});
document.getElementById('fisica-miembros').addEventListener('click', () => {
  seleccionFisica.clear(); miembrosFisicos(planoEditable(),document.getElementById('tipo-fisico').value,document.getElementById('entidad-fisica').value).forEach((id) => seleccionFisica.add(id)); cambiarHerramienta('fisica');
});
document.getElementById('vaciar-seleccion-fisica').addEventListener('click', () => { seleccionFisica.clear(); actualizarControlesFisicos(); dibujarTodo(); });
for (const [boton,asignar] of [['asignar-entidad-fisica',true],['desvincular-entidad-fisica',false]]) document.getElementById(boton).addEventListener('click', () => {
  const tipo = document.getElementById('tipo-fisico').value;
  const id = asignar ? document.getElementById('entidad-fisica').value : '';
  if (asignar && !id) return;
  aplicarResultadoFisico(asignarPertenenciaFisica(planoEditable(),[...seleccionFisica],tipo,id),'Pertenencia física ' + (asignar ? 'asignada' : 'desvinculada') + '; geometría, IDs y selección de compra conservados.');
});
document.getElementById('formulario-numero-palco').addEventListener('submit', (e) => {
  e.preventDefault(); if (seleccionFisica.size !== 1) return;
  aplicarResultadoFisico(editarNumeroPalco(planoEditable(),[...seleccionFisica][0],document.getElementById('numero-lugar-palco').value),'Número de lugar del palco actualizado.');
});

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

// ---- Capas de trabajo. La numeracion temporal nunca cambia la presentacion del mapa.
let capaEditor = 'zonas';
let numerosEditor = null;
let revisionEditor = null;
let filtroRevision = '';
let loteActivo = null;
let realceActivo = false;
const vistaDeBoletos = () => capaEditor === 'boletos' || probandoBoletos;
const clavesVista = {
  estructura: {
    fila: ['Filas', '#436ee8'], sector: ['Sectores', '#0b8974'], mesa: ['Mesas', '#9056d6'], palco: ['Palcos', '#ca6826'],
  },
  disponibilidad: {
    libre: ['Libres', '#07836c'], ocupada: ['Ocupados', '#cc425c'], bloqueada: ['Bloqueados', '#687489'],
  },
  validacion: {
    correcto: ['Sin avisos', '#288576'], pendiente: ['Por confirmar', '#ba700d'], conflicto: ['Conflicto', '#ce4153'],
    sinBoleto: ['Sin boleto', '#7051c3'], asignado: ['Con boleto', '#288576'], excluido: ['Fuera de asignación individual', '#687489'],
  },
};
const motivosRevision = {
  sinBoleto: ['Sin boleto', 'Elige un tipo para los lugares libres. La asignación se guarda en el borrador del evento.'],
  pendiente: ['Zona por confirmar', 'Comprueba que la zona indica la ubicación física de todos estos lugares, independientemente del precio.'],
  mixta: ['Grupo en varias zonas', 'Asigna una sola zona a los lugares del grupo. Los ocupados se conservan.'],
  provisional: ['Nombre provisional', 'Elige un nombre definitivo para esta zona.'],
  nombre: ['Nombre repetido', 'Distingue esta zona de las demás con un nombre único.'],
  sinNombre: ['Zona sin nombre', 'Define el nombre de la zona física.'],
  incompleta: ['Falta etiqueta oficial', 'Completa las etiquetas en Diseño del recinto.'],
  repetida: ['Etiqueta repetida', 'Revisa la zona y la numeración de estos lugares en Diseño del recinto.'],
};

function avisosDeVista(b) {
  if (!revisionEditor) return null;
  if (filtroRevision !== 'sinBoleto') return revisionEditor.avisos.get(b.id);
  return revisionEditor.boletos.pendientes.has(b.id) ? ['sinBoleto'] : null;
}

function claveVistaEditor(b) {
  if (capaEditor === 'estructura') return b.grupo ? (b.grupo.tipo === 'palco' ? 'palco' : 'mesa')
    : b.sectorFisico ? 'sector' : 'fila';
  if (capaEditor === 'disponibilidad') return b.estado;
  if (filtroRevision === 'sinBoleto') return !admiteAsignacion(borradorBoletos, b) ? 'excluido'
    : revisionEditor.boletos.pendientes.has(b.id) ? 'sinBoleto' : 'asignado';
  const avisos = revisionEditor.avisos.get(b.id);
  if (!avisos) return 'correcto';
  return avisos.size === 1 && avisos.has('pendiente') ? 'pendiente' : 'conflicto';
}

function colorVistaEditor(b, boleto) {
  if (vistaDeBoletos()) return borradorBoletos.exclusiones.has(b.id) && b.estado === 'libre' ? '#495266' : colorBoleto(boleto);
  if (capaEditor === 'zonas') return coloresEditor.get(b.zona);
  return clavesVista[capaEditor][claveVistaEditor(b)][1];
}

function descripcionVistaEditor(b, boleto, avisos) {
  if (vistaDeBoletos()) {
    if (b.estado !== 'libre') return '';
    if (borradorBoletos.exclusiones.has(b.id)) return ', excluido del evento';
    const modalidad = borradorBoletos.generales.has(b.zona) ? ', acceso general por cantidad'
      : b.grupo && borradorBoletos.gruposCompletos.has(b.grupo.id) ? ', venta por grupo completo' : '';
    return modalidad + etiquetaBoleto(boleto);
  }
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
  if (revisionEditor) {
    revisionEditor.boletos = revisionDeBoletos(planoEditable(), butacas, borradorBoletos);
    if ((filtroRevision === 'error' && !revisionEditor.errores) ||
        (filtroRevision === 'pendiente' && !revisionEditor.advertencias)) filtroRevision = '';
  } else filtroRevision = '';
  controlZona('resultado-revision').hidden = true;
  controlZona('salida-revision').hidden = true;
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
    abrirPanelTactil(botonHerramientas);
  }
  if (distinta) reencuadrar(true);
  dibujarButacas();
  if (distinta) anunciar(revisionEditor?.lotes.length ? 'Elige un aviso para revisar los lugares afectados.' : ayudaSeleccionLugares());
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
controlZona('enfocar-lugares').onclick = () => {
  realzarLugares(true);
  cerrarPanelTactil();
};

// ---- Revision de todos los pisos. La clave permite reencontrar el lote tras cambiar nivel.
function lotesVisibles() {
  const { lotes, boletos } = revisionEditor;
  if (filtroRevision === 'sinBoleto') return boletos.lotes;
  if (!filtroRevision) return [...lotes].sort((a, b) => Number(a.tipo === 'pendiente') - Number(b.tipo === 'pendiente'));
  return lotes.filter(l => (l.tipo === 'pendiente') === (filtroRevision === 'pendiente'));
}

function dibujarRevision() {
  const { avisos, utilizables, errores, advertencias, boletos } = revisionEditor;
  const niveles = new Map(salaActual.niveles.map(n => [n.id, n.nombre]));
  const estado = controlZona('estado-revision');
  estado.dataset.estado = errores ? 'error' : advertencias ? 'pendiente' : 'listo';
  estado.textContent = errores ? 'Hay conflictos físicos' : advertencias ? 'Falta confirmar zonas' : 'Zonas y etiquetas en orden';
  controlZona('resumen-revision').textContent = [
    plural(butacas.length, 'lugar', 'lugares'), utilizables + ' utilizables',
    plural(Object.keys(zonas).length, 'zona', 'zonas'), plural(niveles.size, 'nivel', 'niveles'),
  ].join(' · ') + '. ' + (avisos.size ? plural(avisos.size, 'lugar por revisar', 'lugares por revisar') + '.' : 'Sin avisos físicos.');
  const cantidades = { error: errores, pendiente: advertencias, sinBoleto: boletos.lotes.length };
  for (const boton of controlZona('filtros-revision').children) {
    const filtro = boton.dataset.filtro;
    boton.querySelector('strong').textContent = cantidades[filtro];
    boton.setAttribute('aria-pressed', String(filtroRevision === filtro));
    boton.disabled = !cantidades[filtro] && filtro !== 'sinBoleto';
  }
  const comercial = filtroRevision === 'sinBoleto';
  const { evento } = borradorBoletos;
  const nombre = evento.nombre + (evento.id === 'demo_jazz' ? ' (ejemplo)' : '');
  controlZona('criterio-revision').textContent = comercial
    ? nombre + ' · ' + boletos.pendientes.size + ' de ' + boletos.libres + ' libres sin boleto. No impide congelar el recinto.'
    : (avisos.size ? 'Resuelve los errores y confirma las advertencias antes de exportar. ' : '') +
      nombre + ' · ' + boletos.pendientes.size + ' sin boleto.';
  const lista = controlZona('lotes-revision');
  lista.replaceChildren();
  const lotes = lotesVisibles();
  for (const lote of lotes) {
    const boton = document.createElement('button');
    boton.dataset.tipo = comercial ? 'sinBoleto' : lote.tipo === 'pendiente' ? 'pendiente' : 'error';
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

for (const boton of controlZona('filtros-revision').children) {
  boton.onclick = () => {
    if (!revisionEditor || probandoBoletos) return;
    const anterior = filtroRevision;
    filtroRevision = anterior === boton.dataset.filtro ? '' : boton.dataset.filtro;
    quitarRealceEditor();
    editandoBoletos = filtroRevision === 'sinBoleto';
    actualizarControlesBoletos();
    actualizarInspectorZonas();
    actualizarVistaEditor();
    if (anterior === 'sinBoleto' || filtroRevision === 'sinBoleto') dibujarButacas();
    anunciar(controlZona('criterio-revision').textContent);
  };
}

function revisarLote(lote) {
  if (!revisionEditor || probandoBoletos) return;
  if (salaActual.nivel !== lote.nivel) cambiarNivelVista(lote.nivel);
  const lotes = lotesVisibles();
  const actual = lotes.find(l => l.clave === lote.clave);
  if (!actual || actual.nivel !== salaActual.nivel) return;
  editandoBoletos = actual.tipo === 'sinBoleto';
  actualizarControlesBoletos();
  seleccionarLugares([...actual.ids].map(id => porId.get(id)));
  loteActivo = actual;
  const boton = controlZona('lotes-revision').children[lotes.indexOf(actual)];
  boton.setAttribute('aria-pressed', 'true');
  boton.focus({ preventScroll: true });
  boton.scrollIntoView({ block: 'nearest' });
  const [titulo, ayuda] = motivosRevision[actual.tipo];
  controlZona('detalle-revision').hidden = false;
  controlZona('problema-revision').textContent = titulo + ' · ' + (actual.nombre || zonas[actual.zona].nombre);
  controlZona('ayuda-revision').textContent = ayuda;
  controlZona('aceptar-revision').hidden = actual.tipo !== 'pendiente';
  controlZona('renombrar-revision').hidden = !['nombre', 'provisional', 'sinNombre'].includes(actual.tipo);
  controlZona('unificar-revision').hidden = actual.tipo !== 'mixta';
  controlZona('boleto-revision').hidden = !editandoBoletos;
  const etiqueta = ['repetida', 'incompleta'].includes(actual.tipo);
  controlZona('numerar-revision').hidden = !etiqueta;
  controlZona('lugar-revision').hidden = !etiqueta;
  const selector = controlZona('id-revision');
  selector.replaceChildren();
  if (etiqueta) for (const id of actual.ids) selector.append(new Option(id + ' · ' + etiquetaDe(porId.get(id)), id));
  realzarLugares(true);
  cerrarPanelTactil();
  anunciar('Revisando ' + plural(actual.ids.size, 'lugar', 'lugares') + '. ' + ayuda);
}

controlZona('siguiente-revision').onclick = () => {
  const lotes = lotesVisibles();
  if (lotes.length) revisarLote(lotes[(lotes.indexOf(loteActivo) + 1) % lotes.length]);
};
controlZona('unificar-revision').onclick = () => {
  abrirPanelTactil(botonPropiedades);
  const destinos = controlZona('zonas-destino');
  (destinos.querySelector(':checked') || destinos.querySelector('input')).focus();
  anunciar('Elige una zona para todo el grupo y pulsa Asignar zona.');
};
controlZona('boleto-revision').onclick = () => {
  abrirPanelTactil(botonPropiedades);
  controlZona('tipos-boleto').querySelector(':checked').focus();
};
controlZona('numerar-revision').onclick = () => {
  const id = controlZona('id-revision').value;
  if (!loteActivo?.ids.has(id)) return;
  const oficial = planoEditable().modoNumeracion === 'oficial';
  abrirSeccionEditor(oficial ? 'numeracion' : 'mesas');
  abrirPanelTactil(botonPropiedades);
  controlZona('modo-numeracion').closest('details').open = true;
  encuadrarLugares([porId.get(id)]);
  if (oficial) elegirEtiquetaOficial(porId.get(id).nodo);
  else {
    controlZona('modo-numeracion').focus();
    anunciar('Revisa la distribución o elige numeración oficial para corregir la etiqueta de ' + id + '.');
  }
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
    'Sala de ' + sala.hoja.ancho + ' columnas',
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
  reiniciarGestos();
  zonaExplorada = null;
  palcoExplorado = null;
  seleccionFisica.clear();
  reiniciarLugares();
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
  anunciar('Mapa en blanco de ' + salaActual.hoja.ancho + ' × ' + salaActual.hoja.alto + ': agrega espacios, bloques de ' +
           'filas, mesas o el escenario, y guárdalo con un nombre en «Mis mapas».');
});
redibujar(selector.value);
if (mapasDescartados.length) {
  anunciar((mapasDescartados.length === 1 ? 'No se pudo cargar el mapa guardado «'
    : 'No se pudieron cargar los mapas guardados «') + mapasDescartados.join('», «') +
    (mapasDescartados.length === 1 ? '»: está dañado.' : '»: están dañados.'));
}

// El anfitrion suministra datos; no se buscan eventos ni credenciales en la URL.
// Esta API comparte el motor con la entrega autonoma y con los archivos para CSP.
let mapaDelEvento = null;
let recintoDelEvento = null;
let contextoAntesDelEvento = null;
let alSeleccionarEvento = null;
let sesionDelConector = 0;
let reservaEnCurso = null; // identidad de la operacion y sesion propietaria
let disponibilidadPerdida = false;

function aplicarEventoAButacas() {
  for (const b of butacas) {
    const p = eventoConectado.lugares.get(b.id);
    b.accesoGeneral = p?.accesoGeneral === true;
    b.estado = b.accesoGeneral ? (p.blocked ? 'bloqueada' : 'libre') : p?.comprable ? 'libre' : p?.estado === 'vendido' || p?.estado === 'reservado' ? 'ocupada' : 'bloqueada';
    b.motivoEvento = p?.motivo || (!p ? 'disponibilidad sin confirmar' : '');
    if (b.grupo) {
      b.grupo = { ...b.grupo, completa: eventoConectado.grupos.get(b.grupo.id)?.modalidad === 'completa' };
      if (p?.comprable && b.grupo.completa) b.motivoEvento = b.grupo.tipo === 'palco' ? 'selecciona el palco completo' : 'selecciona la mesa completa';
    }
  }
  for (const m of mesas) m.completa = eventoConectado.grupos.get(m.id)?.modalidad === 'completa';
}

function notificarSeleccionEvento() {
  const seleccion = seleccionDelEvento();
  document.dispatchEvent(new CustomEvent('selector-asientos:seleccion', { detail: seleccion }));
  if (alSeleccionarEvento) alSeleccionarEvento(copiarDatos(seleccion));
}

function seleccionDelEvento() {
  if (!eventoConectado) throw new Error('No hay un evento conectado.');
  const s = solicitudDeSeleccionEvento(elegidas, eventoConectado, cantidadesGenerales);
  if (s.errores) throw new Error(s.errores.join('; '));
  return copiarDatos({ ...s, conteos: conteosDeEvento(eventoConectado) });
}

function validarDatosEvento(mapa, dato, recinto = null) {
  const r = recinto ? resolverEventoDeRecinto(recinto, dato)
    : conservarEscenaGenerada(() => resolverEventoDeMapa(mapa, dato));
  if (r.errores) throw new Error(r.errores.join('; '));
  return r.evento;
}

function cargarEvento({ mapa, evento, alSeleccionar } = {}) {
  if (alSeleccionar !== undefined && typeof alSeleccionar !== 'function') throw new Error('El callback de selección no es válido.');
  const preparado = conservarEscenaGenerada(() => prepararRecintoEvento(mapa));
  if (preparado.errores) throw new Error(preparado.errores.join('; '));
  const resuelto = validarDatosEvento(mapa, evento, preparado.recinto);
  if (eventoConectado) cerrarEvento();
  contextoAntesDelEvento = { tipo: tipoActual, elegidas: [...elegidas] };
  cambiarModo('vista'); elegidas.clear(); cantidadesGenerales.clear();
  mapaDelEvento = copiarDatos(mapa);
  recintoDelEvento = preparado.recinto;
  const clave = 'evento:' + resuelto.cabecera.id;
  TIPOS_DE_SALA[clave] = definicionDeMapa(mapaDelEvento);
  construirSelector(clave); redibujar(clave);
  eventoConectado = resuelto;
  alSeleccionarEvento = alSeleccionar || null;
  disponibilidadPerdida = false; sesionDelConector++;
  selector.disabled = true; document.getElementById('modo-editor').disabled = true;
  actualizarIdentidadControles();
  dibujarTodo(); actualizarAforo(salaActual); actualizarResumen();
  anunciar('Evento «' + resuelto.cabecera.nombre + '». Tarifas y disponibilidad proporcionadas por Sin Taquilla.');
  notificarSeleccionEvento();
  return seleccionDelEvento();
}

function actualizarEvento(dato) {
  if (!eventoConectado) throw new Error('No hay un evento conectado.');
  const nuevo = validarDatosEvento(mapaDelEvento, dato, recintoDelEvento);
  const motivo = motivoCambioDeEvento(eventoConectado, nuevo);
  if (motivo) throw new Error(motivo);
  if (nuevo.cabecera.versionEstado < eventoConectado.cabecera.versionEstado) throw new Error('La respuesta de disponibilidad no es más reciente.');
  if (nuevo.cabecera.versionEstado === eventoConectado.cabecera.versionEstado && !disponibilidadPerdida) {
    if (firmaDeEvento(nuevo) !== firmaDeEvento(eventoConectado)) throw new Error('La misma versión contiene datos diferentes.');
    return seleccionDelEvento();
  }
  eventoConectado = nuevo; disponibilidadPerdida = false;
  const quitados = conciliarSeleccionEvento(elegidas, nuevo);
  const generalesQuitadas = conciliarCantidadesGenerales(cantidadesGenerales, nuevo);
  dibujarTodo(); actualizarResumen(); actualizarAforo(salaActual);
  anunciar(quitados.length ? 'Se soltaron ' + quitados.length + ' lugares por cambios del evento: ' + quitados.map((id) => nuevo.lugares.get(id)?.label || id).join('; ') + '.' : 'Disponibilidad actualizada.');
  if (generalesQuitadas.length) anunciar('La cantidad de acceso general ya no está disponible; elige de nuevo.');
  notificarSeleccionEvento();
  return seleccionDelEvento();
}

function cerrarEvento() {
  if (!eventoConectado) return;
  const clave = tipoActual;
  eventoConectado = null; mapaDelEvento = null; recintoDelEvento = null; alSeleccionarEvento = null;
  disponibilidadPerdida = false; sesionDelConector++;
  delete TIPOS_DE_SALA[clave]; delete planos[clave]; delete historiales[clave];
  elegidas.clear(); cantidadesGenerales.clear();
  for (const id of contextoAntesDelEvento.elegidas) elegidas.add(id);
  selector.disabled = false; document.getElementById('modo-editor').disabled = false;
  construirSelector(contextoAntesDelEvento.tipo); redibujar(contextoAntesDelEvento.tipo);
  contextoAntesDelEvento = null;
}

function perderDisponibilidadEvento(mensaje) {
  if (!eventoConectado) return;
  disponibilidadPerdida = true;
  for (const p of eventoConectado.lugares.values()) {
    p.estado = 'desconocido'; p.disponible = false; p.comprable = false;
    if (p.habilitado) p.motivo = 'disponibilidad sin confirmar';
  }
  for (const g of eventoConectado.grupos.values()) g.comprable = false;
  for (const z of eventoConectado.generales.values()) { z.disponibles = null; z.comprable = false; }
  cantidadesGenerales.clear();
  const quitados = conciliarSeleccionEvento(elegidas, eventoConectado);
  dibujarTodo(); actualizarResumen(); actualizarAforo(salaActual);
  anunciar(mensaje + (quitados.length ? ' Se soltaron ' + quitados.length + ' lugares; vuelve a confirmar su disponibilidad.' : ''));
  notificarSeleccionEvento();
}

function urlDelConector(url) {
  if (typeof url !== 'string' || !url.trim()) throw new Error('Falta la URL del conector.');
  const u = new URL(url, location.href);
  if (!['http:', 'https:'].includes(u.protocol) || u.origin !== location.origin || u.username || u.password || u.hash) throw new Error('El conector requiere una URL del mismo origen, sin credenciales ni fragmento.');
  return u.href;
}

async function intercambiarEvento({ url, csrf, signal, requestKey } = {}, reservar = false) {
  if (!eventoConectado) throw new Error('No hay un evento conectado.');
  const destino = urlDelConector(url);
  if (reservar && (typeof csrf !== 'string' || !csrf.trim())) throw new Error('Falta el token CSRF proporcionado por Sin Taquilla.');
  if (reservar && reservaEnCurso?.sesion === sesionDelConector) throw new Error('Ya hay una reserva en curso.');
  const seleccion = seleccionDelEvento();
  if (reservar && !seleccion.cantidad) throw new Error('Selecciona lugares antes de reservar.');
  if (reservar && requestKey !== undefined && (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))) throw new Error('La clave de solicitud no es válida.');
  const sesion = sesionDelConector;
  const version = eventoConectado.cabecera.versionEstado;
  const headers = { Accept: 'application/json' };
  const operacion = reservar ? { sesion } : null;
  let body;
  if (reservar) {
    headers['Content-Type'] = 'application/json'; headers['X-CSRF-Token'] = csrf;
    body = JSON.stringify({ ...seleccion.solicitud, request_key: requestKey || crypto.randomUUID() });
    reservaEnCurso = operacion;
  }
  try {
    const respuesta = await fetch(destino, { method: reservar ? 'POST' : 'GET', credentials: 'same-origin',
      cache: 'no-store', redirect: 'error', headers, ...(body ? { body } : {}), signal });
    if (sesion !== sesionDelConector) throw new Error('La respuesta llegó después de cerrar o cambiar el evento.');
    if (!respuesta.ok) throw new Error(respuesta.status === 409 ? 'La selección cambió; confirma la disponibilidad de nuevo.' : 'Sin Taquilla no pudo confirmar la disponibilidad.');
    const datos = await respuesta.json();
    if (sesion !== sesionDelConector) throw new Error('La respuesta pertenece a una sesión anterior.');
    actualizarEvento(datos.evento);
    // Una reserva general no cambia IDs de butacas: soltar las cantidades enviadas
    // incluso si queda cupo, sin borrar una selección posterior diferente.
    if (reservar) {
      for (const acceso of seleccion.solicitud.accesos_generales || []) {
        const z = [...eventoConectado.generales.values()].find(z => z.event_zone_id === acceso.event_zone_id);
        if (z && cantidadesGenerales.get(z.id) === acceso.cantidad) cantidadesGenerales.delete(z.id);
      }
      actualizarExploradorZonas(); actualizarResumen(); notificarSeleccionEvento();
    }
    return { seleccion: seleccionDelEvento(), ...(reservar ? { resultado: copiarDatos(datos.resultado ?? null) } : {}) };
  } catch (error) {
    if (sesion === sesionDelConector && eventoConectado.cabecera.versionEstado === version) perderDisponibilidadEvento('Disponibilidad sin confirmar.');
    throw error;
  } finally {
    // Una respuesta anterior nunca libera la reserva que ya inicio otra sesion.
    if (reservar && reservaEnCurso === operacion) reservaEnCurso = null;
  }
}

// Proyeccion para el formulario del anfitrion; no guarda precios en el recinto.
function evaluarConfiguracionEvento(mapa, dato) {
  const e = validarDatosEvento(mapa, dato);
  return copiarDatos({ evento: e.cabecera, conteos: conteosDeEvento(e),
    lugares: [...e.lugares.values()].map((p) => ({ local_place_id: p.local_place_id, event_place_id: p.event_place_id,
      habilitado: p.habilitado, disponible: p.disponible, comprable: p.comprable, categoriaId: p.categoria?.id ?? null,
      precioCentavos: p.categoria?.precioCentavos ?? null, motivo: p.motivo })),
    zonas: mapa.zonas.map((z) => { const ps = [...e.lugares.values()].filter((p) => p.physical_zone.id === z.id);
      const general = e.generales.get(z.id);
      return { id: z.id, nombre: z.nombre, inventariados: ps.length, utilizables: ps.filter((p) => !p.blocked).length,
        habilitados: general ? general.cupo : ps.filter((p) => p.habilitado).length,
        comprables: general ? (general.comprable ? general.disponibles : 0) : ps.filter((p) => p.comprable).length,
        ...(e.version === 2 ? { modalidad: general ? 'general' : 'asignada',
          ...(general ? { event_zone_id: general.event_zone_id, cupo: general.cupo, disponibles: general.disponibles,
            categoriaId: general.categoria.id, precioCentavos: general.categoria.precioCentavos } : {}) } : {}) }; }) });
}

function cantidadGeneralDelEvento(zonaId, cantidad) {
  if (!eventoConectado) throw new Error('No hay un evento conectado.');
  const resultado = cambiarCantidadGeneral(cantidadesGenerales, zonaId, cantidad, eventoConectado);
  if (resultado.motivo) throw new Error(resultado.motivo);
  actualizarExploradorZonas(); actualizarResumen(); notificarSeleccionEvento();
  return seleccionDelEvento();
}

window.SelectorAsientos = Object.freeze({ version: 2, cargarEvento, actualizarEvento, cerrarEvento,
  cantidadGeneral: cantidadGeneralDelEvento,
  seleccion: seleccionDelEvento, evaluarConfiguracion: evaluarConfiguracionEvento,
  refrescar: (opciones) => intercambiarEvento(opciones), reservar: (opciones) => intercambiarEvento(opciones, true) });
