// Pruebas de la parte sin DOM de index.html: rejilla, reparto de mesas, datos
// del plano, conciliacion de la seleccion y reglas del editor de mesas.
//
//   node --test pruebas.mjs
//
// No hay copia del codigo: se lee index.html, se toma el <script> hasta la marca
// «Fin de la parte sin DOM» y se evalua. Lo que se prueba es lo que se sirve.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const inicio = html.indexOf('<script>') + '<script>'.length;
const fin = html.indexOf('// === Fin de la parte sin DOM');
assert.ok(inicio > 0 && fin > inicio, 'no se encontro la parte sin DOM en index.html');

const fuente = html.slice(inicio, fin);
// La API que ven las pruebas es todo lo que la parte sin DOM declara arriba del todo. Se
// escanea en vez de escribirse: antes era una lista de 103 nombres a mano, y cada funcion
// nueva que se quisiera probar habia que acordarse de añadirla ahi (paso varias veces).
// La parte sin DOM solo declara «function x(» y «const/let x =» en la columna 0, sin
// comas ni var, asi que un solo patron los coge todos.
const declarados = [...fuente.matchAll(/^(?:function\s+|(?:const|let)\s+)([A-Za-z_$][A-Za-z0-9_$]*)/gm)]
  .map((m) => m[1]);
assert.ok(declarados.length > 200,
  'el escaneo de la parte sin DOM solo encontro ' + declarados.length + ' declaraciones: ¿se movio la marca?');
// Un «const a = 1, b = 2;» arriba del todo dejaria a 'b' fuera del escaneo y la prueba que
// lo usara fallaria sin decir por que. La coma que separa dos nombres es la que queda fuera
// de parentesis, corchetes, llaves y cadenas; las de dentro son de un objeto o una lista.
const separaNombres = (linea) => {
  let profundidad = 0, cadena = null;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (cadena) {
      if (linea.charCodeAt(i) === 92) i++;
      else if (c === cadena) cadena = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') cadena = c;
    else if ('([{'.includes(c)) profundidad++;
    else if (')]}'.includes(c)) profundidad--;
    else if (c === ',' && profundidad === 0) return true;
    else if (c === '/' && linea[i + 1] === '/') break;
  }
  return false;
};
const conComa = fuente.split('\n').find((l) => /^(?:const|let)\s/.test(l) && separaNombres(l));
assert.ok(!conComa, 'la parte sin DOM declara varios nombres en una sentencia:\n  ' +
  String(conComa).trim() + '\nSepáralos, o el escaneo se deja todos menos el primero.');

const cargar = () => new Function(fuente + '\nreturn { ' + declarados.join(', ') + ' };')();

const revisionBoletos = { recintoId: 'sala-1', numero: 3 };
const lugaresBoletos = ['libre', 'libre', 'bloqueada', 'ocupada', 'libre', 'libre'].map((estado, i) => ({ id: 'L' + i, estado }));
const datosBoletos = () => ({
  formato: 'sintaquilla/borrador-boletos', version: 1,
  evento: { id: 'evt', nombre: 'Función', moneda: 'MXN', fecha: 'Mañana', revision: { ...revisionBoletos } },
  categorias: [
    { id: 'vip', nombre: 'VIP', activa: true, precioCentavos: 12345 },
    { id: 'cor', nombre: 'Cortesía', activa: true, precioCentavos: 0 },
    { id: 'ant', nombre: 'Anterior', activa: false, precioCentavos: 200 },
  ],
  asignaciones: [{ tipo: 'lugar', id: 'L0', categoriaId: 'vip' }, { tipo: 'lugar', id: 'L1', categoriaId: 'cor' }],
});

test('boletos: solo archivos parciales de la revision, con tipos validos y lugares unicos', () => {
  const a = cargar();
  const leer = d => a.leerBorradorBoletos(d, revisionBoletos, lugaresBoletos);
  const dato = datosBoletos();
  assert.deepEqual(a.documentoBoletos(leer(dato), lugaresBoletos), dato);
  for (const modificar of [
    d => d.formato = 'sintaquilla/evento-asientos', d => d.version++, d => delete d.evento,
    d => delete d.evento.revision, d => d.evento.revision.numero++, d => d.evento.revision.recintoId = 'otra',
    d => d.evento.id = '?', d => d.evento.nombre = ' ', d => d.evento.nombre = null,
    d => d.evento.nombre = 'a'.repeat(181), d => d.evento.moneda = 'USD',
    d => d.evento.fecha = {}, d => d.evento.fecha = 'a'.repeat(81),
    d => d.categorias = null,
    d => { d.asignaciones = []; d.categorias = Array.from({ length: 21 }, (_, i) => ({ ...d.categorias[0], id: 'vip' + i })); },
    d => d.categorias.push(d.categorias[0]), d => d.categorias[0] = null,
    d => d.categorias[2].id = '!', d => d.categorias[0].nombre = ' ', d => d.categorias[0].nombre = 8,
    d => d.categorias[0].nombre = 'a'.repeat(81), d => d.categorias[0].activa = 1,
    d => { d.asignaciones = []; d.categorias.forEach(c => c.activa = false); },
    d => d.categorias[0].precioCentavos = -1, d => d.categorias[0].precioCentavos = 1.1,
    d => d.categorias[0].precioCentavos = a.PRECIO_MAXIMO + 1, d => d.asignaciones = {},
    d => d.asignaciones.push(d.asignaciones[0]), d => d.asignaciones[0].tipo = 'zona',
    d => d.asignaciones[0].id = 'retirado', d => d.asignaciones[0].categoriaId = 'ant',
    d => d.asignaciones[0].categoriaId = 'sin-tipo',
  ]) {
    const mal = datosBoletos();
    modificar(mal);
    assert.ok(leer(mal).motivo, String(modificar));
  }
  const exceso = { ...dato, asignaciones: Array.from({ length: a.BUTACAS_MAXIMAS + 1 },
    (_, i) => ({ tipo: 'lugar', id: 'L' + i, categoriaId: 'vip' })) };
  assert.ok(a.leerBorradorBoletos(exceso, revisionBoletos, exceso.asignaciones).motivo);
});

test('boletos: el lote calcula en centavos, omite ocupacion, bloqueo y otros niveles y conserva los IDs ajenos', () => {
  const a = cargar();
  const borrador = a.leerBorradorBoletos(datosBoletos(), revisionBoletos, lugaresBoletos);
  const visibles = new Map(lugaresBoletos.slice(0, 5).map(b => [b.id, b]));
  const seleccion = new Set(lugaresBoletos.map(b => b.id));
  const previa = a.preverBoletos(borrador, visibles, seleccion, 'vip');
  assert.deepEqual(previa, { cambios: ['L1', 'L4'], actuales: new Set(['vip', 'cor', null]),
    omitidos: 3, reemplazos: 1, cantidad: 3, totalCentavos: 37035 });
  const { asignaciones, ...efecto } = a.asignarBoletos(borrador, visibles, seleccion, 'vip');
  assert.deepEqual(efecto, previa);
  assert.deepEqual([...asignaciones], [['L0', 'vip'], ['L1', 'vip'], ['L4', 'vip']]);
  assert.deepEqual([...borrador.asignaciones], [['L0', 'vip'], ['L1', 'cor']]);
  for (const tipo of ['ant', 'inexistente', undefined]) assert.ok(a.asignarBoletos(borrador, visibles, seleccion, tipo).motivo);
  const nuevo = { ...borrador, asignaciones };
  assert.equal(a.asignarBoletos(nuevo, visibles, seleccion, 'vip').asignaciones, undefined);
  const gratis = a.asignarBoletos(nuevo, visibles, new Set(['L0']), 'cor');
  assert.equal(gratis.totalCentavos, 0);
  assert.equal(gratis.asignaciones.get('L0'), 'cor');
  const quitar = a.asignarBoletos(nuevo, visibles, new Set(['L1', 'L2']), null);
  assert.deepEqual([...quitar.asignaciones], [['L0', 'vip'], ['L4', 'vip']]);
  assert.deepEqual(a.documentoBoletos(nuevo, lugaresBoletos.slice(0, 1)).asignaciones, datosBoletos().asignaciones.slice(0, 1));
});

const inventarioVenta = () => [...lugaresBoletos, {id:'L6', estado:'libre'}, {id:'L7', estado:'libre'}]
  .map((b, i) => ({ ...b, nivel: i === 5 ? 'n2' : 'n1', zona: i < 4 ? 'mesa' : 'pista',
    grupo: i < 3 ? { id: 'g1', tipo: 'palco' } : null }));
const ventaMixta = () => ({ ...datosBoletos(), version: 2, gruposCompletos:['g1'], exclusiones:['L6'],
  generales:[{ zona:'pista', cupo:2, categoriaId:'vip' }] });

test('comercial: pesos exactos, limites y edicion sin duplicar identidad o nombre', () => {
  const a = cargar();
  for (const [texto, valor] of [['0',0], ['1.1',110], [' 0,29 ',29], ['1000000.00',a.PRECIO_MAXIMO]]) {
    assert.equal(a.precioEnCentavos(texto), valor);
  }
  for (const texto of ['', ' ', '.5', '10.', '3,123', '1e2', '-30', '1000000.01', '123x']) {
    assert.equal(a.precioEnCentavos(texto), null, texto);
  }
  const datos = a.leerBorradorBoletos(ventaMixta(), revisionBoletos, inventarioVenta());
  const nuevo = { id:'nuevo', nombre:'Estudiante', precioCentavos: 29, activa:true };
  const crear = tipo => a.cambiarCategoria(datos, null, tipo);
  for (const error of [{ id:'vip' }, { nombre:' vIp ' }, { precioCentavos:-1 }, { nombre:' ' }]) {
    assert.ok(crear({ ...nuevo, ...error }).motivo);
  }
  assert.ok(a.cambiarCategoria(datos, 'vip', nuevo).motivo);
  assert.ok(a.cambiarCategoria(datos, 'ausente', null).motivo);
  assert.deepEqual(crear(nuevo).categorias.get('nuevo'), nuevo);
  assert.equal(datos.categorias.size, 3);
  for (let i = 3; i < 20; i++) {
    datos.categorias = crear({ ...nuevo, nombre:'Nombre ' + i, id:'cat' + i }).categorias;
  }
  assert.ok(crear(nuevo).motivo);
});

test('comercial: retirar un tipo exige otro activo y sustituye lugares y cupos juntos', () => {
  const a = cargar();
  const datos = a.leerBorradorBoletos(ventaMixta(), revisionBoletos, inventarioVenta());
  const original = structuredClone(datos);
  const baja = { ...datos.categorias.get('vip'), activa:false };
  for (const tipo of [null, baja]) {
    for (const id of ['', 'ant', 'vip']) assert.ok(a.cambiarCategoria(datos, 'vip', tipo, id).motivo);
    const cambio = a.cambiarCategoria(datos, 'vip', tipo, 'cor');
    assert.equal(cambio.categorias.has('vip'), !!tipo);
    assert.deepEqual([...cambio.asignaciones.values()], ['cor','cor']);
    assert.equal(cambio.generales.get('pista').categoriaId, 'cor');
    assert.ok(a.cambiarCategoria(cambio, 'cor', null).motivo);
  }
  assert.ok(a.cambiarCategoria({ ...datos, asignaciones:new Map() }, 'vip', baja).motivo);
  assert.ok(a.cambiarCategoria({ ...datos, generales:new Map() }, 'vip', baja).motivo);
  const sinUso = { ...datos, asignaciones:new Map(), generales:new Map() };
  const ultimo = a.cambiarCategoria(sinUso, 'cor', null);
  assert.ok(a.cambiarCategoria(ultimo, 'vip', baja).motivo);
  assert.ok(a.cambiarCategoria(ultimo, 'vip', null).motivo);
  assert.deepEqual(datos, original);
});

test('comercial: grupos completos no se recortan y el mismo cupo se suma una sola vez', () => {
  const a = cargar();
  const lista = inventarioVenta();
  const datos = a.leerBorradorBoletos(ventaMixta(), revisionBoletos, lista);
  const balance = () => a.resumenComercial(datos, lista);
  const r = balance();
  assert.deepEqual([...r.disponibles.keys()], ['L0','L1']);
  assert.deepEqual([r.aforo, r.totalCentavos, r.excluidos, r.pendientes], [4,37035,1,0]);
  assert.deepEqual([...r.porTipo], [['vip',3], ['cor',1]]);
  assert.deepEqual(r.grupos.get('g1').ids, ['L0','L1']);
  assert.equal(r.zonasVenta.get('pista').libres, 3);
  assert.equal(r.zonasVenta.get('mesa').libres, 2);
  for (const cambiar of [() => datos.exclusiones.add('L1'), () => lista[1].estado = 'ocupada',
    () => lista[1].zona = 'otra', () => datos.asignaciones.delete('L1')]) {
    cambiar();
    assert.equal(balance().aforo, 2);
    assert.deepEqual([...balance().incompletos], ['g1']);
    datos.exclusiones.delete('L1');
    Object.assign(lista[1], inventarioVenta()[1]);
  }
  assert.equal(balance().pendientes, 1);
  datos.gruposCompletos.clear();
  assert.equal(balance().aforo, 3);
  datos.exclusiones.add('L4');
  datos.exclusiones.add('L5');
  assert.equal(balance().aforo, 1);
  assert.equal(balance().conflictos.size, 1);
});

test('comercial: exclusiones y generales suspenden asignaciones sin contaminar los pendientes', () => {
  const a = cargar();
  const lista = inventarioVenta();
  const datos = a.leerBorradorBoletos(ventaMixta(), revisionBoletos, lista);
  datos.exclusiones.add('L0');
  datos.asignaciones.set('L4', 'vip');
  const visibles = new Map(lista.map(b => [b.id,b]));
  const efecto = a.asignarBoletos(datos, visibles, new Set(visibles.keys()), null);
  assert.deepEqual(efecto.cambios, ['L1']);
  assert.deepEqual([...efecto.asignaciones], [['L0','vip'], ['L4','vip']]);
  datos.asignaciones.clear();
  const revision = () => a.revisionDeBoletos({ niveles:[{id:'n1'}, {id:'n2'}] }, lista, datos);
  assert.deepEqual([...revision().pendientes], ['L1']);
  datos.generales.clear();
  assert.deepEqual([...revision().pendientes], ['L1','L4','L5','L7']);
});

test('comercial: archivo v2 exige referencias vigentes, cupo entero, zona sin grupos y tipo activo', () => {
  const a = cargar();
  const lista = inventarioVenta();
  const leer = d => a.leerBorradorBoletos(d, revisionBoletos, lista);
  const dato = ventaMixta();
  assert.deepEqual(a.documentoBoletos(leer(dato), lista), dato);
  const reducido = a.documentoBoletos(leer(dato), lista.filter(b => !b.grupo && b.id !== 'L6'));
  assert.deepEqual([reducido.exclusiones, reducido.gruposCompletos], [[],[]]);
  for (const cupo of [0,3]) {
    dato.generales[0].cupo = cupo;
    assert.equal(leer(dato).generales.get('pista').cupo, cupo);
  }
  for (const cambiar of [
    d => d.version = 1, d => d.version = 3, d => delete d.generales, d => d.exclusiones = null,
    d => d.gruposCompletos = ['x'], d => d.gruposCompletos.push('g1'), d => d.exclusiones.push('L6'),
    d => d.exclusiones.push('x'), d => d.generales.push(d.generales[0]), d => d.generales[0] = null,
    d => d.generales[0].zona = 'otra', d => d.generales[0].zona = 'mesa', d => d.generales[0].categoriaId = 'ant',
    ...[-1, 1.5, '2', 4].map(n => d => d.generales[0].cupo = n),
  ]) {
    const mal = ventaMixta();
    cambiar(mal);
    assert.ok(leer(mal).motivo, String(cambiar));
  }
});

// Preparacion de casos: estos atajos no forman parte de la aplicacion entregada.
const rejillaDePrueba = (api, { ancho, pasillos = 'ninguno' }) =>
  api.rejillaDeBloques(api.distribucionDePasillos(pasillos, ancho));
function zonaDePrueba(api, plano, ids, zona) {
  const nuevo = api.copiarPlano(plano);
  const elegidos = new Set(ids);
  for (const f of Object.values(nuevo.identidadFisica || {})) if (elegidos.has(f.id)) {
    api.fijarZonaInventario(nuevo, f, zona);
  }
  return nuevo;
}

const ejemploConector = () => JSON.parse(readFileSync(new URL('./docs/ejemplo-conector-evento.json', import.meta.url), 'utf8'));
const ejemploGeneral = () => JSON.parse(readFileSync(new URL('./docs/ejemplo-conector-general.json', import.meta.url), 'utf8'));

test('recinto preparado: actualiza comercio sin generar geometria ni cambiar la escena', () => {
  for (const f of [ejemploConector(), ejemploGeneral()]) {
    const a = cargar();
    const preparado = a.prepararRecintoEvento(f.mapa);
    assert.ok(preparado.recinto);
    const antes = a.butacas.slice();
    for (const cambio of [f.evento, { ...f.evento, categorias: [] }, { ...f.evento, lugares: [] }, { ...f.evento, formato: 'otro' }]) {
      const rapido = a.resolverEventoDeRecinto(preparado.recinto, cambio);
      assert.equal(a.butacas.length, antes.length);
      assert.ok(a.butacas.every((b,i) => b === antes[i]));
      assert.deepEqual(rapido, a.conservarEscenaGenerada(() => a.resolverEventoDeMapa(f.mapa, cambio)));
    }
    const cambiado = structuredClone(f.evento);
    cambiado.evento.versionEstado++;
    cambiado.categorias[0].precioCentavos++;
    cambiado.lugares[0].estado = 'reservado';
    assert.deepEqual(a.resolverEventoDeRecinto(preparado.recinto, cambiado), a.resolverEventoDeMapa(f.mapa, cambiado));
  }
});

test('recinto preparado: token opaco, catalogo inmutable y ninguna confianza en mapas ajenos', () => {
  const a = cargar(), f = ejemploConector();
  const p = a.prepararRecintoEvento(f.mapa);
  assert.deepEqual(Object.keys(p.recinto), []);
  assert.ok(a.resolverEventoDeRecinto({}, f.evento).errores);
  const e = a.resolverEventoDeRecinto(p.recinto, f.evento).evento;
  assert.throws(() => { e.catalogo.lugares[0].level.id = 'otro'; }, TypeError);
  assert.throws(() => { e.lugares.values().next().value.physical_zone.name = 'Otro'; }, TypeError);
  f.mapa.zonas[0].nombre = 'Otro';
  assert.ok(a.prepararRecintoEvento(f.mapa).errores);
  assert.equal(a.resolverEventoDeRecinto(p.recinto, f.evento).evento.catalogo, e.catalogo);
  const otro = ejemploConector(); otro.mapa.revisionFisica.estado = 'borrador';
  assert.ok(a.prepararRecintoEvento(otro.mapa).errores);
  const ajeno = structuredClone(f.evento); ajeno.evento.revision.huella = 'otra';
  assert.ok(a.resolverEventoDeRecinto(p.recinto, ajeno).errores);
});

test('indice de grupos: completar mesas recorre lugares linealmente y conserva orden y estados', () => {
  const a = cargar(); let visitas = 0;
  const lista = Array.from({length:2400},(_,i)=>{
    const grupo = {id:'M'+Math.floor(i/8),nombre:'Mesa '+Math.floor(i/8),completa:true};
    const b = {id:'p'+i,estado:i%8===7?'bloqueada':'libre'};
    Object.defineProperty(b,'grupo',{get(){visitas++;return grupo;}}); return b;
  });
  const indice = a.agruparLugaresPorGrupo(lista);
  assert.equal(indice.size,300);
  assert.deepEqual(a.lugaresDeMesa('M0',lista,indice).map(b=>b.id),lista.slice(0,8).map(b=>b.id));
  const ids = new Set(lista.filter((b,i)=>i%8===0).map(b=>b.id));
  visitas = 0;
  assert.equal(a.completarMesasElegidas(ids,lista).length,300);
  assert.equal(ids.size,2100);
  assert.ok(visitas <= lista.length * 10, 'no buscar cada mesa recorriendo toda la sala');
  assert.ok(!ids.has('p7'));
  a.alternarEleccion(ids,lista[0],lista,indice);
  assert.ok(lista.slice(0,8).every(b=>!ids.has(b.id)));
});

test('conjunto grande: la solicitud comprueba todos los requeridos una sola vez', () => {
  const a = cargar();
  class SeleccionMedida extends Set { busquedas = 0; has(id) { this.busquedas++; return super.has(id); } }
  const requeridos = Array.from({length:2000},(_,i)=>'p'+i);
  const ids = new SeleccionMedida(requeridos);
  const evento = {version:1,cabecera:{id:'evt_prueba',revision:{}},generales:new Map(),
    grupos:new Map([['palco1',{modalidad:'completa',event_group_id:'eg_palco',requeridos}]]),
    lugares:new Map(requeridos.map(id=>[id,{comprable:true,physical_group:{id:'palco1'},categoria:{precioCentavos:10}}]))};
  const s = a.solicitudDeSeleccionEvento(ids,evento);
  assert.equal(s.cantidad,2000); assert.equal(s.totalCentavos,20000);
  assert.deepEqual(s.solicitud.event_group_ids,['eg_palco']);
  assert.equal(ids.busquedas,2000);
  ids.delete('p1999');
  assert.ok(a.solicitudDeSeleccionEvento(ids,evento).errores);
});

test('validacion conserva objetos, referencias de escena y nivel, tambien al fallar', () => {
  const a = cargar();
  a.generarPlano('mixta-ambos');
  const listas = [a.butacas, a.muebles, a.mesas, a.bloquesFilas, a.formas, a.butacasSueltas];
  const anteriores = listas.map(l => l.slice());
  const zonas = { ...a.zonas }, escenario = { ...a.escenario };
  const comprobar = () => {
    listas.forEach((l, i) => { assert.equal(l.length, anteriores[i].length); l.forEach((p, k) => assert.equal(p, anteriores[i][k])); });
    assert.deepEqual(a.zonas, zonas); assert.deepEqual(a.escenario, escenario);
    assert.equal(a.butacasVisibles().length, anteriores[0].length);
  };
  const f = ejemploConector();
  assert.ok(a.conservarEscenaGenerada(() => a.resolverEventoDeMapa(f.mapa, f.evento)).evento);
  comprobar();
  assert.throws(() => a.conservarEscenaGenerada(() => { a.generarPlano(a.definicionDeMapa(f.mapa)); throw new Error('fallo'); }), /fallo/);
  comprobar();
  a.conservarEscenaGenerada(() => a.generarPlano(a.definicionDeMapa(f.mapa), { ...f.mapa, nivelEnEdicion: 'n2' }));
  comprobar();
});

test('importacion rechaza listas masivas antes de recorrerlas o generar butacas', () => {
  const a = cargar(), f = ejemploConector();
  const m = { ...f.mapa, version: 4, bandas: Array.from({ length: 150000 }, (_, i) => ({ id: 'b' + i, tipo: 'espacio', alto: 1 })) };
  assert.ok(Buffer.byteLength(JSON.stringify(m)) < 8 * 1024 * 1024);
  assert.match(a.validarMapa(m).errores[0], /elementos de dibujo/);
  for (const campo of ['mesas', 'bloquesFilas', 'formas', 'butacasSueltas', 'regionesLibres']) {
    assert.match(a.validarMapa({ ...f.mapa, [campo]: new Array(a.ELEMENTOS_MAPA_MAXIMOS + 1).fill(null) }).errores[0], /elementos de dibujo/);
  }
  const n = structuredClone(f.mapa);
  n.niveles[1].plano.bandas = [{ id: 'division', tipo: 'division', verticales: [{ bandas: new Array(a.ELEMENTOS_MAPA_MAXIMOS).fill(null) }] }];
  assert.match(a.validarMapa(n).errores[0], /elementos de dibujo/);
});

test('el aforo se comprueba antes de generar filas, bloques y mesas', () => {
  const a = cargar(); a.generarPlano('mixta-ambos');
  const antes = a.butacas.slice();
  const comprobarButacas = () => {
    assert.equal(a.butacas.length, antes.length);
    assert.ok(a.butacas.every((b, i) => b === antes[i]));
  };
  const base = { ...ejemploConector().mapa, version: 4, distribucion: { bloques: [60], pasillos: [] },
    bandas: Array.from({ length: Math.ceil(20001 / (60 * a.FILAS_MAXIMAS)) }, (_, i) => ({ id: 'b' + i, tipo: 'filas', zona: 'luneta', filas: a.FILAS_MAXIMAS })),
    bloquesFilas: [], mesas: [], formas: [], butacasSueltas: [], escenario: null, bloqueadas: [], zonasDeAsiento: {}, zonasFisicasConfirmadas: {} };
  assert.match(a.validarMapa(base).errores[0], /máximo.*20/);
  comprobarButacas();
  const bloques = { ...base, bandas: [{ id: 'espacio', tipo: 'espacio', alto: 40 }], bloquesFilas: Array.from({ length: Math.ceil(20001 / (40 * a.FILAS_MAXIMAS)) }, (_, i) =>
    ({ id: 'F' + (i + 1), x: 1, y: 1, ancho: 40, filas: a.FILAS_MAXIMAS, giro: 0, zona: 'luneta' })) };
  assert.match(a.validarMapa(bloques).errores[0], /máximo.*20/);
  comprobarButacas();
  const mesas = { ...bloques, bloquesFilas: [], mesas: Array.from({ length: 1400 }, (_, i) => ({ id: 'M' + (i + 1), tipo: 'redonda', lugares: 16, x: 1, y: 1, giro: 0 })) };
  assert.match(a.validarMapa(mesas).errores[0], /máximo.*20/);
  comprobarButacas();
  const medio = { ...base, bandas: Array.from({ length: 9 }, (_, i) => ({ id: 'b' + i, tipo: 'filas', zona: 'luneta', filas: a.FILAS_MAXIMAS })) };
  const primero = a.validarMapa(medio).mapa;
  const segundo = a.validarMapa({ ...medio, bandas: medio.bandas.map(b => ({ ...b, id: 'c' + b.id })) }).mapa;
  primero.niveles.push({ id: 'n2', nombre: 'Segundo', plano: a.geometriaDeNivel(segundo) },
    { id: 'n3', nombre: 'No debe generarse', plano: { ...a.geometriaDeNivel(segundo), escenario: { x: -1 } } });
  primero.siguienteNivel = 4;
  Object.assign(primero.identidadFisica, Object.fromEntries(Object.entries(segundo.identidadFisica).map(([k, f]) => [k, { ...f, nivel: 'n2' }])));
  primero.siguienteLugar = Math.max(primero.siguienteLugar, segundo.siguienteLugar);
  assert.match(a.validarMapa(primero).errores[0], /máximo.*20/);
});

test('acceso general: inventario intacto, cupo y disponibilidad independientes, sin IDs de venta por butaca', () => {
  const a = cargar(), f = ejemploGeneral(), antes = JSON.stringify(f.mapa);
  const r = a.resolverEventoDeMapa(f.mapa, f.evento);
  assert.equal(r.errores, undefined);
  assert.deepEqual(a.conteosDeEvento(r.evento), f.esperado);
  assert.equal(JSON.stringify(f.mapa), antes);
  const z = r.evento.generales.get('general');
  assert.equal(z.capacidad, 3); assert.equal(z.cupo, 3); assert.equal(z.disponibles, 2);
  for (const p of r.evento.lugares.values()) if (p.accesoGeneral) {
    assert.equal(p.event_place_id, null); assert.equal(p.comprable, false);
    assert.equal(a.alternarLugarEvento(new Set(), p.local_place_id, r.evento), null);
  }
});

test('acceso general: compra mixta suma entradas y envía solo ID opaco de zona y cantidad', () => {
  const a = cargar(), f = ejemploGeneral(), e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  const cantidades = new Map(), ids = new Set(['F1-1-1']);
  assert.deepEqual(a.cambiarCantidadGeneral(cantidades, 'general', 2, e), { cantidad: 2 });
  const s = a.solicitudDeSeleccionEvento(ids, e, cantidades);
  assert.equal(s.cantidad, 3);
  assert.equal(s.totalCentavos, e.lugares.get('F1-1-1').categoria.precioCentavos + 2 * e.generales.get('general').categoria.precioCentavos);
  assert.deepEqual(s.solicitud.accesos_generales, [{ event_zone_id: 'ez_general', cantidad: 2 }]);
  assert.deepEqual(s.solicitud.event_place_ids, [e.lugares.get('F1-1-1').event_place_id]);
  assert.equal(s.solicitud.precio, undefined);
  assert.ok(a.solicitudDeSeleccionEvento(new Set(['F4-1-1']), e).errores);
});

test('acceso general: gratis no equivale a cupo desconocido, agotado o cerrado', () => {
  const a = cargar(), f = ejemploGeneral();
  f.evento.categorias.find(c => c.id === 'ett_general').precioCentavos = 0;
  let e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.equal(a.solicitudDeSeleccionEvento(new Set(), e, new Map([['general', 2]])).totalCentavos, 0);
  for (const disponibles of [null, 0]) {
    f.evento.zonas.find(z => z.id === 'general').disponibles = disponibles;
    e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
    assert.equal(e.generales.get('general').comprable, false);
    assert.ok(a.cambiarCantidadGeneral(new Map(), 'general', 1, e).motivo);
    assert.equal(a.conteosDeEvento(e).habilitados, 11);
    assert.equal(a.conteosDeEvento(e).disponibles, 8);
  }
  Object.assign(f.evento.zonas.find(z => z.id === 'general'), { cupo: 0, disponibles: 0 });
  f.evento.exclusiones.zona = ['general'];
  e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.equal(a.conteosDeEvento(e).inventariados, 15); assert.equal(a.conteosDeEvento(e).habilitados, 8);
});

test('acceso general: cantidades inválidas y reducción de disponibilidad no se ajustan silenciosamente', () => {
  const a = cargar(), f = ejemploGeneral(); let e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  const cantidades = new Map([['general', 2]]);
  for (const n of [-1, .5, 3, NaN, Infinity, '1']) assert.ok(a.cambiarCantidadGeneral(cantidades, 'general', n, e).motivo);
  assert.deepEqual([...cantidades], [['general', 2]]);
  f.evento.zonas.find(z => z.id === 'general').disponibles = 1;
  e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.deepEqual(a.conciliarCantidadesGenerales(cantidades, e), ['general']); assert.equal(cantidades.size, 0);
  assert.ok(a.cambiarCantidadGeneral(cantidades, 'luneta', 1, e).motivo);
  assert.equal(a.cambiarCantidadGeneral(cantidades, 'general', 0, e).motivo, undefined);
});

test('acceso general: validación rechaza sobrecupo, tarifas mezcladas, identidades duplicadas y snapshots incompletos', () => {
  const cambios = [f => f.evento.zonas.pop(), f => f.evento.zonas[2].modalidad = 'otro',
    f => f.evento.zonas[2].cupo = 4, f => f.evento.zonas[2].disponibles = 4,
    f => delete f.evento.zonas[2].disponibles, f => f.evento.zonas[2].event_zone_id = f.evento.lugares[0].event_place_id,
    f => f.evento.asignaciones.push({ tipo: 'zona', id: 'general', categoriaId: 'ett_general' }),
    f => f.evento.lugares.push({ local_place_id: 'F4-1-1', event_place_id: 'ep_general', estado: 'libre' }),
    f => f.evento.exclusiones.nivel = ['n2'], f => f.evento.categorias.find(c => c.id === 'ett_general').activa = false];
  for (const cambiar of cambios) {
    const a = cargar(), f = ejemploGeneral(); cambiar(f);
    assert.ok(a.resolverEventoDeMapa(f.mapa, f.evento).errores, String(cambiar));
  }
});

test('acceso general: modalidad de grupos físicos requiere política independiente', () => {
  const a = cargar(), f = ejemploGeneral();
  Object.assign(f.evento.zonas[0], { modalidad: 'general', event_zone_id: 'ez_luneta', categoriaId: 'ett_luneta', cupo: 1, disponibles: 1 });
  assert.match(a.resolverEventoDeMapa(f.mapa, f.evento).errores.join(), /mesas o palcos físicos/);
});

test('acceso general: identidad y modalidad fijas, firma detecta cambios del cupo', () => {
  const a = cargar(), f = ejemploGeneral(), actual = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  f.evento.zonas[2].disponibles = 1;
  let nuevo = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.notEqual(a.firmaDeEvento(actual), a.firmaDeEvento(nuevo)); assert.equal(a.motivoCambioDeEvento(actual, nuevo), null);
  f.evento.zonas[2].event_zone_id = 'ez_otro'; nuevo = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.match(a.motivoCambioDeEvento(actual, nuevo), /modalidad o identidad/);
  f.evento.zonas[2] = { id: 'general', modalidad: 'asignada' };
  f.evento.asignaciones.push({ tipo: 'zona', id: 'general', categoriaId: 'ett_general' });
  f.evento.lugares.push(...ejemploConector().evento.lugares.filter(p => f.mapa.identidadFisica[p.local_place_id].zona === 'general'));
  nuevo = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  assert.match(a.motivoCambioDeEvento(actual, nuevo), /modalidad o identidad/);
  const v1 = ejemploConector(); nuevo = a.resolverEventoDeMapa(v1.mapa, v1.evento).evento;
  assert.match(a.motivoCambioDeEvento(actual, nuevo), /versión del contrato/);
});

test('estilos de asiento: solo las plantillas nuevas empiezan en moderno', () => {
  const a = cargar();
  for (const tipo of Object.keys(a.TIPOS_DE_SALA)) {
    const sala = a.generarPlano(tipo);
    assert.equal(sala.estiloAsiento, 'moderno');
    assert.ok(a.butacas.every(b => b.estiloAsiento === 'moderno'));
    const plano = a.planoDesdeSala(tipo, sala);
    assert.equal(plano.niveles[0].estiloAsiento, 'moderno');
    assert.equal(a.agregarNivel(plano, 'Balcón').niveles[1].estiloAsiento, 'moderno');
    delete plano.niveles;
    assert.equal(a.generarPlano(tipo, plano).estiloAsiento, 'clasico');
  }
  const legado = ejemploConector().mapa;
  assert.deepEqual(a.validarMapa(legado).mapa.niveles, legado.niveles);
  assert.equal(a.generarPlano(a.definicionDeMapa(legado)).estiloAsiento, 'clasico');
  assert.equal(a.validarMapa(legado).mapa.revisionFisica.huella, legado.revisionFisica.huella);
});

test('estilos de asiento: las dos opciones antiguas conservan el icono y la huella', () => {
  const a = cargar();
  for (const atributo of ['siluetaAmplia', 'butacasNumeradas']) {
    const mapa = ejemploConector().mapa;
    mapa.revisionFisica.estado = 'borrador'; delete mapa.revisionFisica.huella;
    mapa.niveles[0][atributo] = true;
    const publicada = a.publicarRevisionFisica(mapa).mapa;
    const leida = a.validarMapa(JSON.parse(JSON.stringify(publicada))).mapa;
    assert.equal(leida.revisionFisica.huella, publicada.revisionFisica.huella);
    assert.equal(leida.niveles[0].estiloAsiento, undefined);
    assert.equal(a.generarPlano(a.definicionDeMapa(leida)).estiloAsiento, 'amplio');
    const cambio = a.mostrarButacasNumeradas(mapa, 'n1', atributo === 'siluetaAmplia');
    assert.equal(a.estiloDeNivel(cambio.niveles[0]), 'amplio');
    assert.equal(cambio.niveles[0].siluetaAmplia, undefined);
    const moderno = a.cambiarEstiloAsiento(mapa, 'n1', 'moderno');
    assert.equal(moderno.niveles[0].siluetaAmplia, undefined);
    assert.equal(a.estiloDeNivel(moderno.niveles[0]), 'moderno');
    assert.deepEqual(a.cambiarEstiloAsiento(mapa, 'n1', 'amplio').niveles, mapa.niveles);
  }
});

test('estilos de asiento: alcance, niveles nuevos, validación y revisión publicada', () => {
  const a = cargar(), p = ejemploConector().mapa;
  assert.match(a.cambiarEstiloAsiento(p, 'n1', 'moderno', true).motivo, /borrador/);
  p.revisionFisica.estado = 'borrador'; delete p.revisionFisica.huella;
  const original = structuredClone(p);
  const local = a.cambiarEstiloAsiento(p, 'n2', 'moderno');
  assert.deepEqual(p, original);
  assert.deepEqual(local.niveles.map(a.estiloDeNivel), ['clasico', 'moderno', 'clasico']);
  const otro = a.agregarNivel(a.cambiarNivelPlano(local, 'n2'), 'Tercero');
  assert.equal(otro.niveles.at(-1).estiloAsiento, 'moderno');
  const conNumero = a.mostrarButacasNumeradas(local, 'n1', true);
  assert.equal(a.estiloDeNivel(conNumero.niveles[0]), 'clasico');
  const todos = a.cambiarEstiloAsiento(conNumero, 'n1', 'amplio', true);
  assert.deepEqual(todos.niveles.map(a.estiloDeNivel), ['amplio', 'amplio', 'amplio']);
  assert.deepEqual(todos.niveles.map(n => n.butacasNumeradas), [true, undefined, undefined]);
  assert.deepEqual(todos.identidadFisica, original.identidadFisica);
  const publicado = a.publicarRevisionFisica(conNumero).mapa;
  assert.deepEqual(a.validarMapa(publicado).mapa.niveles.map(n => n.estiloAsiento), ['clasico', 'moderno', undefined]);
  publicado.niveles[1].estiloAsiento = 'clasico';
  assert.match(a.validarMapa(publicado).errores.join(), /publicada fue modificada/);
  assert.ok(a.cambiarEstiloAsiento(p, 'n9', 'amplio', true).motivo);
  assert.ok(a.cambiarEstiloAsiento(p, 'n1', 'amplio', 'todos').motivo);
  for (const estilo of ['otro', null, false, ['moderno'], '__proto__']) {
    assert.ok(a.cambiarEstiloAsiento(p, 'n1', estilo).motivo);
    p.niveles[1].estiloAsiento = estilo;
    assert.match(a.validarMapa(p).errores.join(), /estilo de asiento/);
  }
});

test('estilos de asiento: amplio con números independientes, guardar y abrir conserva geometría e identidad', () => {
  const a = cargar(), f = ejemploConector(); f.mapa.revisionFisica.estado = 'borrador'; delete f.mapa.revisionFisica.huella;
  const p = a.definicionDeMapa(f.mapa), antes = structuredClone(p.identidadFisica);
  let nuevo = a.cambiarEstiloAsiento(p, 'n2', 'amplio');
  assert.equal(nuevo.niveles[1].butacasNumeradas, undefined);
  const mapa = a.mapaDesdePlano('Silueta sin números', nuevo);
  const r = a.validarMapa(JSON.parse(JSON.stringify(mapa)));
  assert.equal(r.errores, undefined); assert.equal(r.mapa.niveles[1].estiloAsiento, 'amplio');
  assert.deepEqual(nuevo.identidadFisica, antes);
  nuevo = a.mostrarButacasNumeradas(nuevo, 'n2', true);
  nuevo = a.mostrarButacasNumeradas(nuevo, 'n2', false);
  assert.equal(nuevo.niveles[1].estiloAsiento, 'amplio'); assert.equal(nuevo.niveles[1].butacasNumeradas, undefined);
  mapa.niveles[1].siluetaAmplia = 'si'; assert.match(a.validarMapa(mapa).errores.join(), /silueta amplia/);
  f.mapa.revisionFisica.estado = 'publicada';
  assert.match(a.cambiarEstiloAsiento(f.mapa, 'n2', 'amplio').motivo, /borrador/);
});

test('explorar zonas: sin evento no infiere precios ni disponibilidad del ejemplo', () => {
  const a = cargar();
  const lista = [{ id: 'uno', estado: 'ocupada' }, { id: 'dos', estado: 'bloqueada' }];
  const r = a.resumenDeZona(lista);
  assert.equal(r.inventariados, 2); assert.equal(r.utilizables, 1);
  assert.equal(r.comprables, null); assert.equal(r.habilitados, null);
  assert.deepEqual(r.preciosIndividuales, []);
});

test('explorar zonas: separa lugar libre de conjunto comprable y suma precio completo', () => {
  const a = cargar(), fixture = ejemploConector();
  const e = a.resolverEventoDeMapa(fixture.mapa, fixture.evento).evento;
  const lista = [...e.lugares.values()].filter((p) => p.physical_group?.type === 'box').map((p) => ({ id: p.local_place_id }));
  const antes = JSON.stringify([...e.lugares]);
  let r = a.resumenDeZona(lista, e);
  assert.equal(r.conjuntos.length, 1); assert.equal(r.conjuntos[0].precioCentavos, 70000);
  assert.equal(r.conjuntos[0].comprable, true); assert.deepEqual(r.preciosIndividuales, []);
  assert.equal(JSON.stringify([...e.lugares]), antes);
  fixture.evento.lugares.find((p) => p.local_place_id === lista[0].id).estado = 'reservado';
  r = a.resumenDeZona(lista, a.resolverEventoDeMapa(fixture.mapa, fixture.evento).evento);
  assert.equal(r.comprables, 0); assert.equal(r.conjuntos[0].comprable, false);
});

test('explorar zonas: conserva gratis, varias tarifas, exclusiones y estado desconocido', () => {
  const a = cargar(), f = ejemploConector(); f.evento.categorias[0].precioCentavos = 0;
  delete f.evento.lugares.find((p) => p.local_place_id === 'F1-1-1').estado;
  const e = a.resolverEventoDeMapa(f.mapa, f.evento).evento;
  const r = a.resumenDeZona([...e.lugares.values()].map((p) => ({ id: p.local_place_id })), e);
  assert.ok(r.preciosIndividuales.includes(0)); assert.ok(r.preciosIndividuales.length > 1);
  assert.equal(r.desconocidos, 1); assert.equal(r.inventariados, 15); assert.equal(r.habilitados, 11);
});

test('explorar zonas: contornos separan huecos, niveles y filas curvas sin cubrir el centro', () => {
  const a = cargar(); const fila = (id, x, y, nivel = 'n1') => ({ id, x, y, nivel, fila: 'A' });
  const lista = [fila('a', 0, 0), fila('b', 1.5, 0), fila('c', 10, 0), fila('d', 11.5, 0), fila('e', 0, 0, 'n2')];
  const antes = JSON.stringify(lista), c = a.contornosDeZona(lista);
  assert.equal(c.length, 3); assert.equal(JSON.stringify(lista), antes);
  assert.ok(c[0].every((p) => p.x < 4)); assert.ok(c[1].every((p) => p.x > 9));
  const curva = Array.from({ length: 10 }, (_, i) => fila(String(i), 10 * Math.cos(i / 10), 10 * Math.sin(i / 10)));
  const tira = a.contornosDeZona(curva)[0];
  assert.ok(tira.every((p) => Math.hypot(p.x - .5, p.y - .5) > 8));
  const palco = [fila('p1', 0, 0), fila('p2', 2, 0), fila('p3', 0, 2)].map((b) => ({ ...b, fila: null, grupo: { id: 'palco1' } }));
  const compartimento = a.contornosDeZona(palco);
  assert.equal(compartimento.length, 1); assert.equal(compartimento[0].length, 4);
});

test('butacas numeradas: opcion por nivel conserva inventario, etiquetas y guardado', () => {
  const a = cargar(), mapa = ejemploConector().mapa;
  mapa.revisionFisica.estado = 'borrador'; delete mapa.revisionFisica.huella;
  const antes = JSON.stringify(mapa.identidadFisica);
  const nuevo = a.mostrarButacasNumeradas(mapa, 'n1', true);
  assert.equal(JSON.stringify(nuevo.identidadFisica), antes);
  assert.equal(mapa.niveles[0].butacasNumeradas, undefined);
  const validado = a.validarMapa(JSON.parse(JSON.stringify(nuevo)));
  assert.equal(validado.errores, undefined);
  assert.equal(validado.mapa.niveles[0].butacasNumeradas, true);
  a.generarPlano(a.definicionDeMapa(validado.mapa));
  assert.ok(a.butacas.filter(b => b.nivel === 'n1').every(b => b.butacaNumerada));
  assert.ok(a.butacas.filter(b => b.nivel !== 'n1').every(b => !b.butacaNumerada));
  const plano = a.planoDesdeSala(a.definicionDeMapa(validado.mapa), a.generarPlano(a.definicionDeMapa(validado.mapa)));
  const cambiado = a.cambiarNivelPlano(plano, 'n2');
  const guardado = a.mapaDesdePlano('Butacas numeradas', cambiado, null);
  assert.equal(guardado.niveles[0].butacasNumeradas, true);
  assert.equal(guardado.niveles[1].butacasNumeradas, undefined);
  const publicado = a.publicarRevisionFisica(validado.mapa);
  assert.equal(publicado.errores, undefined);
  assert.equal(a.validarMapa(publicado.mapa).errores, undefined);
  assert.equal(publicado.mapa.niveles[0].butacasNumeradas, true);
  assert.equal(a.mostrarButacasNumeradas(nuevo, 'n1', false).niveles[0].butacasNumeradas, undefined);
  nuevo.niveles[0].butacasNumeradas = 'si';
  assert.ok(a.validarMapa(nuevo).errores.some(e => /numeradas/.test(e)));
  mapa.revisionFisica.estado = 'publicada';
  assert.match(a.mostrarButacasNumeradas(mapa, 'n1', true).motivo, /borrador/);
});

test('contornos: tramos casi rectos tienen lados paralelos y respetan huecos e inventario', () => {
  const a = cargar();
  const lista = [0, .08, -.04, .1, 0].map((x, i) => ({ id: 'b' + i, x, y: i * 2, fila: 'B', nivel: 'n1' }));
  const antes = JSON.stringify(lista), borde = a.contornosDeZona(lista)[0];
  assert.equal(borde.length, 4);
  assert.equal(borde[0].x, borde[1].x); assert.equal(borde[2].x, borde[3].x);
  for (const b of lista) {
    assert.ok(b.x + .5 > Math.min(...borde.map(p => p.x)) && b.x + .5 < Math.max(...borde.map(p => p.x)));
  }
  const diagonal = lista.map((p, i) => ({ ...p, x: i * 1.4, y: i * 1.4 + p.x }));
  const d = a.contornosDeZona(diagonal)[0];
  assert.equal(d.length, 4);
  assert.ok(Math.abs((d[1].x - d[0].x) + (d[3].x - d[2].x)) < 1e-9);
  assert.equal(JSON.stringify(lista), antes);
});

test('contornos: curvas reflejadas conservan margenes y el centro vacio', () => {
  const a = cargar();
  const lista = Array.from({ length: 7 }, (_, i) => ({ id: 'c' + i, x: 12 * Math.cos(i * .12),
    y: 12 * Math.sin(i * .12), fila: 'C', nivel: 'n1' }));
  const borde = a.contornosDeZona(lista)[0];
  const espejo = a.contornosDeZona(lista.map(b => ({ ...b, x: 40 - b.x - 1 })))[0];
  assert.ok(borde.length > lista.length * 2);
  assert.equal(borde.length, espejo.length);
  for (const p of borde) {
    assert.ok(Math.hypot(p.x - .5, p.y - .5) > 10);
    assert.ok(espejo.some(q => Math.hypot(q.x - (40 - p.x), q.y - p.y) < 1e-8));
  }
});

test('palcos: envolvente diagonal sigue las butacas sin ocupar las esquinas del rectangulo', () => {
  const a = cargar(), lista = [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 4, y: 4 }];
  const antes = JSON.stringify(lista), borde = a.envolventeDePalco(lista);
  assert.equal(borde.length, 6);
  assert.ok(borde.every(p => Math.abs(p.x - p.y) <= 1.400001));
  assert.equal(JSON.stringify(lista), antes);
  assert.deepEqual(a.envolventeDePalco([]), []);
});

test('palcos: franja continua rodea las butacas y conserva el centro libre', () => {
  const a = cargar(), centro = { x: 20, y: 20 };
  const lista = Array.from({ length: 60 }, (_, i) => {
    const angulo = -Math.PI + .15 + i * (Math.PI - .3) / 59;
    return { x: centro.x + 10 * Math.cos(angulo) - .5, y: centro.y + 10 * Math.sin(angulo) - .5, grupo: { id: 'p' + Math.floor(i / 5) } };
  });
  const antes = JSON.stringify(lista), contornos = a.contornosDePalcos(lista, centro);
  assert.equal(contornos.length, 1);
  const dentro = (p, poligono) => {
    let si = false;
    for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
      const a = poligono[i], b = poligono[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) si = !si;
    }
    return si;
  };
  assert.ok(lista.every(b => dentro({ x: b.x + .5, y: b.y + .5 }, contornos[0])));
  assert.equal(dentro(centro, contornos[0]), false);
  assert.ok(contornos[0].every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.equal(JSON.stringify(lista), antes);
});

test('palcos: disposiciones rectas, aisladas o sin escenario conservan contornos separados', () => {
  const a = cargar();
  const lista = [0, 4, 8].map((x, i) => ({ x, y: 0, grupo: { id: 'p' + i } }));
  assert.equal(a.contornosDePalcos(lista, { x: 4, y: 100 }).length, 3);
  assert.equal(a.contornosDePalcos(lista, { x: 0, y: -Infinity }).length, 3);
  assert.equal(a.contornosDePalcos(lista.slice(0, 2), { x: 4, y: 10 }).length, 2);
  assert.deepEqual(a.contornosDePalcos([], { x: 0, y: 0 }), []);
});

test('palcos: divisiones únicas entre vecinos, recortadas y sin atravesar las butacas', () => {
  const a = cargar(), centro = { x: 20, y: 20 };
  const lista = Array.from({ length: 8 }, (_, i) => [9, 11, 13].map(r => {
    const angulo = -3 + i * .4;
    return { x: centro.x + r * Math.cos(angulo) - .5, y: centro.y + r * Math.sin(angulo) - .5, grupo: { id: 'p' + i } };
  })).flat();
  const antes = JSON.stringify(lista), divisiones = a.divisionesDePalcos(lista, centro);
  assert.equal(divisiones.length, 7);
  assert.equal(new Set(divisiones.map(d => d.palcos.join(','))).size, 7);
  for (const d of divisiones) {
    assert.ok(Object.values(d.desde).every(Number.isFinite));
    assert.ok(Object.values(d.hasta).every(Number.isFinite));
    const dx = d.hasta.x - d.desde.x, dy = d.hasta.y - d.desde.y;
    assert.ok(Math.hypot(dx, dy) > 3);
    for (const b of lista.filter(b => d.palcos.includes(b.grupo.id))) {
      const distancia = Math.abs(dx * (b.y + .5 - d.desde.y) - dy * (b.x + .5 - d.desde.x)) / Math.hypot(dx, dy);
      assert.ok(distancia >= .5);
    }
  }
  assert.equal(JSON.stringify(lista), antes);
  assert.deepEqual(a.divisionesDePalcos(lista, { x: 0, y: -Infinity }), []);
  assert.deepEqual(a.divisionesDePalcos(lista.slice(0, 3), centro), []);
});

test('palcos: rótulos legibles separados de butacas y divisiones sin renombrar el inventario', () => {
  const a = cargar();
  const lista = [{ x: 0, y: 1, grupo: { id: 'p1', nombre: 'Palco C' } }, { x: 0, y: 3, grupo: { id: 'p1', nombre: 'Palco C' } }];
  const antes = JSON.stringify(lista);
  const divisiones = [{ palcos: ['p1', 'p2'], desde: { x: -3, y: 2 }, hasta: { x: 3, y: 2 } }];
  const r = a.rotuloDePalco(lista, { x: 10, y: 10 }, divisiones);
  assert.ok(r.y >= 2.45 - 1e-6, 'el texto queda separado de la división superior');
  assert.ok(r.x < -.2, 'el texto queda hacia el exterior de las butacas');
  assert.equal(JSON.stringify(lista), antes);
  const presidencial = lista.map(b => ({ ...b, grupo: { ...b.grupo, nombre: 'Palco Presidencial' } }));
  const p = a.rotuloDePalco(presidencial, { x: 0, y: -Infinity });
  assert.deepEqual(p.lineas, ['PALCO', 'PRESIDENCIAL']);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  assert.equal(a.rotuloDePalco([], { x: 0, y: 0 }), null);
});

test('filas laterales: seis divisiones y ocho rótulos, sin mezclar sectores ni alterar lugares', () => {
  const a = cargar(), lista = [];
  for (let lado = 0; lado < 2; lado++) for (let fila = 0; fila < 4; fila++) for (let i = 0; i < 3; i++) lista.push({
    id: lado + '-' + fila + '-' + i, x: lado ? 30 : 0, y: fila * 8 + i,
    sectorFisico: { id: 'sector' + lado, mostrarFilasEnVisor: true },
    filaFisica: { id: 'fila' + lado + fila, nombre: 'ABCDEFGH'[lado * 4 + fila] } });
  const antes = JSON.stringify(lista), r = a.referenciasDeFilasLaterales(lista, { x: 15, y: 40 });
  assert.equal(r.rotulos.length, 8); assert.equal(r.divisiones.length, 6);
  assert.deepEqual(r.rotulos.flatMap(r => r.lineas).sort(), [...'ABCDEFGH']);
  assert.ok(r.divisiones.every(d => d.filas[0].slice(0, 5) === d.filas[1].slice(0, 5)));
  assert.ok(r.divisiones.every(d => Math.abs(d.desde.y - d.hasta.y) < 1e-8));
  assert.equal(JSON.stringify(lista), antes);
  assert.deepEqual(a.referenciasDeFilasLaterales(lista.map(b => ({ ...b, sectorFisico: { ...b.sectorFisico, mostrarFilasEnVisor: false } })), { x: 15, y: 40 }), { rotulos: [], divisiones: [] });
  assert.deepEqual(a.referenciasDeFilasLaterales(lista.slice(0, 3).map(b => ({ ...b, filaFisica: { ...b.filaFisica, nombre: 'Presidencial' } })), { x: 15, y: 40 }).rotulos[0].lineas, ['Presidencial']);
});

test('filas laterales: opción por sector sobrevive al JSON, valida tipos y conserva inventario', () => {
  const a = cargar(), original = ejemploConector().mapa;
  original.revisionFisica.estado = 'borrador'; delete original.revisionFisica.huella;
  const antes = JSON.stringify(original), id = original.sectores[0].id;
  const nuevo = a.mostrarFilasDeSector(original, id, true);
  assert.equal(a.validarMapa(JSON.parse(JSON.stringify(nuevo))).mapa.sectores[0].mostrarFilasEnVisor, true);
  assert.deepEqual(nuevo.identidadFisica, original.identidadFisica);
  assert.equal(JSON.stringify(original), antes);
  assert.equal(a.mostrarFilasDeSector(nuevo, id, false).sectores[0].mostrarFilasEnVisor, undefined);
  nuevo.sectores[0].mostrarFilasEnVisor = 'sí';
  assert.ok(a.validarMapa(nuevo).errores.some(e => /referencia visual/.test(e)));
  assert.ok(a.mostrarFilasDeSector(original, 'inexistente', true).motivo);
});

test('laterales: cada plantilla conserva lugares, etiquetas, pertenencias y escenario al ampliar', () => {
  for (const tipo of Object.keys(cargar().TIPOS_DE_SALA)) for (const lado of ['izquierdo', 'derecho']) {
    const a = cargar(); const sala = a.generarPlano(tipo); const p = a.planoDesdeSala(tipo, sala);
    const original = JSON.stringify(p);
    const lugares = a.butacas.map((b) => ({ id: b.id, x: b.x, y: b.y, zona: b.zona, fila: b.fila, numero: b.numero, estado: b.estado }));
    const escenario = p.escenario && { ...p.escenario };
    const n = a.agregarLateral(p, sala, lado);
    assert.equal(n.motivo, undefined, tipo);
    assert.equal(JSON.stringify(p), original);
    const nuevaSala = a.generarPlano(tipo, n);
    assert.equal(nuevaSala.ancho, sala.ancho + 7);
    assert.equal(nuevaSala.alto, sala.alto);
    for (const b of a.hojasDe(sala.bandas).filter((b) => b.tipo !== 'escenario')) {
      const despues = a.ubicar(nuevaSala.bandas, b.id).item;
      assert.equal(despues.anchoOcupado, b.anchoOcupado);
      assert.equal(despues.x, b.x + (lado === 'izquierdo' ? 7 : 0));
    }
    assert.equal(a.primeraPiezaQueNoCabe(nuevaSala), null);
    assert.deepEqual(a.butacas.map((b) => ({ id: b.id, x: b.x, y: b.y, zona: b.zona, fila: b.fila, numero: b.numero, estado: b.estado })),
      lugares.map((b) => ({ ...b, x: b.x + (lado === 'izquierdo' ? 7 : 0) })));
    assert.deepEqual(n.identidadFisica, p.identidadFisica);
    assert.deepEqual(n.escenario, escenario ? { ...escenario, x: escenario.x + (lado === 'izquierdo' ? 7 : 0) } : null);
    const region = n.regionesLibres.at(-1);
    assert.equal(region.x, lado === 'izquierdo' ? 1 : sala.ancho + 2);
    assert.equal(region.ancho, 6);
    const mapa = a.mapaDesdePlano(tipo, n);
    assert.equal(a.validarMapa(mapa).errores, undefined, tipo);
  }
});

test('laterales: dos lados conservan regiones, geometria libre y estructura de otros pisos', () => {
  const a = cargar(); let p = recintoFisico(a);
  p = a.nuevaRevisionFisica(p);
  p = a.agregarNivel(p, 'Galería');
  p = a.cambiarNivelPlano(p, 'n1');
  let sala = a.generarPlano('mapa-en-blanco', p);
  p = a.agregarRegion(p, 'Referencia');
  p.regionesLibres[0].x = 5;
  const antes = JSON.parse(JSON.stringify(p));
  p = a.agregarLateral(p, sala, 'izquierdo');
  sala = a.generarPlano('mapa-en-blanco', p);
  p = a.agregarLateral(p, sala, 'derecho');
  a.generarPlano('mapa-en-blanco', p);
  assert.deepEqual(p.identidadFisica, antes.identidadFisica);
  assert.deepEqual(p.niveles, antes.niveles);
  assert.deepEqual(p.sectores, antes.sectores);
  assert.deepEqual(p.filasFisicas, antes.filasFisicas);
  assert.deepEqual(p.palcos, antes.palcos);
  assert.deepEqual(p.bloquesFilas, antes.bloquesFilas.map((b) => ({ ...b, x: b.x + 7 })));
  assert.equal(p.regionesLibres[0].x, 12);
  assert.equal(p.regionesLibres[1].x, 1);
  assert.equal(p.regionesLibres[2].x, sala.ancho + 2);
  assert.equal(a.validarMapa(a.mapaDesdePlano('mapa-en-blanco', p)).errores, undefined);
});

test('laterales: franjas divididas conservan anchos y lugares de todas sus verticales', () => {
  for (const lado of ['izquierdo', 'derecho']) {
    const a = cargar(); let p = a.planoDesdeSala('mapa-en-blanco', a.generarPlano('mapa-en-blanco'));
    p.escenario = null;
    p.bandas = [{ id: 'franja', tipo: 'division', verticales: [
      { id: 'v1', ancho: 8, bandas: [{ id: 'filaizq', tipo: 'filas', zona: 'luneta', filas: 2 }] },
      { id: 'v2', bandas: [{ id: 'filader', tipo: 'filas', zona: 'luneta', filas: 2 }] },
    ] }];
    const sala = a.generarPlano('mapa-en-blanco', p); p = a.sincronizarIdentidad(p);
    const antes = a.butacas.map((b) => ({ id: b.id, x: b.x, y: b.y, numero: b.numero, fila: b.fila }));
    const rotulos = a.muebles.filter((m) => m.tipo === 'rotulo').map((m) => ({ ...m }));
    const n = a.agregarLateral(p, sala, lado); const despues = a.generarPlano('mapa-en-blanco', n);
    assert.deepEqual(a.butacas.map((b) => ({ id: b.id, x: b.x, y: b.y, numero: b.numero, fila: b.fila })),
      antes.map((b) => ({ ...b, x: b.x + (lado === 'izquierdo' ? 7 : 0) })));
    for (const v of sala.bandas[0].verticales) assert.equal(a.ubicar(despues.bandas, v.id).item.anchoOcupado, v.anchoOcupado);
    assert.deepEqual(a.muebles.filter((m) => m.tipo === 'rotulo'), rotulos.map((m) => ({ ...m, x: m.x + (lado === 'izquierdo' ? 7 : 0) })));
    assert.equal(a.validarMapa(a.mapaDesdePlano('mapa-en-blanco', n)).errores, undefined);
  }
});

test('laterales: limites y revision publicada rechazan todo sin consumir IDs', () => {
  const a = cargar(); const sala = a.generarPlano('mapa-en-blanco');
  const p = a.planoDesdeSala('mapa-en-blanco', sala);
  for (const [plano, s, lado] of [
    [p, sala, 'otro'],
    [{ ...p, revisionFisica: { ...p.revisionFisica, estado: 'publicada' } }, sala, 'derecho'],
    [p, { ...sala, ancho: 60 }, 'derecho'],
    [p, { ...sala, alto: 1000 }, 'izquierdo'],
    [{ ...p, regionesLibres: Array.from({ length: 100 }, (_, i) => ({ id: 'region' + (i + 1) })) }, sala, 'izquierdo'],
    [{ ...p, bandas: [{ id: 'division', tipo: 'division', verticales: Array.from({ length: 6 }, (_, i) => ({ id: 'v' + i, bandas: [] })) }] }, sala, 'derecho'],
  ]) {
    const antes = JSON.stringify(plano);
    assert.ok(a.agregarLateral(plano, s, lado).motivo);
    assert.equal(JSON.stringify(plano), antes);
  }
});

test('laterales: rotulos y guias conservan su lado y posicion relativa al guardar y abrir', () => {
  for (const tipo of Object.keys(cargar().TIPOS_DE_SALA)) {
    const a = cargar(); let sala = a.generarPlano(tipo); let p = a.planoDesdeSala(tipo, sala);
    if (tipo === 'mapa-en-blanco') { p = a.alternarGuias(p, p.bandas[0].id); sala = a.generarPlano(tipo, p); }
    const antes = a.muebles.filter((m) => ['rotulo', 'guia'].includes(m.tipo)).map((m) => ({ ...m }));
    for (const lado of ['izquierdo', 'derecho']) { p = a.agregarLateral(p, sala, lado); sala = a.generarPlano(tipo, p); }
    const esperados = antes.map((m) => ({ ...m, x: m.x + 7 }));
    assert.deepEqual(a.muebles.filter((m) => ['rotulo', 'guia'].includes(m.tipo)), esperados, tipo);
    const r = a.validarMapa(a.mapaDesdePlano(tipo, p)); assert.equal(r.errores, undefined);
    a.generarPlano(a.definicionDeMapa(r.mapa));
    assert.deepEqual(a.muebles.filter((m) => ['rotulo', 'guia'].includes(m.tipo)), esperados, tipo);
  }
});

test('rotulos: importacion rechaza lados desconocidos y tipos de banda incompatibles', () => {
  const a = cargar(); const p = a.planoDesdeSala('mapa-en-blanco', a.generarPlano('mapa-en-blanco'));
  const mapa = a.mapaDesdePlano('mapa-en-blanco', p);
  for (const lado of ['arriba', null, 1]) {
    const m = structuredClone(mapa); m.bandas[0].ladoRotulo = lado;
    assert.match(a.validarMapa(m).errores.join(';'), /lado de rótulo inválido/);
  }
  const m = structuredClone(mapa);
  m.bandas = [{ id: 'escenario', tipo: 'escenario', ladoRotulo: 'izquierdo' }];
  assert.match(a.validarMapa(m).errores.join(';'), /lado de rótulo inválido/);
});

test('fase 6: revision fija, tres niveles, fila compartida y conteos separados', () => {
  const a=cargar(), {mapa,evento,esperado}=ejemploConector(); const antes=JSON.stringify(mapa);
  const r=a.resolverEventoDeMapa(mapa,evento); assert.equal(r.errores,undefined);
  assert.deepEqual(a.conteosDeEvento(r.evento),esperado); assert.equal(JSON.stringify(mapa),antes);
  assert.equal(r.evento.catalogo.niveles.length,3);
  assert.equal(r.evento.lugares.get('F1-1-1').habilitado,true);
  assert.equal(r.evento.lugares.get('F2-1-1').habilitado,false);
  assert.equal(r.evento.lugares.get('F1-1-1').physical_row.id,r.evento.lugares.get('F2-1-1').physical_row.id);
});

test('fase 6: excluir por nivel, zona, fila o grupo afecta exactamente a sus miembros', () => {
  for(const [tipo,id,esperados] of [['nivel','n2',['F4-1-1','F4-1-2']],['zona','general',['F4-1-1','F4-1-2','F5-1-1']],
    ['fila','fila1',['F1-1-1','F1-1-2']],['grupo','palco1',['F3-1-1','F3-1-2']],['lugar','F1-1-1',['F1-1-1']]]) {
    const a=cargar(),{mapa,evento}=ejemploConector(); const antes=a.resolverEventoDeMapa(mapa,evento).evento;
    evento.exclusiones[tipo]=[id]; const despues=a.resolverEventoDeMapa(mapa,evento).evento;
    assert.deepEqual([...antes.lugares.keys()].filter(k=>antes.lugares.get(k).habilitado&&!despues.lugares.get(k).habilitado),esperados,tipo);
  }
});

test('fase 6: gratuitos explicitos, tarifas activas y conflicto sin prioridad por orden', () => {
  const a=cargar(),{mapa,evento}=ejemploConector();evento.categorias.forEach(c=>c.precioCentavos=0);
  let r=a.resolverEventoDeMapa(mapa,evento);const ids=new Set(['F1-1-1']);
  assert.equal(a.solicitudDeSeleccionEvento(ids,r.evento).totalCentavos,0);
  evento.categorias[0].activa=false;assert.match(a.resolverEventoDeMapa(mapa,evento).errores.join(),/categoría activa/);
  evento.categorias[0].activa=true;evento.asignaciones.push({tipo:'fila',id:'fila1',categoriaId:'ett_mesas'});
  assert.match(a.resolverEventoDeMapa(mapa,evento).errores.join(),/contradictorias/);
  evento.asignaciones.reverse();assert.match(a.resolverEventoDeMapa(mapa,evento).errores.join(),/contradictorias/);
  evento.asignaciones.find(x=>x.tipo==='fila').categoriaId='ett_luneta';assert.equal(a.resolverEventoDeMapa(mapa,evento).errores,undefined);
});

test('fase 6: estado ausente es desconocido, reservas y ventas no reducen inventario', () => {
  const a=cargar(),{mapa,evento,esperado}=ejemploConector(); delete evento.lugares.find(p=>p.local_place_id==='F1-1-1').estado;
  evento.lugares.find(p=>p.local_place_id==='F4-1-1').estado='reservado';evento.lugares.find(p=>p.local_place_id==='F4-1-2').estado='vendido';
  const e=a.resolverEventoDeMapa(mapa,evento).evento,c=a.conteosDeEvento(e);
  assert.equal(c.inventariados,esperado.inventariados);assert.equal(c.utilizables,esperado.utilizables);assert.equal(c.habilitados,esperado.habilitados);
  assert.equal(c.disponibles,esperado.disponibles-3);assert.equal(e.lugares.get('F1-1-1').estado,'desconocido');
  assert.match(e.lugares.get('F1-1-1').motivo,/sin confirmar/);
});

test('fase 6: mesa y palco usan conjunto utilizable completo y nunca recortan exclusiones', () => {
  for(const grupo of ['palco1','M1']) {
    const a=cargar(),{mapa,evento}=ejemploConector();let e=a.resolverEventoDeMapa(mapa,evento).evento;const g=e.grupos.get(grupo);
    assert.ok(g.comprable);assert.ok(g.requeridos.every(id=>!e.lugares.get(id).blocked));
    const ids=new Set();assert.equal(a.alternarLugarEvento(ids,g.requeridos[0],e),true);assert.equal(ids.size,g.requeridos.length);
    assert.equal(a.alternarLugarEvento(ids,g.requeridos.at(-1),e),false);assert.equal(ids.size,0);
    evento.exclusiones.lugar=[g.requeridos[0]];e=a.resolverEventoDeMapa(mapa,evento).evento;
    const libre=g.requeridos[1];assert.equal(e.lugares.get(libre).disponible,true);assert.equal(e.lugares.get(libre).comprable,false);
    assert.match(e.lugares.get(libre).motivo,/conjunto completo/);assert.equal(a.alternarLugarEvento(ids,libre,e),null);
    evento.grupos.find(x=>x.id===grupo).modalidad='individual';e=a.resolverEventoDeMapa(mapa,evento).evento;
    assert.equal(a.alternarLugarEvento(ids,libre,e),true);assert.equal(ids.size,1);
  }
});

test('fase 6: cualquier estado no libre impide comprar todo el conjunto', () => {
  for(const estado of ['reservado','vendido','desconocido']) {
    const a=cargar(),{mapa,evento}=ejemploConector();evento.lugares.find(p=>p.local_place_id==='F3-1-1').estado=estado;
    const e=a.resolverEventoDeMapa(mapa,evento).evento;assert.equal(e.grupos.get('palco1').comprable,false);
    assert.equal(e.lugares.get('F3-1-2').comprable,false);assert.equal(e.lugares.get('F3-1-2').disponible,true);
  }
});

test('fase 6: actualizar suelta conjuntos enteros y selecciones parciales sin completar', () => {
  const a=cargar(),{mapa,evento}=ejemploConector();let e=a.resolverEventoDeMapa(mapa,evento).evento;
  const ids=new Set(['F3-1-1']); assert.deepEqual(a.conciliarSeleccionEvento(ids,e),['F3-1-1']);assert.equal(ids.size,0);
  a.alternarLugarEvento(ids,'F3-1-1',e);ids.add('F1-1-1');ids.add('retirado');
  evento.lugares.find(p=>p.local_place_id==='F3-1-2').estado='reservado';e=a.resolverEventoDeMapa(mapa,evento).evento;
  const quitados=a.conciliarSeleccionEvento(ids,e);assert.equal(quitados.length,3);assert.deepEqual([...ids],['F1-1-1']);
});

test('fase 6: solicitud solo usa identidades del evento, sin tarifas ni conjuntos parciales', () => {
  const a=cargar(),{mapa,evento}=ejemploConector();const e=a.resolverEventoDeMapa(mapa,evento).evento;
  const ids=new Set(['F1-1-1']);a.alternarLugarEvento(ids,'F3-1-1',e);const s=a.solicitudDeSeleccionEvento(ids,e);
  assert.equal(s.cantidad,3);assert.equal(s.totalCentavos,105000);
  assert.deepEqual(s.solicitud.event_place_ids,[e.lugares.get('F1-1-1').event_place_id]);assert.deepEqual(s.solicitud.event_group_ids,[e.grupos.get('palco1').event_group_id]);
  assert.equal(s.solicitud.event_id,'evt_ejemplo');assert.equal(s.solicitud.state_version,1);assert.deepEqual(s.solicitud.revision,mapa.revisionFisica);
  assert.ok(!JSON.stringify(s.solicitud).includes('precio'));assert.ok(!JSON.stringify(s.solicitud).includes('F3-1-1'));
  ids.delete('F3-1-2');assert.match(a.solicitudDeSeleccionEvento(ids,e).errores.join(),/parcial/);
  ids.clear();ids.add('F2-1-1');assert.match(a.solicitudDeSeleccionEvento(ids,e).errores.join(),/no comprable/);
});

test('fase 6: entradas mal formadas, referencias ajenas y precios incompletos se rechazan', () => {
  const cambios=[e=>e.version=2,e=>e.evento.moneda='USD',e=>e.evento.id=1,e=>e.evento.versionEstado=-1,
    e=>e.evento.revision.numero++,e=>e.evento.revision.huella='otra',e=>e.evento.revision.recintoId='otro',
    e=>e.categorias[0].precioCentavos=null,e=>e.categorias[0].precioCentavos=-1,e=>e.categorias[0].precioCentavos=1.5,
    e=>e.categorias[0].precioCentavos=100000001,e=>e.categorias[0].activa='true',e=>e.categorias.push({...e.categorias[0]}),
    e=>e.asignaciones[0].id='ajena',e=>e.asignaciones[0].tipo='banda',e=>e.asignaciones[0].categoriaId='no_existe',
    e=>e.asignaciones.push({...e.asignaciones[0]}),e=>e.asignaciones=[],e=>e.exclusiones.sector=['ajeno'],
    e=>e.exclusiones.sector.push('sector2'),e=>delete e.exclusiones.nivel,e=>e.grupos=[],e=>e.grupos[0].modalidad='parcial',
    e=>e.grupos[0].id='ajeno',e=>e.grupos.push({...e.grupos[0]}),e=>e.grupos[1].event_group_id=e.grupos[0].event_group_id,
    e=>e.lugares[0].estado='pagado',e=>e.lugares.pop(),e=>e.lugares[0].local_place_id='ajeno',
    e=>e.lugares[1].event_place_id=e.lugares[0].event_place_id,e=>e.lugares.push({...e.lugares[0]}),
    e=>e.lugares[0].event_place_id=e.grupos[0].event_group_id,e=>e.lugares[0].event_place_id='12',e=>e.grupos=null];
  for(const cambiar of cambios) {const a=cargar(),{mapa,evento}=ejemploConector();cambiar(evento);assert.ok(a.resolverEventoDeMapa(mapa,evento).errores,String(cambiar));}
  const a=cargar(),{mapa,evento}=ejemploConector();mapa.revisionFisica.estado='borrador';delete mapa.revisionFisica.huella;
  assert.match(a.resolverEventoDeMapa(mapa,evento).errores.join(),/publicada/);
});

test('fase 6: firma comercial detecta cambios y no depende del orden de respuestas', () => {
  const a=cargar(),{mapa,evento}=ejemploConector();const firma=a.firmaDeEvento(a.resolverEventoDeMapa(mapa,evento).evento);
  evento.lugares.reverse();evento.grupos.reverse();evento.categorias.reverse();
  assert.equal(a.firmaDeEvento(a.resolverEventoDeMapa(mapa,evento).evento),firma);
  evento.lugares.find(p=>p.local_place_id==='F1-1-1').estado='vendido';assert.notEqual(a.firmaDeEvento(a.resolverEventoDeMapa(mapa,evento).evento),firma);
  evento.lugares.find(p=>p.local_place_id==='F1-1-1').estado='libre';evento.categorias[0].precioCentavos++;
  assert.notEqual(a.firmaDeEvento(a.resolverEventoDeMapa(mapa,evento).evento),firma);
  evento.categorias[0].precioCentavos--;evento.grupos[0].modalidad='individual';
  assert.notEqual(a.firmaDeEvento(a.resolverEventoDeMapa(mapa,evento).evento),firma);
});

test('fase 6: actualizaciones conservan identidades de evento para lugares y grupos', () => {
  const a=cargar(),{mapa,evento}=ejemploConector();const actual=a.resolverEventoDeMapa(mapa,evento).evento;
  assert.equal(a.motivoCambioDeEvento(actual,actual),null);
  evento.evento.id='evt_otro';let nuevo=a.resolverEventoDeMapa(mapa,evento).evento;assert.match(a.motivoCambioDeEvento(actual,nuevo),/otro evento/);
  evento.evento.id='evt_ejemplo';evento.lugares[0].event_place_id='ep_otro';nuevo=a.resolverEventoDeMapa(mapa,evento).evento;
  assert.match(a.motivoCambioDeEvento(actual,nuevo),/identidad de un lugar/);
  evento.lugares[0].event_place_id=actual.lugares.get(evento.lugares[0].local_place_id).event_place_id;
  evento.grupos[0].event_group_id='eg_otro';nuevo=a.resolverEventoDeMapa(mapa,evento).evento;assert.match(a.motivoCambioDeEvento(actual,nuevo),/identidad de un grupo/);
});

test('contrato: referencias cruzadas, fila compartida y conjunto no comprable', () => {
  const { recinto: r, evento: e, esperado } = JSON.parse(readFileSync(new URL('./docs/ejemplo-recinto-evento.json', import.meta.url), 'utf8'));
  for (const lista of [r.niveles, r.zonas, r.sectores, r.filas, r.grupos, r.lugares]) {
    assert.equal(new Set(lista.map((x) => x.id)).size, lista.length);
  }
  const existe = (lista, id) => lista.some((x) => x.id === id);
  for (const p of r.lugares) {
    for (const [campo, lista] of [['nivel', r.niveles], ['zona', r.zonas], ['sector', r.sectores], ['fila', r.filas], ['grupo', r.grupos]]) {
      if (p[campo] !== null) assert.ok(existe(lista, p[campo]), campo + ' de ' + p.id);
    }
    assert.ok(!r.retirados.includes(p.id));
  }
  assert.equal(e.revision, r.revision);
  assert.equal(r.niveles.length, 3);
  assert.equal(new Set(r.lugares.filter((p) => p.fila === 'f1').map((p) => p.sector)).size, 2);
  for (const g of r.grupos) {
    assert.deepEqual(g.lugares, r.lugares.filter((p) => p.grupo === g.id).map((p) => p.id));
  }
  const habilitados = r.lugares.filter((p) => p.utilizable && e.zonas.find((z) => z.id === p.zona).habilitada &&
    !Object.entries(e.exclusiones).some(([lista, ids]) => ids.includes(p[{ sectores: 'sector', filas: 'fila', grupos: 'grupo', lugares: 'id' }[lista]])));
  const disponibles = habilitados.filter((p) => e.disponibilidad.find((d) => d.lugar === p.id).estado === 'libre');
  const conjuntos = e.grupos.filter((g) => g.requeridos.every((id) => disponibles.some((p) => p.id === id)));
  const comprables = disponibles.filter((p) => !p.grupo || conjuntos.some((g) => g.id === p.grupo));
  assert.equal(r.lugares.length, esperado.inventariados);
  assert.equal(r.lugares.filter((p) => p.utilizable).length, esperado.utilizables);
  assert.deepEqual(habilitados.map((p) => p.id), esperado.habilitados);
  assert.deepEqual(disponibles.map((p) => p.id), esperado.disponibles);
  assert.deepEqual(comprables.map((p) => p.id), esperado.comprables);
  assert.deepEqual(conjuntos.map((g) => g.id), esperado.conjuntosComprables);
});

const lienzoLibre = (api) => {
  const sala = api.generarPlano('mapa-en-blanco');
  const plano = api.planoDesdeSala('mapa-en-blanco', sala);
  plano.distribucion = { bloques: [40], pasillos: [] };
  plano.bandas = [{ id: 'libre', tipo: 'espacio', alto: 40 }];
  plano.escenario = null;
  plano.bloquesFilas = [{ id: 'F1', tipo: 'filas', x: 5, y: 7, ancho: 5, filas: 2, giro: 45, zona: 'luneta', geometria: api.geometriaInicial() }];
  plano.siguienteBloque = 2;
  api.generarPlano('mapa-en-blanco', plano);
  return api.sincronizarIdentidad(plano);
};

const recintoFisico = (api) => {
  let p = api.planoDesdeSala('mapa-en-blanco', api.generarPlano('mapa-en-blanco'));
  p.distribucion = { bloques: [40], pasillos: [] }; p.bandas = [{id:'libre',tipo:'espacio',alto:40}]; p.escenario = null;
  p.bloquesFilas = [
    {id:'F1',tipo:'filas',x:4,y:6,ancho:2,filas:2,giro:0,zona:'luneta',geometria:api.geometriaInicial()},
    {id:'F2',tipo:'filas',x:12,y:6,ancho:2,filas:2,giro:0,zona:'luneta',geometria:api.geometriaInicial()},
    {id:'F3',tipo:'filas',x:22,y:6,ancho:3,filas:1,giro:45,zona:'luneta',geometria:api.geometriaInicial()},
  ]; p.siguienteBloque = 4;
  api.generarPlano('mapa-en-blanco',p); p = api.sincronizarIdentidad(p);
  for (const [tipo,nombre] of [['sector','Izquierdo'],['sector','Derecho'],['fila','A'],['palco','B']]) p = api.agregarEntidadFisica(p,tipo,nombre,'n1','luneta').plano;
  p = api.asignarPertenenciaFisica(p,['F1-1-1','F1-1-2'],'sector','sector1');
  p = api.asignarPertenenciaFisica(p,['F2-1-1','F2-1-2'],'sector','sector2');
  p = api.asignarPertenenciaFisica(p,['F1-1-1','F1-1-2','F2-1-1','F2-1-2'],'fila','fila1');
  p = api.asignarPertenenciaFisica(p,['F3-1-1','F3-1-2','F3-1-3'],'palco','palco1');
  api.generarPlano('mapa-en-blanco',p); return p;
};

test('fase 5: fila compartida entre sectores y palco exportan ubicacion completa sin duplicar aforo', () => {
  const api = cargar(); const p = recintoFisico(api);
  const mapa = api.mapaDesdePlano('Teatro físico',p,null);
  const r = api.exportarLugaresDeMapa(mapa);
  assert.equal(r.errores,undefined); assert.equal(mapa.version,9); assert.equal(r.catalogo.version,5);
  assert.ok(api.butacas.filter((b)=>b.grupo?.tipo==='palco').every((b)=>b.fila===null&&b.numeroMesa===null));
  assert.equal(r.catalogo.lugares.length,11);
  assert.deepEqual(api.miembrosFisicos(p,'fila','fila1'),['F1-1-1','F1-1-2','F2-1-1','F2-1-2']);
  const fila = r.catalogo.lugares.filter((l) => l.physical_row?.id === 'fila1');
  assert.equal(new Set(fila.map((l) => l.sector.id)).size,2);
  assert.deepEqual(fila.filter((l) => l.sector.id !== 'sector1').map((l) => l.local_place_id),['F2-1-1','F2-1-2']);
  const palco = r.catalogo.lugares.filter((l) => l.physical_group?.id === 'palco1');
  assert.ok(palco.every((l) => l.kind === 'box_place' && l.row === null && l.physical_row === null && l.table_id === null));
  assert.deepEqual(palco.map((l) => l.group_place_number),['1','2','3']);
  assert.deepEqual(r.catalogo.grupos[0].lugares,palco.map((l) => l.local_place_id));
  assert.equal(r.catalogo.grupos[0].tipo,'palco');
  assert.match(palco[0].label,/Palco B, lugar 1/);
  assert.equal('price' in palco[0],false); assert.equal('completa' in r.catalogo.grupos[0],false);
});

test('fase 5: mover, girar y regenerar conservan pertenencias y numero de palco', () => {
  const api=cargar(); let p=recintoFisico(api);
  p=api.editarNumeroPalco(p,'F3-1-2','07');
  const antes=JSON.stringify(p.identidadFisica);
  const sala=api.generarPlano('mapa-en-blanco',p);
  const movido=api.cambiarGeometriaBloque(p,sala,'F3',{x:24.3,y:12,giro:121,geometria:p.bloquesFilas[2].geometria});
  assert.equal(movido.motivo,undefined); api.generarPlano('mapa-en-blanco',movido);
  p=api.sincronizarIdentidad(movido); assert.equal(JSON.stringify(p.identidadFisica),antes);
  assert.equal(api.butacas.find((b)=>b.id==='F3-1-2').numero,'07');
  assert.equal(api.butacas.find((b)=>b.id==='F3-1-2').grupo.id,'palco1');
  assert.equal(api.editarNumeroPalco(p,'F3-1-1','07').motivo,'número de lugar repetido en el palco');
  const cajas=api.celdasOcupadas(null);
  assert.ok(api.choqueDeRectangulo(cajas,{x:api.butacas.find((b)=>b.id==='F3-1-1').x,y:api.butacas.find((b)=>b.id==='F3-1-1').y,ancho:1,alto:1}));
});

test('fase 5: reasignaciones incompatibles son atomicas; fila y palco se desvinculan expresamente', () => {
  const api=cargar(); const p=recintoFisico(api); const antes=JSON.stringify(p);
  assert.match(api.asignarPertenenciaFisica(p,['F1-1-1','ausente'],'sector','sector1').motivo,/existir/);
  assert.match(api.asignarPertenenciaFisica(p,['F1-1-1'],'palco','palco1').motivo,/desvincula la fila/);
  assert.match(api.asignarPertenenciaFisica(p,['F3-1-1'],'fila','fila1').motivo,/desvincula el palco/);
  assert.equal(JSON.stringify(p),antes);
  const q=api.asignarPertenenciaFisica(p,['F1-1-1'],'fila','');
  const r=api.asignarPertenenciaFisica(q,['F1-1-1'],'palco','palco1');
  assert.equal(r.identidadFisica['F1-1-1'].numeroGrupo,'4');
  assert.equal(r.identidadFisica['F1-1-1'].filaId,undefined);
  const sin=api.asignarPertenenciaFisica(r,['F1-1-1'],'palco','');
  assert.equal(sin.identidadFisica['F1-1-1'].numeroGrupo,undefined);
  const nivel=api.agregarNivel(p,'Arriba');
  const entidad=api.agregarEntidadFisica(nivel,'sector','Arriba','n2','luneta');
  assert.match(api.asignarPertenenciaFisica(entidad.plano,['F1-1-1'],'sector',entidad.id).motivo,/compartir nivel/);
});

test('fase 5: renombrar y eliminar entidades preservan IDs, protegen usados y retiran los vacios', () => {
  const api=cargar(); let p=recintoFisico(api);
  assert.match(api.eliminarEntidadFisica(p,'fila','fila1').motivo,/reasigna/);
  p=api.cambiarNumeracion(p,'oficial');
  const r=api.renombrarEntidadFisica(p,'fila','fila1','AA');
  assert.equal(r.identidadFisica['F1-1-1'].fila,'AA'); assert.equal(r.identidadFisica['F1-1-1'].id,'F1-1-1');
  assert.match(api.editarEtiquetaOficial(r,'F1-1-1',{fila:'Z',numero:'08'}).motivo,/renombra la fila/);
  assert.match(api.renombrarEntidadFisica(r,'sector','sector1','Derecho').motivo,/repetido/);
  assert.equal(api.agregarEntidadFisica(r,'fila','AA','n1','luneta').plano,undefined);
  p=api.asignarPertenenciaFisica(r,api.miembrosFisicos(r,'fila','fila1'),'fila','');
  p=api.eliminarEntidadFisica(p,'fila','fila1'); assert.ok(p.entidadesRetiradas.includes('fila1'));
  const creado=api.agregarEntidadFisica(p,'fila','AA','n1','luneta'); assert.equal(creado.id,'fila2');
  const restaurado=api.conciliarIdentidadAlRestaurar(creado.plano,r);
  assert.ok(restaurado.entidadesRetiradas.includes('fila2')); assert.ok(!restaurado.entidadesRetiradas.includes('fila1'));
  assert.equal(restaurado.siguienteFilaFisica,3);
  assert.equal(api.agregarEntidadFisica(restaurado,'fila','CC','n1','luneta').id,'fila3');
});

test('fase 5: duplicar conserva sector y exige asignar otra fila o palco', () => {
  const api=cargar(); const p=recintoFisico(api); const sala=api.generarPlano('mapa-en-blanco',p);
  const r=api.duplicarPieza(p,sala,'F1'); assert.equal(r.motivo,undefined);
  const copia=Object.values(r.identidadFisica).filter((f)=>f.sectorId==='sector1'&&!f.filaId);
  assert.equal(copia.length,2); assert.ok(copia.every((f)=>!api.miembrosFisicos(p,'sector','sector1').includes(f.id)));
  const q=api.duplicarPieza(p,sala,'F3'); assert.equal(q.motivo,undefined);
  assert.equal(api.miembrosFisicos(q,'palco','palco1').length,3);
  assert.ok(Object.entries(q.identidadFisica).filter(([k])=>k.startsWith('F4-')).every(([,f])=>!f.grupoId&&!f.numeroGrupo));
});

test('fase 5: guardar, publicar y reabrir conservan estructura; revision publicada detecta cambios', () => {
  const api=cargar(); let p=recintoFisico(api); p=api.cambiarNumeracion(p,'oficial');
  p=api.editarNumeroPalco(p,'F3-1-2','03B');
  const mapa=api.mapaDesdePlano('Recinto oficial',p,null);
  const abierto=api.validarMapa(JSON.parse(JSON.stringify(mapa))); assert.equal(abierto.errores,undefined);
  assert.deepEqual(abierto.mapa.identidadFisica,mapa.identidadFisica);
  const recompuesto=api.planoDesdeSala('mapa-en-blanco',api.generarPlano('mapa-en-blanco',p));
  assert.deepEqual(recompuesto.palcos,p.palcos); assert.deepEqual(recompuesto.filasFisicas,p.filasFisicas); assert.deepEqual(recompuesto.sectores,p.sectores);
  const pub=api.publicarRevisionFisica(mapa); assert.equal(pub.errores,undefined);
  assert.equal(api.validarMapa(JSON.parse(JSON.stringify(pub.mapa))).errores,undefined);
  const mod=JSON.parse(JSON.stringify(pub.mapa)); mod.palcos[0].nombre='C';
  assert.match(api.validarMapa(mod).errores.join(' '),/publicada fue modificada/);
  const borrador=api.nuevaRevisionFisica(pub.mapa); assert.equal(borrador.revisionFisica.numero,2);
  assert.equal(api.validarMapa(borrador).errores,undefined);
});

test('fase 5: zona y nivel no dejan referencias colgantes; mesas mantienen su grupo', () => {
  const api=cargar(); let p=recintoFisico(api);
  const cambio=zonaDePrueba(api,p,['F3-1-1'],'general');
  assert.equal(cambio.identidadFisica['F3-1-1'].grupoId,undefined);
  assert.equal(cambio.identidadFisica['F3-1-1'].numeroGrupo,undefined);
  assert.equal(api.miembrosFisicos(cambio,'palco','palco1').length,2);
  const vacia=api.agregarEntidadFisica(p,'sector','General','n1','general').plano;
  assert.ok(api.usosDeZona(vacia,'general')>0); assert.ok(api.eliminarZona(vacia,'general').motivo);
  p=api.agregarNivel(p,'Superior'); p=api.agregarEntidadFisica(p,'palco','D','n2','luneta').plano;
  p=api.eliminarNivel(p,'n2'); assert.equal(p.palcos.length,1); assert.ok(p.entidadesRetiradas.includes('palco2'));
  const sala=api.generarPlano('mixta-ambos'); const mesas=api.planoDesdeSala('mixta-ambos',sala);
  const e=api.agregarEntidadFisica(mesas,'palco','Mesa','n1','mesas');
  assert.match(api.asignarPertenenciaFisica(e.plano,['M1-N1'],'palco',e.id).motivo,/mesa/);
  const cat=api.exportarLugaresDeMapa(api.mapaDesdePlano('Mesas',mesas,null));
  assert.equal(cat.errores,undefined); assert.ok(cat.catalogo.grupos.some((g)=>g.id==='M1'&&g.tipo==='mesa'));
});

test('fase 5: importacion rechaza referencias, numeros y entidades incoherentes; limpia campos ajenos', () => {
  const api=cargar(); const mapa=api.mapaDesdePlano('Validación',recintoFisico(api),null);
  const falla=(cambiar,patron)=>{ const m=JSON.parse(JSON.stringify(mapa)); cambiar(m); const r=api.validarMapa(m); assert.ok(r.errores); assert.match(r.errores.join(' '),patron); };
  falla(m=>m.identidadFisica['F1-1-1'].sectorId='ausente',/pertenencia/);
  falla(m=>m.identidadFisica['F1-1-1'].filaId='ausente',/pertenencia/);
  falla(m=>m.identidadFisica['F3-1-1'].grupoId='ausente',/pertenencia/);
  falla(m=>m.identidadFisica['F3-1-2'].numeroGrupo='1',/repetido en palco/);
  falla(m=>m.identidadFisica['F3-1-2'].numeroGrupo='',/palco inválido/);
  falla(m=>m.identidadFisica['F1-1-1'].numeroGrupo='8',/sin grupo/);
  falla(m=>m.identidadFisica['F3-1-1'].filaId='fila1',/también a una fila/);
  falla(m=>m.sectores[0].nivel='n2',/entidad física/);
  falla(m=>m.sectores[0].zona='general',/pertenencia/);
  falla(m=>m.sectores.push({...m.sectores[0]}),/entidad física/);
  falla(m=>m.sectores[1].nombre='Izquierdo',/nombre físico/);
  falla(m=>m.entidadesRetiradas=['sector1'],/retirada/);
  falla(m=>m.siguienteSector=0,/contador/);
  falla(m=>m.palcos=null,/lista física/);
  const limpio=JSON.parse(JSON.stringify(mapa)); limpio.sectores[0].precio=99; limpio.identidadFisica['F1-1-1'].precio=99; limpio.revisionFisica.precio=99;
  const r=api.validarMapa(limpio); assert.equal(r.errores,undefined);
  assert.equal('precio' in r.mapa.sectores[0],false); assert.equal('precio' in r.mapa.identidadFisica['F1-1-1'],false);
  assert.equal('precio' in r.mapa.revisionFisica,false);
});

test('fase 5: etiquetas iguales se distinguen por sector pero no por IDs de fila invisibles', () => {
  const api=cargar(); let p=recintoFisico(api); p=api.cambiarNumeracion(p,'oficial');
  p=api.editarEtiquetaOficial(p,'F1-1-1',{fila:'A',numero:'01'});
  p=api.editarEtiquetaOficial(p,'F2-1-1',{fila:'A',numero:'01'});
  assert.equal(p.motivo,undefined);
  assert.equal(api.exportarLugaresDeMapa(api.mapaDesdePlano('Sectores',p,null)).errores,undefined);
  const q=api.asignarPertenenciaFisica(p,['F1-1-1','F2-1-1'],'sector','');
  assert.match(api.validarMapa(api.mapaDesdePlano('Ambiguo',q,null)).errores.join(' '),/repetida/);
  const etiquetas = [
    {nivel:'n1',zona:'luneta',filaId:'fila1',fila:'A',numero:'01'},
    {nivel:'n1',zona:'luneta',fila:'A',numero:'01'},
  ];
  assert.equal(api.claveEtiquetaFisica(etiquetas[0]),api.claveEtiquetaFisica(etiquetas[1]));
});

test('fase 5: retirar y recrear butaca de palco no recupera pertenencia ni identidad', () => {
  const api=cargar(); let p=recintoFisico(api); const original=p.identidadFisica['F3-1-3'].id;
  p.bloquesFilas[2].ancho=2; api.generarPlano('mapa-en-blanco',p); p=api.sincronizarIdentidad(p);
  assert.ok(p.idsRetirados.includes(original)); assert.equal(api.miembrosFisicos(p,'palco','palco1').length,2);
  p.bloquesFilas[2].ancho=3; api.generarPlano('mapa-en-blanco',p); p=api.sincronizarIdentidad(p);
  assert.notEqual(p.identidadFisica['F3-1-3'].id,original); assert.equal(p.identidadFisica['F3-1-3'].grupoId,undefined);
  const registro=p.identidadFisica['F3-1-3'];
  p=api.asignarPertenenciaFisica(p,[registro.id],'palco','palco1');
  assert.equal(p.identidadFisica['F3-1-3'].id,registro.id);
  const exceso={...p,siguientePalco:1e6}; assert.match(api.agregarEntidadFisica(exceso,'palco','C','n1','luneta').motivo,/agotaron/);
  const lleno={...p,sectores:Array.from({length:1000},(_,i)=>({id:'sector'+(i+1),nombre:'Sector '+i,nivel:'n1',zona:'luneta'}))};
  assert.match(api.agregarEntidadFisica(lleno,'sector','Extra','n1','luneta').motivo,/límite/);
});

test('fase 4: tres niveles conservan seleccion, IDs, etiquetas repetidas entre pisos y revision canonica', () => {
  const api = cargar();
  let plano = lienzoLibre(api);
  plano = api.cambiarNumeracion(plano, 'oficial');
  const id1 = Object.values(plano.identidadFisica)[0].id;
  api.elegidas.add(id1);
  plano = api.agregarNivel(plano, 'Palcos');
  plano.bloquesFilas = [{ id: 'F2', tipo: 'filas', x: 4, y: 5, ancho: 5, filas: 1, giro: 0, zona: 'luneta' }];
  plano.siguienteBloque = 3;
  api.generarPlano('mapa-en-blanco', plano); plano = api.sincronizarIdentidad(plano);
  const id2 = Object.values(plano.identidadFisica).find((f) => f.nivel === 'n2').id;
  plano = api.cambiarNumeracion(plano, 'oficial');
  plano = api.editarEtiquetaOficial(plano, id1, { fila: 'A', numero: '01' });
  plano = api.editarEtiquetaOficial(plano, id2, { fila: 'A', numero: '01' });
  assert.equal(plano.motivo, undefined);
  api.elegidas.add(id2);
  plano = api.agregarNivel(plano, 'Galería');
  api.generarPlano('mapa-en-blanco', plano);
  assert.deepEqual(api.conciliarSeleccion(api.elegidas, api.butacas), { ausentes: [], noLibres: [] });
  assert.equal(api.butacasVisibles().length, 0);
  const mapa = api.mapaDesdePlano('Tres pisos', plano, null);
  const validado = api.validarMapa(mapa);
  assert.equal(validado.errores, undefined);
  const desconocidos = structuredClone(mapa);
  desconocidos.niveles[1].plano.zonas = [{id:'otra',nombre:'Otra'}];
  desconocidos.niveles[1].plano.revisionFisica = { estado:'publicada' };
  const limpio = api.validarMapa(desconocidos);
  assert.equal(limpio.errores, undefined);
  assert.equal('zonas' in limpio.mapa.niveles[1].plano, false);
  const exportacion = api.exportarLugaresDeMapa(mapa);
  assert.equal(exportacion.errores, undefined);
  assert.equal(exportacion.catalogo.niveles.length, 3);
  assert.equal(exportacion.catalogo.lugares.find((p) => p.local_place_id === id2).level.id, 'n2');
  const primero = api.cambiarNivelPlano(plano, 'n1');
  assert.equal(api.huellaRevision(api.mapaDesdePlano('Tres pisos', primero, null)), api.huellaRevision(mapa));
  const congelado = api.publicarRevisionFisica(mapa);
  assert.equal(congelado.errores, undefined);
  assert.equal(api.validarMapa(congelado.mapa).errores, undefined);
});

test('fase 4: recta diagonal y arco conservan correcciones relativas e identidad al regenerar', () => {
  const api = cargar();
  let plano = lienzoLibre(api);
  let sala = api.generarPlano('mapa-en-blanco', plano);
  const id = api.butacas.find((b) => b.claveDiseno === 'F1-1-2').id;
  plano = api.ajustarLugar(plano, sala, id, { dx: .15, dy: -.2, giro: 12 });
  assert.equal(plano.motivo, undefined);
  sala = api.generarPlano('mapa-en-blanco', plano);
  const antes = api.butacas.find((b) => b.id === id);
  assert.equal(antes.mira, 237);
  plano = api.cambiarGeometriaBloque(plano, sala, 'F1', { giro: 31, geometria: { tipo: 'arco', radio: 10, apertura: 110 } });
  assert.equal(plano.motivo, undefined);
  assert.deepEqual(plano.bloquesFilas[0].ajustes['1-2'], { id, dx:.15, dy:-.2, giro:12 });
  api.generarPlano('mapa-en-blanco', plano);
  const geo = api.geometriaBloqueFilas(plano.bloquesFilas[0]);
  const sin = api.geometriaBloqueFilas({ ...plano.bloquesFilas[0], ajustes: {} });
  const diferencia = geo.lugares[1].mira - sin.lugares[1].mira;
  assert.ok(Math.abs(diferencia - 12) < 1e-7);
  const correccion = api.rotarPunto(.15,-.2,31);
  assert.ok(Math.abs((geo.lugares[1].dx-geo.lugares[0].dx)-(sin.lugares[1].dx-sin.lugares[0].dx)-correccion.x)<1e-7);
  assert.ok(Math.abs((geo.lugares[1].dy-geo.lugares[0].dy)-(sin.lugares[1].dy-sin.lugares[0].dy)-correccion.y)<1e-7);
  const mapa = api.mapaDesdePlano('Curvo', plano, null);
  assert.equal(api.validarMapa(mapa).errores, undefined);
  const despues = api.butacas.find((b) => b.id === id);
  assert.ok(Number.isFinite(despues.x) && !Number.isInteger(despues.x));
  assert.equal(despues.zona, antes.zona);
  const copia = api.duplicarPieza(plano, api.generarPlano('mapa-en-blanco', plano), 'F1');
  assert.equal(copia.motivo, undefined);
  const bloqueCopia = copia.bloquesFilas.at(-1);
  assert.ok(bloqueCopia.ajustes['1-2']);
  assert.notEqual(bloqueCopia.ajustes['1-2'].id, id);
  assert.equal(api.validarMapa(api.mapaDesdePlano('Copia curva', copia, null)).errores, undefined);
});

test('fase 4: orientar hacia escenario o manualmente no altera geometria ni etiquetas', () => {
  const api=cargar();
  let plano=lienzoLibre(api);
  plano.escenario={x:12,y:0,ancho:4,alto:2};
  let sala=api.generarPlano('mapa-en-blanco',plano);
  const posiciones=api.butacas.map(({id,x,y})=>({id,x,y}));
  plano=api.cambiarGeometriaBloque(plano,sala,'F1',{geometria:{orientacion:'escenario'}});
  sala=api.generarPlano('mapa-en-blanco',plano);
  assert.deepEqual(api.butacas.map(({id,x,y})=>({id,x,y})),posiciones);
  for(const b of api.butacas) {
    const esperado=api.normalizarAngulo(api.MIRA_ESCENARIO+Math.atan2(14-b.x-.5,b.y+.5-1)*180/Math.PI);
    assert.ok(Math.abs(b.mira-esperado)<1e-7);
  }
  plano=api.cambiarGeometriaBloque(plano,sala,'F1',{geometria:{orientacion:'manual',anguloButacas:23}});
  api.generarPlano('mapa-en-blanco',plano);
  assert.ok(api.butacas.every(b=>b.mira===248));
});

test('fase 4: el arco respeta radio, apertura y filas concentricas', () => {
  const api=cargar();
  const g=api.geometriaBloqueFilas({ancho:5,filas:2,giro:0,geometria:{...api.geometriaInicial(),tipo:'arco',radio:10,apertura:90}});
  assert.ok(Math.abs(g.lugares[4].dx-g.lugares[0].dx-20*Math.sin(Math.PI/4))<1e-7);
  assert.ok(Math.abs(g.lugares[7].dy-g.lugares[2].dy-1.5)<1e-7);
  assert.equal(g.lugares[0].mira,225);
  assert.equal(g.lugares[4].mira,135);
});

test('fase 4: teclado sigue fila curva aunque la siguiente coordenada retroceda', () => {
  const api=cargar();
  const origen={id:'a',nivel:'n1',bloque:'F1',filaLocal:0,numeroLocal:3,libre:true,x:10,y:4};
  const siguiente={...origen,id:'b',numeroLocal:4,x:9,y:5};
  const otro={...origen,id:'c',filaLocal:1,x:10,y:6};
  const oculto={...origen,id:'d',nivel:'n2',numeroLocal:4,x:10.1};
  assert.equal(api.vecinoDeLugar([origen,oculto,siguiente,otro],origen,1,0)?.id,'b');
  assert.equal(api.vecinoDeLugar([origen,oculto,siguiente,otro],origen,0,1)?.id,'c');
});

test('fase 4: colisiones fraccionarias y autocruces se rechazan sin modificar el plano', () => {
  const api = cargar();
  const plano = lienzoLibre(api);
  const sala = api.generarPlano('mapa-en-blanco', plano);
  const p = plano.bloquesFilas[0];
  const id = 'F1-1-2';
  assert.match(api.ajustarLugar(plano, sala, id, { dx:-1.5,dy:0,giro:0 }).motivo, /solapan/);
  assert.equal(plano.bloquesFilas[0].ajustes, undefined);
  const m = new Map();
  api.ocuparRectangulo(m, { x: 2.1, y: 3.2, ancho:1, alto:1 }, 'asiento');
  assert.equal(api.choqueDeRectangulo(m, { x:2.9,y:3.2,ancho:1,alto:1 }), 'asiento');
  assert.equal(api.choqueDeRectangulo(m, { x:3.1,y:3.2,ancho:1,alto:1 }), null);
  assert.match(api.cambiarGeometriaBloque(plano,sala,p.id,{x:39.9}).motivo,/sale/);
  assert.match(api.cambiarGeometriaBloque(plano,sala,p.id,{geometria:{radio:NaN}}).motivo,/inválida/);
});

test('fase 4: regiones independientes transforman sus bloques y conservan pertenencias', () => {
  const api = cargar();
  let plano = lienzoLibre(api);
  plano = api.agregarRegion(plano,'Lateral izquierdo');
  plano = api.agregarRegion(plano,'Lateral derecho');
  plano.bloquesFilas[0].region = 'region1';
  const sala = api.generarPlano('mapa-en-blanco',plano);
  const antes = api.butacas.map((b) => ({id:b.id,x:b.x,y:b.y}));
  const identidad = JSON.stringify(plano.identidadFisica);
  const nuevo = api.cambiarRegion(plano,sala,'region1',{x:3,y:2,giro:15,ancho:9});
  assert.equal(nuevo.motivo,undefined);
  assert.equal(nuevo.bloquesFilas[0].giro,60);
  assert.equal(JSON.stringify(nuevo.identidadFisica),identidad);
  assert.equal(nuevo.regionesLibres[1].x,1);
  api.generarPlano('mapa-en-blanco',nuevo);
  for (const b of api.butacas) {
    const origen = antes.find((a) => a.id === b.id);
    const esperado = api.rotarPunto(origen.x - 1, origen.y, 15);
    assert.ok(Math.abs(b.x - esperado.x - 3)<1e-7);
    assert.ok(Math.abs(b.y - esperado.y - 2)<1e-7);
  }
  assert.match(api.cambiarRegion(plano,sala,'region1',{x:40}).motivo,/sale/);
  const limpio = api.eliminarRegion(nuevo,'region1');
  assert.equal(limpio.bloquesFilas.length,1);
  assert.equal(limpio.bloquesFilas[0].region,undefined);
  assert.equal(api.validarMapa(api.mapaDesdePlano('Asimétrico',nuevo,null)).errores,undefined);
});

test('fase 4: retirar lugares y niveles no restaura correcciones ni reutiliza IDs', () => {
  const api = cargar();
  let plano = lienzoLibre(api);
  let sala = api.generarPlano('mapa-en-blanco',plano);
  const id = 'F1-2-5';
  plano = api.ajustarLugar(plano,sala,id,{dx:.2,dy:0,giro:5});
  plano.bloquesFilas[0].ancho = 4;
  api.generarPlano('mapa-en-blanco',plano); plano = api.sincronizarIdentidad(plano);
  assert.ok(plano.idsRetirados.includes(id));
  assert.equal(plano.bloquesFilas[0].ajustes['2-5'],undefined);
  plano.bloquesFilas[0].ancho = 5;
  api.generarPlano('mapa-en-blanco',plano); plano = api.sincronizarIdentidad(plano);
  assert.notEqual(plano.identidadFisica[id].id,id);
  plano = api.agregarNivel(plano,'Temporal');
  plano.bloquesFilas=[{id:'F2',tipo:'filas',x:3,y:4,ancho:2,filas:1,giro:0}];
  plano.siguienteBloque=3;
  api.generarPlano('mapa-en-blanco',plano); plano = api.sincronizarIdentidad(plano);
  plano = api.eliminarNivel(plano,'n2');
  api.generarPlano('mapa-en-blanco',plano); plano = api.sincronizarIdentidad(plano);
  assert.ok(plano.idsRetirados.includes('F2-1-1'));
  plano = api.agregarNivel(plano,'Otro');
  assert.equal(plano.nivelEnEdicion,'n3');
});

test('fase 4: importar rechaza pisos, pertenencias, geometria y ajustes incoherentes', () => {
  const api=cargar();
  const plano=lienzoLibre(api);
  const mapa=api.mapaDesdePlano('Bueno',plano,null);
  const con=(cambio)=>{const m=structuredClone(mapa); cambio(m); return api.validarMapa(m).errores || [];};
  assert.match(con((m)=>m.niveles.push({...m.niveles[0],nombre:'Duplicado',plano:{}})).join(' '),/nivel inválido/);
  assert.match(con((m)=>m.identidadFisica['F1-1-1'].nivel='n99').join(' '),/inventario/);
  assert.match(con((m)=>m.bloquesFilas[0].geometria.radio=-1).join(' '),/geometría/);
  assert.match(con((m)=>m.bloquesFilas[0].region='noexiste').join(' '),/región desconocida/);
  assert.match(con((m)=>m.bloquesFilas[0].ajustes={'1-1':{id:'retirado',dx:0,dy:0,giro:0}}).join(' '),/corrección/);
  assert.equal(api.renombrarNivel(plano,'n1','').motivo,'nombre de nivel inválido o repetido');
  assert.match(api.eliminarNivel(plano,'n1').motivo,/al menos/);
});

test('fase 3: mover conserva zona fisica y reasignar cambia solo los lugares pedidos', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const movido = api.cambiarZonaBanda(plano, 'mesas', 'luneta');
  movido.mesas[0].y += 1;
  api.generarPlano('mixta-ambos', movido);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'mesas');
  const nuevo = zonaDePrueba(api, movido, ['M1-N1'], 'general');
  api.generarPlano('mixta-ambos', nuevo);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'general');
  assert.equal(api.butacas.find((b) => b.id === 'M1-N2').zona, 'mesas');
  assert.equal(plano.identidadFisica['M1-N1'].zona, 'mesas');
  const propia = api.cambiarZonaDePiezas(movido, ['M1'], 'general');
  api.generarPlano('mixta-ambos', propia);
  const heredada = api.cambiarZonaDePiezas(propia, ['M1'], '');
  api.generarPlano('mixta-ambos', heredada);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'luneta');
});

test('fase 3: retirar y volver a ampliar no reutiliza ID ni bloqueo', () => {
  const api = cargar();
  let { plano } = planoDe(api, 'mixta-ambos');
  plano.bloqueadas.push('M1-N2');
  plano.mesas[0].largo = 1;
  api.generarPlano('mixta-ambos', plano);
  plano = api.sincronizarIdentidad(plano);
  assert.ok(plano.idsRetirados.includes('M1-N2'));
  plano.mesas[0].largo = 2;
  api.generarPlano('mixta-ambos', plano);
  plano = api.sincronizarIdentidad(plano);
  api.generarPlano('mixta-ambos', plano);
  const nuevo = api.butacas.find((b) => b.claveDiseno === 'M1-N2');
  assert.notEqual(nuevo.id, 'M1-N2');
  assert.equal(nuevo.estado, 'libre');
  assert.equal(api.butacas.find((b) => b.claveDiseno === 'M1-N1').id, 'M1-N1');
  const mapa = api.mapaDesdePlano('Retirados', plano, null);
  const leido = api.validarMapa(JSON.parse(JSON.stringify(mapa)));
  assert.equal(leido.errores, undefined);
  assert.deepEqual(leido.mapa.idsRetirados, plano.idsRetirados);
  assert.equal(leido.mapa.identidadFisica['M1-N2'].id, nuevo.id);
  api.generarPlano({ ...api.TIPOS_DE_SALA['mixta-ambos'], mesasOcupadas: { M1: ['N2'] } }, plano);
  assert.equal(api.butacas.find((b) => b.id === nuevo.id).estado, 'libre');
  plano.bloqueadas.push(nuevo.id);
  const sala = api.generarPlano('mixta-ambos', plano);
  const copia = api.duplicarPieza(plano, sala, 'M1');
  const idCopia = copia.identidadFisica['M7-N2'].id;
  assert.notEqual(idCopia, nuevo.id);
  assert.ok(copia.bloqueadas.includes(idCopia));
});

test('fase 3: etiquetas oficiales sobreviven a giro y guardado; duplicar exige numerar nuevos lugares', () => {
  const api = cargar();
  let { plano, sala } = planoDe(api, 'mixta-ambos');
  plano = api.cambiarNumeracion(plano, 'oficial');
  plano = api.editarEtiquetaOficial(plano, 'M1-N1', { fila: 'B', numero: '03' });
  assert.equal(plano.motivo, undefined);
  assert.equal(plano.identidadFisica['M1-N2'].mesa, 'B');
  plano.mesas[0].giro = 180;
  api.generarPlano('mixta-ambos', plano);
  const lugar = api.butacas.find((b) => b.id === 'M1-N1');
  assert.deepEqual([lugar.numeroMesa, lugar.numero], ['B', '03']);
  const salida = api.validarMapa(api.mapaDesdePlano('Oficial', plano, null));
  assert.equal(salida.errores, undefined);
  api.generarPlano(api.definicionDeMapa(salida.mapa));
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').numero, '03');
  sala = api.generarPlano('mixta-ambos', plano);
  const copia = api.duplicarPieza(plano, sala, 'M1');
  api.generarPlano('mixta-ambos', copia);
  const exportacion = api.exportarLugaresDeMapa(api.mapaDesdePlano('Copia', copia, null));
  assert.match((exportacion.errores || []).join(' '), /etiqueta oficial al lugar nuevo/);
});

test('fase 3: numeracion parcial de mesa conserva su etiqueta y rechaza contradicciones al importar', () => {
  const api = cargar();
  let { plano, sala } = planoDe(api, 'mixta-ambos');
  plano = api.cambiarNumeracion(plano, 'oficial');
  sala = api.generarPlano('mixta-ambos', plano);
  plano = api.duplicarPieza(plano, sala, 'M1');
  api.generarPlano('mixta-ambos', plano);
  plano = api.sincronizarIdentidad(plano);
  const idMesa = plano.mesas.at(-1).id;
  const lugar = api.butacas.find((b) => b.grupo?.id === idMesa);
  plano = api.editarEtiquetaOficial(plano, lugar.id, { fila: 'Palco B', numero: '01' });
  const mapa = api.mapaDesdePlano('Parcial', plano, null);
  const resultado = api.validarMapa(mapa);
  assert.equal(resultado.errores, undefined);
  api.generarPlano(api.definicionDeMapa(resultado.mapa));
  assert.ok(api.butacas.filter((b) => b.grupo?.id === idMesa).every((b) => b.numeroMesa === 'Palco B'));
  assert.match(api.exportarLugaresDeMapa(resultado.mapa).errores.join(' '), /etiqueta oficial al lugar nuevo/);
  const clave = Object.keys(mapa.identidadFisica).find((k) => k.startsWith(idMesa + '-') && mapa.identidadFisica[k].id !== lugar.id);
  mapa.identidadFisica[clave].mesa = 'Otra mesa';
  assert.match((api.validarMapa(mapa).errores || []).join(' '), /contradictorias/);
});

test('fase 3: etiquetas duplicadas y controles se rechazan sin modificar el original', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const oficial = api.cambiarNumeracion(plano, 'oficial');
  const antes = JSON.stringify(oficial);
  assert.match(api.editarEtiquetaOficial(oficial, 'luneta-A2', { fila: 'a', numero: '1' }).motivo, /otro lugar/);
  assert.match(api.editarEtiquetaOficial(oficial, 'luneta-A2', { fila: 'A', numero: '\n' }).motivo, /etiquetas/);
  assert.equal(JSON.stringify(oficial), antes);
  assert.match(api.editarEtiquetaOficial(plano, 'luneta-A2', { fila: 'A', numero: '5' }).motivo, /activa/);
});

test('fase 3: revision congelada verifica integridad y nuevo borrador conserva identidades', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const publicado = api.publicarRevisionFisica(api.mapaDesdePlano('Revision', plano, null));
  assert.equal(publicado.errores, undefined);
  assert.equal(publicado.mapa.revisionFisica.estado, 'publicada');
  assert.equal(api.validarMapa(JSON.parse(JSON.stringify(publicado.mapa))).errores, undefined);
  assert.equal(publicado.catalogo.revision.huella, publicado.mapa.revisionFisica.huella);
  const alterado = JSON.parse(JSON.stringify(publicado.mapa));
  alterado.zonas[0].nombre = 'Alterada';
  assert.match((api.validarMapa(alterado).errores || []).join(' '), /publicada fue modificada/);
  const otraRevision = JSON.parse(JSON.stringify(publicado.mapa));
  otraRevision.revisionFisica.numero++;
  assert.match((api.validarMapa(otraRevision).errores || []).join(' '), /publicada fue modificada/);
  const borrador = api.nuevaRevisionFisica(publicado.mapa);
  assert.equal(borrador.revisionFisica.numero, 2);
  assert.equal(borrador.revisionFisica.estado, 'borrador');
  assert.equal(borrador.revisionFisica.huella, undefined);
  assert.deepEqual(borrador.identidadFisica, publicado.mapa.identidadFisica);
  assert.equal(publicado.mapa.revisionFisica.numero, 1);
});

test('fase 3: inventario importado no admite IDs retirados, registros ausentes ni zonas desconocidas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const mapa = api.mapaDesdePlano('Inventario', plano, null);
  const probar = (mutar) => { const m = JSON.parse(JSON.stringify(mapa)); mutar(m); return api.validarMapa(m).errores?.join(' '); };
  assert.match(probar((m) => { m.idsRetirados = ['luneta-A1']; }), /retirado/);
  assert.match(probar((m) => { delete m.identidadFisica['luneta-A1']; }), /no coincide/);
  assert.match(probar((m) => { m.identidadFisica['luneta-A1'].zona = 'desconocida'; }), /identidad física inválida/);
  assert.match(probar((m) => { m.identidadFisica['luneta-A2'].id = 'luneta-A1'; }), /repetido/);
  assert.match(probar((m) => { m.revisionFisica.numero = 0; }), /revisión física/);
});

test('fase 3: deshacer restaura lugares pero una accion nueva no reutiliza los descartados', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const copia = api.duplicarPieza(plano, sala, 'M1');
  const restaurado = api.conciliarIdentidadAlRestaurar(copia, plano);
  assert.ok(restaurado.idsRetirados.includes('M7-N1'));
  assert.equal(restaurado.siguiente, 8);
  api.generarPlano('mixta-ambos', restaurado);
  const otra = api.duplicarPieza(restaurado, sala, 'M1');
  assert.equal(otra.mesas.at(-1).id, 'M8');
  const rehacer = api.conciliarIdentidadAlRestaurar(restaurado, copia);
  assert.ok(rehacer.identidadFisica['M7-N1']);
  assert.ok(!rehacer.idsRetirados.includes('M7-N1'));
});

test('fase 3: reasignar por area modifica pertenencias materializadas sin mover ni renombrar IDs', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const antes = api.butacas.find((b) => b.id === 'luneta-A1');
  const resultado = api.asignarZonaEnArea(plano, api.butacas, api.areaDeCeldas({ x: antes.x, y: antes.y }, { x: antes.x, y: antes.y }), 'general');
  api.generarPlano('mixta-ambos', resultado.plano);
  const despues = api.butacas.find((b) => b.id === antes.id);
  assert.deepEqual([despues.id, despues.x, despues.y, despues.zona], [antes.id, antes.x, antes.y, 'general']);
  assert.equal(api.butacas.find((b) => b.id === 'luneta-A2').zona, 'luneta');
});

test('rendimiento: una sola ocupacion para 300 mesas, con el mismo primer choque', () => {
  const a = new Function(fuente + `
    const calcular = celdasOcupadas;
    let veces = 0;
    celdasOcupadas = (...args) => { veces++; return calcular(...args); };
    return { generarPlano, primeraPiezaQueNoCabe, ESTILOS, veces: () => veces };`)();
  const mesas = Array.from({length: 300}, (_, i) => ({
    id: 'M' + (i + 1), ...a.ESTILOS.lados, giro: 0, x: 1 + i % 15 * 4, y: Math.floor(i / 15) * 4,
  }));
  const plano = { distribucion: {bloques: [60], pasillos: []}, escenario: null,
    bandas: [{id: 'pista', tipo: 'mesas', alto: 80}], mesas };
  assert.equal(a.primeraPiezaQueNoCabe(a.generarPlano(plano)), null);
  assert.equal(a.veces(), 1);
  mesas[299].x = mesas[298].x;
  const choque = a.primeraPiezaQueNoCabe(a.generarPlano(plano));
  assert.equal(choque.pieza.id, 'M299');
  assert.match(choque.motivo, /choca con Mesa 300/i);
  assert.equal(a.veces(), 2);
  assert.equal(a.primeraPiezaQueNoCabe(a.generarPlano({...plano, mesas: []})), null);
  assert.equal(a.veces(), 2);
});

test('rendimiento: huellas fraccionarias ignoran solo su propia pieza y se comparten entre celdas', () => {
  const a = cargar();
  const indice = new Map();
  const r = {x: 1.5, y: 2, ancho: 1, alto: 1};
  a.ocuparRectangulo(indice, r, 'primera', 'B1');
  const [izquierda, derecha] = indice.huellas.values();
  assert.equal(izquierda[0], derecha[0]);
  a.ocuparRectangulo(indice, {...r, x: 2.4}, 'segunda', 'B2');
  assert.equal(a.choqueDeRectangulo(indice, r), 'primera');
  assert.equal(a.choqueDeRectangulo(indice, r, 'B1'), 'segunda');
  assert.equal(a.choqueDeRectangulo(indice, {...r, x: 1.3}, 'B1'), null);
  assert.equal(a.choqueDeRectangulo(indice, {...r, x: 1.3}, 'B2'), 'primera');
  const sala = {ancho: 12, filas: {min: 0, max: 10}};
  const bloque = {id: 'B1', tipo: 'filas', ancho: 1, filas: 1, x: 1, y: 2, giro: 0,
    geometria: {tipo: 'recta', separacion: 1, separacionFilas: 1}};
  assert.equal(a.motivoNoCabe(sala, indice, bloque, 'B1'), null);
  assert.match(a.motivoNoCabe(sala, indice, bloque, 'B2'), /primera/);
});

test('rendimiento: numerar solo las zonas del nivel afectado e identificar las etiquetas que cambian', () => {
  const a = cargar();
  a.generarPlano('mixta-ambos');
  const visibles = a.butacas.slice();
  const otra = visibles.find(b => b.zona === 'general');
  otra.fila = 'reservada';
  const primera = visibles.find(b => b.id === 'luneta-A1');
  a.butacas.unshift({...primera, x: 0, fila: 'otro nivel'});
  primera.seccion = 'anterior';
  const cambios = new Set();
  a.numerarFilas(visibles, new Set(['luneta']), cambios);
  assert.deepEqual([...cambios], [primera]);
  assert.equal(primera.seccion, 'Luneta');
  assert.equal(otra.fila, 'reservada');
  assert.equal(a.butacas[0].fila, 'otro nivel');
  assert.equal(a.muebles.find(m => m.tipo === 'rotulo' && m.banda === primera.banda).texto, 'A');
});

test('rendimiento: pintar por clave verifica el ID reemplazado y conserva las fichas originales', () => {
  const a = cargar();
  const plano = a.planoDesdeSala('mixta-ambos', a.generarPlano('mixta-ambos'));
  plano.identidadFisica['luneta-A1'].id = 'L200';
  const original = JSON.stringify(plano);
  for (const clave of ['luneta-A1', 'luneta-A2', undefined]) {
    const nuevo = a.asignarZonaAsiento(plano, 'L200', 'general', 'luneta', clave);
    assert.equal(nuevo.identidadFisica['luneta-A1'].zona, 'general');
    assert.equal(nuevo.identidadFisica['luneta-A2'].zona, 'luneta');
    nuevo.identidadFisica['luneta-A2'].fila = 'otra';
    assert.equal(JSON.stringify(plano), original);
  }
});

test('rendimiento: veinte lotes crecientes conservan el inventario y sus pasos de deshacer', () => {
  const a = cargar();
  const inventario = Object.fromEntries(Array.from({length:18720}, (_, i) =>
    ['lugar-' + i, {id:'lugar-' + i, zona:'luneta', nivel:'n1'}]));
  const excepciones = {};
  const foto = () => {
    const plano = JSON.stringify({zonasDeAsiento:excepciones, identidadFisica:inventario});
    return {plano, firma:plano};
  };
  const inicial = foto();
  const almacen = a.almacenDeHistorial();
  const bloques = almacen.guardar(inicial);
  assert.ok(bloques.plano.length < 1000, 'evitar una referencia adicional por lugar y estado');
  almacen.liberar(bloques);
  assert.equal(almacen.bytes(), 0);
  const h = a.crearHistorial(inicial);
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 10; j++) {
      const id = 'lugar-' + (i * 10 + j);
      inventario[id].zona = excepciones[id] = 'general';
    }
    h.registrar(foto());
  }
  assert.equal(h.medidas().estados, 21);
  assert.ok(h.medidas().bytes < a.HISTORIAL_BYTES_MAXIMOS);
  let estado;
  for (let i = 0; i < 20; i++) estado = h.deshacer();
  assert.deepEqual(estado, inicial);
});

test('rendimiento: el historial comparte texto exacto y libera las ramas descartadas', () => {
  const a = cargar();
  const texto = JSON.stringify(Array.from({length: 2400}, (_, i) => ({id:'lugar-' + i, zona:'Luneta 🎶'})));
  const foto = n => ({plano: n + texto, firma: 'firma' + n + texto});
  const h = a.crearHistorial(foto(0));
  for (let n = 1; n <= 60; n++) h.registrar(foto(n));
  assert.equal(h.medidas().estados, 51);
  assert.ok(h.medidas().bytes < texto.length * 12);
  h.marcarGuardado();
  const referencia = a.crearHistorial(foto(10));
  for (let n = 11; n <= 60; n++) referencia.registrar(foto(n));
  referencia.marcarGuardado();
  assert.deepEqual(h.medidas(), referencia.medidas(), 'se liberan los tramos de los diez estados expulsados');
  for (let n = 59; n >= 10; n--) assert.deepEqual(h.deshacer(), foto(n));
  assert.equal(h.deshacer(), null);
  for (let n = 11; n <= 60; n++) assert.deepEqual(h.rehacer(), foto(n));
  assert.equal(h.tieneCambios(), false);
  h.deshacer();
  assert.equal(h.registrar(foto(59)), false);
  h.registrar(foto(61));
  assert.equal(h.rehacer(), null);
  assert.equal(h.tieneCambios(), true);
  const corto = a.crearHistorial({plano:null, firma:'base'});
  const antes = corto.medidas().bytes;
  corto.actualizarActual({plano:'x'.repeat(90000), firma:texto});
  assert.ok(corto.medidas().bytes > texto.length * 2);
  corto.actualizarActual({plano:null, firma:'base'});
  assert.equal(corto.medidas().bytes, antes);
  corto.registrar(foto(1));
  corto.deshacer();
  corto.registrar({plano:null, firma:'otro'});
  assert.equal(corto.medidas().bytes, antes + 8);
});

test('historial: deshacer, rehacer y cambios respecto al guardado', () => {
  const { crearHistorial } = cargar();
  const estado = (n) => ({ plano: String(n), firma: String(n) });
  const h = crearHistorial(estado(0));
  assert.equal(h.tieneCambios(), false);
  assert.equal(h.registrar(estado(0)), false);
  assert.equal(h.registrar(estado(1)), true);
  assert.equal(h.tieneCambios(), true);
  h.marcarGuardado();
  assert.equal(h.tieneCambios(), false);
  h.registrar(estado(2));
  assert.equal(h.deshacer().plano, '1');
  assert.equal(h.tieneCambios(), false);
  assert.equal(h.rehacer().plano, '2');
  assert.equal(h.tieneCambios(), true);
});

test('historial: una edición tras deshacer descarta el rehacer y respeta el límite', () => {
  const { crearHistorial } = cargar();
  const estado = (n) => ({ plano: String(n), firma: String(n) });
  const h = crearHistorial(estado(0), 3);
  h.registrar(estado(1));
  h.registrar(estado(2));
  assert.equal(h.deshacer().plano, '1');
  h.registrar(estado(3));
  assert.equal(h.puedeRehacer(), false);
  h.registrar(estado(4));
  assert.equal(h.deshacer().plano, '3');
  assert.equal(h.deshacer().plano, '1');
  assert.equal(h.puedeDeshacer(), false);
});

test('historial: presupuesto de texto incluye guardado y conserva el limite exacto', () => {
  const api = cargar();
  const estado = (n) => ({ plano: 'x'.repeat(9), firma: String(n) });
  const h = api.crearHistorial(estado(0), 51, 62);
  h.registrar(estado(1)); h.registrar(estado(2));
  assert.deepEqual(h.medidas(), { estados: 3, bytes: 62, maximo: 51, maxBytes: 62, excedido: false });
  h.registrar(estado(3));
  assert.equal(h.medidas().bytes, 62);
  assert.equal(h.deshacer().firma, '2');
  assert.equal(h.deshacer().firma, '1');
  assert.equal(h.deshacer(), null);
  assert.equal(h.tieneCambios(), true); // el guardado retirado no se convierte en otro estado
  h.marcarGuardado();
  assert.equal(h.tieneCambios(), false);
  h.registrar(estado(4));
  assert.equal(h.puedeRehacer(), false);
  assert.equal(h.medidas().bytes, 42);
  assert.equal(h.deshacer().firma, '1');
  assert.equal(h.tieneCambios(), false);
});

test('historial: actualizar en medio retira extremos sin perder actual ni saltar el rehacer', () => {
  const { crearHistorial } = cargar();
  const e = (firma, largo = 9) => ({ plano: 'x'.repeat(largo), firma });
  const h = crearHistorial(e('0'), 51, 82);
  h.registrar(e('1')); h.registrar(e('2')); h.registrar(e('3'));
  h.deshacer(); h.deshacer();
  const actual = e('A', 29);
  h.actualizarActual(actual);
  assert.equal(h.medidas().bytes, 82);
  assert.equal(h.medidas().estados, 2);
  assert.equal(h.puedeDeshacer(), false);
  assert.equal(h.rehacer().firma, '2'); // se retira 3, el futuro mas lejano
  assert.equal(h.deshacer(), actual);
  const masGrande = e('B', 39);
  h.actualizarActual(masGrande);
  assert.equal(h.medidas().bytes, 82);
  assert.equal(h.medidas().estados, 1);
  assert.equal(h.puedeRehacer(), false);
  assert.equal(h.puedeDeshacer(), false);
});

test('historial: un actual grande sobrevive y la memoria liberada se recupera', () => {
  const { crearHistorial, bytesDeEstadoHistorial } = cargar();
  const inicial = { plano: null, firma: '0' };
  const h = crearHistorial(inicial, 51, 50);
  const grande = { plano: 'x'.repeat(100), firma: '1' };
  assert.equal(bytesDeEstadoHistorial(inicial), 2);
  h.registrar(grande);
  assert.deepEqual(h.medidas(), { estados: 1, bytes: 204, maximo: 51, maxBytes: 50, excedido: true });
  assert.equal(h.registrar({ ...grande }), false);
  assert.equal(h.puedeDeshacer(), false);
  h.registrar({ plano: '2', firma: '2' });
  assert.equal(h.medidas().bytes, 6);
  assert.equal(h.medidas().excedido, false);
  h.registrar(inicial);
  assert.equal(h.tieneCambios(), false);
  h.marcarGuardado();
  assert.equal(h.medidas().bytes, 8);
});

test('historial: guardar una firma larga cuenta su referencia y conserva el actual', () => {
  const { crearHistorial } = cargar();
  const h = crearHistorial({ plano: null, firma: '0' }, 51, 62);
  h.registrar({ plano: null, firma: 'x'.repeat(20) });
  assert.equal(h.medidas().estados, 2);
  h.marcarGuardado();
  assert.deepEqual(h.medidas(), { estados: 1, bytes: 80, maximo: 51, maxBytes: 62, excedido: true });
  assert.equal(h.tieneCambios(), false);
});

test('fuentes puras: la entrega conserva el orden de responsabilidades y una sola marca DOM', () => {
  const nombres = ['modelo', 'mapas', 'operaciones-plano', 'historial', 'eventos', 'exploracion'];
  let posicion = -1;
  for (const nombre of nombres) {
    const texto = readFileSync(new URL('./src/' + nombre + '.js', import.meta.url), 'utf8');
    const siguiente = html.indexOf(texto, posicion + 1);
    assert.ok(siguiente > posicion, nombre + ' ausente o fuera de orden');
    posicion = siguiente;
  }
  assert.equal(html.split('// === Fin de la parte sin DOM').length, 2);
});

test('la API de las pruebas se escanea sola, sin lista que mantener', () => {
  assert.equal(new Set(declarados).size, declarados.length, 'hay nombres repetidos en el escaneo');
  const api = cargar();
  assert.equal(Object.keys(api).length, declarados.length);
  // Una muestra de cada tramo del script, para que un escaneo a medias no pase por bueno.
  for (const nombre of ['rejillaDeBloques', 'generarPlano', 'geometriaMesa', 'disponerBandas',
                        'validarMapa', 'listaDeMapa', 'marcarVenta', 'recorrerArea', 'zonaNueva',
                        'conciliarSeleccion']) {
    assert.equal(typeof api[nombre], 'function', nombre + ' no salio en el escaneo');
  }
});

const DISPOSICIONES = ['ninguno', 'izquierda', 'derecha', 'ambos'];
const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test('columnas de pasillo de la sala de ejemplo', () => {
  const api = cargar();
  const { ANCHO_SALA } = api;
  const esperado = { ninguno: [], izquierda: [5], derecha: [10], ambos: [5, 10] };
  for (const pasillos of DISPOSICIONES) {
    const { columnas } = rejillaDePrueba(api, { ancho: ANCHO_SALA, pasillos });
    const vacias = rango(1, ANCHO_SALA).filter((c) => !columnas.includes(c));
    assert.deepEqual(vacias, esperado[pasillos], pasillos);
  }
});

test('aforo de la sala de ejemplo (tabla del README)', () => {
  const { generarPlano, butacas } = cargar();
  const esperado = { ninguno: [14, 94], izquierda: [13, 89], derecha: [13, 89], ambos: [12, 84] };
  for (const pasillos of DISPOSICIONES) {
    const sala = generarPlano('mixta-' + pasillos);
    assert.deepEqual([sala.columnas.length, butacas.length], esperado[pasillos], pasillos);
  }
});

test('la rejilla es valida para cualquier ancho', () => {
  const api = cargar();
  for (let ancho = 6; ancho <= 40; ancho++) {
    for (const pasillos of DISPOSICIONES) {
      const { bloques, columnas } = rejillaDePrueba(api, { ancho, pasillos });
      const caso = `${pasillos}, ancho ${ancho}`;
      assert.equal(columnas.length, ancho - (bloques.length - 1), caso);
      assert.ok(columnas.every((c, i) => c >= 1 && c <= ancho && (i === 0 || c > columnas[i - 1])), caso);
      // Dentro de un bloque las columnas son contiguas; entre bloques hay exactamente un hueco.
      bloques.forEach((b, i) => {
        assert.ok(b.every((c, k) => k === 0 || c === b[k - 1] + 1), caso);
        if (i) assert.equal(b[0], bloques[i - 1].at(-1) + 2, caso);
      });
    }
  }
});

test('disposicion desconocida lanza error', () => {
  const api = cargar();
  assert.throws(() => rejillaDePrueba(api, { ancho: 14, pasillos: 'centro' }), /Disposicion desconocida/);
});

test('las mesas caben en su bloque, no cruzan pasillos y no se solapan', () => {
  const api = cargar();
  const { repartirMesas } = api;
  for (let ancho = 6; ancho <= 40; ancho++) {
    for (const pasillos of DISPOSICIONES) {
      const sala = rejillaDePrueba(api, { ancho, pasillos });
      for (let cuantas = 0; cuantas <= 12; cuantas++) {
        const caso = `${pasillos}, ancho ${ancho}, ${cuantas} mesas`;
        const arranques = repartirMesas(sala, cuantas);
        const capacidad = sala.bloques.reduce((s, b) => s + Math.floor(b.length / 2), 0);
        assert.equal(arranques.length, Math.min(cuantas, capacidad), caso);
        const ocupadas = new Set();
        for (const x of arranques) {
          assert.ok(sala.bloques.some((b) => b.includes(x) && b.includes(x + 1)), caso + `: mesa en ${x}`);
          for (const c of [x, x + 1]) {
            assert.ok(!ocupadas.has(c), caso + `: columna ${c} repetida`);
            ocupadas.add(c);
          }
        }
      }
    }
  }
});


test('conciliar la seleccion suelta ausentes y no libres, y conserva el resto', () => {
  const { generarPlano, butacas, conciliarSeleccion } = cargar();
  generarPlano('mixta-ninguno');
  const libres = new Set(butacas.filter((b) => b.estado === 'libre').map((b) => b.id));
  const elegidas = new Set(['luneta-A1', 'luneta-A13', 'luneta-A14', 'general-B11', 'general-B12', 'M1-N1']);
  for (const id of elegidas) assert.ok(libres.has(id), id + ' deberia estar libre en «ninguno»');

  generarPlano('mixta-ambos');
  const { ausentes, noLibres } = conciliarSeleccion(elegidas, butacas);
  assert.deepEqual(ausentes, ['luneta-A13', 'luneta-A14']);
  assert.deepEqual(noLibres, ['general-B11', 'general-B12']);
  assert.deepEqual([...elegidas], ['luneta-A1', 'M1-N1']);
});

// --- Geometria de mesas ------------------------------------------------------

const resumenGeo = (g) => ({
  ancho: g.ancho, alto: g.alto, tablero: g.tablero,
  lugares: g.lugares.map((l) => l.lado + '@' + l.dx + ',' + l.dy),
});

test('geometria del estilo «lados»: 2 x 3, lugares en sentido horario', () => {
  const { geometriaMesa } = cargar();
  assert.deepEqual(resumenGeo(geometriaMesa({ largo: 2, cabeceras: false, giro: 0 })), {
    ancho: 2, alto: 3, tablero: { dx: 0, dy: 1, w: 2, h: 1 },
    lugares: ['N1@0,0', 'N2@1,0', 'S2@1,2', 'S1@0,2'],
  });
});

test('geometria del estilo «cruz»: 3 x 3, un lugar por lado y la mesa en el centro', () => {
  const { geometriaMesa } = cargar();
  assert.deepEqual(resumenGeo(geometriaMesa({ largo: 1, cabeceras: true, giro: 0 })), {
    ancho: 3, alto: 3, tablero: { dx: 1, dy: 1, w: 1, h: 1 },
    lugares: ['N1@1,0', 'C2@2,1', 'S1@1,2', 'C1@0,1'],
  });
});

test('geometria girada 90 grados: la horizontal en sentido horario', () => {
  const { geometriaMesa } = cargar();
  assert.deepEqual(resumenGeo(geometriaMesa({ largo: 2, cabeceras: false, giro: 90 })), {
    ancho: 3, alto: 2, tablero: { dx: 1, dy: 0, w: 1, h: 2 },
    lugares: ['N1@2,0', 'N2@2,1', 'S2@0,1', 'S1@0,0'],
  });
  const larga = geometriaMesa({ largo: 3, cabeceras: true, giro: 90 });
  assert.deepEqual([larga.ancho, larga.alto, larga.lugares.length], [3, 5, 8]);
  assert.deepEqual(larga.tablero, { dx: 1, dy: 1, w: 1, h: 3 });
});

test('geometria del estilo «barra»: tablero arriba y lugares solo en el lado sur', () => {
  const { geometriaMesa, ESTILOS } = cargar();
  assert.deepEqual(resumenGeo(geometriaMesa({ ...ESTILOS.barra, giro: 0 })), {
    ancho: 4, alto: 2, tablero: { dx: 0, dy: 0, w: 4, h: 1 },
    lugares: ['S4@3,1', 'S3@2,1', 'S2@1,1', 'S1@0,1'],
  });
  // Girada 180: el tablero abajo y los lugares arriba.
  const g = geometriaMesa({ ...ESTILOS.barra, giro: 180 });
  assert.deepEqual([g.tablero.dy, ...new Set(g.lugares.map((l) => l.dy))], [1, 0]);
  // Con cabeceras, las cabeceras van a la altura del tablero.
  assert.deepEqual(resumenGeo(geometriaMesa({ largo: 1, cabeceras: true, unLado: true, giro: 0 })).lugares,
    ['C2@2,0', 'S1@1,1', 'C1@0,0']);
});

test('cada lugar mira hacia el tablero en cualquier giro', () => {
  const { geometriaMesa, LARGO_MAXIMO } = cargar();
  // mira 0 = hacia abajo; cada 90 grados gira en sentido horario: izquierda, arriba, derecha.
  const direccion = { 0: [0, 1], 90: [-1, 0], 180: [0, -1], 270: [1, 0] };
  for (let largo = 1; largo <= 3; largo++) {
    for (const cabeceras of [false, true]) {
      for (const unLado of [false, true]) {
        for (const giro of [0, 90, 180, 270]) {
          const g = geometriaMesa({ largo, cabeceras, unLado, giro });
          const caso = JSON.stringify({ largo, cabeceras, unLado, giro });
          for (const l of g.lugares) {
            const [ddx, ddy] = direccion[l.mira];
            const x = l.dx + ddx, y = l.dy + ddy;
            const t = g.tablero;
            assert.ok(x >= t.dx && x < t.dx + t.w && y >= t.dy && y < t.dy + t.h, caso + ': ' + l.lado);
          }
        }
      }
    }
  }
  assert.ok(LARGO_MAXIMO >= 3);
});

test('las celdas de lugares y tablero no se solapan y caben en la huella', () => {
  const { geometriaMesa, LARGO_MAXIMO } = cargar();
  for (let largo = 1; largo <= LARGO_MAXIMO; largo++) {
    for (const cabeceras of [false, true]) {
      for (const unLado of [false, true]) {
        for (const giro of [0, 90, 180, 270]) {
          const g = geometriaMesa({ largo, cabeceras, unLado, giro });
          const caso = JSON.stringify({ largo, cabeceras, unLado, giro });
          assert.equal(g.lugares.length, (unLado ? 1 : 2) * largo + (cabeceras ? 2 : 0), caso);
          const vistas = new Set();
          const marcar = (dx, dy) => {
            assert.ok(dx >= 0 && dx < g.ancho && dy >= 0 && dy < g.alto, caso + `: ${dx},${dy} fuera`);
            assert.ok(!vistas.has(dx + ',' + dy), caso + `: ${dx},${dy} repetida`);
            vistas.add(dx + ',' + dy);
          };
          g.lugares.forEach((l) => marcar(l.dx, l.dy));
          for (let i = 0; i < g.tablero.w; i++) {
            for (let j = 0; j < g.tablero.h; j++) marcar(g.tablero.dx + i, g.tablero.dy + j);
          }
        }
      }
    }
  }
});

test('los lugares se llaman por lado, se numeran en sentido horario y conservan la reserva de M2', () => {
  const { generarPlano, butacas } = cargar();
  generarPlano('mixta-ambos');
  const m2 = butacas.filter((b) => b.grupo?.id === 'M2');
  assert.deepEqual(m2.map((b) => [b.id, b.numero, b.estado]), [
    ['M2-N1', 1, 'libre'], ['M2-N2', 2, 'libre'], ['M2-S2', 3, 'ocupada'], ['M2-S1', 4, 'ocupada'],
  ]);
});

test('girar y alargar no renombran los lugares existentes', () => {
  const { generarPlano, butacas, mesas, girarPieza, cambiarLargo } = cargar();
  const idsDe = (id) => butacas.filter((b) => b.grupo?.id === id).map((b) => b.id).sort();
  generarPlano('mixta-ambos');
  const base = mesas.map(({ id, x, y, largo, cabeceras, unLado, giro }) => ({ id, x, y, largo, cabeceras, unLado, giro }));
  const antes = idsDe('M1');

  generarPlano('mixta-ambos', { mesas: base.map((c) => (c.id === 'M1' ? girarPieza(c) : c)) });
  assert.deepEqual(idsDe('M1'), antes);

  generarPlano('mixta-ambos', { mesas: base.map((c) => (c.id === 'M1' ? cambiarLargo(c, 1) : c)) });
  assert.deepEqual(idsDe('M1'), [...antes, 'M1-N3', 'M1-S3'].sort());
  // Los lugares que ya existian no se movieron: se crece por el extremo final.
  const n1 = butacas.find((b) => b.id === 'M1-N1');
  assert.deepEqual([n1.x, n1.y], [2, 7]);
});

// --- Operaciones del editor --------------------------------------------------

test('cuatro giros dejan la mesa exactamente donde estaba, y dos la dejan en su huella', () => {
  const { girarPieza, ESTILOS } = cargar();
  const casos = [
    { ...ESTILOS.lados }, { ...ESTILOS.cruz }, { ...ESTILOS.barra },
    { largo: 3, cabeceras: false, unLado: false }, { largo: 4, cabeceras: true, unLado: false },
    { largo: 1, cabeceras: false, unLado: true }, { largo: 2, cabeceras: true, unLado: true },
  ];
  for (const forma of casos) {
    const mesa = { id: 'M9', x: 6, y: 9, giro: 0, ...forma };
    let m = mesa;
    const giros = [];
    for (let i = 0; i < 4; i++) { m = girarPieza(m); giros.push(m.giro); }
    assert.deepEqual(giros, [90, 180, 270, 0], JSON.stringify(forma));
    assert.deepEqual(m, mesa, JSON.stringify(forma));
    const mediaVuelta = girarPieza(girarPieza(mesa));
    assert.deepEqual([mediaVuelta.x, mediaVuelta.y], [6, 9], JSON.stringify(forma));
  }
  // La cruz es cuadrada: girar no la desplaza.
  const cruz = girarPieza({ id: 'M9', x: 6, y: 9, giro: 0, ...ESTILOS.cruz });
  assert.deepEqual([cruz.x, cruz.y], [6, 9]);
});

test('cambiarLargo respeta el minimo y el maximo', () => {
  const { cambiarLargo, LARGO_MAXIMO } = cargar();
  const mesa = { id: 'M9', x: 1, y: 1, largo: 1, cabeceras: false, giro: 0 };
  assert.equal(cambiarLargo(mesa, -1), null);
  assert.equal(cambiarLargo({ ...mesa, largo: LARGO_MAXIMO }, 1), null);
  assert.equal(cambiarLargo(mesa, 1).largo, 2);
});

test('cabeceras, un lado y largo no mueven el tablero, y alternar dos veces vuelve al inicio', () => {
  const { alternarCabeceras, alternarUnLado, cambiarLargo, geometriaMesa } = cargar();
  const inicioTablero = (m) => {
    const t = geometriaMesa(m).tablero;
    return [m.x + t.dx, m.y + t.dy];
  };
  for (const giro of [0, 90, 180, 270]) {
    for (const unLado of [false, true]) {
      const mesa = { id: 'M9', x: 5, y: 8, largo: 2, cabeceras: false, unLado, giro };
      const caso = JSON.stringify({ giro, unLado });
      for (const cambio of [alternarCabeceras, alternarUnLado, (m) => cambiarLargo(m, 1)]) {
        assert.deepEqual(inicioTablero(cambio(mesa)), inicioTablero(mesa), caso + ' ' + cambio.name);
      }
      assert.deepEqual(alternarCabeceras(alternarCabeceras(mesa)), mesa, caso);
      assert.deepEqual(alternarUnLado(alternarUnLado(mesa)), mesa, caso);
    }
  }
});

test('pasar a un solo lado quita los lugares del norte y conserva los del sur', () => {
  const { generarPlano, butacas, mesas, alternarUnLado } = cargar();
  generarPlano('mixta-ambos');
  const base = mesas.map(({ id, x, y, largo, cabeceras, unLado, giro }) => ({ id, x, y, largo, cabeceras, unLado, giro }));
  const antes = butacas.filter((b) => b.id.startsWith('M2-S')).map((b) => [b.id, b.x, b.y, b.estado]);
  generarPlano('mixta-ambos', { mesas: base.map((c) => (c.id === 'M2' ? alternarUnLado(c) : c)) });
  const m2 = butacas.filter((b) => b.grupo?.id === 'M2');
  assert.deepEqual(m2.map((b) => b.id), ['M2-S2', 'M2-S1']);
  // Mismas celdas que antes: el tablero no se movio y los del sur siguen debajo.
  const sur = Object.fromEntries(m2.map((b) => [b.id, [b.x, b.y, b.estado]]));
  for (const [id, x, y, estado] of antes) assert.deepEqual(sur[id], [x, y, estado], id);
});

test('motivoNoCabe: pasillo, choque, fuera de la sala y sitio valido', () => {
  const { generarPlano, mesas, celdasOcupadas, motivoNoCabe } = cargar();
  // «ambos»: pasillos en las columnas 5 y 10; mesas en las columnas 2, 7 y 12,
  // filas 7 y 11; banda General (filas A y B) en la 18 y la 19.
  const sala = generarPlano('mixta-ambos');
  assert.deepEqual(mesas.map((m) => [m.id, m.x, m.y]),
    [['M1', 2, 7], ['M2', 7, 7], ['M3', 12, 7], ['M4', 2, 11], ['M5', 7, 11], ['M6', 12, 11]]);
  const lados = (x, y) => ({ id: 'M1', x, y, largo: 2, cabeceras: false, giro: 0 });

  const sinM1 = celdasOcupadas('M1');
  assert.equal(motivoNoCabe(sala, sinM1, lados(4, 7)), 'cae sobre un pasillo');   // columnas 4 y 5
  assert.equal(motivoNoCabe(sala, sinM1, lados(1, 3)), 'choca con la fila B de Luneta');
  assert.equal(motivoNoCabe(sala, sinM1, lados(7, 7)), 'choca con Mesa 2');
  assert.equal(motivoNoCabe(sala, sinM1, lados(3, 12)), 'choca con Mesa 4');
  assert.equal(motivoNoCabe(sala, sinM1, lados(0, 7)), 'se sale de la sala');
  assert.equal(motivoNoCabe(sala, sinM1, lados(14, 7)), 'se sale de la sala');   // la segunda columna seria la 15
  assert.equal(motivoNoCabe(sala, sinM1, lados(1, 5)), null);
  assert.equal(motivoNoCabe(sala, sinM1, lados(2, 7)), null);                    // su propio sitio no le estorba
  assert.equal(motivoNoCabe(sala, sinM1, lados(2, 15)), null);                   // filas 15 a 17, justo antes de General
  assert.equal(motivoNoCabe(sala, sinM1, lados(2, 16)), 'choca con la fila A de General');

  // Las esquinas vacias de la cruz estan reservadas. En «ninguno», Mesa 1 ocupa las
  // columnas 3-4 desde la fila 7. Una cruz en (1, 5) ocupa columnas 1-3 y filas 5-7:
  // solo su esquina inferior derecha, (3, 7), cae sobre Mesa 1, y aun asi no cabe.
  const salaSinPasillos = generarPlano('mixta-ninguno');
  const cruz = { id: 'M9', x: 1, y: 5, largo: 1, cabeceras: true, giro: 0 };
  assert.equal(motivoNoCabe(salaSinPasillos, celdasOcupadas('M9'), cruz), 'choca con Mesa 1');
  assert.equal(motivoNoCabe(salaSinPasillos, celdasOcupadas('M9'), { ...cruz, y: 4 }), 'choca con la fila C de Luneta');
  generarPlano('mixta-ambos');
  // Vertical, la mesa de lados ocupa 3 columnas: en «ambos» cabe en el bloque 1-4.
  assert.equal(motivoNoCabe(sala, sinM1, { ...lados(2, 14), giro: 90 }), null);
  assert.equal(motivoNoCabe(sala, sinM1, { ...lados(3, 14), giro: 90 }), 'cae sobre un pasillo');
});

test('buscarHueco salta pasillos, no atraviesa filas y se detiene en el borde', () => {
  const { generarPlano, mesas, celdasOcupadas, buscarHueco } = cargar();
  // «izquierda»: pasillo en la columna 5; mesas en las columnas 2, 8 y 11.
  const sala = generarPlano('mixta-izquierda');
  assert.deepEqual(mesas.filter((m) => m.y === 7).map((m) => m.x), [2, 8, 11]);
  const sinM1 = celdasOcupadas('M1');
  const m1 = (x, y) => ({ id: 'M1', x, y, largo: 2, cabeceras: false, giro: 0 });

  assert.deepEqual(buscarHueco(sala, sinM1, m1(2, 7), 1, 0), { x: 3, y: 7 });
  // Desde la columna 3: la 4 y la 5 caen en el pasillo; salta a la 6.
  assert.deepEqual(buscarHueco(sala, sinM1, m1(3, 7), 1, 0), { x: 6, y: 7 });
  assert.deepEqual(buscarHueco(sala, sinM1, m1(2, 7), 0, 1), { x: 2, y: 8 });
  // Desde la fila 8 hacia abajo salta Mesa 4 (filas 11 a 13) hasta la franja libre.
  assert.deepEqual(buscarHueco(sala, sinM1, m1(2, 8), 0, 1), { x: 2, y: 14 });
  // Desde la 15 ya no queda sitio antes de la banda General.
  assert.equal(buscarHueco(sala, sinM1, m1(2, 15), 0, 1), null);
  // Hacia arriba desde la fila 5 estan las filas A a C.
  assert.equal(buscarHueco(sala, sinM1, m1(2, 5), 0, -1), null);
  assert.equal(buscarHueco(sala, sinM1, m1(1, 7), -1, 0), null);
});

test('colocarCerca busca el sitio mas proximo y, si no hay, devuelve el motivo', () => {
  const { generarPlano, celdasOcupadas, colocarCerca, girarPieza } = cargar();
  const sala = generarPlano('mixta-ambos');
  const m1 = { id: 'M1', x: 2, y: 7, largo: 2, cabeceras: false, giro: 0 };
  // Girada sobre su centro queda en (1, 7), columnas 1 a 3: cabe sin moverse.
  assert.deepEqual(colocarCerca(sala, celdasOcupadas('M1'), girarPieza(m1)),
    { ...m1, giro: 90, x: 1, y: 7 });
  // En (4, 7) cae sobre el pasillo; a una celda, (3, 7) si cabe.
  assert.deepEqual(colocarCerca(sala, celdasOcupadas('M1'), { ...m1, x: 4 }), { ...m1, x: 3 });
  // Encima de la fila A no hay nada a una celda de distancia.
  assert.deepEqual(colocarCerca(sala, celdasOcupadas('M1'), { ...m1, y: 2 }), { motivo: 'choca con la fila A de Luneta' });
});

test('buscarSitioLibre encuentra hueco en las salas con zona de mesas, y no en «solo filas»', () => {
  const { generarPlano, celdasOcupadas, buscarSitioLibre, motivoNoCabe, ESTILOS, TIPOS_DE_SALA } = cargar();
  const sinHueco = generarPlano('solo-filas');
  assert.equal(buscarSitioLibre(sinHueco, celdasOcupadas(null), { id: 'M1', x: 0, y: 0, ...ESTILOS.lados, giro: 0 }), null);
  for (const pasillos of Object.keys(TIPOS_DE_SALA).filter((tipo) => tipo !== 'solo-filas')) {
    const sala = generarPlano(pasillos);
    for (const estilo of ['lados', 'cruz', 'barra']) {
      const config = { id: 'M7', x: 0, y: 0, ...ESTILOS[estilo], giro: 0 };
      const sitio = buscarSitioLibre(sala, celdasOcupadas(null), config);
      assert.ok(sitio, `${pasillos}, ${estilo}: sin sitio`);
      assert.equal(motivoNoCabe(sala, celdasOcupadas(null), sitio), null, `${pasillos}, ${estilo}`);
    }
  }
});

test('las posiciones automaticas son validas en todos los tipos de sala', () => {
  const { generarPlano, mesas, celdasOcupadas, motivoNoCabe, TIPOS_DE_SALA } = cargar();
  const esperadas = { 'solo-filas': 0, 'solo-mesas': 12, 'mapa-en-blanco': 0 };
  for (const pasillos of Object.keys(TIPOS_DE_SALA)) {
    const sala = generarPlano(pasillos);
    assert.equal(mesas.length, esperadas[pasillos] ?? 6, pasillos);
    for (const m of mesas) {
      assert.equal(motivoNoCabe(sala, celdasOcupadas(m.id), m), null, `${pasillos}, ${m.id}`);
    }
  }
});

// --- Tipos de sala y bandas ------------------------------------------------

// El plano se saca de la sala generada con la misma funcion que usa el editor.
const planoDe = (api, tipo) => {
  const sala = api.generarPlano(tipo);
  return { sala, plano: api.planoDesdeSala(tipo, sala) };
};
const resumenBandas = (sala) => sala.bandas.map((b) => b.nombre + '@' + b.y + '+' + b.alto);
const posiciones = (mesas) => Object.fromEntries(mesas.map((m) => [m.id, m.y]));

test('las bandas se apilan y cada banda de filas empieza su secuencia en A', () => {
  const { generarPlano, butacas } = cargar();
  const sala = generarPlano('mixta-ambos');
  // Cada banda se llama como su zona: la de mesas, «Mesas».
  assert.deepEqual(resumenBandas(sala), ['Escenario@0+2', 'Luneta@2+3', 'Mesas@5+13', 'General@18+2']);
  assert.deepEqual([sala.alto, sala.filas.min, sala.filas.max], [20, 0, 19]);
  const a1 = butacas.filter((b) => b.fila === 'A' && b.numero === 1).map((b) => [b.id, b.bandaNombre, b.y]);
  assert.deepEqual(a1, [['luneta-A1', 'Luneta', 2], ['general-A1', 'General', 18]]);
  // Ocupadas y bloqueadas salen de la definicion de cada banda.
  assert.deepEqual(butacas.filter((b) => b.banda === 'general' && b.estado !== 'libre').map((b) => b.id + ':' + b.estado),
    ['general-A1:ocupada', 'general-A2:ocupada', 'general-A3:ocupada', 'general-B11:bloqueada', 'general-B12:bloqueada']);
});

test('«solo filas» y «solo mesas» generan salas sin mesas y sin filas', () => {
  const { generarPlano, butacas, mesas } = cargar();
  const filas = generarPlano('solo-filas');
  assert.deepEqual(resumenBandas(filas), ['Escenario@0+2', 'Platea@2+7', 'General@9+5']);
  assert.equal(mesas.length, 0);
  assert.equal(butacas.length, 12 * 12);
  assert.deepEqual([...new Set(butacas.filter((b) => b.banda === 'platea').map((b) => b.fila))].join(''), 'ABCDEFG');

  const salon = generarPlano('solo-mesas');
  assert.deepEqual(resumenBandas(salon), ['Escenario@0+2', 'Salón@2+20']);
  assert.equal(butacas.filter((b) => !b.grupo).length, 0);
  assert.equal(mesas.length, 12);
  assert.deepEqual([salon.filas.min, salon.filas.max], [0, 21]);
});

test('las bandas sin nombre toman el de su zona, numerado si se repite', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const conOtra = api.agregarBanda(api.agregarBanda(plano, 'filas'), 'mesas');
  assert.deepEqual(conOtra.bandas.slice(-2).map((b) => b.id), ['banda1', 'banda2']);
  assert.equal(conOtra.siguienteBanda, 3);
  const sala = api.generarPlano('mixta-ambos', conOtra);
  assert.deepEqual(resumenBandas(sala).slice(-2), ['General 2@20+2', 'Mesas 2@22+4']);
  assert.ok(api.butacas.some((b) => b.id === 'banda1-A1' && b.bandaNombre === 'General 2'));
  // Cambiar la zona cambia el nombre y el precio.
  const luneta = api.generarPlano('mixta-ambos', api.cambiarZonaBanda(conOtra, 'banda1', 'luneta'));
  assert.equal(luneta.bandas.find((b) => b.id === 'banda1').nombre, 'Luneta 2');
  assert.equal(api.butacas.find((b) => b.id === 'banda1-A1').zona, 'luneta');
});

test('redimensionar una banda desplaza lo de debajo y detecta mesas que dejan de caber', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');

  const masLuneta = api.redimensionarBanda(plano, sala, 'luneta', 1);
  assert.deepEqual(posiciones(masLuneta.mesas), { M1: 8, M2: 8, M3: 8, M4: 12, M5: 12, M6: 12 });
  api.generarPlano('mixta-ambos', masLuneta);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', masLuneta)), null);
  assert.ok(api.butacas.some((b) => b.id === 'luneta-D1'));

  // La zona de mesas baja de 13 a 8 filas: la General sube a la 13 y pisa la segunda fila de mesas.
  let menos = plano, salaMenos = sala;
  for (let i = 0; i < 5; i++) {
    menos = api.redimensionarBanda(menos, salaMenos, 'mesas', -1);
    salaMenos = api.generarPlano('mixta-ambos', menos);
  }
  const fallo = api.primeraPiezaQueNoCabe(salaMenos);
  assert.deepEqual([fallo.pieza.id, fallo.motivo], ['M4', 'choca con la fila A de General']);

  assert.deepEqual(api.redimensionarBanda(plano, sala, 'escenario', 1), { motivo: 'la franja del escenario tiene un alto fijo; cambia el tamaño del escenario en el plano' });
  assert.deepEqual(api.redimensionarBanda(plano, sala, 'general', -2), { motivo: 'ya tiene el mínimo' });
});

test('mover una banda lleva consigo sus mesas y no pasa por encima del escenario', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  // General sube por encima de la zona de mesas: ocupa las filas 5-6 y las mesas bajan 2.
  const subida = api.moverBanda(plano, sala, 'general', -1);
  const salaSubida = api.generarPlano('mixta-ambos', subida);
  assert.deepEqual(resumenBandas(salaSubida), ['Escenario@0+2', 'Luneta@2+3', 'General@5+2', 'Mesas@7+13']);
  assert.deepEqual(posiciones(subida.mesas), { M1: 9, M2: 9, M3: 9, M4: 13, M5: 13, M6: 13 });
  assert.equal(api.primeraPiezaQueNoCabe(salaSubida), null);

  assert.deepEqual(api.moverBanda(plano, sala, 'luneta', -1), { motivo: 'ya está arriba del todo' });
  assert.deepEqual(api.moverBanda(plano, sala, 'general', 1), { motivo: 'ya está abajo del todo' });
});

test('eliminar una banda quita sus mesas y sube lo de debajo', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const sinMesas = api.eliminarBanda(plano, sala, 'mesas');
  assert.deepEqual(sinMesas.mesas, []);
  assert.deepEqual(resumenBandas(api.generarPlano('mixta-ambos', sinMesas)), ['Escenario@0+2', 'Luneta@2+3', 'General@5+2']);

  const sinLuneta = api.eliminarBanda(plano, sala, 'luneta');
  assert.deepEqual(posiciones(sinLuneta.mesas), { M1: 4, M2: 4, M3: 4, M4: 8, M5: 8, M6: 8 });
  const salaSinLuneta = api.generarPlano('mixta-ambos', sinLuneta);
  assert.equal(api.primeraPiezaQueNoCabe(salaSinLuneta), null);
  assert.ok(!api.butacas.some((b) => b.banda === 'luneta'));

  assert.deepEqual(api.eliminarBanda(plano, sala, 'escenario'), { motivo: 'el escenario no se puede eliminar' });
});

test('una mesa puede ir en cualquier hueco libre de la sala, tambien en una zona agregada', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'solo-filas');
  const conZona = api.agregarBanda(plano, 'mesas');
  const sala = api.generarPlano('solo-filas', conZona);
  const sitio = api.buscarSitioLibre(sala, api.celdasOcupadas(null), { id: 'M1', x: 0, y: 0, ...api.ESTILOS.lados, giro: 0 });
  // La zona nueva ocupa las filas 14 a 17: la mesa de 3 de alto cabe desde la 14.
  assert.deepEqual([sitio.x, sitio.y], [1, 14]);
});

test('planoDesdeSala conserva el alto de las zonas de mesas y regenera la misma sala', () => {
  const api = cargar();
  for (const tipo of Object.keys(api.TIPOS_DE_SALA)) {
    const { sala, plano } = planoDe(api, tipo);
    const antes = resumenBandas(sala);
    const ids = api.butacas.map((b) => b.id);
    for (const banda of plano.bandas.filter((b) => b.tipo === 'mesas')) assert.equal(typeof banda.alto, 'number', tipo);
    assert.ok(plano.bandas.every((b) => b.y === undefined), tipo);
    const otra = api.generarPlano(tipo, plano);
    assert.deepEqual(resumenBandas(otra), antes, tipo);
    assert.deepEqual(api.butacas.map((b) => b.id), ids, tipo);
  }
  // Solo guarda los nombres puestos a mano: «Platea» si, «General» no.
  const { plano } = planoDe(api, 'solo-filas');
  assert.deepEqual(plano.bandas.map((b) => b.nombre), [undefined, 'Platea', undefined]);
});

// --- Bloqueos y mapas guardados ----------------------------------------------

const estados = (api) => Object.fromEntries(api.butacas.map((b) => [b.id, b.estado]));

test('las bloqueadas de la plantilla pasan a una lista que se puede editar butaca a butaca', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  assert.deepEqual(plano.bloqueadas, ['general-B11', 'general-B12']);
  assert.ok(plano.bandas.every((b) => b.bloqueadasAlFinal === undefined));

  let editado = api.alternarBloqueada(plano, 'luneta-A1');   // bloquea una de fila
  editado = api.alternarBloqueada(editado, 'M1-N1');         // y un lugar de mesa
  editado = api.alternarBloqueada(editado, 'general-B12');   // y desbloquea una de la plantilla
  assert.deepEqual(plano.bloqueadas, ['general-B11', 'general-B12'], 'el plano original no cambia');
  api.generarPlano('mixta-ambos', editado);
  const e = estados(api);
  assert.deepEqual([e['luneta-A1'], e['M1-N1'], e['general-B11'], e['general-B12']],
    ['bloqueada', 'bloqueada', 'bloqueada', 'libre']);
});

test('un mapa guarda el diseño y las bloqueadas, pero no la ocupacion', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  let editado = api.alternarBloqueada(plano, 'luneta-A1');
  editado = api.agregarBanda(editado, 'filas');
  const sala = api.generarPlano('mixta-ambos', editado);
  const ids = new Set(api.butacas.map((b) => b.id));
  const mapa = api.mapaDesdePlano('Salón Jardín', editado, '2026-09-16T18:30:00Z', ids);

  assert.equal(mapa.formato, api.FORMATO_MAPA);
  assert.equal(mapa.version, 9);
  assert.deepEqual(mapa.distribucion, { bloques: [4, 4, 4], pasillos: [1, 1] });
  assert.equal(mapa.pasillos, undefined);
  const texto = JSON.stringify(mapa);
  assert.ok(!texto.includes('ocupadas') && !texto.includes('filasDeMesas') && !texto.includes('bloqueadasAlFinal'), texto);
  assert.deepEqual(mapa.bloqueadas.sort(), ['general-B11', 'general-B12', 'luneta-A1']);
  assert.equal(mapa.mesas.length, 6);
  assert.equal(sala.bandas.length, 5);

  // Ida y vuelta por JSON: valida, se registra y genera la misma sala sin ocupadas.
  const { mapa: leido, errores } = api.validarMapa(JSON.parse(texto));
  assert.equal(errores, undefined);
  const clave = api.registrarMapa(leido);
  assert.equal(clave, api.claveDeMapa('Salón Jardín'));
  api.generarPlano('mixta-ambos', editado);
  const esperado = estados(api);
  api.generarPlano(clave);
  const obtenido = estados(api);
  assert.deepEqual(Object.keys(obtenido).sort(), Object.keys(esperado).sort());
  for (const [id, estado] of Object.entries(obtenido)) {
    assert.equal(estado, esperado[id] === 'ocupada' ? 'libre' : esperado[id], id);
  }
});

test('las bloqueadas de una banda o mesa eliminada no se guardan', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const sinGeneral = api.eliminarBanda(plano, sala, 'general');
  api.generarPlano('mixta-ambos', sinGeneral);
  const mapa = api.mapaDesdePlano('Sin general', sinGeneral, null, new Set(api.butacas.map((b) => b.id)));
  assert.deepEqual(mapa.bloqueadas, []);
});

test('validarMapa rechaza archivos que no son mapas o traen datos no validos', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const bueno = JSON.parse(JSON.stringify(api.mapaDesdePlano('Bueno', plano, null)));
  const con = (cambio) => { const m = JSON.parse(JSON.stringify(bueno)); cambio(m); return api.validarMapa(m).errores || []; };

  assert.deepEqual(api.validarMapa(null).errores, ['el archivo no contiene un mapa']);
  assert.deepEqual(api.validarMapa([1, 2]).errores, ['el archivo no contiene un mapa']);
  assert.deepEqual(con((m) => { m.formato = 'otra-cosa'; }), ['no es un mapa de este selector de asientos']);
  assert.deepEqual(con((m) => { m.version = 10; }), ['versión de mapa no compatible (10)']);
  assert.ok(con((m) => { m.nombre = '   '; }).includes('el nombre debe tener entre 1 y 80 caracteres'));
  assert.ok(con((m) => { m.distribucion.pasillos = [1]; }).includes('columnas: con 3 bloques hacen falta 2 anchos de pasillo'));
  assert.ok(con((m) => { delete m.distribucion; }).includes('columnas: faltan los bloques o los pasillos'));
  assert.ok(con((m) => { m.version = 1; m.pasillos = 'centro'; }).includes('pasillos desconocidos'));
  // Hasta la version 2 el escenario era la primera banda; en la 3 basta con tener alguna.
  assert.ok(con((m) => { m.version = 2; m.bandas.shift(); }).includes('la primera banda debe ser el escenario'));
  assert.ok(con((m) => { m.bandas = []; }).includes('el mapa necesita al menos una banda'));
  assert.ok(con((m) => { m.bandas[1].id = 'x'; m.bandas.push({ id: 'y', tipo: 'escenario' }); }).includes('banda 5: el escenario solo puede ir primero'));
  assert.ok(con((m) => { m.bandas[1].filas = 30; }).includes('banda 2: número de filas fuera de rango'));
  assert.ok(con((m) => { m.bandas[1].zona = 'vip'; }).includes('banda 2: zona desconocida'));
  assert.ok(con((m) => { m.bandas[2].id = 'luneta'; }).includes('banda 3: id no válido o repetido'));
  assert.ok(con((m) => { m.mesas[1].id = 'M1'; }).includes('mesa 2: id no válido o repetido'));
  // Con el id malo no se sigue mirando la pieza: un error por ella, no una cascada.
  assert.deepEqual(con((m) => { m.mesas[0].id = 'X1'; m.mesas[0].giro = 45; }),
                   ['mesa 1: id no válido o repetido']);
  assert.ok(con((m) => { delete m.mesas; }).includes('falta la lista de mesas'));
  // «escenario: null» (no hay escenario) solo existe desde la version 3.
  assert.ok(con((m) => { m.version = 2; m.escenario = null; }).includes('el escenario no es válido'));
  assert.ok(con((m) => { m.mesas[0].giro = 45; }).includes('M1: giro no válido'));
  assert.ok(con((m) => { m.mesas[0].cabeceras = 'si'; }).includes('M1: cabeceras y unLado deben ser true o false'));
  assert.ok(con((m) => { m.bloqueadas = 'todas'; }).includes('la lista de butacas bloqueadas no es válida'));
  // Estructura valida pero una mesa encima de otra: se genera y se comprueba.
  assert.deepEqual(con((m) => { m.mesas[1].x = m.mesas[0].x; m.mesas[1].y = m.mesas[0].y; }), ['Mesa 1 choca con Mesa 2']);
  assert.deepEqual(con((m) => { m.mesas[0].y = 2; }), ['Mesa 1 choca con la fila A de Luneta']);
});

test('validarMapa descarta campos desconocidos y no deja reutilizar ids', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const dato = JSON.parse(JSON.stringify(api.mapaDesdePlano('Limpio', api.agregarBanda(plano, 'mesas'), null)));
  dato.script = '<script>alert(1)</script>';
  dato.mesas[0].color = 'rojo';
  dato.bandas[1].ocupadas = { A: [1] };
  dato.siguiente = 2;          // por debajo de M6
  dato.siguienteBanda = 1;     // por debajo de banda1
  dato.bloqueadas = ['luneta-A1', 'luneta-A1'];
  const { mapa } = api.validarMapa(dato);
  assert.equal(mapa.script, undefined);
  assert.equal(mapa.mesas[0].color, undefined);
  assert.equal(mapa.bandas[1].ocupadas, undefined);
  assert.equal(mapa.siguiente, 7);
  assert.equal(mapa.siguienteBanda, 2);
  assert.deepEqual(mapa.bloqueadas, ['luneta-A1']);
  // Al editar un mapa registrado, los contadores parten de lo guardado.
  const clave = api.registrarMapa({ ...mapa, siguiente: 20 });
  const sala = api.generarPlano(clave);
  assert.equal(api.planoDesdeSala(clave, sala).siguiente, 20);
});

test('nombreDeArchivo quita tildes y simbolos', () => {
  const { nombreDeArchivo } = cargar();
  assert.equal(nombreDeArchivo('Salón Jardín, boda'), 'salon-jardin-boda.json');
  assert.equal(nombreDeArchivo('¡¡!!'), 'mapa.json');
});


test('las butacas de fila miran al escenario, que siempre esta arriba', () => {
  const { generarPlano, butacas, TIPOS_DE_SALA } = cargar();
  // mira 180: respaldo abajo, mirando hacia arriba.
  for (const tipo of Object.keys(TIPOS_DE_SALA).filter((t) => t !== 'mapa-en-blanco')) {
    const sala = generarPlano(tipo);
    const escenario = sala.bandas[0];
    assert.equal(escenario.tipo, 'escenario', tipo);
    for (const b of butacas.filter((x) => !x.grupo)) {
      assert.equal(b.mira, 180, tipo + ': ' + b.id);
      assert.ok(b.y > escenario.y, tipo + ': ' + b.id + ' queda debajo del escenario');
    }
  }
});

// --- Columnas: bloques de butacas y anchos de pasillo ------------------------

test('rejillaDeBloques: bloques separados por pasillos del ancho que se pida', () => {
  const { rejillaDeBloques, distribucionDeSala } = cargar();
  const sala = rejillaDeBloques({ bloques: [4, 6, 4], pasillos: [1, 2] });
  assert.equal(sala.ancho, 17);
  assert.deepEqual(sala.bloques, [[1, 2, 3, 4], [6, 7, 8, 9, 10, 11], [14, 15, 16, 17]]);
  assert.equal(sala.columnas.length, 14);
  assert.deepEqual(distribucionDeSala(sala), { bloques: [4, 6, 4], pasillos: [1, 2] });
  assert.deepEqual(rejillaDeBloques({ bloques: [10], pasillos: [] }).ancho, 10);
});

test('las plantillas con pasillos por nombre conservan ancho y aforo', () => {
  const { rejillaDeBloques, distribucionDePasillos } = cargar();
  for (const pasillos of DISPOSICIONES) {
    for (let ancho = 6; ancho <= 30; ancho++) {
      const d = distribucionDePasillos(pasillos, ancho);
      assert.ok(d.pasillos.every((a) => a === 1), pasillos);
      assert.equal(rejillaDeBloques(d).columnas.length, ancho - d.pasillos.length, pasillos + ' ' + ancho);
      assert.equal(rejillaDeBloques(d).ancho, ancho);
    }
  }
});

test('leerDistribucion entiende lo que se escribe y explica lo que no vale', () => {
  const { leerDistribucion } = cargar();
  assert.deepEqual(leerDistribucion('4, 6, 4', '1, 2'), { distribucion: { bloques: [4, 6, 4], pasillos: [1, 2] } });
  assert.deepEqual(leerDistribucion(' 4 6;4 ', ''), { distribucion: { bloques: [4, 6, 4], pasillos: [1, 1] } });
  assert.deepEqual(leerDistribucion('12', ''), { distribucion: { bloques: [12], pasillos: [] } });
  const motivo = (b, p) => leerDistribucion(b, p).motivo;
  assert.equal(motivo('', ''), 'escribe cuántas butacas lleva cada bloque, separadas por comas');
  assert.equal(motivo('4, 6, 4', '1'), 'con 3 bloques hacen falta 2 anchos de pasillo');
  assert.equal(motivo('12', '1'), 'con un solo bloque no hay pasillos');
  assert.equal(motivo('4, x, 4', ''), 'cada bloque debe tener de 1 a 60 butacas');
  assert.equal(motivo('4, 4.5', ''), 'cada bloque debe tener de 1 a 60 butacas');
  assert.equal(motivo('4, 0', ''), 'cada bloque debe tener de 1 a 60 butacas');
  assert.equal(motivo('4, 4', '0'), 'cada pasillo debe medir de 1 a 10 columnas');
  // Un recinto ancho si vale: 5 bloques de 40 con pasillos de 2 son 208 columnas.
  assert.deepEqual(leerDistribucion('40, 40, 40, 40, 40', '2, 2, 2, 2'),
                   { distribucion: { bloques: [40, 40, 40, 40, 40], pasillos: [2, 2, 2, 2] } });
  assert.equal(motivo('60, 60, 60, 60, 60, 60', '10, 10, 10, 10, 10'),
               'la sala mediría 410 columnas y el máximo es 300');
  assert.equal(motivo('61', ''), 'cada bloque debe tener de 1 a 60 butacas');
  assert.equal(motivo(Array(21).fill('1').join(','), ''), 'debe haber de 1 a 20 bloques');
});

test('un recinto ancho: 249 columnas, miles de butacas y el escenario cruzando la sala', () => {
  const api = cargar();
  const distribucion = { bloques: [60, 60, 60, 60], pasillos: [3, 3, 3] };
  assert.equal(api.motivoDistribucion(distribucion), null);
  const rejilla = api.rejillaDeBloques(distribucion);
  assert.deepEqual([rejilla.ancho, rejilla.columnas.length], [249, 240]);
  const mapa = {
    formato: api.FORMATO_MAPA, version: 4, nombre: 'Arena', guardado: null, distribucion,
    bandas: [{ id: 'escenario', tipo: 'escenario' },
             { id: 'baja', tipo: 'filas', zona: 'luneta', filas: 26 },
             { id: 'alta', tipo: 'filas', zona: 'general', filas: 26 }],
    mesas: [], bloquesFilas: [], formas: [], butacasSueltas: [],
    // El escenario cruza la sala entera: antes no podia pasar de 60 columnas.
    escenario: { x: 1, y: 0, ancho: 249, alto: 2 },
    bloqueadas: [], zonasDeAsiento: {},
    zonas: [{ id: 'mesas', nombre: 'Mesas' },
            { id: 'luneta', nombre: 'Luneta' },
            { id: 'general', nombre: 'General' }],
    siguiente: 1, siguienteBanda: 4, siguienteBloque: 1, siguienteForma: 1,
    siguienteZona: 1, siguienteButaca: 1,
  };
  const { mapa: limpio, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  const sala = api.generarPlano(api.definicionDeMapa(limpio), limpio);
  assert.deepEqual([sala.ancho, api.butacas.length], [249, 240 * 52]);
  // La sala es mas ancha que alta, que es la forma de una arena de verdad.
  assert.ok(sala.ancho > sala.alto, sala.ancho + ' x ' + sala.alto);
  // Y la numeracion aguanta las 240 butacas por fila y las 26 filas de cada zona.
  const ultima = api.butacas[api.butacas.length - 1];
  assert.deepEqual([ultima.fila, ultima.numero], ['Z', 240]);
});

test('una sala con columnas propias: pasillos vacios, escenario al ancho y aforo', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  assert.deepEqual(plano.distribucion, { bloques: [4, 4, 4], pasillos: [1, 1] });
  const nuevo = api.cambiarDistribucion(plano, sala, { bloques: [4, 6, 4], pasillos: [1, 2] });
  const otra = api.generarPlano('mixta-ambos', nuevo);
  assert.equal(otra.ancho, 17);
  const usadas = new Set(api.butacas.map((b) => b.x));
  assert.deepEqual([5, 12, 13].filter((c) => usadas.has(c)), [], 'las columnas de pasillo quedan vacias');
  assert.equal(api.butacas.filter((b) => b.banda === 'luneta').length, 3 * 14);
  assert.equal(api.muebles.find((m) => m.tipo === 'escenario').w, 17);
  assert.equal(api.primeraPiezaQueNoCabe(otra), null);
});

test('al cambiar las columnas cada mesa se queda en su bloque', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  // Antes: bloques 1-4, 6-9, 11-14; mesas en 2, 7 y 12 (segunda columna de cada bloque).
  const ancho = api.cambiarDistribucion(plano, sala, { bloques: [6, 6, 6], pasillos: [2, 2] });
  // Despues: bloques 1-6, 9-14, 17-22. Misma distancia al inicio: 2, 10 y 18.
  assert.deepEqual(ancho.mesas.filter((m) => m.y === 7).map((m) => m.x), [2, 10, 18]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', ancho)), null);

  // Con bloques mas estrechos, la mesa se corre dentro del bloque para no salirse.
  const estrecho = api.cambiarDistribucion(plano, sala, { bloques: [2, 2, 2], pasillos: [1, 1] });
  assert.deepEqual(estrecho.mesas.filter((m) => m.y === 7).map((m) => m.x), [1, 4, 7]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', estrecho)), null);

  // Si cambia el numero de bloques, cada mesa conserva su posicion relativa en la
  // sala y se ajusta al bloque mas cercano: al quitar pasillos no se amontonan.
  const unBloque = api.cambiarDistribucion(plano, sala, { bloques: [12], pasillos: [] });
  assert.deepEqual(unBloque.mesas.filter((m) => m.y === 7).map((m) => m.x), [2, 6, 10]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', unBloque)), null);
  const dosBloques = api.cambiarDistribucion(plano, sala, { bloques: [6, 6], pasillos: [2] });
  // La del centro caeria en el pasillo (columnas 7-8): pasa al bloque mas cercano, el primero.
  assert.deepEqual(dosBloques.mesas.filter((m) => m.y === 7).map((m) => m.x), [2, 5, 12]);
  // Y al volver a poner bloques, se reparten en vez de quedarse en el primero.
  const deUno = api.generarPlano('mixta-ambos', unBloque);
  const tres = api.cambiarDistribucion(unBloque, deUno, { bloques: [8, 8, 8], pasillos: [2, 2] });
  assert.deepEqual(tres.mesas.filter((m) => m.y === 7).map((m) => m.x), [3, 13, 22]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', tres)), null);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', dosBloques)), null);

  // Un bloque de 1 butaca no cabe una mesa de 2 columnas.
  const angosto = api.cambiarDistribucion(plano, sala, { bloques: [1, 4, 4], pasillos: [1, 1] });
  const falloAngosto = api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', angosto));
  assert.deepEqual([falloAngosto.pieza.id, falloAngosto.motivo], ['M1', 'cae sobre un pasillo']);
});

test('un mapa guarda las columnas y un mapa de la version 1 se sigue leyendo', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const conColumnas = api.cambiarDistribucion(plano, sala, { bloques: [4, 6, 4], pasillos: [1, 2] });
  api.generarPlano('mixta-ambos', conColumnas);
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Columnas', conColumnas, null)));
  const { mapa: leido } = api.validarMapa(mapa);
  assert.deepEqual(leido.distribucion, { bloques: [4, 6, 4], pasillos: [1, 2] });
  const clave = api.registrarMapa(leido);
  assert.equal(api.generarPlano(clave).ancho, 17);

  // Version 1: 'pasillos' con nombre y sin distribucion.
  const { plano: base } = planoDe(api, 'mixta-izquierda');
  const viejo = JSON.parse(JSON.stringify(api.mapaDesdePlano('Viejo', base, null)));
  viejo.version = 1;
  viejo.pasillos = 'izquierda';
  delete viejo.distribucion;
  const { mapa: convertido, errores } = api.validarMapa(viejo);
  assert.equal(errores, undefined);
  assert.equal(convertido.version, 9);
  assert.deepEqual(convertido.distribucion, { bloques: [4, 9], pasillos: [1] });
  assert.equal(convertido.pasillos, undefined);
});

// --- Bloques de filas libres (fase 1) -----------------------------------------

const bloque = (id, x, y, extra = {}) => ({ id, tipo: 'filas', x, y, ancho: 5, filas: 2, zona: 'luneta', giro: 0, ...extra });
const conBloques = (api, tipo, ...bloques) => {
  const { plano } = planoDe(api, tipo);
  plano.bloquesFilas = bloques;
  plano.siguienteBloque = bloques.length + 1;
  return { plano, sala: api.generarPlano(tipo, plano) };
};
const etiqueta = (api, id) => {
  const b = api.butacas.find((x) => x.id === id);
  return b.seccion + ' ' + b.fila + b.numero;
};

test('geometria de un bloque: filas de delante arriba, mirando al escenario, y girado', () => {
  const { geometriaBloqueFilas } = cargar();
  const g = geometriaBloqueFilas({ ancho: 3, filas: 2, giro: 0 });
  assert.deepEqual([g.ancho, g.alto, g.tablero], [3, 2, null]);
  assert.deepEqual(g.lugares.map((l) => [l.fila, l.columna, l.dx, l.dy, l.mira]),
    [[0, 0, 0, 0, 180], [0, 1, 1, 0, 180], [0, 2, 2, 0, 180], [1, 0, 0, 1, 180], [1, 1, 1, 1, 180], [1, 2, 2, 1, 180]]);
  // Girado 90: 2 de ancho y 3 de alto; la fila de delante queda a la derecha y mira a la derecha.
  const lateral = geometriaBloqueFilas({ ancho: 3, filas: 2, giro: 90 });
  assert.deepEqual([lateral.ancho, lateral.alto], [2, 3]);
  const delante = lateral.lugares.filter((l) => l.fila === 0);
  assert.ok(delante.every((l) => l.dx === 1 && l.mira === 270));
});

test('las filas se numeran por zona, de izquierda a derecha, a traves de bloques y bandas', () => {
  const api = cargar();
  // «ambos»: Luneta en las filas 2-4 (A-C). Dos bloques de Luneta en la franja libre (fila 14):
  // uno de 5 butacas y, dejando dos columnas libres, otro de 2.
  conBloques(api, 'mixta-ambos', bloque('F1', 1, 14), bloque('F2', 8, 14, { ancho: 2 }));
  assert.equal(etiqueta(api, 'luneta-A1'), 'Luneta A1');
  assert.equal(etiqueta(api, 'luneta-C12'), 'Luneta C12');
  assert.deepEqual(['F1-1-1', 'F1-1-5', 'F2-1-1', 'F2-1-2'].map((id) => etiqueta(api, id)),
    ['Luneta D1', 'Luneta D5', 'Luneta D6', 'Luneta D7']);
  assert.deepEqual(['F1-2-1', 'F2-2-2'].map((id) => etiqueta(api, id)), ['Luneta E1', 'Luneta E7']);
  // General sigue con su propia secuencia.
  assert.equal(etiqueta(api, 'general-A1'), 'General A1');
});

test('un bloque de General a la altura de la banda General comparte fila y sigue la numeracion', () => {
  const api = cargar();
  // Quitando las ultimas columnas de General no hay hueco en su fila; se usa «solo mesas» con una banda
  // de General agregada y un bloque de General al lado de la misma fila.
  const { plano } = planoDe(api, 'solo-mesas');
  let conGeneral = api.agregarBanda(plano, 'filas');
  conGeneral.bandas.at(-1).zona = 'general';
  // La banda se agrega abajo (fila 22-23). Un bloque de General en la fila 20, encima.
  conGeneral.bloquesFilas = [bloque('F1', 5, 20, { zona: 'general', ancho: 3, filas: 1 })];
  api.generarPlano('solo-mesas', conGeneral);
  assert.deepEqual(['F1-1-1', 'F1-1-3', 'banda1-A1', 'banda1-B14'].map((id) => etiqueta(api, id)),
    ['General A1', 'General A3', 'General B1', 'General C14']);
});

test('dos bandas de la misma zona continuan la secuencia en lugar de reiniciar en A', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  // Una banda nueva nace con su zona: para que compartan hay que decirlo.
  const conOtra = api.cambiarZonaBanda(api.agregarBanda(plano, 'filas'), 'banda1', 'general');
  api.generarPlano('mixta-ambos', conOtra);
  assert.deepEqual(['general-A1', 'general-B1', 'banda1-A1', 'banda1-B1'].map((id) => etiqueta(api, id)),
    ['General A1', 'General B1', 'General C1', 'General D1']);
  // El rotulo de la banda muestra la letra de su zona.
  const rotulos = api.muebles.filter((m) => m.tipo === 'rotulo' && m.banda === 'banda1').map((m) => m.texto);
  assert.deepEqual(rotulos, ['C', 'D']);
});

test('un bloque girado participa en la secuencia unica de su zona', () => {
  const api = cargar();
  conBloques(api, 'mixta-ambos', bloque('F1', 1, 14, { giro: 90, ancho: 3, filas: 2, nombre: 'Lateral izquierdo' }));
  const lugares = api.butacas.filter((b) => !b.grupo && b.zona === 'luneta');
  assert.equal(new Set(lugares.map((b) => b.fila + b.numero)).size, lugares.length);
  assert.equal(api.bloquesFilas[0].nombre, 'Lateral izquierdo');
  conBloques(api, 'mixta-ambos', bloque('F4', 1, 14, { giro: 270 }));
  assert.match(etiqueta(api, 'F4-1-1'), /^Luneta [A-Z]+\d+$/);
});

test('mover o girar un bloque no cambia los ids, aunque cambie la etiqueta', () => {
  const api = cargar();
  const ids = () => api.butacas.filter((b) => b.bloque === 'F1').map((b) => b.id).sort();
  conBloques(api, 'mixta-ambos', bloque('F1', 1, 14));
  const antes = ids();
  assert.equal(etiqueta(api, 'F1-1-1'), 'Luneta D1');
  conBloques(api, 'mixta-ambos', bloque('F1', 6, 16));
  assert.deepEqual(ids(), antes);
  assert.equal(etiqueta(api, 'F1-1-1'), 'Luneta D1');
  conBloques(api, 'mixta-ambos', api.girarPieza(bloque('F1', 6, 14)));
  assert.deepEqual(ids(), antes);
  assert.match(etiqueta(api, 'F1-1-1'), /^Luneta [A-Z]+\d+$/);
});

test('un bloque puede ocupar columnas de pasillo pero no pisar filas, mesas ni otros bloques', () => {
  const api = cargar();
  const { sala } = conBloques(api, 'mixta-ambos', bloque('F1', 1, 14));
  const libre = api.celdasOcupadas('F9');
  // «ambos» tiene pasillos en 5 y 10: un bloque de 5 desde la columna 4 los cruza sin problema.
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('F2'), bloque('F2', 6, 16)), null);
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('F2'), bloque('F2', 4, 14)), 'choca con la fila D de Luneta');
  assert.equal(api.motivoNoCabe(sala, libre, bloque('F2', 2, 12)), 'choca con Mesa 4');
  assert.equal(api.motivoNoCabe(sala, libre, bloque('F2', 1, 3)), 'choca con la fila B de Luneta');
  assert.equal(api.motivoNoCabe(sala, libre, bloque('F2', 12, 14)), 'se sale de la sala');
  // Y una mesa no puede ir encima de un bloque.
  const mesa = { id: 'M9', x: 2, y: 13, largo: 2, cabeceras: false, unLado: false, giro: 0 };
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('M9'), mesa), 'choca con Mesa 4');
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('M9'), { ...mesa, y: 15 }), 'choca con la fila E de Luneta');
});

test('crecer o encoger un bloque no mueve su primera butaca', () => {
  const api = cargar();
  const primera = (b) => {
    const l = api.geometriaBloqueFilas(b).lugares.find((x) => x.fila === 0 && x.columna === 0);
    return [b.x + l.dx, b.y + l.dy];
  };
  for (const giro of [0, 90, 180, 270]) {
    const b = bloque('F1', 10, 10, { giro });
    for (const cambio of [(x) => api.cambiarAncho(x, 1), (x) => api.cambiarAncho(x, -1),
                          (x) => api.cambiarFilasBloque(x, 1), (x) => api.cambiarFilasBloque(x, -1)]) {
      assert.deepEqual(primera(cambio(b)), primera(b), 'giro ' + giro);
    }
  }
  assert.equal(api.cambiarAncho(bloque('F1', 1, 1, { ancho: 1 }), -1), null);
  assert.equal(api.cambiarFilasBloque(bloque('F1', 1, 1, { filas: 26 }), 1), null);
  assert.equal(api.cambiarAncho(bloque('F1', 1, 1, { ancho: 40 }), 1), null);
});

test('cuatro giros dejan un bloque donde estaba', () => {
  const { girarPieza } = cargar();
  for (const [ancho, filas] of [[5, 2], [2, 2], [4, 3], [1, 6]]) {
    const b = bloque('F1', 8, 9, { ancho, filas });
    let g = b;
    for (let i = 0; i < 4; i++) g = girarPieza(g);
    assert.deepEqual(g, b, ancho + 'x' + filas);
  }
});

test('las bandas desplazan y eliminan los bloques como a las mesas', () => {
  const api = cargar();
  const { plano, sala } = conBloques(api, 'mixta-ambos', bloque('F1', 1, 14), bloque('F2', 8, 5, { ancho: 2, filas: 1 }));
  const masLuneta = api.redimensionarBanda(plano, sala, 'luneta', 1);
  assert.deepEqual(masLuneta.bloquesFilas.map((b) => b.y), [15, 6]);
  const sinMesas = api.eliminarBanda(plano, sala, 'mesas');
  assert.deepEqual(sinMesas.bloquesFilas, []);
  assert.deepEqual(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', masLuneta)), null);
  // Estrechar la sala a 8 columnas deja fuera el bloque de las columnas 8-9: se detecta.
  const estrecha = api.cambiarDistribucion(plano, sala, { bloques: [2, 2, 2], pasillos: [1, 1] });
  const fallo = api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', estrecha));
  assert.deepEqual([fallo.pieza.id, fallo.motivo], ['F2', 'se sale de la sala']);
});

test('los bloques se guardan en el mapa, con nombre propio, y se validan al leer', () => {
  const api = cargar();
  const { plano } = conBloques(api, 'mixta-ambos', bloque('F1', 1, 14), bloque('F3', 9, 14, { giro: 90, ancho: 3, nombre: 'Lateral' }));
  const extraido = api.planoDesdeSala('mixta-ambos', api.generarPlano('mixta-ambos', plano));
  assert.deepEqual(extraido.bloquesFilas.map((b) => [b.id, b.nombre]), [['F1', undefined], ['F3', 'Lateral']]);
  assert.equal(extraido.siguienteBloque, 4);

  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Con bloques', extraido, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  assert.equal(leido.bloquesFilas.length, 2);
  assert.equal(leido.siguienteBloque, 4);
  const clave = api.registrarMapa(leido);
  api.generarPlano(clave);
  assert.match(etiqueta(api, 'F3-1-1'), /^Luneta [A-Z]+\d+$/);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.bloquesFilas[0].id = 'X1'; }).includes('bloque 1: id no válido o repetido'));
  assert.ok(con((m) => { m.bloquesFilas[0].ancho = 0; }).includes('F1: butacas por fila fuera de rango'));
  assert.ok(con((m) => { m.bloquesFilas[0].zona = 'vip'; }).includes('F1: zona desconocida'));
  assert.ok(con((m) => { m.bloquesFilas[0].giro = 45; }).includes('F1: giro no válido'));
  assert.deepEqual(con((m) => { m.bloquesFilas[0].y = 2; }), ['Bloque 1 choca con la fila A de Luneta']);
  // Un mapa sin bloques (los anteriores) sigue siendo valido.
  assert.equal(con((m) => { m.version = 5; delete m.bloquesFilas; delete m.siguienteBloque; }).length, 0);
});

test('letraDeFila sigue con AA, AB... despues de la Z', () => {
  const { letraDeFila } = cargar();
  assert.deepEqual([0, 25, 26, 27, 51, 52].map(letraDeFila), ['A', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  // Despues de la ZZ (fila 702) sigue la AAA: antes daba «undefinedA».
  assert.deepEqual([701, 702, 703, 2599].map(letraDeFila), ['ZZ', 'AAA', 'AAB', 'CUZ']);
});

// --- Escenario movible (fase 2) ----------------------------------------------

// Una sala mixta con una zona de mesas extra al final (filas 20 a 23), para tener
// sitio donde bajar el escenario.
const conZonaAbajo = (api) => {
  const { plano } = planoDe(api, 'mixta-ambos');
  const nuevo = api.agregarBanda(plano, 'mesas');
  return { plano: nuevo, sala: api.generarPlano('mixta-ambos', nuevo) };
};

test('por defecto el escenario ocupa su franja a todo el ancho', () => {
  const api = cargar();
  const sala = api.generarPlano('mixta-ambos');
  const { x, y, ancho, alto } = api.escenario;
  assert.deepEqual([x, y, ancho, alto], [1, 0, 14, 2]);
  const mueble = api.muebles.find((m) => m.tipo === 'escenario');
  assert.deepEqual([mueble.x, mueble.y, mueble.w, mueble.h], [1, 0, 14, 1.2]);
  assert.equal(sala.escenarioPorDefecto, true);
  // Nada se le pone encima.
  const mesa = { id: 'M9', x: 3, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 };
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('M9'), mesa), 'choca con el escenario');
  const plano = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual(plano.escenario, { x: 1, y: 0, ancho: 14, alto: 2 });
});

test('el escenario se puede mover y redimensionar, pero no pisar filas ni piezas', () => {
  const api = cargar();
  const { plano, sala } = conZonaAbajo(api);
  const ocupadas = api.celdasOcupadas('escenario');
  const escenario = (x, y, ancho = 14, alto = 2) => ({ id: 'escenario', tipo: 'escenario', x, y, ancho, alto });
  assert.equal(api.motivoNoCabe(sala, ocupadas, escenario(1, 21)), null);
  assert.equal(api.motivoNoCabe(sala, ocupadas, escenario(1, 18)), 'choca con la fila A de General');
  assert.equal(api.motivoNoCabe(sala, ocupadas, escenario(1, 22, 14, 3)), 'se sale de la sala');
  assert.equal(api.motivoNoCabe(sala, ocupadas, escenario(2, 6, 3, 1)), null);           // cruza el pasillo de la 5, vale
  assert.equal(api.motivoNoCabe(sala, ocupadas, escenario(2, 7, 3, 1)), 'choca con Mesa 1');
  assert.deepEqual(api.cambiarTamanoEscenario(escenario(1, 0), -4, 1), escenario(1, 0, 10, 3));
  assert.equal(api.cambiarTamanoEscenario(escenario(1, 0, 1, 2), -1, 0), null);
  assert.equal(api.cambiarTamanoEscenario(escenario(1, 0, 14, 10), 0, 1), null);
  assert.ok(plano.bandas.length === 5);
});

test('girar el escenario intercambia ancho y alto, y dos giros lo dejan donde estaba', () => {
  const { girarEscenario } = cargar();
  const e = { id: 'escenario', tipo: 'escenario', x: 3, y: 4, ancho: 6, alto: 2 };
  const girado = girarEscenario(e);
  assert.deepEqual([girado.ancho, girado.alto], [2, 6]);
  assert.deepEqual(girarEscenario(girado), e);
});

test('con el escenario abajo, las filas lo miran y la A es la mas cercana', () => {
  const api = cargar();
  const { plano } = conZonaAbajo(api);
  const abajo = { ...plano, escenario: { x: 1, y: 22, ancho: 14, alto: 2 } };
  const sala = api.generarPlano('mixta-ambos', abajo);
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);
  const luneta = api.butacas.find((b) => b.id === 'luneta-A1');
  const general = api.butacas.find((b) => b.id === 'general-B1');
  assert.deepEqual([luneta.mira, general.mira], [0, 0], 'miran hacia abajo');
  // General (filas 18 y 19) queda ahora mas cerca: su fila de abajo es la A.
  assert.deepEqual(['general-B1', 'general-A1'].map((id) => etiqueta(api, id)), ['General A1', 'General B1']);
  // Luneta: la fila 4 (local C) es la A.
  assert.deepEqual(['luneta-C1', 'luneta-A1'].map((id) => etiqueta(api, id)), ['Luneta A1', 'Luneta C1']);
  // Los rotulos siguen la letra nueva.
  const rotulo = api.muebles.find((m) => m.tipo === 'rotulo' && m.banda === 'luneta' && m.filaLocal === 2);
  assert.equal(rotulo.texto, 'A');
  // Y la franja de arriba queda libre para piezas.
  const mesa = { id: 'M9', x: 3, y: 0, largo: 2, cabeceras: false, unLado: false, giro: 0 };
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('M9'), mesa), 'choca con la fila C de Luneta');   // la fila 2, ahora la mas lejana
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('M9'), { ...mesa, y: -1 }), 'se sale de la sala');
});

test('bloques de espaldas y de frente comparten la secuencia unica de su zona', () => {
  const api = cargar();
  const { plano } = conZonaAbajo(api);
  const abajo = { ...plano, escenario: { x: 1, y: 22, ancho: 14, alto: 2 } };
  abajo.bloquesFilas = [bloque('F1', 1, 14), bloque('F2', 8, 14, { ancho: 2, giro: 180 })];
  api.generarPlano('mixta-ambos', abajo);
  // F1 sin girar mira hacia arriba, de espaldas al escenario de abajo.
  assert.match(etiqueta(api, 'F1-1-1'), /^Luneta [A-Z]+\d+$/);
  // F2 girado 180 mira hacia abajo, al escenario: numeracion por zona (Luneta).
  assert.equal(api.butacas.find((b) => b.id === 'F2-1-1').seccion, 'Luneta');
});

test('los bloques nuevos se orientan hacia el escenario', () => {
  const api = cargar();
  api.generarPlano('mixta-ambos', { ...planoDe(api, 'mixta-ambos').plano, escenario: { x: 6, y: 9, ancho: 2, alto: 2 } });
  // Centro del escenario en (7, 10).
  assert.equal(api.giroHaciaEscenario(7, 16), 0);    // debajo: mira arriba
  assert.equal(api.giroHaciaEscenario(7, 3), 180);   // encima: mira abajo
  assert.equal(api.giroHaciaEscenario(1, 10), 90);   // a la izquierda: mira a la derecha
  assert.equal(api.giroHaciaEscenario(13, 10), 270); // a la derecha: mira a la izquierda
});

test('un escenario a todo el ancho sigue a todo el ancho al cambiar las columnas', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const ancho = api.cambiarDistribucion(plano, sala, { bloques: [5, 6, 5], pasillos: [2, 2] });
  assert.deepEqual(ancho.escenario, { x: 1, y: 0, ancho: 20, alto: 2 });
  // Uno que no esta a todo el ancho no cambia.
  const corto = api.cambiarDistribucion({ ...plano, escenario: { x: 3, y: 0, ancho: 6, alto: 2 } }, sala,
    { bloques: [5, 6, 5], pasillos: [2, 2] });
  assert.deepEqual(corto.escenario, { x: 3, y: 0, ancho: 6, alto: 2 });
});

test('el mapa guarda el escenario, y sin el se usa el de la franja', () => {
  const api = cargar();
  const { plano } = conZonaAbajo(api);
  const abajo = { ...plano, escenario: { x: 1, y: 22, ancho: 14, alto: 2 } };
  api.generarPlano('mixta-ambos', abajo);
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Escenario abajo', abajo, null)));
  assert.deepEqual(mapa.escenario, { x: 1, y: 22, ancho: 14, alto: 2 });
  const { mapa: leido } = api.validarMapa(mapa);
  const clave = api.registrarMapa(leido);
  api.generarPlano(clave);
  assert.deepEqual([api.escenario.y, api.escenario.ancho], [22, 14]);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.escenario.ancho = 0; }).includes('el escenario no es válido'));
  assert.deepEqual(con((m) => { m.escenario.y = 18; }), ['Escenario choca con la fila A de General']);
  assert.deepEqual(con((m) => { delete m.escenario; }), []);
});

// --- Bandas verticales (fase 3) ----------------------------------------------

// «ambos» + una franja dividida al final (filas 20 a 23):
//   banda1 franja · banda2 vertical izquierda (7 columnas) con banda3 zona de mesas (4 de alto)
//                 · banda4 vertical derecha (el resto) con banda5 filas de General (2)
const conFranja = (api, preparar = (plano) => plano) => {
  const { plano } = planoDe(api, 'mixta-ambos');
  const franja = { id: 'banda1', tipo: 'division', verticales: [
    { id: 'banda2', ancho: 7, bandas: [{ id: 'banda3', tipo: 'mesas', alto: 4 }] },
    { id: 'banda4', bandas: [{ id: 'banda5', tipo: 'filas', zona: 'general', filas: 2 }] }] };
  const nuevo = preparar({ ...plano, bandas: [...plano.bandas, franja], siguienteBanda: 6 });
  return { plano: nuevo, sala: api.generarPlano('mixta-ambos', nuevo) };
};
const mesa = (id, x, y) => ({ id, x, y, largo: 2, cabeceras: false, unLado: false, giro: 0 });

test('una franja dividida reparte su ancho en verticales y toma el alto de la mas alta', () => {
  const api = cargar();
  const { sala } = conFranja(api);
  const franja = sala.bandas.at(-1);
  assert.equal(franja.tipo, 'division');
  assert.deepEqual([franja.y, franja.alto], [20, 4]);
  assert.deepEqual(franja.verticales.map((v) => [v.id, v.x, v.anchoOcupado, v.altoPila, v.alto]),
    [['banda2', 1, 7, 4, 4], ['banda4', 8, 7, 2, 4]]);
  assert.equal(sala.alto, 24);
  const resto = sala.regiones.find((r) => r.id === 'banda4:resto');
  assert.deepEqual([resto.x, resto.y, resto.ancho, resto.alto], [8, 22, 7, 2]);
  assert.deepEqual(api.hojasDe(sala.bandas).map((b) => b.id),
    ['escenario', 'luneta', 'mesas', 'general', 'banda3', 'banda5']);
  assert.equal(api.ubicar(sala.bandas, 'banda5').padre.id, 'banda4');
  assert.equal(sala.errorDeBandas, null);
});

test('las filas de una vertical usan las columnas de la sala en su tramo y siguen la numeracion', () => {
  const api = cargar();
  conFranja(api);
  const filas = api.butacas.filter((b) => b.banda === 'banda5');
  // Columnas 8 a 14 de «ambos»: 8, 9 y 11 a 14 (la 10 es pasillo).
  assert.deepEqual([...new Set(filas.map((b) => b.x))], [8, 9, 11, 12, 13, 14]);
  assert.equal(filas.length, 12);
  // General: la banda de siempre (filas 18-19) es A y B; la de la vertical (20-21), C y D.
  assert.deepEqual(['banda5-A1', 'banda5-B6'].map((id) => etiqueta(api, id)), ['General C1', 'General D6']);
  // Acaba en el borde derecho de la sala: su rotulo va a la derecha.
  const rotulos = api.muebles.filter((m) => m.tipo === 'rotulo' && m.banda === 'banda5');
  assert.deepEqual(rotulos.map((m) => [m.texto, m.x]), [['C', 15], ['D', 15]]);
});

test('las piezas se anclan a su region: cambiar el ancho de una vertical mueve lo de la derecha', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api, (p) => ({ ...p, mesas: [...p.mesas, mesa('M9', 6, 20)],
    bloquesFilas: [bloque('F1', 8, 22, { ancho: 3, filas: 2, zona: 'general' })] }));
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);

  const angosta = api.cambiarAnchoVertical(plano, sala, 'banda2', -2);
  const salaAngosta = api.generarPlano('mixta-ambos', angosta);
  assert.deepEqual(salaAngosta.bandas.at(-1).verticales.map((v) => [v.x, v.anchoOcupado]), [[1, 5], [6, 9]]);
  assert.deepEqual(angosta.bloquesFilas.map((b) => [b.x, b.y]), [[6, 22]]);    // viaja con la vertical derecha
  assert.deepEqual(angosta.mesas.filter((m) => m.id === 'M9').map((m) => [m.x, m.y]), [[6, 20]]);   // se queda
  assert.deepEqual(api.cambiarAnchoVertical(plano, sala, 'banda4', 1), { motivo: 'la última banda vertical ocupa el resto; cambia el ancho de las demás' });
  assert.deepEqual(api.cambiarAnchoVertical(plano, sala, 'banda2', 7), { motivo: 'la última banda vertical se quedaría sin ancho' });
});

test('crecer una banda dentro de una vertical recoloca el espacio libre de debajo', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api, (p) => ({ ...p,
    bloquesFilas: [bloque('F1', 8, 22, { ancho: 3, filas: 2, zona: 'general' })] }));
  // Las filas de la derecha pasan de 2 a 3: el espacio libre empieza en la 23 y el
  // bloque, anclado a el, baja y se sale de la sala.
  const mas = api.redimensionarBanda(plano, sala, 'banda5', 1);
  assert.deepEqual(mas.bloquesFilas.map((b) => b.y), [23]);
  const fallo = api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', mas));
  assert.deepEqual([fallo.pieza.id, fallo.motivo], ['F1', 'se sale de la sala']);
  // La zona de mesas de la izquierda pasa a 6 de alto: la franja crece y el bloque se queda.
  const alta = api.redimensionarBanda(plano, sala, 'banda3', 2);
  const salaAlta = api.generarPlano('mixta-ambos', alta);
  assert.deepEqual([salaAlta.bandas.at(-1).alto, salaAlta.alto], [6, 26]);
  assert.deepEqual(alta.bloquesFilas.map((b) => b.y), [22]);
  assert.equal(api.primeraPiezaQueNoCabe(salaAlta), null);
  assert.deepEqual(api.redimensionarBanda(plano, sala, 'banda1', 1), { motivo: 'su alto depende de las bandas que tiene dentro' });
});

test('mover verticales a los lados y la franja arriba o abajo lleva sus piezas', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api, (p) => ({ ...p, mesas: [...p.mesas, mesa('M9', 6, 20)],
    bloquesFilas: [bloque('F1', 8, 22, { ancho: 3, filas: 2, zona: 'general' })] }));
  const derecha = api.moverBanda(plano, sala, 'banda2', 1);
  const franja = derecha.bandas.at(-1);
  assert.deepEqual(franja.verticales.map((v) => [v.id, v.ancho]), [['banda4', 7], ['banda2', undefined]]);
  assert.deepEqual(derecha.bloquesFilas.map((b) => [b.x, b.y]), [[1, 22]]);
  assert.deepEqual(derecha.mesas.filter((m) => m.id === 'M9').map((m) => [m.x, m.y]), [[13, 20]]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', derecha)), null);
  assert.deepEqual(api.moverBanda(plano, sala, 'banda4', 1), { motivo: 'ya está a la derecha del todo' });

  const arriba = api.moverBanda(plano, sala, 'banda1', -1);   // sube por encima de General
  assert.deepEqual(arriba.bloquesFilas.map((b) => b.y), [20]);
  assert.deepEqual(arriba.mesas.filter((m) => m.id === 'M9').map((m) => m.y), [18]);
});

test('agregar y eliminar verticales y bandas dentro de ellas', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api, (p) => ({ ...p, mesas: [...p.mesas, mesa('M9', 6, 20)],
    bloquesFilas: [bloque('F1', 8, 22, { ancho: 3, filas: 2, zona: 'general' })] }));
  const tres = api.agregarVertical(plano, sala, 'banda1');
  const salaTres = api.generarPlano('mixta-ambos', tres);
  assert.deepEqual(salaTres.bandas.at(-1).verticales.map((v) => [v.x, v.anchoOcupado]), [[1, 7], [8, 3], [11, 4]]);

  const sinDerecha = api.eliminarBanda(plano, sala, 'banda4');
  assert.deepEqual(sinDerecha.bloquesFilas, []);
  assert.deepEqual(sinDerecha.bandas.at(-1).verticales.map((v) => [v.id, v.ancho]), [['banda2', undefined]]);
  const unaSola = api.generarPlano('mixta-ambos', sinDerecha);
  assert.deepEqual(api.eliminarBanda(sinDerecha, unaSola, 'banda2'),
    { motivo: 'una franja dividida necesita al menos una banda vertical; elimina la franja' });

  const sinFranja = api.eliminarBanda(plano, sala, 'banda1');
  assert.deepEqual([sinFranja.bloquesFilas.length, sinFranja.mesas.some((m) => m.id === 'M9')], [0, false]);

  const conMesas = api.agregarBandaEnVertical(plano, sala, 'banda4', 'mesas');
  const salaMesas = api.generarPlano('mixta-ambos', conMesas);
  assert.deepEqual(salaMesas.bandas.at(-1).verticales[1].bandas.map((b) => [b.tipo, b.y, b.alto]),
    [['filas', 20, 2], ['mesas', 22, 4]]);
  assert.equal(salaMesas.bandas.at(-1).alto, 6);
});

test('una franja dividida se guarda en el mapa y se valida al leer', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api);
  const extraido = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual(extraido.bandas.at(-1), {
    id: 'banda1', tipo: 'division',
    verticales: [
      { id: 'banda2', ancho: 7, bandas: [{ id: 'banda3', tipo: 'mesas', alto: 4 }] },
      { id: 'banda4', bandas: [{ id: 'banda5', tipo: 'filas', zona: 'general', filas: 2 }] },
    ],
  });
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Franja', extraido, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  const clave = api.registrarMapa(leido);
  assert.equal(api.generarPlano(clave).alto, 24);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  const franja = (m) => m.bandas.at(-1);
  assert.deepEqual(con((m) => { franja(m).verticales[0].ancho = 14; }),
    ['las bandas verticales de Franja dividida no caben en 14 columnas']);
  assert.ok(con((m) => { delete franja(m).verticales[0].ancho; })
    .includes('banda 5, vertical 1: ancho fuera de rango'));
  assert.ok(con((m) => { franja(m).verticales[1].bandas.push({ id: 'otra', tipo: 'division', verticales: [] }); })
    .includes('banda 5, vertical 2, banda 2: dentro de una vertical solo van filas, mesas o espacios'));
  assert.ok(con((m) => { franja(m).verticales = []; })
    .includes('banda 5: debe tener de 1 a 6 bandas verticales'));
  assert.ok(con((m) => { franja(m).verticales[1].id = 'banda2'; })
    .includes('banda 5, vertical 2: id no válido o repetido'));
});

// --- Duplicar, nombres y capas -------------------------------------------------

test('duplicar una mesa: id nuevo, misma forma, junto a la original y con sus bloqueadas', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  plano.bloqueadas = [...plano.bloqueadas, 'M1-N1'];
  // A la derecha de M1 hay un pasillo y debajo esta M4: va al sitio libre mas cercano.
  const copia = api.duplicarPieza(plano, sala, 'M1');
  assert.deepEqual(copia.mesas.at(-1), { id: 'M7', x: 2, y: 14, largo: 2, cabeceras: false, unLado: false, giro: 0 });
  assert.equal(copia.siguiente, 8);
  assert.ok(copia.bloqueadas.includes('M1-N1') && copia.bloqueadas.includes('M7-N1'));
  assert.equal(plano.mesas.length, 6);   // no toca el plano de entrada
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', copia)), null);
  assert.equal(api.butacas.find((b) => b.id === 'M7-N1').estado, 'bloqueada');
  assert.deepEqual(api.duplicarPieza(plano, sala, 'escenario'), { motivo: 'el escenario no se puede duplicar' });
});

test('duplicar un bloque: a su derecha si cabe, con «(copia)» en su nombre propio', () => {
  const api = cargar();
  const { plano, sala } = conBloques(api, 'mixta-ambos', bloque('F1', 1, 14, { ancho: 3, nombre: 'Palco' }));
  const copia = api.duplicarPieza(plano, sala, 'F1');
  assert.deepEqual(copia.bloquesFilas.map((b) => [b.id, b.x, b.y, b.nombre]), [['F1', 1, 14, 'Palco'], ['F2', 4, 14, 'Palco (copia)']]);
  assert.equal(copia.siguienteBloque, 3);
  // Un nombre largo se recorta para que quepa el sufijo.
  const largo = conBloques(api, 'mixta-ambos', bloque('F1', 1, 14, { ancho: 3, nombre: 'x'.repeat(40) }));
  const nombre = api.duplicarPieza(largo.plano, largo.sala, 'F1').bloquesFilas[1].nombre;
  assert.deepEqual([nombre.length, nombre.endsWith(' (copia)')], [40, true]);
});

test('duplicar una banda de filas: debajo de la original, ids nuevos y la numeracion sigue', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const copia = api.duplicarBanda(plano, sala, 'general');
  assert.deepEqual(copia.bandas.map((b) => b.id), ['escenario', 'luneta', 'mesas', 'general', 'banda1']);
  assert.equal(copia.siguienteBanda, 2);
  assert.deepEqual(copia.bloqueadas, ['general-B11', 'general-B12', 'banda1-B11', 'banda1-B12']);
  const salaCopia = api.generarPlano('mixta-ambos', copia);
  assert.deepEqual(resumenBandas(salaCopia).slice(-2), ['General@18+2', 'General 2@20+2']);
  // La ocupacion no se copia; la etiqueta sigue siendo la de la zona.
  assert.ok(api.butacas.filter((b) => b.banda === 'banda1').every((b) => b.estado !== 'ocupada'));
  assert.deepEqual(['banda1-A1', 'banda1-B12'].map((id) => etiqueta(api, id)), ['General C1', 'General D12']);
  // La luneta, arriba del todo: lo de debajo baja con sus mesas.
  const luneta = api.duplicarBanda(plano, sala, 'luneta');
  assert.deepEqual(posiciones(luneta.mesas), { M1: 10, M2: 10, M3: 10, M4: 14, M5: 14, M6: 14 });
  assert.deepEqual(api.duplicarBanda(plano, sala, 'escenario'), { motivo: 'la franja del escenario no se puede duplicar' });
});

test('duplicar una zona de mesas copia sus mesas a la misma distancia', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const copia = api.duplicarBanda(plano, sala, 'mesas');
  assert.deepEqual(posiciones(copia.mesas), { M1: 7, M2: 7, M3: 7, M4: 11, M5: 11, M6: 11,
                                              M7: 20, M8: 20, M9: 20, M10: 24, M11: 24, M12: 24 });
  assert.deepEqual(copia.mesas.slice(6).map((m) => m.x), [2, 7, 12, 2, 7, 12]);
  assert.equal(copia.siguiente, 13);
  const salaCopia = api.generarPlano('mixta-ambos', copia);
  assert.deepEqual([salaCopia.alto, api.primeraPiezaQueNoCabe(salaCopia)], [33, null]);
});

test('duplicar una franja o una vertical copia todo lo de dentro con ids nuevos', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api, (p) => ({ ...p, mesas: [...p.mesas, mesa('M9', 6, 20)], siguiente: 10,
    bloquesFilas: [bloque('F1', 8, 22, { ancho: 3, filas: 2, zona: 'general', nombre: 'Palco' })], siguienteBloque: 2,
    bloqueadas: ['F1-1-1', 'banda5-A2', 'M9-N1'] }));

  const franja = api.duplicarBanda(plano, sala, 'banda1');
  assert.deepEqual(api.hojasDe(franja.bandas).map((b) => b.id).slice(-4), ['banda3', 'banda5', 'banda8', 'banda10']);
  assert.deepEqual(franja.bandas.at(-1).verticales.map((v) => [v.id, v.ancho]), [['banda7', 7], ['banda9', undefined]]);
  assert.deepEqual(franja.mesas.slice(-2).map((m) => [m.id, m.x, m.y]), [['M9', 6, 20], ['M10', 6, 24]]);
  assert.deepEqual(franja.bloquesFilas.map((b) => [b.id, b.x, b.y, b.nombre]),
    [['F1', 8, 22, 'Palco'], ['F2', 8, 26, 'Palco (copia)']]);
  assert.deepEqual(franja.bloqueadas, ['F1-1-1', 'banda5-A2', 'M9-N1', 'F2-1-1', 'banda10-A2', 'M10-N1']);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', franja)), null);

  // La ultima vertical (7 columnas) se parte entre ella y su copia.
  const ultima = api.duplicarBanda(plano, sala, 'banda4');
  assert.deepEqual(ultima.bandas.at(-1).verticales.map((v) => [v.id, v.ancho]), [['banda2', 7], ['banda4', 3], ['banda6', undefined]]);
  assert.deepEqual(ultima.bloquesFilas.map((b) => [b.id, b.x, b.y]), [['F1', 8, 22], ['F2', 11, 22]]);
  assert.equal(api.primeraPiezaQueNoCabe(api.generarPlano('mixta-ambos', ultima)), null);
});

test('una vertical con 1 columna o una franja llena de verticales no se duplican', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api);
  const angosta = api.cambiarAnchoVertical(plano, sala, 'banda2', 6);   // 13 y 1 columnas
  assert.deepEqual(api.duplicarBanda(angosta, api.generarPlano('mixta-ambos', angosta), 'banda4'),
    { motivo: 'no queda ancho para la copia: Vertical 2 mide 1 columna' });
  let llena = api.cambiarAnchoVertical(plano, sala, 'banda2', -6);   // 1 y 13 columnas
  for (let i = 0; i < 4; i++) llena = api.agregarVertical(llena, api.generarPlano('mixta-ambos', llena), 'banda1');
  assert.deepEqual(api.duplicarBanda(llena, api.generarPlano('mixta-ambos', llena), 'banda2'),
    { motivo: 'ya tiene el máximo de bandas verticales (6)' });
});

test('renombrar bandas y verticales: se guarda, se limpia y sobrevive al cambio de zona', () => {
  const api = cargar();
  const { plano } = conFranja(api);
  let nuevo = api.renombrarBanda(plano, 'banda4', '  Palcos derechos  ');
  nuevo = api.renombrarBanda(nuevo, 'general', 'Gradas');
  nuevo = api.cambiarZonaBanda(nuevo, 'general', 'luneta');
  const salaNueva = api.generarPlano('mixta-ambos', nuevo);
  assert.equal(salaNueva.bandas.at(-1).verticales[1].nombre, 'Palcos derechos');
  assert.equal(api.ubicar(salaNueva.bandas, 'general').item.nombre, 'Gradas');
  // Cambiar el contenedor no reasigna las pertenencias ya resueltas.
  assert.equal(etiqueta(api, 'general-A1'), 'General A1');
  // planoDesdeSala conserva los nombres propios, no los de por defecto.
  const extraido = api.planoDesdeSala('mixta-ambos', salaNueva);
  assert.deepEqual([extraido.bandas[3].nombre, extraido.bandas[4].nombre, extraido.bandas[4].verticales[1].nombre],
    ['Gradas', undefined, 'Palcos derechos']);
  // Vacio: vuelve al nombre por defecto. El escenario no lleva nombre.
  const sinNombre = api.generarPlano('mixta-ambos', api.renombrarBanda(nuevo, 'banda4', '   '));
  assert.equal(sinNombre.bandas.at(-1).verticales[1].nombre, 'Vertical 2');
  assert.equal(api.renombrarBanda(nuevo, 'nada', 'a').motivo, 'esa banda ya no existe');
  assert.equal(api.renombrarBanda(plano, 'mesas', 'y'.repeat(60)).bandas[2].nombre.length, 40);
  assert.deepEqual(api.renombrarBanda(plano, 'escenario', 'a'), { motivo: 'la franja del escenario no lleva nombre' });
  // Y se guarda en el mapa.
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Nombres', nuevo, null)));
  const { mapa: leido } = api.validarMapa(mapa);
  assert.equal(api.generarPlano(api.registrarMapa(leido)).bandas.at(-1).verticales[1].nombre, 'Palcos derechos');
});

test('subtitulos: las bandas de la sala en el margen, las verticales en su borde', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api);
  const subtitulos = api.muebles.filter((m) => m.tipo === 'subtitulo');
  assert.deepEqual(subtitulos.map((m) => [m.lugar, m.banda, m.texto, m.x, m.y]), [
    ['margen', 'luneta', 'Luneta', -2, 2],
    ['margen', 'mesas', 'Mesas', -2, 5],
    ['margen', 'general', 'General', -2, 18],
    ['margen', 'banda1', 'Franja dividida', -3, 20],
    ['borde', 'banda3', 'Vertical 1 · Mesas 2', 1, 20],
    ['borde', 'banda5', 'Vertical 2 · General 2', 8, 20],
  ]);
  // Una segunda banda dentro de una vertical lleva su propio subtitulo.
  api.generarPlano('mixta-ambos', api.agregarBandaEnVertical(plano, sala, 'banda4', 'mesas'));
  assert.deepEqual(api.muebles.filter((m) => m.tipo === 'subtitulo').at(-1),
    { tipo: 'subtitulo', lugar: 'borde', banda: 'banda6', texto: 'Mesas 3', x: 8, y: 22 });
});

test('capas y seleccion de bandas por celda: clic a clic se sube por el arbol', () => {
  const api = cargar();
  const { sala } = conFranja(api);
  assert.deepEqual(api.capasDe(sala.bandas),
    ['luneta', 'mesas', 'general', 'banda1', 'banda2', 'banda3', 'banda4', 'banda5']);
  // Celda (9, 20): filas de la vertical derecha.
  assert.deepEqual([null, 'banda5', 'banda4', 'banda1'].map((actual) => api.bandaEnCelda(sala, 9, 20, actual)),
    ['banda5', 'banda4', 'banda1', null]);
  assert.equal(api.bandaEnCelda(sala, 9, 23), 'banda4');           // espacio libre bajo las filas
  assert.equal(api.bandaEnCelda(sala, 3, 0), null);                // la franja del escenario
  assert.equal(api.bandaEnCelda(sala, 3, 3, 'mesas'), 'luneta');   // con otra seleccionada, la de la celda
});

// --- Mapa en blanco: lienzo, espacios y escenario opcional ---------------------

test('hoja: los dos lados tienen limites independientes sin alterar el plano original', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo, sala);
  const antes = structuredClone(plano);
  for (const n of [4,301,5.5,NaN,Infinity,null,'20']) {
    assert.match(a.cambiarTamanoHoja(plano,sala,n,20).motivo,/enteros/);
    assert.match(a.cambiarTamanoHoja(plano,sala,20,n).motivo,/enteros/);
  }
  for (const [ancho,alto] of [[5,5],[5,300],[300,5],[300,300]]) {
    const nuevo = a.cambiarTamanoHoja(plano,sala,ancho,alto);
    const otra = a.generarPlano(tipo,nuevo);
    assert.deepEqual(otra.hoja,{ancho,alto});
    assert.equal(otra.errorDeBandas || null,null);
    assert.equal(a.butacas.length,0);
    assert.deepEqual(a.planoDesdeSala(tipo,otra).hoja,{ancho,alto});
    const p = {id:'B1',tipo:'butaca',x:ancho,y:alto-1,giro:0};
    assert.equal(a.motivoNoCabe(otra,new Map(),p),null);
    assert.ok(a.motivoNoCabe(otra,new Map(),{...p,x:ancho+1}));
    assert.ok(a.motivoNoCabe(otra,new Map(),{...p,y:alto}));
    assert.ok(a.fueraDeSala(otra,ancho+1,0));
    assert.equal(a.fueraDeSala(otra,ancho,alto-1),false);
    const mapa = a.mapaDesdePlano('Extremos',nuevo,'');
    assert.deepEqual(a.validarMapa(mapa).mapa.hoja,{ancho,alto});
  }
  assert.deepEqual(plano,antes);
});

test('hoja: ampliar conserva distribucion, escenario, inventario, ocupacion y pasillos', () => {
  const a = cargar(), tipo = 'mixta-ambos';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo,sala);
  const foto = () => a.butacas.map(b=>[b.id,b.x,b.y,b.fila,b.numero,b.zona,b.estado]);
  a.generarPlano(tipo,plano);
  const antes = foto();
  const nuevo = a.cambiarTamanoHoja(plano,sala,70,55);
  const otra = a.generarPlano(tipo,nuevo);
  assert.deepEqual(foto(),antes);
  for (const k of ['bandas','escenario','mesas','distribucion','identidadFisica']) assert.deepEqual(nuevo[k],plano[k]);
  const mesa = {id:'M7',x:67,y:50,largo:2,giro:0};
  assert.equal(a.motivoNoCabe(otra,new Map(),mesa),null);
  assert.match(a.motivoNoCabe(otra,new Map(),{...mesa,x:5}),/pasillo/);
  assert.match(a.cambiarTamanoHoja(nuevo,otra,70,sala.alto-1).motivo,/contenido/);
  const mapa = a.mapaDesdePlano('Sala',nuevo,'');
  assert.match(a.validarMapa({...mapa,hoja:{ancho:69,alto:19}}).errores.join(),/bandas/);
  assert.equal(a.agregarLateral(nuevo,otra,'izquierdo').hoja.ancho,77);
  assert.equal(nuevo.hoja.ancho,70);
  assert.match(a.agregarLateral({...nuevo,hoja:{ancho:294,alto:55}},otra,'derecho').motivo,/máximo/);
});

test('hoja: minimo por pieza, escenario, fila libre y region girada', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo,sala);
  plano.escenario = {x:4,y:3,ancho:16,alto:2};
  plano.formas = [{id:'P1',tipo:'forma',forma:'pista',x:3,y:14,ancho:5,alto:3}];
  assert.deepEqual(a.minimoHoja(plano,sala),{ancho:19,alto:17});
  assert.match(a.cambiarTamanoHoja(plano,sala,18,17).motivo,/19 × 17/);
  const corto = a.cambiarTamanoHoja(plano,sala,19,17);
  assert.equal(a.primeraPiezaQueNoCabe(a.generarPlano(tipo,corto)),null);
  const p = {tipo:'filas',id:'F1',x:22.2,y:10,ancho:3,filas:1,giro:15,geometria:a.geometriaInicial()};
  const minimo = a.minimoHoja({...plano,bloquesFilas:[p]},sala);
  assert.ok(minimo.ancho>22);
  assert.equal(a.motivoNoCabe(sala,new Map(),p),null);
  assert.ok(a.motivoNoCabe({...sala,hoja:{ancho:minimo.ancho-1,alto:20}},new Map(),p));
  const region = {id:'region1',nombre:'Palco',x:21,y:14,ancho:5,alto:8,giro:90};
  plano.regionesLibres = [region];
  assert.deepEqual(a.minimoHoja(plano,sala),{ancho:20,alto:19});
  assert.match(a.cambiarTamanoHoja(plano,sala,20,18).motivo,/contenido/);
  const ajustado = a.cambiarTamanoHoja(plano,sala,20,19);
  assert.match(a.cambiarRegion(ajustado,sala,region.id,{x:1}).motivo,/región/);
  const mapa = a.mapaDesdePlano('Regiones',ajustado,'');
  mapa.regionesLibres[0].y++;
  assert.match(a.validarMapa(mapa).errores.join(),/región/);
});

test('hoja: solo se recorta el espacio sin referencias y se usa todo el ancho nuevo', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo,sala);
  for (const valores of [{guias:true},{zona:'luneta'}]) {
    const protegido = {...plano,bandas:[{...plano.bandas[0],...valores}]};
    assert.match(a.cambiarTamanoHoja(protegido,sala,29,20).motivo,/30 × 20/);
  }
  const mapa = a.mapaDesdePlano('Fondo',plano,'');
  assert.match(a.validarMapa({...mapa,hoja:{ancho:29,alto:20}}).errores.join(),/bandas/);
  const minimo = a.cambiarTamanoHoja(plano,sala,5,5);
  const region = a.agregarRegion(minimo,'General').regionesLibres[0];
  assert.deepEqual([region.ancho,region.alto],[5,5]);
  const grande = a.cambiarTamanoHoja(plano,sala,80,40);
  const otra = a.generarPlano(tipo,grande);
  assert.equal(a.agregarEscenario(grande,otra).escenario.ancho,80);
  const p = {id:'B1',tipo:'butaca',x:83,y:39,giro:0};
  assert.equal(a.colocarCerca(otra,new Map(),p).x,80);
  const r = {id:'region1',x:1,y:0,ancho:9,alto:8,giro:90};
  assert.match(a.cambiarTamanoHoja({...plano,regionesLibres:[r]},sala,60,40).motivo,/región/);
  r.giro = 0; r.x = 2.1; r.y = 3.2;
  assert.deepEqual(a.minimoHoja({...plano,regionesLibres:[r]},sala),{ancho:11,alto:12});
});

test('hoja: los tamanos heredados fuera del intervalo se abren sin recortar ni normalizar', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const plano = a.planoDesdeSala(tipo,a.generarPlano(tipo));
  plano.distribucion.bloques = [3];
  plano.bandas = Array.from({length:8},(_,i)=>({id:'banda'+(i+1),tipo:'espacio',alto:40}));
  plano.siguienteBanda = 9;
  const viejo = {...a.mapaDesdePlano('Antiguo',plano,''),version:8};
  const leido = a.validarMapa(viejo).mapa;
  assert.equal(leido.hoja,undefined);
  const sala = a.generarPlano(a.definicionDeMapa(leido));
  assert.deepEqual(sala.hoja,{ancho:3,alto:320});
  assert.match(a.cambiarTamanoHoja(leido,sala,5,300).motivo,/320/);
});

test('hoja: niveles independientes y rechazo de datos corruptos en ambos pisos', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo,sala);
  const bajo = a.cambiarTamanoHoja(plano,sala,75,50);
  const alto = a.agregarNivel(bajo,'Palcos');
  assert.equal(alto.hoja,undefined);
  const arriba = a.generarPlano(tipo,alto);
  assert.deepEqual(arriba.hoja,{ancho:30,alto:30});
  const segundo = a.cambiarTamanoHoja(alto,arriba,16,12);
  const mapa = a.mapaDesdePlano('Dos niveles',segundo,'');
  const leido = a.validarMapa(JSON.parse(JSON.stringify(mapa))).mapa;
  assert.deepEqual(leido.hoja,{ancho:75,alto:50});
  assert.deepEqual(leido.niveles[1].plano.hoja,{ancho:16,alto:12});
  assert.deepEqual(a.generarPlano(a.definicionDeMapa(leido)).hoja,leido.hoja);
  for (const hoja of [null,false,{},[],{ancho:301,alto:50},{ancho:30,alto:4},{ancho:30,alto:20.5}]) {
    assert.match(a.validarMapa({...mapa,hoja}).errores.join(),/hoja/);
    const copia = structuredClone(mapa);
    copia.niveles[1].plano.hoja = hoja;
    assert.match(a.validarMapa(copia).errores.join(),/Palcos.*hoja/);
  }
  const viejo = a.validarMapa({...mapa,version:8}).mapa;
  assert.equal(viejo.hoja,undefined);
  assert.equal(viejo.niveles[1].plano.hoja,undefined);
});

test('hoja: la revision anterior conserva su huella y la personalizada queda congelada', () => {
  const a = cargar(), anterior = ejemploConector().mapa;
  const leido = a.validarMapa(anterior).mapa;
  assert.equal(leido.version,9);
  assert.equal(leido.hoja,undefined);
  assert.equal(leido.revisionFisica.huella,anterior.revisionFisica.huella);
  const sala = a.generarPlano(a.definicionDeMapa(leido));
  assert.deepEqual(sala.hoja,{ancho:sala.ancho,alto:sala.alto});
  assert.match(a.cambiarTamanoHoja(leido,sala,90,90).motivo,/borrador/);
  const nuevo = {...leido,hoja:{ancho:90,alto:90}};
  assert.match(a.validarMapa(nuevo).errores.join(),/modificada/);
  nuevo.revisionFisica.estado = 'borrador';
  const congelado = a.publicarRevisionFisica(nuevo).mapa;
  assert.deepEqual(a.validarMapa(congelado).mapa.hoja,nuevo.hoja);
  congelado.hoja.alto++;
  assert.match(a.validarMapa(congelado).errores.join(),/modificada/);
});

test('colocacion: encaja la huella en los cuatro bordes sin atraer desde fuera de la hoja', () => {
  const a = cargar();
  const sala = {hoja:{ancho:70,alto:45}};
  const origen = (x,y) => a.origenDeInsercion(sala,{ancho:5,alto:4},{x,y});
  assert.deepEqual(origen(1,0),{x:1,y:0});
  assert.deepEqual(origen(70,0),{x:66,y:0});
  assert.deepEqual(origen(1,44),{x:1,y:41});
  assert.deepEqual(origen(70,44),{x:66,y:41});
  assert.deepEqual(origen(23,15),{x:21,y:13});
  assert.deepEqual(origen(0,-1),{x:0,y:-1});
  assert.deepEqual(origen(71,45),{x:71,y:45});
  assert.deepEqual(a.origenDeInsercion(sala,{ancho:80,alto:60},{x:35,y:26}),{x:1,y:0});
});

test('colocacion: solo propone la ampliacion minima viable, sin gastar IDs ni modificar el origen', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const sala = a.generarPlano(tipo), plano = a.planoDesdeSala(tipo,sala);
  const antes = structuredClone(plano);
  const forma = {tipo:'forma',id:'P1',forma:'pista',ancho:4,alto:4};
  const ampliar = (x,y) => a.ampliacionParaColocar(plano,sala,[{...forma,x,y}],true);
  assert.deepEqual(ampliar(29,19)?.hoja,{ancho:32,alto:23});
  assert.deepEqual(ampliar(31,0)?.hoja,{ancho:34,alto:20});
  assert.deepEqual(ampliar(1,20)?.hoja,{ancho:30,alto:24});
  assert.deepEqual(ampliar(297,296)?.hoja,{ancho:300,alto:300});
  for (const [x,y] of [[1,0],[0,20],[31,-1],[298,296],[297,297]]) assert.equal(ampliar(x,y),null);
  assert.deepEqual(plano,antes);
  assert.deepEqual(ampliar(31,2).formas,[]);
  assert.equal(ampliar(31,2).siguienteForma,antes.siguienteForma);
  plano.revisionFisica.estado = 'publicada';
  assert.equal(ampliar(31,0),null);
});

test('colocacion: respeta ocupaciones, pasillos, aforo y el grupo completo al ampliar', () => {
  const a = cargar(), tipo = 'mapa-en-blanco';
  const plano = a.planoDesdeSala(tipo,a.generarPlano(tipo));
  const b = (id,x,y) => ({id,tipo:'butaca',x,y,giro:0});
  plano.butacasSueltas = [b('B1',30,19),b('B2',29,19),b('B3',30,18)];
  const barra = {tipo:'forma',forma:'barra',id:'P1',x:29,y:15,ancho:2,alto:1};
  plano.formas = [barra];
  const sala = a.generarPlano(tipo,plano);
  const ampliar = (destinos,nueva=false) => a.ampliacionParaColocar(plano,sala,destinos,nueva);
  assert.deepEqual(ampliar([b('B1',31,19),b('B2',30,19)])?.hoja,{ancho:31,alto:20});
  assert.equal(ampliar([b('B1',31,18),b('B2',30,18)]),null);
  assert.equal(ampliar([b('B1',31,18),b('B2',31,18)]),null);
  assert.equal(ampliar([{...barra,x:30}],true),null);
  const libre = {id:'F1',tipo:'filas',x:31.2,y:21.1,ancho:1,filas:1,giro:0,geometria:a.geometriaInicial()};
  assert.deepEqual(ampliar([libre],true)?.hoja,{ancho:32,alto:23});
  a.butacas.length = a.BUTACAS_MAXIMAS;
  a.butacas.fill({nivel:'n2'},3);
  assert.equal(ampliar([b('B4',31,19)],true),null);
  const mixta = a.generarPlano('mixta-ambos');
  const conPasillos = a.planoDesdeSala('mixta-ambos',mixta);
  const mesa = {id:'M1',x:5,y:mixta.alto,largo:2,giro:0};
  assert.equal(a.ampliacionParaColocar(conPasillos,mixta,[mesa],true),null);
});

const conLienzo = (api, preparar = (plano) => plano) => {
  const { plano } = planoDe(api, 'mapa-en-blanco');
  // Estos recorridos usan la geometria del lienzo anterior a la version 9.
  plano.distribucion.bloques = [20];
  plano.bandas[0].alto = 10;
  const nuevo = preparar(plano);
  return { plano: nuevo, sala: api.generarPlano('mapa-en-blanco', nuevo) };
};

const lienzoDiseno = (a, puntos) => {
  const { plano, sala } = conLienzo(a, p => ({ ...p, siguienteButaca:puntos.length + 1,
    butacasSueltas:puntos.map(([x,y],i) => ({ id:'B' + (i+1), tipo:'butaca', x, y, giro:0 })) }));
  return { plano:a.sincronizarIdentidad(plano), sala };
};

test('diseno: el lazo toma centros dentro del poligono concavo en ambos sentidos', () => {
  const a = cargar();
  const piezas = [[1,1],[5,1],[1,5],[5,5]].map(([x,y],i) => ({ id:'P'+i, tipo:'forma', forma:'pista', x,y,ancho:2,alto:2 }));
  const puntos = [[1.5,1.5],[7,1.5],[7,3],[3,3],[3,7],[1.5,7]].map(([x,y]) => ({x,y}));
  assert.deepEqual(a.piezasEnLazo(piezas,puntos), ['P0','P1','P2']);
  assert.deepEqual(a.piezasEnLazo(piezas,puntos.reverse()), ['P0','P1','P2']);
  assert.deepEqual(a.piezasEnLazo(piezas,puntos.slice(0,2)), []);
  assert.deepEqual(a.piezasEnLazo(piezas,[{x:3,y:1},{x:7,y:1},{x:7,y:3},{x:3,y:3}]), ['P1']);
});

test('diseno: alinear y repartir por ambos ejes respeta extremos y rechaza choques sin desplazar', () => {
  const a = cargar();
  const { plano, sala } = lienzoDiseno(a, [[1,1],[3,2],[10,7],[1,2]]);
  const original = structuredClone(plano);
  const ids = ['B3','B1','B2'];
  const cambiar = (eje, repartir, seleccion=ids) => a.ordenarPiezas(plano, sala, seleccion, eje, repartir);
  assert.ok(cambiar('x',false).motivo);
  assert.ok(cambiar('x',true,ids.slice(1)).motivo);
  assert.ok(cambiar('y',false,['B1','escenario']).motivo);
  assert.deepEqual(cambiar('y',false).plano.butacasSueltas.map(b => b.y), [1,1,1,2]);
  assert.deepEqual(cambiar('x',true).plano.butacasSueltas.map(b => b.x), [1,6,10,1]);
  assert.deepEqual(cambiar('y',true).plano.butacasSueltas.map(b => b.y), [1,4,7,2]);
  assert.deepEqual(cambiar('x',true,['B1','B2','B4']).plano.butacasSueltas.map(b => b.x), [1,3,10,2]);
  assert.ok(cambiar('y',true,['B1','B2','B4']).motivo);
  assert.ok(cambiar('y',false,['B1','B4']).motivo);
  assert.deepEqual(plano,original);
});

test('diseno: distribuir piezas de distintos anchos deja huecos iguales', () => {
  const a = cargar();
  const { plano, sala } = conLienzo(a, p => ({ ...p, formas:[[1,5],[6,2],[14,1]].map(([x,ancho],i) =>
    ({id:'P'+(i+1),tipo:'forma',forma:'barra',x,y:1,ancho,alto:1})) }));
  const resultado = a.ordenarPiezas(plano,sala,['P3','P2','P1'],'x',true);
  assert.deepEqual(resultado.plano.formas.map(p => p.x), [1,9,14]);
});

test('diseno: serie y pegado conservan la instantanea, generan IDs y rechazan lotes parciales', () => {
  const a = cargar();
  const { plano, sala } = lienzoDiseno(a, [[1,0],[2,1],[9,0]]);
  const origen = a.copiarPlano(plano);
  origen.bloqueadas = ['B1'];
  origen.zonasDeAsiento.B1 = 'general';
  origen.zonasFisicasConfirmadas.B1 = 'general';
  origen.identidadFisica.B1.sectorId = 'sector1';
  origen.identidadFisica.B1.filaId = 'fila1';
  origen.identidadFisica.B1.numero = '03';
  origen.butacasSueltas[0].giro = 90;
  const antes = structuredClone(plano);
  const serie = (n,eje='x',espacio=1,destino,ids=['B1','B2']) => a.repetirPiezas(plano,sala,origen,ids,n,eje,espacio,destino);
  const r = serie(2);
  assert.deepEqual(r.ids,['B4','B5','B6','B7']);
  assert.deepEqual(r.plano.butacasSueltas.slice(3).map(p=>[p.x,p.y,p.giro]), [[4,0,90],[5,1,0],[7,0,90],[8,1,0]]);
  assert.deepEqual(r.plano.bloqueadas, ['B4','B6']);
  assert.equal(r.plano.zonasDeAsiento.B4,'general');
  assert.equal(r.plano.zonasFisicasConfirmadas.B6,'general');
  assert.deepEqual(r.plano.identidadFisica.B4, {id:'B4',zona:origen.identidadFisica.B1.zona,nivel:'n1',sectorId:'sector1'});
  assert.deepEqual(serie(1,'y',2).plano.butacasSueltas.slice(3).map(p=>[p.x,p.y]), [[1,4],[2,5]]);
  assert.deepEqual(serie(1,'x',0,{x:14,y:5}).plano.butacasSueltas.slice(3).map(p=>[p.x,p.y]), [[14,5],[15,6]]);
  for (const n of [0,1.5,51]) assert.ok(serie(n).motivo);
  assert.ok(serie(1,'x',-1).motivo);
  assert.ok(serie(1,'x',0,{x:1.5,y:2}).motivo);
  assert.ok(serie(1,'x',0,undefined,['escenario']).motivo);
  assert.match(serie(4,'x',0).motivo,/copia 4.*choca/);
  assert.match(serie(4,'y').motivo,/se sale/);
  origen.butacasSueltas[1].x = 1;
  origen.butacasSueltas[1].y = 0;
  assert.match(serie(1).motivo,/choca/);
  assert.deepEqual(plano,antes);
});

test('diseno: la serie copia el nombre y reancla los ajustes al ID nuevo sin rebasar el aforo', () => {
  const a = cargar();
  const bloque = {id:'F1',tipo:'filas',nombre:'Fondo',x:1,y:0,ancho:2,filas:1,giro:0,geometria:a.geometriaInicial(),
    ajustes:{'1-1':{id:'F1-1-1',dx:0,dy:0,giro:15}}};
  const { plano, sala } = conLienzo(a, p => ({...p,bloquesFilas:[bloque],siguienteBloque:2}));
  const origen = a.sincronizarIdentidad(plano);
  const repetir = () => a.repetirPiezas(origen,sala,origen,['F1'],1,'x',0);
  const copia = repetir().plano.bloquesFilas[1];
  assert.equal(copia.nombre,'Fondo (copia)');
  assert.deepEqual(copia.ajustes['1-1'],{id:'F2-1-1',dx:0,dy:0,giro:15});
  assert.equal(origen.bloquesFilas[0].ajustes['1-1'].id,'F1-1-1');
  a.butacas.length = a.BUTACAS_MAXIMAS;
  assert.ok(repetir().motivo);
});

test('diseno: el asistente conserva ceros, pasa de Z a AA y detecta etiquetas duplicadas', () => {
  const a = cargar();
  const bloque = { id:'F1', tipo:'filas', ancho:2, filas:2, x:1,y:0,giro:0 };
  const { plano } = conLienzo(a, p => ({ ...p, bloquesFilas:[bloque] }));
  const oficial = a.cambiarNumeracion(plano,'oficial');
  const original = structuredClone(oficial);
  const numerar = (fila, numero) => a.numerarBloqueNuevo(oficial,bloque,fila,numero);
  const r = numerar('Z','09');
  assert.deepEqual(Object.values(r.plano.identidadFisica).map(f=>[f.fila,f.numero]), [['Z','09'],['Z','10'],['AA','09'],['AA','10']]);
  assert.deepEqual(oficial, original);
  assert.ok(a.numerarBloqueNuevo(plano,bloque,'A','1').motivo);
  assert.ok(numerar('1','01').motivo);
  assert.ok(numerar('A','-1').motivo);
  oficial.identidadFisica.B7 = { ...oficial.identidadFisica['F1-1-1'], id:'B7', fila:'AA',numero:'10' };
  assert.match(numerar('Z','09').motivo,/AA · 10/);
});

test('el mapa en blanco es un lienzo de 30 × 20 sin pasillos, sin escenario y vacio', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mapa-en-blanco');
  assert.deepEqual([sala.ancho, sala.alto, sala.columnas.length, sala.lienzo], [30, 20, 30, true]);
  assert.deepEqual([api.butacas.length, api.mesas.length, api.bloquesFilas.length, api.escenario.ausente], [0, 0, 0, true]);
  assert.deepEqual(api.muebles.map((m) => m.tipo), ['subtitulo']);   // ni escenario ni rotulos
  assert.deepEqual(resumenBandas(sala), ['Espacio@0+20']);
  assert.deepEqual([plano.escenario, plano.lienzo, plano.bandas], [null, true, [{ id: 'espacio', tipo: 'espacio', alto: 20 }]]);
  // Sin escenario nada ocupa celdas: una mesa cabe en la esquina.
  assert.equal(api.celdasOcupadas(null).size, 0);
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);
});

test('los espacios: alto propio, nombre numerado, guias de fila y dentro de verticales', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => api.agregarBanda(api.alternarGuias(p, 'espacio'), 'espacio', 20));
  assert.deepEqual(resumenBandas(sala), ['Espacio@0+10', 'Espacio 2@10+4']);
  // Guias A a J a la izquierda del primer espacio; no son butacas.
  const guias = api.muebles.filter((m) => m.tipo === 'guia');
  assert.deepEqual(guias.map((m) => m.texto).join(''), 'ABCDEFGHIJ');
  assert.ok(guias.every((m) => m.x === 0 && m.banda === 'espacio'));
  assert.equal(api.butacas.length, 0);
  assert.deepEqual(api.alternarGuias(plano, 'espacio').bandas[0], { id: 'espacio', tipo: 'espacio', alto: 10 });
  assert.deepEqual(api.redimensionarBanda(plano, sala, 'banda1', 2).bandas[1].alto, 6);
  assert.deepEqual(api.alternarGuias(api.planoDesdeSala('mixta-ambos', api.generarPlano('mixta-ambos')), 'luneta'),
    { motivo: 'las guías de fila son para los espacios' });
  // En una vertical: el de la derecha lleva las guias a la derecha de la sala.
  const franja = api.agregarBanda(plano, 'division', 20);
  const conEspacio = api.agregarBandaEnVertical(franja, api.generarPlano('mapa-en-blanco', franja), 'banda5', 'espacio');
  const guiada = api.alternarGuias(conEspacio, 'banda7');
  const salaGuiada = api.generarPlano('mapa-en-blanco', guiada);
  assert.deepEqual(api.ubicar(salaGuiada.bandas, 'banda7').item.nombre, 'Espacio 5');
  assert.deepEqual(api.muebles.filter((m) => m.tipo === 'guia' && m.banda === 'banda7').map((m) => [m.texto, m.x, m.y]),
    [['A', 21, 18], ['B', 21, 19], ['C', 21, 20], ['D', 21, 21]]);
});

test('sin escenario las filas miran arriba y la fila A es la de mas arriba de cada zona', () => {
  const api = cargar();
  conLienzo(api, (p) => ({ ...p, siguienteBloque: 3, bloquesFilas: [
    bloque('F1', 3, 2, { ancho: 4, zona: 'general' }), bloque('F2', 10, 1, { ancho: 2, filas: 1, zona: 'general' })] }));
  assert.deepEqual(['F2-1-1', 'F1-1-1', 'F1-2-4'].map((id) => etiqueta(api, id)), ['General A1', 'General B1', 'General C4']);
  assert.ok(api.butacas.every((b) => b.mira === 180));
  assert.equal(api.giroHaciaEscenario(5, 5), 0);
  // Quitar el escenario de una plantilla: la luneta sigue siendo A desde arriba.
  const { plano } = planoDe(api, 'mixta-ambos');
  const salaSin = api.generarPlano('mixta-ambos', api.quitarEscenario(plano));
  assert.equal(api.escenario.ausente, true);
  assert.deepEqual([etiqueta(api, 'luneta-A1'), etiqueta(api, 'general-B1')], ['Luneta A1', 'General B1']);
  assert.ok(!api.muebles.some((m) => m.tipo === 'escenario'));
  assert.equal(api.primeraPiezaQueNoCabe(salaSin), null);
  assert.equal(api.planoDesdeSala('mixta-ambos', salaSin).escenario, null);
});

test('agregar escenario: a todo el ancho en el primer hueco libre, o mas angosto', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => ({ ...p, siguienteBloque: 2,
    bloquesFilas: [bloque('F1', 3, 0, { ancho: 4, zona: 'general' })] }));
  const conEscenario = api.agregarEscenario(plano, sala);
  assert.deepEqual(conEscenario.escenario, { x: 1, y: 2, ancho: 20, alto: 2 });
  api.generarPlano('mapa-en-blanco', conEscenario);
  assert.equal(api.escenario.ausente, false);
  assert.equal(api.muebles.filter((m) => m.tipo === 'escenario').length, 1);
  // El bloque queda por encima del escenario y conserva la secuencia de General.
  assert.match(etiqueta(api, 'F1-1-1'), /^General [A-Z]+\d+$/);
  // Sin un hueco a todo el ancho, uno de 8 columnas.
  const lleno = conLienzo(api, (p) => ({ ...p, bandas: [{ id: 'espacio', tipo: 'espacio', alto: 3 }], siguienteBloque: 2,
    bloquesFilas: [bloque('F1', 1, 0, { ancho: 12, filas: 3, zona: 'general' })] }));
  assert.deepEqual(api.agregarEscenario(lleno.plano, lleno.sala).escenario, { x: 13, y: 0, ancho: 8, alto: 2 });
  const sinSitio = conLienzo(api, (p) => ({ ...p, bandas: [{ id: 'espacio', tipo: 'espacio', alto: 1 }] }));
  assert.deepEqual(api.agregarEscenario(sinSitio.plano, sinSitio.sala),
    { motivo: 'no hay un hueco libre de 4 × 2 celdas para el escenario' });
});

test('cambiar el ancho del lienzo: las piezas se quedan y el escenario a todo el ancho lo sigue', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => ({ ...p, escenario: { x: 1, y: 0, ancho: 20, alto: 2 }, siguienteBloque: 2,
    bloquesFilas: [bloque('F1', 10, 4, { ancho: 4, zona: 'general' })] }));
  const ancho = api.cambiarAnchoLienzo(plano, sala, 30);
  assert.deepEqual([ancho.distribucion, ancho.escenario, ancho.bloquesFilas[0].x], [{ bloques: [30], pasillos: [] }, { x: 1, y: 0, ancho: 30, alto: 2 }, 10]);
  const salaAncha = api.generarPlano('mapa-en-blanco', ancho);
  assert.deepEqual([salaAncha.ancho, salaAncha.columnas.length, api.primeraPiezaQueNoCabe(salaAncha)], [30, 30, null]);
  // Mas angosto que el bloque: el bloque se sale y el cambio no debe aplicarse.
  const angosto = api.generarPlano('mapa-en-blanco', api.cambiarAnchoLienzo(plano, sala, 12));
  assert.deepEqual([api.primeraPiezaQueNoCabe(angosto).pieza.id, api.primeraPiezaQueNoCabe(angosto).motivo], ['F1', 'se sale de la sala']);
  assert.deepEqual(api.cambiarAnchoLienzo(plano, sala, 61), { motivo: 'el ancho del lienzo debe ser de 1 a 60 columnas' });
  assert.deepEqual(api.cambiarAnchoLienzo(plano, sala, 0), { motivo: 'el ancho del lienzo debe ser de 1 a 60 columnas' });
});

test('mapas version 3: lienzo, sin escenario y espacios con guias, y se validan al leer', () => {
  const api = cargar();
  const { plano } = conLienzo(api, (p) => api.agregarBanda(api.alternarGuias(p, 'espacio'), 'espacio', 20));
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Salón de eventos', plano, null)));
  assert.deepEqual([mapa.version, mapa.lienzo, mapa.escenario, mapa.bandas],
    [9, true, null, [{ id: 'espacio', tipo: 'espacio', alto: 10, guias: true }, { id: 'banda1', tipo: 'espacio', alto: 4 }]]);
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  assert.deepEqual([leido.lienzo, leido.escenario, leido.bandas[0].guias], [true, null, true]);
  const sala = api.generarPlano(api.registrarMapa(leido));
  assert.deepEqual([sala.lienzo, sala.alto, api.escenario.ausente], [true, 14, true]);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.distribucion = { bloques: [10, 9], pasillos: [1] }; }).includes('un lienzo no tiene pasillos'));
  assert.ok(con((m) => { m.lienzo = 'si'; }).includes('lienzo debe ser true o false'));
  assert.ok(con((m) => { m.bandas[1].alto = 0; }).includes('banda 2: alto fuera de rango'));
  // Los espacios y el escenario nulo son de la version 3.
  assert.ok(con((m) => { m.version = 2; }).includes('la primera banda debe ser el escenario'));
  assert.ok(con((m) => { m.version = 2; m.bandas.unshift({ id: 'escenario', tipo: 'escenario' }); })
    .includes('banda 2: tipo de banda desconocido'));
  // Un mapa de la version 2 sin campo escenario sigue usando el de por defecto.
  const { plano: clasico } = planoDe(api, 'mixta-ambos');
  const v2 = JSON.parse(JSON.stringify(api.mapaDesdePlano('Clásico', clasico, null)));
  Object.assign(v2, { version: 2 });
  delete v2.escenario;
  const leidoV2 = api.validarMapa(v2).mapa;
  api.generarPlano(api.registrarMapa(leidoV2));
  assert.deepEqual([leidoV2.escenario, api.escenario.ausente, api.escenario.ancho], [undefined, false, 14]);
});

// --- Fase B: butacas sueltas y formas -------------------------------------------

const forma = (id, tipoForma, x, y, extra = {}) =>
  ({ id, tipo: 'forma', forma: tipoForma, x, y, ancho: 4, alto: tipoForma === 'pista' ? 4 : 1, ...extra });
const suelta = (id, x, y, extra = {}) => ({ id, tipo: 'butaca', x, y, zona: 'general', giro: 0, ...extra });

test('una butaca suelta es una butaca con el id de la pieza, que se numera con su zona', () => {
  const api = cargar();
  const { sala } = conLienzo(api, (p) => ({ ...p, siguienteBloque: 2, siguienteButaca: 4,
    bloquesFilas: [bloque('F1', 5, 2, { ancho: 3, filas: 1, zona: 'general' })],
    butacasSueltas: [suelta('B1', 1, 2), suelta('B2', 12, 2, { giro: 90 }), suelta('B3', 3, 5, { zona: 'luneta', giro: 270 })] }));
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);
  const b2 = api.butacas.find((b) => b.id === 'B2');
  assert.deepEqual([b2.suelta, b2.mira, b2.grupo], ['B2', 270, null]);
  // Misma altura que el bloque: B1 va antes (mas a la izquierda) y B2 despues, aunque mire de lado.
  assert.deepEqual(['B1', 'F1-1-1', 'F1-1-3', 'B2', 'B3'].map((id) => etiqueta(api, id)),
    ['General A1', 'General A2', 'General A4', 'General A5', 'Luneta A1']);
  // Ocupa su celda y cruza pasillos como un bloque.
  assert.equal(api.celdasOcupadas(null).get('1,2'), 'la butaca A1 de General');
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas('B1'), suelta('B1', 1, 2)), null);
  const conPasillos = api.generarPlano('mixta-ambos');
  assert.equal(api.motivoNoCabe(conPasillos, api.celdasOcupadas(null), suelta('B9', 5, 16)), null);   // la 5 es pasillo
});

test('las formas ocupan sus celdas, giran sobre su centro y cambian de tamaño', () => {
  const api = cargar();
  const { sala } = conLienzo(api, (p) => ({ ...p, siguienteForma: 3,
    formas: [forma('P1', 'pista', 2, 2), forma('P2', 'barra', 10, 0, { nombre: 'Barra libre' })] }));
  assert.deepEqual(api.formas.map((f) => [f.id, f.nombre, f.geo.ancho, f.geo.alto]),
    [['P1', 'Pista de baile 1', 4, 4], ['P2', 'Barra libre', 4, 1]]);
  assert.deepEqual(api.muebles.filter((m) => m.tipo === 'forma').map((m) => [m.forma, m.pieza, m.x, m.y, m.w, m.h, m.texto]),
    [['pista', 'P1', 2, 2, 4, 4, 'Pista de baile 1'], ['barra', 'P2', 10, 0, 4, 1, 'Barra libre']]);
  assert.equal(api.butacas.length, 0);   // no tienen lugares
  const ocupadas = api.celdasOcupadas(null);
  assert.deepEqual([ocupadas.get('5,5'), ocupadas.get('13,0'), ocupadas.get('6,2')], ['Pista de baile 1', 'Barra libre', undefined]);
  assert.equal(api.motivoNoCabe(sala, ocupadas, suelta('B1', 3, 3)), 'choca con Pista de baile 1');
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);
  // Girar intercambia ancho y alto; dos giros la dejan donde estaba.
  const barra = forma('P2', 'barra', 10, 4);
  assert.deepEqual(api.girarEscenario(barra), { ...barra, x: 11, y: 2, ancho: 1, alto: 4 });
  assert.deepEqual(api.girarEscenario(api.girarEscenario(barra)), barra);
  assert.deepEqual(api.cambiarTamanoForma(barra, 1, 1), { ...barra, ancho: 5, alto: 2 });
  assert.equal(api.cambiarTamanoForma(barra, 0, -1), null);
  assert.equal(api.cambiarTamanoForma({ ...barra, ancho: 40 }, 1, 0), null);
});

test('colocarCerca mete en la sala una pieza que se sale por un borde', () => {
  const api = cargar();
  const { sala } = conLienzo(api);
  // Una barra de 4 × 1 en la fila 0 girada queda de 1 × 4 empezando en la fila -2.
  const girada = api.girarEscenario(forma('P1', 'barra', 5, 0));
  assert.deepEqual([girada.x, girada.y], [6, -2]);
  assert.deepEqual(api.colocarCerca(sala, api.celdasOcupadas(null), girada), { ...girada, y: 0 });
});

test('duplicar formas y butacas sueltas, y copiarlas con su banda y sus bloqueadas', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => ({ ...p, siguienteForma: 2, siguienteButaca: 2, bloqueadas: ['B1'],
    formas: [forma('P1', 'pista', 2, 2, { nombre: 'Pista central' })], butacasSueltas: [suelta('B1', 10, 3, { zona: 'luneta' })] }));
  const pista = api.duplicarPieza(plano, sala, 'P1');
  assert.deepEqual([pista.formas.at(-1), pista.siguienteForma],
    [{ id: 'P2', tipo: 'forma', forma: 'pista', x: 6, y: 2, ancho: 4, alto: 4, nombre: 'Pista central (copia)' }, 3]);
  const butaca = api.duplicarPieza(plano, sala, 'B1');
  assert.deepEqual([butaca.butacasSueltas.at(-1), butaca.siguienteButaca, butaca.bloqueadas],
    [{ id: 'B2', tipo: 'butaca', x: 11, y: 3, zona: 'luneta', giro: 0 }, 3, ['B1', 'B2']]);
  // Con el espacio entero: la copia va debajo con sus piezas y la butaca sigue bloqueada.
  const espacio = api.duplicarBanda(plano, sala, 'espacio');
  assert.deepEqual(espacio.formas.map((f) => [f.id, f.x, f.y]), [['P1', 2, 2], ['P2', 2, 12]]);
  assert.deepEqual(espacio.butacasSueltas.map((b) => [b.id, b.x, b.y]), [['B1', 10, 3], ['B2', 10, 13]]);
  assert.deepEqual(espacio.bloqueadas, ['B1', 'B2']);
  const salaCopia = api.generarPlano('mapa-en-blanco', espacio);
  assert.deepEqual([salaCopia.alto, api.primeraPiezaQueNoCabe(salaCopia)], [20, null]);
  // Eliminar la banda quita sus piezas; moverla, las lleva.
  const sin = api.eliminarBanda(espacio, salaCopia, 'banda1');
  assert.deepEqual([sin.formas.length, sin.butacasSueltas.length], [1, 1]);
  const arriba = api.moverBanda(espacio, salaCopia, 'banda1', -1);
  assert.deepEqual(arriba.formas.map((f) => [f.id, f.y]), [['P1', 12], ['P2', 2]]);
});

test('planoDesdeSala y los mapas guardan formas, butacas sueltas y sus contadores', () => {
  const api = cargar();
  const { sala } = conLienzo(api, (p) => ({ ...p, siguienteForma: 5, siguienteButaca: 2,
    formas: [forma('P4', 'barra', 1, 0, { nombre: 'Barra libre' })], butacasSueltas: [suelta('B1', 8, 3, { giro: 180 })] }));
  const plano = api.planoDesdeSala('mapa-en-blanco', sala);
  assert.deepEqual([plano.formas, plano.butacasSueltas, plano.siguienteForma, plano.siguienteButaca],
    [[forma('P4', 'barra', 1, 0, { nombre: 'Barra libre' })], [suelta('B1', 8, 3, { giro: 180 })], 5, 2]);
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Salón', plano, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  api.generarPlano(api.registrarMapa(leido));
  assert.deepEqual([api.formas.length, api.butacasSueltas.length, api.butacas[0].mira], [1, 1, 0]);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.formas[0].forma = 'toString'; }).includes('P4: forma desconocida'));
  assert.ok(con((m) => { m.formas[0].alto = 21; }).includes('P4: tamaño fuera de rango'));
  assert.ok(con((m) => { m.formas.push({ ...m.formas[0] }); }).includes('forma 2: id no válido o repetido'));
  assert.ok(con((m) => { m.formas = 'no'; }).includes('la lista de formas no es válida'));
  assert.ok(con((m) => { m.butacasSueltas[0].zona = 'vip'; }).includes('B1: zona desconocida'));
  assert.ok(con((m) => { m.butacasSueltas[0].giro = 45; }).includes('B1: giro no válido'));
  assert.ok(con((m) => { m.butacasSueltas[0].id = 'F1'; }).includes('butaca suelta 1: id no válido o repetido'));
  assert.deepEqual(con((m) => { m.butacasSueltas[0].x = 2; m.butacasSueltas[0].y = 0; }), ['Barra libre choca con la butaca A1 de General']);
  // Sin las listas (mapas anteriores), vacias; los contadores no bajan de lo que existe.
  const viejo = api.validarMapa({ ...mapa, version: 5, formas: undefined, butacasSueltas: undefined, siguienteForma: undefined });
  assert.deepEqual([viejo.mapa.formas, viejo.mapa.butacasSueltas, viejo.mapa.siguienteForma], [[], [], 1]);
  const bajo = api.validarMapa({ ...mapa, siguienteForma: 1 });
  assert.equal(bajo.mapa.siguienteForma, 5);
});

// --- Rendimiento y topes ----------------------------------------------------------

// Un lienzo de 40 columnas sin pasillos con 'n' bandas de 26 filas de General:
// n × 26 × 40 butacas.
const mapaDeFilas = (api, n) => {
  const { plano } = planoDe(api, 'mapa-en-blanco');
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Grande', plano, null)));
  mapa.version = 5; // Archivo anterior sin inventario materializado: valida la migracion y el aforo.
  mapa.distribucion = { bloques: [40], pasillos: [] };
  mapa.bandas = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, tipo: 'filas', zona: 'general', filas: api.FILAS_MAXIMAS }));
  return mapa;
};

test('numeracion masiva conserva etiquetas con recorridos acotados', () => {
  const api = cargar();
  const mapa = mapaDeFilas(api, 100);
  api.generarPlano({ ...mapa, bandas: mapa.bandas }, mapa);
  assert.equal(api.butacas.length, 104000);
  // Contar lecturas de los objetos reales detecta barridos completos por rotulo o fila,
  // sin depender de CPU, carga concurrente ni duracion de generar la escena.
  let lecturas = 0;
  let midiendo = true;
  const limite = api.butacas.length * 80;
  for (let i = 0; i < api.butacas.length; i++) {
    api.butacas[i].fila = '?'; api.butacas[i].numero = 0;
    api.butacas[i] = new Proxy(api.butacas[i], {
      get(objeto, clave, receptor) {
        if (midiendo && ++lecturas > limite) throw new Error('La numeracion excede el limite de accesos: ' + limite);
        return Reflect.get(objeto, clave, receptor);
      },
    });
  }
  api.numerarFilas();
  midiendo = false;
  // La numeracion por zona sigue bien: 2.600 filas (A... CVZ) de 40 butacas.
  assert.deepEqual([etiqueta(api, 'b0-A1'), etiqueta(api, 'b99-Z40')], ['General A1', 'General CUZ40']);
  assert.ok(lecturas > api.butacas.length, 'se midio la numeracion, no solo la preparacion');
  assert.ok(lecturas <= limite);
});

test('un mapa no puede pasar de 20.000 butacas', () => {
  const api = cargar();
  assert.equal(api.BUTACAS_MAXIMAS, 20000);
  const { mapa, errores } = api.validarMapa(mapaDeFilas(api, 19));   // 19.760
  assert.equal(errores, undefined);
  assert.equal(api.generarPlano(api.registrarMapa(mapa)).bandas.length, 19);
  assert.deepEqual(api.validarMapa(mapaDeFilas(api, 21)).errores,     // 21.840
    ['la sala tendría 21,840 butacas y el máximo es 20,000']);
  assert.equal(api.motivoDeAforo(20000), null);
  assert.equal(api.motivoDeAforo(20001), 'la sala tendría 20,001 butacas y el máximo es 20,000');
});

test('una franja nueva trae dos verticales con un espacio vacio cada una, sin butacas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const nuevo = api.agregarBanda(plano, 'division', 14);
  assert.deepEqual(nuevo.bandas.at(-1), { id: 'banda1', tipo: 'division', verticales: [
    { id: 'banda2', ancho: 7, bandas: [{ id: 'banda3', tipo: 'espacio', alto: 4 }] },
    { id: 'banda4', bandas: [{ id: 'banda5', tipo: 'espacio', alto: 4 }] }] });
  assert.equal(nuevo.siguienteBanda, 6);
  const antes = api.butacas.length;
  const sala = api.generarPlano('mixta-ambos', nuevo);
  assert.deepEqual([api.butacas.length, sala.bandas.at(-1).alto, sala.alto], [antes, 4, 24]);
  assert.deepEqual(api.muebles.filter((m) => m.tipo === 'subtitulo' && m.lugar === 'borde').map((m) => m.texto),
    ['Vertical 1 · Espacio', 'Vertical 2 · Espacio 2']);
});

// --- Zonas editables ---------------------------------------------------------------

test('zonas fisicas: nombre y etiquetas sin tarifas activas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const nuevo = api.editarZona(plano, 'luneta', { nombre: ' Preferente ' });
  api.generarPlano('mixta-ambos', nuevo);
  assert.deepEqual(api.zonas.luneta, { nombre: 'Preferente' });
  assert.equal(etiqueta(api, 'luneta-A1'), 'Preferente A1');
  assert.equal(plano.zonas[0].nombre, 'Luneta');
  assert.equal('precio' in nuevo.zonas[0], false);
});

test('migracion v1-v4 conserva identidad y antecedentes sin activar tarifas ni completa', () => {
  for (const version of [1, 2, 3, 4]) {
    const api = cargar();
    const { plano } = planoDe(api, 'mixta-ambos');
    const viejo = api.mapaDesdePlano('Anterior', plano, null);
    viejo.version = version;
    if (version === 1) viejo.pasillos = 'ambos';
    delete viejo.antecedentesComerciales;
    viejo.zonas.forEach((z, i) => { z.precio = i * 10000; });
    viejo.mesas[0].completa = true;
    const esperado = plano.mesas.map((m) => [m.id, m.x, m.y]);
    const salida = api.validarMapa(viejo);
    assert.equal(salida.errores, undefined);
    assert.equal(salida.mapa.version, 9);
    assert.deepEqual(salida.mapa.mesas.map((m) => [m.id, m.x, m.y]), esperado);
    assert.ok(salida.mapa.zonas.every((z) => !('precio' in z)));
    assert.ok(salida.mapa.mesas.every((m) => !('completa' in m)));
    assert.deepEqual(salida.mapa.antecedentesComerciales, {
      preciosPorZona: [{ zona: 'luneta', precio: 0 }, { zona: 'mesas', precio: 10000 }, { zona: 'general', precio: 20000 }],
      mesasCompletas: ['M1'],
    });
    const sala = api.generarPlano(api.registrarMapa(salida.mapa));
    assert.ok(api.butacas.every((b) => !b.grupo?.completa));
    const reexportado = api.mapaDesdePlano('Anterior', api.planoDesdeSala('mapa:Anterior', sala), null);
    assert.deepEqual(api.validarMapa(reexportado).mapa, salida.mapa);
    const catalogo = api.exportarLugaresDeMapa(reexportado).catalogo;
    assert.equal(catalogo.version, 5);
    assert.ok(catalogo.lugares.every((l) => !('preview_price_cents' in l) && !('preview_currency' in l)));
    assert.equal('antecedentesComerciales' in catalogo, false);
  }
});

test('antecedentes comerciales se validan y se limpian como datos no confiables', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const mapa = api.mapaDesdePlano('Recinto', plano, null);
  for (const antecedentes of [null, [], { preciosPorZona: 'x' }, { mesasCompletas: ['M0'] },
    { preciosPorZona: [{ zona: '__proto__', precio: 0 }] }, { preciosPorZona: [{ zona: 'luneta', precio: -1 }] }]) {
    assert.ok(api.validarMapa({ ...mapa, antecedentesComerciales: antecedentes }).errores);
  }
  assert.doesNotThrow(() => api.validarMapa({ ...mapa, zonas: 'invalido' }));
  const antecedentes = { preciosPorZona: [{ zona: 'luneta', precio: 0, inyectado: true }], mesasCompletas: ['M1', 'M1'], desconocido: true };
  assert.deepEqual(api.validarMapa({ ...mapa, antecedentesComerciales: antecedentes }).mapa.antecedentesComerciales,
    { preciosPorZona: [{ zona: 'luneta', precio: 0 }], mesasCompletas: ['M1'] });
});

test('nombres propios de banda y catalogo de zonas tienen ciclos independientes', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const banda = api.renombrarBanda(plano, 'luneta', 'Bloque izquierdo');
  assert.equal(banda.zonas[0].nombre, 'Luneta');
  const zona = api.editarZona(banda, 'luneta', { nombre: 'Preferente' });
  const sala = api.generarPlano('mixta-ambos', zona);
  assert.equal(sala.bandas[1].nombre, 'Bloque izquierdo');
  assert.equal(etiqueta(api, 'luneta-A1'), 'Preferente A1');
  const sinBanda = api.eliminarBanda(zona, sala, 'luneta');
  assert.deepEqual(sinBanda.zonas, zona.zonas);
  const masZona = api.agregarZona(sinBanda);
  assert.deepEqual(masZona.bandas, sinBanda.bandas);
});

test('editarZona valida nombres y rechaza configurar tarifas en el mapa', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  assert.match(api.editarZona(plano, 'general', { nombre: 'luneta' }).motivo, /ya hay/);
  assert.match(api.editarZona(plano, 'general', { nombre: ' ' }).motivo, /entre 1 y 40/);
  assert.match(api.editarZona(plano, 'general', { nombre: 'x'.repeat(41) }).motivo, /entre 1 y 40/);
  assert.match(api.editarZona(plano, 'general', { precio: 0 }).motivo, /Sin Taquilla/);
  assert.match(api.editarZona(plano, 'inexistente', { nombre: 'X' }).motivo, /no existe/);
});

test('agregar y eliminar zonas: las nuevas sirven para filas, las usadas no se eliminan', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  const conVip = api.editarZona(api.agregarZona(plano), 'zona1', { nombre: 'VIP' });
  assert.deepEqual([conVip.zonas.at(-1), conVip.siguienteZona], [{ id: 'zona1', nombre: 'VIP' }, 2]);
  // El contador puede quedarse corto (un plano escrito a mano, o una zona eliminada y
  // vuelta a crear): el id salta los que ya existen en vez de repetir uno vivo.
  const atrasado = api.agregarZona({ ...conVip, siguienteZona: 1 });
  assert.deepEqual(atrasado.zonas.map((z) => z.id).filter((id) => id.startsWith('zona')), ['zona1', 'zona2']);
  const vip = zonaDePrueba(api, api.cambiarZonaBanda(conVip, 'luneta', 'zona1'),
    api.butacas.filter((b) => b.banda === 'luneta').map((b) => b.id), 'zona1');
  api.generarPlano('mixta-ambos', vip);
  assert.equal(etiqueta(api, 'luneta-C12'), 'VIP C12');

  assert.deepEqual(api.eliminarZona(vip, 'zona1'), { motivo: 'VIP está en uso (1 banda o pieza); cámbialas de zona antes' });
  assert.deepEqual(api.eliminarZona(vip, 'mesas'), { motivo: 'la zona de mesas no se puede eliminar' });
  const sinLuneta = api.eliminarZona(vip, 'luneta');
  assert.deepEqual(sinLuneta.zonas.map((z) => z.id), ['mesas', 'general', 'zona1']);
  // Cuentan tambien las bandas dentro de verticales, los bloques y las butacas sueltas.
  assert.match(api.eliminarZona({ ...vip, bloquesFilas: [bloque('F1', 1, 14, { zona: 'luneta' })] }, 'luneta').motivo, /en uso/);
  assert.match(api.eliminarZona({ ...vip, butacasSueltas: [{ id: 'B1', tipo: 'butaca', x: 1, y: 14, zona: 'luneta', giro: 0 }] }, 'luneta').motivo, /en uso/);
  const todoGeneral = zonaDePrueba(api, api.cambiarZonaBanda(plano, 'luneta', 'general'),
    Object.values(plano.identidadFisica).filter((f) => f.zona === 'luneta').map((f) => f.id), 'general');
  const soloGeneral = api.eliminarZona(api.eliminarZona(todoGeneral, 'luneta'), 'general');
  // La ultima zona de filas no se elimina (aunque ademas este en uso).
  assert.deepEqual(soloGeneral, { motivo: 'debe quedar al menos una zona para filas' });
  assert.deepEqual(api.eliminarZona(api.agregarZona(plano), 'general'), { motivo: 'General está en uso (1 banda o pieza); cámbialas de zona antes' });
  const lienzo = planoDe(api, 'mapa-en-blanco').plano;
  const sinGeneral = api.eliminarZona(lienzo, 'luneta');
  assert.deepEqual(api.eliminarZona(sinGeneral, 'general'), { motivo: 'debe quedar al menos una zona para filas' });
  // Una banda de filas nueva nace con su zona, nombrada a partir de la que le toca de
  // partida: sin General, esa es Luneta, asi que la suya es «Luneta 2».
  const sinGen = api.eliminarZona(api.agregarZona(lienzo), 'general');
  const conFilas = api.agregarBanda(sinGen, 'filas');
  assert.deepEqual([conFilas.bandas.at(-1).zona, conFilas.zonas.at(-1).nombre], ['luneta', 'Zona']);
  let lleno = plano;
  for (let i = 0; i < 37; i++) lleno = api.agregarZona(lleno);
  assert.deepEqual(api.agregarZona(lleno), { motivo: 'ya hay el máximo de zonas (40)' });
  void sala;
});

test('los mapas guardan y validan las zonas; sin ellas, las de siempre', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const nuevo = api.cambiarZonaBanda(api.editarZona(api.agregarZona(plano), 'zona1', { nombre: 'VIP' }), 'general', 'zona1');
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Con VIP', nuevo, null)));
  assert.deepEqual([mapa.zonas.at(-1), mapa.siguienteZona], [{ id: 'zona1', nombre: 'VIP' }, 2]);
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  const sala = api.generarPlano(api.registrarMapa(leido));
  assert.deepEqual([sala.bandas.at(-1).nombre, etiqueta(api, 'general-A1')], ['VIP', 'General A1']);
  assert.deepEqual(api.planoDesdeSala(api.registrarMapa(leido), sala).zonas, mapa.zonas);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.zonas = m.zonas.filter((z) => z.id !== 'mesas'); }).includes('falta la zona de mesas'));
  assert.ok(con((m) => { m.zonas[3].nombre = 'luneta'; }).includes('zona 4: nombre repetido'));
  assert.ok(con((m) => { m.version = 4; m.zonas[3].precio = -5; }).includes('zona 4: precio no válido'));
  assert.ok(con((m) => { m.zonas[3].id = 'Zona 1'; }).includes('zona 4: id no válido o repetido'));
  assert.ok(con((m) => { m.zonas = []; }).includes('debe haber de 1 a 40 zonas'));
  assert.ok(con((m) => { m.zonas = [{ id: 'mesas', nombre: 'Mesas' }]; }).includes('falta una zona para filas'));
  assert.ok(con((m) => { m.bandas[1].zona = 'mesas'; }).includes('banda 2: zona desconocida'));
  // Sin zonas en el archivo (mapas anteriores): Luneta, Mesas y General de siempre.
  const viejo = api.validarMapa({ ...mapa, version: 5, zonas: undefined, bandas: mapa.bandas.map((b) => (b.zona === 'zona1' ? { ...b, zona: 'general' } : b)) });
  assert.deepEqual(viejo.mapa.zonas.map((z) => z.nombre), ['Luneta', 'Mesas', 'General']);
  assert.ok(api.validarMapa({ ...mapa, zonas: undefined }).errores.includes('banda 4: zona desconocida'));
});

// --- Mesas redondas -------------------------------------------------------------

const etiquetaDeLugarDeMesa = (api, id) => {
  const b = api.butacas.find((x) => x.id === id);
  return b.grupo.nombre + ', lugar ' + b.numero;
};
const redonda = (id, x, y, lugares, giro = 0) => ({ id, tipo: 'redonda', x, y, lugares, giro });
// El plano de la mesa como texto: ● el tablero y el numero de cada lugar.
const dibujoDeRedonda = (api, lugares, giro = 0) => {
  const geo = api.geometriaMesaRedonda({ lugares, giro });
  const rejilla = Array.from({ length: geo.alto }, () => Array(geo.ancho).fill('.'));
  for (let y = 0; y < geo.redonda.diametro; y++) {
    for (let x = 0; x < geo.redonda.diametro; x++) rejilla[geo.redonda.dy + y][geo.redonda.dx + x] = '●';
  }
  for (const l of geo.lugares) rejilla[l.dy][l.dx] = l.lado;
  return rejilla.map((f) => f.join(''));
};

test('una mesa redonda pone sus sillas por parejas en cada lado, sin usar las esquinas', () => {
  const api = cargar();
  // 8 lugares: tablero de 2 celdas, huella 4 × 4 y dos sillas por lado.
  const ocho = api.geometriaMesaRedonda({ lugares: 8 });
  assert.deepEqual([ocho.ancho, ocho.alto, ocho.tablero, ocho.redonda],
    [4, 4, null, { dx: 1, dy: 1, diametro: 2 }]);
  assert.deepEqual(dibujoDeRedonda(api, 8), ['.12.', '8●●3', '7●●4', '.65.']);
  assert.deepEqual(ocho.lugares.map((l) => l.mira), [0, 0, 90, 90, 180, 180, 270, 270]);
  // Dos lugares: uno enfrente del otro. Cuatro: en cruz.
  assert.deepEqual(dibujoDeRedonda(api, 2), ['.1.', '.●.', '.2.']);
  assert.deepEqual(dibujoDeRedonda(api, 4), ['.1.', '4●2', '.3.']);
  // Diez: la mesa crece a 5 × 5, con tres sillas arriba y abajo y dos a cada lado.
  assert.deepEqual(dibujoDeRedonda(api, 10), ['.123.', '0●●●4', '9●●●5', '.●●●.', '.876.']
    .map((f) => f.replace('0', '10')));
  // El tablero crece con los lugares: cuatro sillas por lado como maximo.
  assert.deepEqual([2, 4, 6, 8, 10, 12, 14, 16].map((n) => api.geometriaMesaRedonda({ lugares: n }).redonda.diametro),
    [1, 1, 2, 2, 3, 3, 4, 4]);
  // Los lugares son pares: un numero impar se redondea.
  assert.equal(api.geometriaMesaRedonda({ lugares: 9 }).lugares.length, 10);
  assert.equal(api.geometriaMesaRedonda({ lugares: 1 }).lugares.length, 2);
  assert.equal(api.geometriaMesaRedonda({ lugares: 40 }).lugares.length, 16);
  // Girar lleva las sillas al lado siguiente; la huella es cuadrada y no se mueve.
  assert.deepEqual(dibujoDeRedonda(api, 4, 90), ['.4.', '3●1', '.2.']);
  assert.deepEqual(api.geometriaMesaRedonda({ lugares: 4, giro: 90 }).lugares.map((l) => l.mira), [90, 180, 270, 0]);
  assert.deepEqual(api.huellaDe(redonda('M1', 2, 2, 16)).ancho, 6);
});

test('quitar y poner lugares en una mesa redonda, de dos en dos y con sus topes', () => {
  const api = cargar();
  assert.equal(api.cambiarLugaresRedonda(redonda('M1', 1, 1, 8), 1).lugares, 10);
  assert.equal(api.cambiarLugaresRedonda(redonda('M1', 1, 1, 8), -1).lugares, 6);
  assert.equal(api.cambiarLugaresRedonda(redonda('M1', 1, 1, 14), 1).lugares, 16);
  assert.equal(api.cambiarLugaresRedonda(redonda('M1', 1, 1, 2), -1), null);
  assert.equal(api.cambiarLugaresRedonda(redonda('M1', 1, 1, 16), 1), null);
  // La esquina de la huella no se mueve al cambiar los lugares.
  const crecida = api.cambiarLugaresRedonda(redonda('M1', 3, 4, 8), 1);
  assert.deepEqual([crecida.x, crecida.y], [3, 4]);
});

test('una mesa redonda ocupa toda su huella y respeta los pasillos', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  // Huella de 4 × 4: cabe en el bloque de columnas 1 a 4 de «ambos».
  const conRedonda = { ...plano, mesas: [...plano.mesas, redonda('M7', 1, 14, 8)], siguiente: 8 };
  const sala = api.generarPlano('mixta-ambos', conRedonda);
  assert.equal(api.primeraPiezaQueNoCabe(sala), null);
  const lugares = api.butacas.filter((b) => b.grupo && b.grupo.id === 'M7');
  assert.deepEqual(lugares.map((b) => b.id).slice(0, 3), ['M7-1', 'M7-2', 'M7-3']);
  assert.deepEqual([lugares.length, lugares[0].zona, etiquetaDeLugarDeMesa(api, 'M7-1')], [8, 'mesas', 'Mesa 7, lugar 1']);
  const ocupadas = api.celdasOcupadas('M7');
  // Sus propias celdas no le estorban; las de otra mesa si.
  assert.equal(api.motivoNoCabe(sala, ocupadas, redonda('M9', 1, 14, 8)), null);
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas(null), redonda('M9', 1, 14, 8)), 'choca con Mesa 7');
  // Como cualquier mesa, no puede caer sobre un pasillo (la columna 5 de «ambos»).
  assert.equal(api.motivoNoCabe(sala, api.celdasOcupadas(null), redonda('M9', 7, 14, 8)), 'cae sobre un pasillo');
  // El tablero se dibuja como un mueble redondo con su diametro.
  assert.deepEqual(api.muebles.filter((m) => m.tipo === 'mesa-redonda').map((m) => [m.mesa, m.x, m.y, m.w]),
    [['M7', 2, 15, 2]]);
});

test('las mesas redondas se guardan en el plano y en el mapa, y se validan al leer', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const conRedonda = { ...plano, mesas: [...plano.mesas, redonda('M7', 1, 14, 8, 90)], siguiente: 8 };
  const sala = api.generarPlano('mixta-ambos', conRedonda);
  const extraido = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual(extraido.mesas.at(-1), redonda('M7', 1, 14, 8, 90));
  assert.deepEqual(extraido.mesas[0], { id: 'M1', x: 2, y: 7, largo: 2, cabeceras: false, unLado: false, giro: 0 });
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Redondas', extraido, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  assert.deepEqual(leido.mesas.at(-1), redonda('M7', 1, 14, 8, 90));
  api.generarPlano(api.registrarMapa(leido));
  assert.equal(api.butacas.filter((b) => b.grupo && b.grupo.id === 'M7').length, 8);

  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  const fueraDeRango = 'M7: los lugares de una mesa redonda deben ser un número par de 2 a 16';
  assert.ok(con((m) => { m.mesas.at(-1).lugares = 1; }).includes(fueraDeRango));
  assert.ok(con((m) => { m.mesas.at(-1).lugares = 18; }).includes(fueraDeRango));
  assert.ok(con((m) => { m.mesas.at(-1).lugares = 9; }).includes(fueraDeRango));
  assert.ok(con((m) => { m.mesas.at(-1).giro = 45; }).includes('M7: giro no válido'));
  assert.ok(con((m) => { m.mesas[0].tipo = 'ovalada'; }).includes('M1: tipo de mesa desconocido'));
  // Duplicar una redonda copia sus lugares.
  const copia = api.duplicarPieza(conRedonda, sala, 'M7');
  assert.deepEqual(copia.mesas.at(-1), redonda('M8', 6, 14, 8, 90));
});

// --- Mesas completas --------------------------------------------------------------

test('marcar una mesa, o todas, para venderlas completas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const una = api.marcarMesaCompleta(plano, 'M3', true);
  assert.deepEqual(una.mesas.filter((m) => m.completa).map((m) => m.id), ['M3']);
  assert.equal(plano.mesas.some((m) => m.completa), false);   // no toca el plano de entrada
  assert.equal(api.marcarMesaCompleta(una, 'M3', false).mesas.some((m) => 'completa' in m), false);
  assert.deepEqual(api.marcarMesaCompleta(plano, 'M99', true), { motivo: 'esa mesa ya no existe' });
  const todas = api.marcarTodasLasMesas(plano, true);
  assert.ok(todas.mesas.every((m) => m.completa));
  assert.ok(api.marcarTodasLasMesas(todas, false).mesas.every((m) => !('completa' in m)));
  // Los lugares de una mesa completa lo llevan en su grupo.
  api.generarPlano('mixta-ambos', una);
  assert.deepEqual(api.butacas.find((b) => b.id === 'M3-N1').grupo, { id: 'M3', nombre: 'Mesa 3', completa: true });
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').grupo.completa, false);
});

test('en una mesa completa se eligen y se sueltan todos sus lugares libres a la vez', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  // M3 completa, con un lugar bloqueado: se vende con los otros tres.
  api.generarPlano('mixta-ambos', { ...api.marcarMesaCompleta(plano, 'M3', true), bloqueadas: ['M3-S2'] });
  const ids = new Set();
  const lugar = (id) => api.butacas.find((b) => b.id === id);
  assert.equal(api.alternarEleccion(ids, lugar('M3-N1'), api.butacas), true);
  assert.deepEqual([...ids], ['M3-N1', 'M3-N2', 'M3-S1']);
  // Tocar otro de sus lugares la suelta entera.
  assert.equal(api.alternarEleccion(ids, lugar('M3-S1'), api.butacas), false);
  assert.equal(ids.size, 0);
  // Un lugar bloqueado no se puede tocar; una mesa por lugares elige de uno en uno.
  assert.equal(api.alternarEleccion(ids, lugar('M3-S2'), api.butacas), null);
  assert.equal(api.alternarEleccion(ids, lugar('M1-N1'), api.butacas), true);
  assert.deepEqual([...ids], ['M1-N1']);
});

test('una mesa completa con algun lugar ocupado se vendio entera', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  // La plantilla tiene dos lugares ocupados en M2 (S1 y S2).
  api.generarPlano('mixta-ambos', api.marcarMesaCompleta(plano, 'M2', true));
  assert.deepEqual(api.butacas.filter((b) => b.grupo && b.grupo.id === 'M2').map((b) => b.estado),
    ['ocupada', 'ocupada', 'ocupada', 'ocupada']);
  assert.equal(api.alternarEleccion(new Set(), api.butacas.find((b) => b.id === 'M2-N1'), api.butacas), null);
  // Por lugares, siguen libres los que no se vendieron.
  api.generarPlano('mixta-ambos', plano);
  assert.equal(api.butacas.find((b) => b.id === 'M2-N1').estado, 'libre');
});

test('al marcar una mesa completa, una seleccion parcial se completa', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  api.generarPlano('mixta-ambos', api.marcarMesaCompleta(plano, 'M1', true));
  const ids = new Set(['M1-N1', 'luneta-A1']);
  assert.deepEqual(api.completarMesasElegidas(ids, api.butacas), ['Mesa 1']);
  assert.deepEqual([...ids].sort(), ['M1-N1', 'M1-N2', 'M1-S1', 'M1-S2', 'luneta-A1']);
  assert.deepEqual(api.completarMesasElegidas(ids, api.butacas), []);   // ya estaba completa
});

test('los mapas guardan y validan las mesas completas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const conCompletas = { ...api.marcarMesaCompleta(plano, 'M3', true),
    mesas: [...api.marcarMesaCompleta(plano, 'M3', true).mesas,
            { id: 'M7', tipo: 'redonda', x: 1, y: 14, lugares: 8, giro: 0, completa: true }], siguiente: 8 };
  const sala = api.generarPlano('mixta-ambos', conCompletas);
  const extraido = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual(extraido.mesas.filter((m) => m.completa).map((m) => m.id), ['M3', 'M7']);
  assert.equal('completa' in extraido.mesas[0], false);
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Completas', extraido, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  assert.deepEqual(leido.mesas.filter((m) => m.completa), []);
  assert.deepEqual(leido.antecedentesComerciales.mesasCompletas, ['M3', 'M7']);
  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.mesas[0].completa = 'si'; }).includes('M1: completa debe ser true o false'));
});

// --- Zona por asiento ---------------------------------------------------------------

const conVip = (api) => {
  const { plano } = planoDe(api, 'mixta-ambos');
  return api.editarZona(api.agregarZona(plano), 'zona1', { nombre: 'VIP' });
};

test('asignar zona fisica renumera el lugar sin cambiar su id', () => {
  const api = cargar();
  const vip = conVip(api);
  const pintado = api.asignarZonaAsiento(vip, 'luneta-A3', 'zona1', 'luneta');
  assert.deepEqual(pintado.zonasDeAsiento, { 'luneta-A3': 'zona1' });
  assert.deepEqual(vip.zonasDeAsiento, {});   // no toca el plano de entrada
  api.generarPlano('mixta-ambos', pintado);
  const a3 = api.butacas.find((b) => b.id === 'luneta-A3');
  assert.deepEqual([a3.id, a3.zona, a3.zonaOriginal, a3.seccion, a3.fila, a3.numero],
    ['luneta-A3', 'zona1', 'luneta', 'VIP', 'A', 1]);
  assert.equal(etiqueta(api, 'luneta-A4'), 'Luneta A3');
  // Volver a su zona de siempre quita la asignacion.
  assert.deepEqual(api.asignarZonaAsiento(pintado, 'luneta-A3', 'luneta', 'luneta').zonasDeAsiento, {});
});

test('un lugar de mesa tambien puede tener otra zona, y una mesa completa suma su precio', () => {
  const api = cargar();
  const vip = api.marcarMesaCompleta(api.asignarZonaAsiento(conVip(api), 'M1-N1', 'zona1', 'mesas'), 'M1', true);
  api.generarPlano('mixta-ambos', vip);
  const lugares = api.butacas.filter((b) => b.grupo && b.grupo.id === 'M1');
  assert.deepEqual(lugares.map((b) => b.zona), ['zona1', 'mesas', 'mesas', 'mesas']);
  assert.ok(lugares.every((b) => !('precio' in api.zonas[b.zona])));
  // Una zona asignada que ya no existe se ignora.
  api.generarPlano('mixta-ambos', { ...vip, zonasDeAsiento: { 'M1-N2': 'fantasma' } });
  assert.equal(api.butacas.find((b) => b.id === 'M1-N2').zona, 'mesas');
});

test('una zona asignada a asientos esta en uso y no se elimina', () => {
  const api = cargar();
  const pintado = api.asignarZonaAsiento(conVip(api), 'luneta-A3', 'zona1', 'luneta');
  assert.match(api.eliminarZona(pintado, 'zona1').motivo, /VIP está en uso \(1 banda o pieza\)/);
  const limpio = api.asignarZonaAsiento(pintado, 'luneta-A3', 'luneta', 'luneta');
  assert.equal(api.eliminarZona(limpio, 'zona1').zonas.some((z) => z.id === 'zona1'), false);
});

test('las mesas visibles empiezan en 1 por zona sin cambiar los ids internos', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const separado = api.cambiarZonaDePiezas(plano, ['M2'], 'luneta');
  api.generarPlano('mixta-ambos', separado);
  assert.deepEqual(['M1', 'M2', 'M3'].map((id) => {
    const mesa = api.mesas.find((m) => m.id === id);
    return [mesa.id, mesa.zonaEfectiva, mesa.numeroVisible];
  }), [['M1', 'mesas', 1], ['M2', 'luneta', 1], ['M3', 'mesas', 2]]);
  assert.equal(api.butacas.find((b) => b.id === 'M3-N1').grupo.nombre, 'Mesa 2');
  assert.equal(api.muebles.find((m) => m.mesa === 'M3').numero, '2');
});

test('centro: distingue grupos con errores, confirmaciones y lugares utilizables sin duplicar', () => {
  const a = cargar();
  const plano = { bandas:[], zonas: [{id:'a', nombre:'Zona'}, {id:'b', nombre:'Balcón'}],
    zonasDeAsiento:{ A:'a', B:'a' } };
  const lista = ['A','B','C','D'].map((id, i) => ({ id, nivel:'n1', zona:i < 2 ? 'a' : 'b',
    fila:'F', numero:i < 2 ? 1 : i, estado:['ocupada','libre','bloqueada','libre'][i] }));
  const r = a.revisionDeLugares(plano, lista);
  assert.deepEqual([r.errores, r.advertencias, r.utilizables, r.avisos.size], [2, 1, 3, 2]);
  const confirmado = a.confirmarZonasFisicas(plano, r.lotes.find(l => l.tipo === 'pendiente'));
  const final = a.revisionDeLugares(confirmado, lista);
  assert.deepEqual([final.errores, final.advertencias], [2, 0]);
});

test('centro: recomendaciones por nivel y zona solo para libres sin categoria activa', () => {
  const a = cargar();
  const plano = { niveles:[{id:'n1'}, {id:'n2'}] };
  const lista = ['A','B','C','D','E','F','G','H'].map((id, i) => ({ id, nivel:i === 0 ? 'n2' : 'n1',
    zona:id === 'B' ? 'b' : 'a', estado:i < 6 ? 'libre' : i === 6 ? 'ocupada' : 'bloqueada' }));
  const evento = { categorias:new Map([['vip',{activa:true}], ['vieja',{activa:false}]]),
    asignaciones:new Map([['C','vip'], ['D','vieja'], ['E','ausente'], ['retirado','vip']]) };
  const original = structuredClone({plano, lista, evento});
  const r = a.revisionDeBoletos(plano, lista, evento);
  assert.equal(r.libres, 6);
  assert.deepEqual([...r.pendientes], ['A','B','D','E','F']);
  assert.deepEqual(r.lotes.map(l => [l.tipo, l.nivel, l.zona, ...l.ids]), [
    ['sinBoleto','n1','b','B'], ['sinBoleto','n1','a','D','E','F'], ['sinBoleto','n2','a','A'],
  ]);
  assert.equal(new Set(r.lotes.map(l => l.clave)).size, 3);
  assert.deepEqual({plano, lista, evento}, original);
  for (const id of r.pendientes) evento.asignaciones.set(id, 'vip');
  assert.equal(a.revisionDeBoletos(plano, lista, evento).lotes.length, 0);
});

test('centro: la prevision exacta incluye vecinos, filas y mesas sin cambiar la escena', () => {
  const a = cargar();
  const tipo = 'mixta-ambos';
  const p = conVip(a);
  const plano = JSON.stringify(p);
  for (const [ids, zona] of [[['luneta-A2'], 'general'], [['M1-N1','M1-N2','M1-S1','M1-S2'], 'zona1']]) {
    a.generarPlano(tipo, p);
    const antes = a.butacas.slice();
    const muebles = a.muebles.slice();
    const fichas = JSON.stringify(antes);
    const seleccion = new Set(ids);
    const { cambios } = a.preverNumeracionDeZona(tipo, p, antes, seleccion, zona);
    assert.equal(JSON.stringify(p), plano);
    assert.equal(JSON.stringify(a.butacas), fichas);
    assert.ok(antes.every((b,i) => b === a.butacas[i]) && muebles.every((m,i) => m === a.muebles[i]));
    const nuevo = a.asignarZonaDeLugares(p, antes, seleccion, zona);
    a.generarPlano(tipo, nuevo.plano);
    const etiqueta = b => b.grupo ? 'Mesa ' + b.numeroMesa + ' · ' + b.numero : 'Fila ' + b.fila + ' · ' + b.numero;
    const esperados = a.butacas.map((b,i) => ({id:b.id, antes:etiqueta(antes[i]), despues:etiqueta(b)}))
      .filter(c => c.antes !== c.despues);
    assert.deepEqual(cambios, esperados);
    assert.ok(cambios.some(c => !seleccion.has(c.id)));
    if (ids.length === 1) assert.equal(cambios.length, 35);
  }
});

test('centro: la prevision respeta etiquetas oficiales, conflictos y operaciones sin efecto', () => {
  const a = cargar();
  const tipo = 'mixta-ambos';
  const p = a.cambiarNumeracion(conVip(a), 'oficial');
  a.generarPlano(tipo, p);
  const prever = (id, zona) => a.preverNumeracionDeZona(tipo, p, a.butacasVisibles(), new Set([id]), zona);
  assert.deepEqual(prever('luneta-A2','zona1'), {cambios:[]});
  assert.match(prever('M1-N1','zona1').motivo, /dividida/);
  assert.match(prever('luneta-A2','general').motivo, /etiqueta/);
  assert.deepEqual(a.preverNumeracionDeZona('sin-generar', p, a.butacasVisibles(), new Set(['luneta-A2']), 'luneta'), {cambios:[]});
  assert.deepEqual(prever('luneta-B5','zona1'), {cambios:[]});
});

test('revision visual: agrupa por piso y zona, conserva el orden y confirma exclusivamente lo revisado', () => {
  const a = cargar();
  const p = conVip(a);
  p.niveles = [{ id: 'n1' }, { id: 'n2' }];
  p.zonasDeAsiento = { A: 'zona1', B: 'zona1', C: 'general', D: 'zona1', E: 'zona1' };
  p.zonasFisicasConfirmadas = { E: 'zona1' };
  const lista = Object.entries(p.zonasDeAsiento).map(([id, zona]) => ({
    id, zona, nivel: id === 'A' ? 'n2' : 'n1', fila: 'Z', numero: id,
  }));
  const original = JSON.stringify(p);
  const r = a.revisionDeLugares(p, lista);
  assert.deepEqual(r.lotes.map(l => [l.tipo, l.nivel, l.zona, [...l.ids]]), [
    ['pendiente', 'n1', 'zona1', ['B', 'D']], ['pendiente', 'n1', 'general', ['C']], ['pendiente', 'n2', 'zona1', ['A']],
  ]);
  assert.equal(r.avisos.size, 4);
  const lote = r.lotes[0];
  const nuevo = a.confirmarZonasFisicas(p, lote);
  assert.deepEqual(nuevo.zonasFisicasConfirmadas, { E: 'zona1', B: 'zona1', D: 'zona1' });
  assert.deepEqual([...a.revisionDeLugares(nuevo, lista).avisos.keys()], ['A', 'C']);
  assert.ok(a.confirmarZonasFisicas(nuevo, lote).motivo);
  assert.ok(a.confirmarZonasFisicas({ ...p, revisionFisica: { estado: 'publicada' } }, lote).motivo);
  assert.ok(a.confirmarZonasFisicas(p, { ...lote, ids: ['B', 'C'] }).motivo);
  assert.ok(a.confirmarZonasFisicas(p, { ids: ['ausente'] }).motivo);
  assert.ok(a.confirmarZonasFisicas({ ...p, zonasDeAsiento: { B: null } }, { ids: ['B'], zona: null }).motivo);
  assert.equal(JSON.stringify(p), original);
});

test('revision visual: encuentra ambos extremos de los conflictos, etiquetas y zonas usadas', () => {
  const a = cargar();
  const p = {
    zonas: [{ id: 'a', nombre: 'Zona 4' }, { id: 'b', nombre: 'SOL   sur' }, { id: 'c', nombre: 'Sol Sur' },
      { id: 'd', nombre: 'Zona' }, { id: 'e', nombre: '' }],
    modoNumeracion: 'oficial', zonasDeAsiento: { A: 'a' },
    identidadFisica: { A: { id: 'A' }, B: { id: 'B', numero: '2' }, C: { id: 'C', grupoId: 'P1' } },
  };
  const grupo = { id: 'M1', nombre: 'Mesa 1' };
  const lista = ['a', 'b', 'c', 'c', 'c', 'e'].map((zona, i) => ({
    id: 'ABCDEF'[i], nivel: 'n1', zona, fila: '1', numero: i < 2 ? i + 1 : 1, ...(i < 2 ? { grupo, numeroMesa: 1 } : {}),
  }));
  const problemas = a.problemasDeCatalogo(p, lista);
  assert.deepEqual(problemas.map(x => [x.tipo, x.ids]), [
    ['provisional', ['A']], ['nombre', ['B', 'C', 'D', 'E']], ['pendiente', ['A']], ['incompleta', ['A']],
    ['mixta', ['A', 'B']], ['repetida', ['C', 'D']], ['repetida', ['D', 'E']], ['sinNombre', ['F']],
  ]);
  const { lotes, avisos } = a.revisionDeLugares(p, lista);
  assert.equal(avisos.size, 6);
  assert.deepEqual([...avisos.get('A')], ['provisional', 'pendiente', 'incompleta', 'mixta']);
  assert.deepEqual([...lotes.find(l => l.tipo === 'repetida').ids], ['C', 'D', 'E']);
  const mixta = lotes.find(l => l.tipo === 'mixta');
  assert.deepEqual([mixta.nombre, mixta.zona, ...mixta.ids], ['Mesa 1', null, 'A', 'B']);
  assert.equal(a.revisionDeLugares({ ...p, modoNumeracion: 'automatica' }, lista).lotes.some(l => l.tipo === 'incompleta'), false);
});

test('revision visual: coincide con la exportacion sin regenerar ni alterar la escena', () => {
  const a = cargar();
  const { plano } = planoDe(a, 'mixta-ambos');
  assert.deepEqual(a.problemasDeCatalogo(plano, a.butacas), []);
  const pintado = a.asignarZonaAsiento(plano, 'M1-N1', 'luneta', 'mesas');
  a.generarPlano('mixta-ambos', pintado);
  const primero = a.butacas[0];
  const errores = a.problemasDeCatalogo(pintado, a.butacas).map(p => p.mensaje);
  assert.equal(a.butacas[0], primero);
  assert.equal(errores[0], 'confirma la zona física de M1-N1 (Luneta)');
  assert.equal(errores[1], 'la mesa M1 tiene lugares en varias zonas físicas');
  assert.deepEqual(errores, a.exportarLugaresDeMapa(a.mapaDesdePlano('Sala', pintado, null)).errores);
});

test('el catalogo exige zona fisica confirmada y exporta identidades y etiquetas unicas', () => {
  const api = cargar();
  const pintado = api.asignarZonaAsiento(conVip(api), 'luneta-A3', 'zona1', 'luneta');
  const mapa = (plano) => api.mapaDesdePlano('Recinto', plano, null);
  const sinConfirmar = api.exportarLugaresDeMapa(mapa(pintado));
  assert.match(sinConfirmar.errores.join(' '), /confirma la zona física de luneta-A3/);
  const confirmado = api.confirmarZonasFisicas(pintado);
  const salida = api.exportarLugaresDeMapa(mapa(confirmado));
  assert.equal(salida.errores, undefined);
  const lugares = salida.catalogo.lugares;
  assert.equal(lugares.length, api.butacas.length);
  assert.equal(new Set(lugares.map((l) => l.local_place_id)).size, lugares.length);
  assert.equal(new Set(lugares.map((l) => l.label)).size, lugares.length);
  assert.deepEqual(lugares.find((l) => l.local_place_id === 'luneta-A3').physical_zone,
    { id: 'zona1', name: 'VIP' });
  assert.equal(lugares.find((l) => l.local_place_id === 'luneta-A3').seat_number, 1);
  assert.equal(lugares.find((l) => l.local_place_id === 'M1-N1').table_number, 1);
  assert.equal(lugares.find((l) => l.local_place_id === 'M1-N1').table_place_number, 1);
  const releido = api.validarMapa(mapa(confirmado));
  assert.ok(releido.mapa, JSON.stringify(releido.errores));
  assert.equal(releido.mapa.zonasFisicasConfirmadas['luneta-A3'], 'zona1');
  const viejo = { ...mapa(confirmado) };
  delete viejo.zonasFisicasConfirmadas;
  assert.match(api.exportarLugaresDeMapa(viejo).errores.join(' '), /confirma la zona física/);
});

test('el catalogo rechaza nombres provisionales y mesas de zonas mezcladas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const provisional = api.cambiarZonaDePiezas(api.agregarZona(plano), ['M1'], 'zona1');
  const mapa = (p) => api.mapaDesdePlano('Recinto', p, null);
  assert.match(api.exportarLugaresDeMapa(mapa(provisional)).errores.join(' '), /nombre definitivo/);
  const pintado = api.asignarZonaAsiento(plano, 'M1-N1', 'luneta', 'mesas');
  const mezcla = api.exportarLugaresDeMapa(mapa(api.confirmarZonasFisicas(pintado)));
  assert.match(mezcla.errores.join(' '), /mesa M1 tiene lugares en varias zonas físicas/);
});

test('duplicar copia las zonas de los asientos, y el mapa las guarda y valida', () => {
  const api = cargar();
  const pintado = api.asignarZonaAsiento(conVip(api), 'M1-N1', 'zona1', 'mesas');
  const sala = api.generarPlano('mixta-ambos', pintado);
  // La copia de M1 es M7: su lugar N1 tambien es VIP.
  assert.deepEqual(api.duplicarPieza(pintado, sala, 'M1').zonasDeAsiento, { 'M1-N1': 'zona1', 'M7-N1': 'zona1' });
  // Duplicar una banda tambien: la copia de la Luneta es banda1, y su A3 es VIP.
  const conFila = api.asignarZonaAsiento(pintado, 'luneta-A3', 'zona1', 'luneta');
  const salaFila = api.generarPlano('mixta-ambos', conFila);
  assert.equal(api.duplicarBanda(conFila, salaFila, 'luneta').zonasDeAsiento['banda1-A3'], 'zona1');
  api.generarPlano('mixta-ambos', pintado);
  const extraido = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual(extraido.zonasDeAsiento, { 'M1-N1': 'zona1' });
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Con VIP', extraido, null)));
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  assert.deepEqual(leido.zonasDeAsiento, { 'M1-N1': 'zona1' });
  api.generarPlano(api.registrarMapa(leido));
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'zona1');
  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.zonasDeAsiento['M1-N2'] = 'vip'; }).includes('asiento M1-N2: zona desconocida'));
  assert.ok(con((m) => { m.zonasDeAsiento = ['x']; }).includes('las zonas de los asientos no son válidas'));
  // Sin el campo (mapas anteriores), ningun asiento cambia de zona.
  assert.deepEqual(api.validarMapa({ ...mapa, zonasDeAsiento: undefined }).mapa.zonasDeAsiento, {});
  // Las asignaciones de asientos que ya no existen se limpian al guardar.
  const idsExistentes = new Set(['M1-N2']);
  assert.deepEqual(api.mapaDesdePlano('Con VIP', extraido, null, idsExistentes).zonasDeAsiento, {});
});

// --- Herencia de zona por banda -----------------------------------------------------

test('las mesas conservan la herencia inicial y la reasignacion fisica es explicita', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  // Sin zona propia, los lugares de una mesa cuestan lo que su banda: la zona de mesas.
  api.generarPlano('mixta-ambos', plano);
  assert.equal('zona' in plano.mesas[0], false);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'mesas');
  // La banda pasa a Luneta y sus mesas con ella, sin tocar ninguna mesa.
  const soloContenedor = api.cambiarZonaBanda(plano, 'mesas', 'luneta');
  api.generarPlano('mixta-ambos', soloContenedor);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'mesas');
  const deLuneta = api.cambiarZonaDePiezas(soloContenedor, plano.mesas.map((m) => m.id), 'luneta');
  api.generarPlano('mixta-ambos', deLuneta);
  assert.deepEqual(api.mesas.map((m) => m.zonaEfectiva), api.mesas.map(() => 'luneta'));
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'luneta');
  // Una mesa con zona propia no hereda: se queda en la suya.
  const propia = api.cambiarZonaDePiezas(deLuneta, ['M1'], 'general');
  api.generarPlano('mixta-ambos', propia);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'general');
  assert.equal(api.butacas.find((b) => b.id === 'M2-N1').zona, 'luneta');
  // Y la zona pintada en un lugar manda sobre la de su mesa.
  api.generarPlano('mixta-ambos', api.asignarZonaAsiento(propia, 'M1-N1', 'luneta', 'general'));
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'luneta');
});

test('un bloque y una butaca suelta sin zona heredan la de la banda donde caen', () => {
  const api = cargar();
  const { plano } = conZonaAbajo(api);   // zona de mesas al final, filas 20 a 23
  const sinZona = { ...plano,
    bloquesFilas: [{ id: 'F1', tipo: 'filas', x: 1, y: 20, ancho: 3, filas: 2, giro: 0 }],
    butacasSueltas: [{ id: 'B1', tipo: 'butaca', x: 8, y: 20, giro: 0 }] };
  api.generarPlano('mixta-ambos', sinZona);
  // La zona de mesas agregada trae su propia zona («Mesas 2»), y es la que heredan.
  assert.deepEqual([api.butacas.find((b) => b.id === 'F1-1-1').zona, api.butacas.find((b) => b.id === 'B1').zona],
    ['mesas', 'mesas']);
  // Con zona propia, la suya; y planoDesdeSala solo guarda la propia.
  const conPropia = { ...sinZona,
    bloquesFilas: [{ ...sinZona.bloquesFilas[0], zona: 'general' }],
    butacasSueltas: [{ ...sinZona.butacasSueltas[0], zona: 'luneta' }] };
  const sala = api.generarPlano('mixta-ambos', conPropia);
  assert.deepEqual([api.butacas.find((b) => b.id === 'F1-1-1').zona, api.butacas.find((b) => b.id === 'B1').zona],
    ['general', 'luneta']);
  const extraido = api.planoDesdeSala('mixta-ambos', sala);
  assert.deepEqual([extraido.bloquesFilas[0].zona, extraido.butacasSueltas[0].zona], ['general', 'luneta']);
  assert.equal('zona' in api.planoDesdeSala('mixta-ambos', api.generarPlano('mixta-ambos', sinZona)).bloquesFilas[0], false);
});

test('zonaEnCelda da la zona de la banda mas interna, o null si ninguna la tiene', () => {
  const api = cargar();
  const { sala } = conFranja(api, (plano) => api.cambiarZonaBanda(plano, 'banda4', 'luneta'));
  // La franja ocupa las filas 20 a 23: banda3 (zona de mesas) a la izquierda, banda5
  // (filas de General, 2 de alto) a la derecha, con el resto de su vertical debajo.
  assert.equal(api.zonaEnCelda(sala, 1, 20), 'mesas');     // la banda de dentro manda
  assert.equal(api.zonaEnCelda(sala, 9, 20), 'general');
  assert.equal(api.zonaEnCelda(sala, 9, 22), 'luneta');    // bajo banda5: la vertical
  // Un lienzo nace con espacios sin zona: ahi no hay nada que heredar.
  const lienzo = conLienzo(api).sala;
  assert.equal(api.zonaEnCelda(lienzo, 1, 1), null);
});

test('el editor no deja una pieza fuera de toda zona: fijarZonasSueltas le escribe la suya', () => {
  const api = cargar();
  const { plano } = conLienzo(api);
  const conMesa = { ...plano, mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }],
                    siguiente: 2 };
  const sala = api.generarPlano('mapa-en-blanco', conMesa);
  const { plano: fijado, fijadas, zona } = api.fijarZonasSueltas(conMesa, sala);
  assert.deepEqual([fijadas, zona, fijado.mesas[0].zona], [['M1'], 'general', 'general']);
  assert.equal(conMesa.mesas[0].zona, undefined);   // no toca el plano de entrada
  // Con zona en el espacio hay de quien heredar, y ya no se le escribe ninguna.
  const conZona = api.cambiarZonaBanda(conMesa, 'espacio', 'luneta');
  const salaConZona = api.generarPlano('mapa-en-blanco', conZona);
  assert.deepEqual(api.fijarZonasSueltas(conZona, salaConZona).fijadas, []);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'luneta');
});

test('una zona que solo usa una mesa esta en uso; la que solo se hereda, no', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const vip = api.editarZona(api.agregarZona(plano), 'zona1', { nombre: 'VIP' });
  assert.equal(api.usosDeZona(vip, 'zona1'), 0);
  const conMesaVip = { ...vip, mesas: vip.mesas.map((m) => (m.id === 'M1' ? { ...m, zona: 'zona1' } : m)) };
  assert.equal(api.usosDeZona(conMesaVip, 'zona1'), 1);
  assert.match(api.eliminarZona(conMesaVip, 'zona1').motivo, /VIP está en uso/);
  // La zona de mesas la sujeta su banda, aunque ninguna mesa la lleve escrita.
  assert.ok(api.usosDeZona(plano, 'mesas') > 0);
});

test('mapas version 4: la zona de una mesa y la de una banda de mesas son opcionales', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const nuevo = { ...api.cambiarZonaBanda(plano, 'mesas', 'luneta'),
                  mesas: plano.mesas.map((m) => (m.id === 'M1' ? { ...m, zona: 'general' } : m)) };
  const mapa = JSON.parse(JSON.stringify(api.mapaDesdePlano('Herencia', nuevo, null)));
  mapa.version = 4; // Los archivos viejos resuelven herencia antes de materializar el inventario.
  assert.deepEqual([mapa.version, mapa.mesas[0].zona, mapa.mesas[1].zona, mapa.bandas[2].zona],
    [4, 'general', undefined, 'luneta']);
  const { mapa: leido, errores } = api.validarMapa(mapa);
  assert.equal(errores, undefined);
  api.generarPlano(api.registrarMapa(leido));
  assert.deepEqual([api.butacas.find((b) => b.id === 'M1-N1').zona, api.butacas.find((b) => b.id === 'M2-N1').zona],
    ['general', 'luneta']);
  const con = (cambio) => { const m = JSON.parse(JSON.stringify(mapa)); cambio(m); return api.validarMapa(m).errores || []; };
  assert.ok(con((m) => { m.mesas[1].zona = 'vip'; }).includes('M2: zona desconocida'));
  assert.ok(con((m) => { m.bandas[2].zona = 'vip'; }).includes('banda 3: zona desconocida'));
  // Un mapa de la version 3: sus mesas no traian zona y pasan a heredar la de su banda.
  const viejo = { ...JSON.parse(JSON.stringify(api.mapaDesdePlano('Viejo', plano, null))), version: 3 };
  const leidoViejo = api.validarMapa(viejo).mapa;
  assert.equal(leidoViejo.version, 9);
  api.generarPlano(api.registrarMapa(leidoViejo));
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').zona, 'mesas');
});

// --- Zonas fisicas independientes de bandas y tarifas -------------------------------

test('zonaNuevaParaBanda le da a la banda una zona propia con su nombre', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const compartida = api.cambiarZonaBanda(plano, 'general', 'luneta');
  const propia = api.zonaNuevaParaBanda(compartida, 'general', 'Luneta');
  // El nombre choca con el de la zona Luneta, asi que se numera.
  assert.deepEqual([propia.zonas.at(-1), propia.siguienteZona], [{ id: 'zona1', nombre: 'Luneta 2' }, 2]);
  const sala = api.generarPlano('mixta-ambos', propia);
  assert.equal(sala.bandas.at(-1).nombre, 'Luneta 2');
  assert.equal(api.butacas.find((b) => b.id === 'general-A1').zona, 'general');
  assert.equal(propia.bandas.at(-1).zona, 'zona1');
  // El nombre propio de la banda se conserva al crear una zona.
  const conNombre = api.renombrarBanda(compartida, 'general', 'Balcón');
  assert.equal(api.zonaNuevaParaBanda(conNombre, 'general', 'Balcón').bandas.at(-1).nombre, 'Balcón');
  assert.deepEqual(api.zonaNuevaParaBanda(plano, 'fantasma', 'X'), { motivo: 'esa banda ya no existe' });
  let lleno = plano;
  for (let i = 0; i < 37; i++) lleno = api.agregarZona(lleno);
  assert.deepEqual(api.zonaNuevaParaBanda(lleno, 'general', 'X'), { motivo: 'ya hay el máximo de zonas (40)' });
});

test('pieza geometrica de una butaca distingue mesa, bloque, suelta y palco fisico', () => {
  const api = cargar();
  for (const [b, esperado] of [
    [{ grupo: { id: 'M1' } }, 'M1'],
    [{ bloque: 'F1' }, 'F1'],
    [{ suelta: 'B1' }, 'B1'],
    [{ grupo: { id: 'palco1', tipo: 'palco' }, bloque: 'F1' }, 'F1'],
    [{ grupo: { id: 'palco1', tipo: 'palco' }, suelta: 'B1' }, 'B1'],
    [{ grupo: { id: 'palco1', tipo: 'palco' } }, undefined],
    [{ banda: 'luneta' }, undefined],
  ]) assert.equal(api.piezaDeButaca(b), esperado);
});

test('crear zonas comparte limites y contadores sin cambiar banda, inventario ni original', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const inicial = api.agregarZona(plano);
  inicial.siguienteZona = 1; // un contador antiguo no autoriza reutilizar zona1
  const foto = JSON.stringify(inicial);
  const suelta = api.agregarZona(inicial, 'Luneta');
  const ligada = api.zonaNuevaParaBanda(inicial, 'general', 'Luneta');
  assert.equal(JSON.stringify(inicial), foto);
  assert.deepEqual(suelta.zonas, ligada.zonas);
  assert.equal(suelta.siguienteZona, 3);
  assert.equal(ligada.siguienteZona, 3);
  assert.deepEqual(ligada.zonas.at(-1), { id: 'zona2', nombre: 'Luneta 2' });
  assert.deepEqual(suelta.bandas, inicial.bandas);
  assert.equal(ligada.bandas.at(-1).zona, 'zona2');
  assert.deepEqual(ligada.identidadFisica, inicial.identidadFisica);
  assert.equal(ligada.bandas.at(-1).nombre, inicial.bandas.at(-1).nombre);
  let lleno = inicial;
  while (lleno.zonas.length < api.ZONAS_MAXIMAS) lleno = api.agregarZona(lleno);
  const alLimite = JSON.stringify(lleno);
  assert.deepEqual(api.agregarZona(lleno), api.zonaNuevaParaBanda(lleno, 'general', 'Zona'));
  assert.deepEqual(api.zonaNuevaParaBanda(lleno, 'fantasma', 'Zona'), { motivo: 'esa banda ya no existe' });
  assert.equal(JSON.stringify(lleno), alLimite);
});

test('una banda que no es de filas se puede quedar sin zona', () => {
  const api = cargar();
  const { plano } = conLienzo(api);
  const conZona = api.cambiarZonaBanda(plano, 'espacio', 'luneta');
  assert.equal(conZona.bandas[0].zona, 'luneta');
  assert.equal('zona' in api.cambiarZonaBanda(conZona, 'espacio', ''), false);
  const { plano: mixta } = planoDe(api, 'mixta-ambos');
  assert.deepEqual(api.cambiarZonaBanda(mixta, 'luneta', ''), { motivo: 'una banda de filas necesita una zona' });
  assert.deepEqual(api.cambiarZonaBanda(mixta, 'luneta', 'fantasma'), { motivo: 'esa zona ya no existe' });
});

test('la venta por mesa se puede poner y quitar en toda una zona de mesas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const sala = api.generarPlano('mixta-ambos', plano);
  // Las seis mesas de la plantilla estan en la banda de mesas; la Luneta no tiene ninguna.
  assert.deepEqual(api.mesasDeBanda(sala, 'mesas'), ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  assert.deepEqual(api.mesasDeBanda(sala, 'luneta'), []);
  const porMesa = api.marcarMesasDeBanda(plano, sala, 'mesas', true);
  assert.equal(porMesa.mesas.every((m) => m.completa), true);
  api.generarPlano('mixta-ambos', porMesa);
  assert.equal(api.butacas.find((b) => b.id === 'M1-N1').grupo.completa, true);
  // Con mesas en dos bandas, cada una va por su lado: la de abajo se queda por butacas.
  const { plano: dosBandas, sala: salaDos } = conZonaAbajo(api);
  const conMesaAbajo = { ...dosBandas, mesas: [...dosBandas.mesas, mesa('M7', 1, 20)], siguiente: 8 };
  const salaAbajo = api.generarPlano('mixta-ambos', conMesaAbajo);
  assert.deepEqual(api.mesasDeBanda(salaAbajo, 'banda1'), ['M7']);
  const arriba = api.marcarMesasDeBanda(conMesaAbajo, salaAbajo, 'mesas', true);
  assert.deepEqual(arriba.mesas.filter((m) => m.completa).map((m) => m.id), ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  const abajo = api.marcarMesasDeBanda(arriba, salaAbajo, 'banda1', true);
  assert.equal(abajo.mesas.every((m) => m.completa), true);
  assert.deepEqual(api.marcarMesasDeBanda(abajo, salaAbajo, 'mesas', false).mesas.filter((m) => m.completa).map((m) => m.id), ['M7']);
  void salaDos;
  const porButacas = api.marcarMesasDeBanda(porMesa, sala, 'mesas', false);
  assert.equal(porButacas.mesas.some((m) => m.completa), false);
  assert.equal(plano.mesas.some((m) => m.completa), false);   // no toca el plano de entrada
  assert.deepEqual(api.marcarMesasDeBanda(plano, sala, 'luneta', true), { motivo: 'esa banda no tiene mesas' });
});

// --- Asignar zona y bloquear por area -----------------------------------------------

// El area de la Luneta de «ambos»: filas 2 a 4, columnas 1 a 15 (con dos pasillos).
const areaLuneta = { x1: 1, y1: 2, x2: 5, y2: 3 };

test('un area es un rectangulo de celdas con las esquinas en cualquier orden', () => {
  const api = cargar();
  assert.deepEqual(api.areaDeCeldas({ x: 5, y: 9 }, { x: 2, y: 3 }), { x1: 2, y1: 3, x2: 5, y2: 9 });
  assert.deepEqual(api.areaDeCeldas({ x: 2, y: 3 }, { x: 2, y: 3 }), { x1: 2, y1: 3, x2: 2, y2: 3 });
  api.generarPlano('mixta-ambos');
  const dentro = api.butacasEnArea(api.butacas, areaLuneta).map((b) => b.id);
  // Dos filas de la Luneta, hasta la columna 5 (la 5 es pasillo, asi que son 4 butacas).
  assert.deepEqual(dentro, ['luneta-A1', 'luneta-A2', 'luneta-A3', 'luneta-A4',
                            'luneta-B1', 'luneta-B2', 'luneta-B3', 'luneta-B4']);
});

test('editor de zonas: el lote conserva identidad, ocupacion y bloqueo, y solo confirma los cambios', () => {
  const a = cargar();
  const p = conVip(a);
  a.generarPlano('mixta-ambos', p);
  const antes = structuredClone(p);
  const ids = new Set(['luneta-A2', 'luneta-B5', 'luneta-C3']);
  const previa = a.preverZonaDeLugares(p, a.butacas, ids, 'zona1');
  assert.equal(previa.ocupadas, 1);
  assert.deepEqual(previa.cambios.map(b => b.id), ['luneta-A2', 'luneta-C3']);
  const { plano, cambios } = a.asignarZonaDeLugares(p, a.butacas, ids, 'zona1');
  assert.deepEqual(cambios, previa.cambios);
  assert.deepEqual(p, antes);
  assert.deepEqual(plano.zonasDeAsiento, { 'luneta-A2': 'zona1', 'luneta-C3': 'zona1' });
  assert.deepEqual(plano.zonasFisicasConfirmadas, plano.zonasDeAsiento);
  assert.equal(plano.identidadFisica['luneta-B5'].zona, 'luneta');
  assert.deepEqual(plano.bloqueadas, p.bloqueadas);
  a.generarPlano('mixta-ambos', plano);
  assert.deepEqual(a.butacas.filter(b => b.zona === 'zona1').map(b => b.id), ['luneta-A2', 'luneta-C3']);
  assert.equal(a.asignarZonaDeLugares(plano, a.butacas, ids, 'zona1').plano, plano);
  const vuelta = a.asignarZonaDeLugares(plano, a.butacas, ids, 'luneta').plano;
  assert.deepEqual(vuelta.zonasDeAsiento, {});
  assert.deepEqual(vuelta.zonasFisicasConfirmadas, {});
  assert.deepEqual(vuelta.identidadFisica, p.identidadFisica);
});

test('editor de zonas: un conflicto cancela todo el lote y no rompe mesas ni pertenencias', () => {
  const a = cargar();
  const p = conVip(a);
  a.generarPlano('mixta-ambos', p);
  const probar = (plano, ids, motivo, zona = 'zona1') => {
    const r = a.asignarZonaDeLugares(plano, a.butacas, new Set(ids), zona);
    assert.match(r.motivo, motivo);
    assert.equal(r.plano, plano);
  };
  const id = 'luneta-A1';
  probar(p, [id], /destino/, 'inexistente');
  probar({ ...p, revisionFisica: { estado: 'publicada' } }, [id], /borrador/);
  probar(p, [id, 'M1-N1'], /mesa quedaría dividida/);
  const mesa = (numero) => a.butacas.filter(b => b.grupo?.id === numero).map(b => b.id);
  probar(p, mesa('M2'), /ocupados/);
  assert.equal(a.asignarZonaDeLugares(p, a.butacas, new Set(mesa('M1')), 'zona1').cambios.length, 4);
  for (const campo of ['sectorId', 'filaId', 'grupoId']) {
    const q = a.copiarPlano(p);
    q.identidadFisica[id][campo] = 'entidad';
    probar(q, [id, 'luneta-A2'], /vinculados/);
  }
  const oficial = a.cambiarNumeracion(p, 'oficial');
  probar(oficial, [id], /etiqueta oficial/, 'general');
  const cambio = a.asignarZonaDeLugares(oficial, a.butacas, new Set([id]), 'zona1');
  assert.deepEqual(cambio.plano.identidadFisica[id], { ...oficial.identidadFisica[id], zona: 'zona1' });
});

test('editor de zonas: color opcional validado sin alterar mapas anteriores ni introducir tarifas', () => {
  const a = cargar();
  const p = conVip(a);
  const color = '#D42a8F';
  const nuevo = a.editarZona(p, 'zona1', { color });
  assert.equal(p.zonas.at(-1).color, undefined);
  const mapa = a.mapaDesdePlano('Paleta', nuevo);
  assert.equal(mapa.zonas.at(-1).color, color);
  assert.deepEqual(a.validarMapa(mapa).mapa.zonas, nuevo.zonas);
  assert.equal(a.zonas.zona1.color, color);
  assert.deepEqual(Object.keys(mapa.zonas[0]), ['id', 'nombre']);
  for (const invalido of [null, 123, '#abc', 'red', '#12345Z', '#01234567', ['#112233']]) {
    assert.match(a.editarZona(p, 'zona1', { color: invalido }).motivo, /color/);
    mapa.zonas.at(-1).color = invalido;
    assert.match(a.validarMapa(mapa).errores.join(' '), /color/);
  }
});

test('asignarZonaEnArea pinta las butacas libres del area y deja las ocupadas', () => {
  const api = cargar();
  const vip = conVip(api);
  api.generarPlano('mixta-ambos', vip);
  const { plano, cambiadas, ocupadas } = api.asignarZonaEnArea(vip, api.butacas, areaLuneta, 'zona1');
  assert.equal(cambiadas.length, 8);
  assert.deepEqual(ocupadas, []);
  assert.equal(vip.zonasDeAsiento['luneta-A1'], undefined);   // no toca el plano de entrada
  api.generarPlano('mixta-ambos', plano);
  assert.equal(etiqueta(api, 'luneta-A1'), 'VIP A1');
  // Las ocupadas (B5 y B6 de la plantilla) no cambian, y se devuelven para avisar.
  const conOcupadas = api.asignarZonaEnArea(vip, api.butacas, { x1: 4, y1: 3, x2: 8, y2: 3 }, 'zona1');
  assert.deepEqual(conOcupadas.ocupadas, ['luneta-B5', 'luneta-B6']);
  assert.equal(conOcupadas.cambiadas.includes('luneta-B5'), false);
  // Sin zona, vuelven a la suya de siempre: el mapa se queda sin entradas.
  const vuelta = api.asignarZonaEnArea(plano, api.butacas, areaLuneta, '');
  assert.deepEqual([vuelta.cambiadas.length, vuelta.plano.zonasDeAsiento], [8, {}]);
  // Pintar lo que ya esta pintado no cuenta como cambio.
  api.generarPlano('mixta-ambos', plano);
  assert.deepEqual(api.asignarZonaEnArea(plano, api.butacas, areaLuneta, 'zona1').cambiadas, []);
});

test('pintar un area avisa de las mesas completas que quedan con dos zonas', () => {
  const api = cargar();
  const vip = api.marcarMesaCompleta(conVip(api), 'M1', true);
  const sala = api.generarPlano('mixta-ambos', vip);
  const mesa = api.mesas.find((m) => m.id === 'M1');
  // Media mesa: solo su fila de arriba entra en el area.
  const media = { x1: mesa.x, y1: mesa.y, x2: mesa.x + mesa.geo.ancho - 1, y2: mesa.y };
  assert.deepEqual(api.asignarZonaEnArea(vip, api.butacas, media, 'zona1').mesas, ['Mesa 1']);
  // Entera: todos sus lugares en la misma zona, nada que avisar.
  const entera = { x1: mesa.x, y1: mesa.y, x2: mesa.x + mesa.geo.ancho - 1, y2: mesa.y + mesa.geo.alto - 1 };
  assert.deepEqual(api.asignarZonaEnArea(vip, api.butacas, entera, 'zona1').mesas, []);
  void sala;
});

test('bloquearEnArea bloquea y desbloquea el area, sin tocar las ocupadas', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  api.generarPlano('mixta-ambos', plano);
  const { plano: bloqueado, cambiadas } = api.bloquearEnArea(plano, api.butacas, areaLuneta, true);
  assert.equal(cambiadas.length, 8);
  assert.equal(bloqueado.bloqueadas.filter((id) => id.startsWith('luneta-')).length, 8);
  api.generarPlano('mixta-ambos', bloqueado);
  assert.equal(api.butacas.find((b) => b.id === 'luneta-A1').estado, 'bloqueada');
  // Volver a bloquear lo ya bloqueado no cambia nada; desbloquear lo devuelve.
  assert.deepEqual(api.bloquearEnArea(bloqueado, api.butacas, areaLuneta, true).cambiadas, []);
  const libre = api.bloquearEnArea(bloqueado, api.butacas, areaLuneta, false);
  assert.deepEqual([libre.cambiadas.length, libre.plano.bloqueadas.filter((id) => id.startsWith('luneta-')).length],
    [8, 0]);
  // Una butaca ocupada no se bloquea.
  api.generarPlano('mixta-ambos', plano);
  const conOcupadas = api.bloquearEnArea(plano, api.butacas, { x1: 4, y1: 3, x2: 8, y2: 3 }, true);
  assert.deepEqual(conOcupadas.ocupadas, ['luneta-B5', 'luneta-B6']);
  assert.equal(conOcupadas.plano.bloqueadas.includes('luneta-B5'), false);
  assert.deepEqual(plano.bloqueadas.filter((id) => id.startsWith('luneta-')), []);   // no toca el de entrada
});

// --- Tiradores: redimensionar con el raton -------------------------------------------

test('cada espacio o zona de mesas tiene su tirador, y cada borde entre verticales el suyo', () => {
  const api = cargar();
  const sala = api.generarPlano('mixta-ambos');
  // En la sala solo hay una banda con alto propio: la zona de mesas, sin vertical.
  assert.deepEqual(api.tiradoresDeSala(sala),
    [{ tipo: 'esquina', banda: 'mesas', vertical: null, x: 15, y: 18 }]);

  const { sala: conFranjaSala } = conFranja(api);
  const tiradores = api.tiradoresDeSala(conFranjaSala);
  assert.deepEqual(tiradores.map((t) => [t.tipo, t.banda, t.vertical]), [
    ['esquina', 'mesas', null],      // la zona de mesas de la sala
    ['borde', null, 'banda2'],       // el borde entre las dos verticales
    ['esquina', 'banda3', 'banda2'], // dentro de la primera vertical: alto y ancho
    // banda5 son filas (no tiene alto propio) y su vertical es la ultima: sin tirador
  ]);
  // Un espacio dentro de la ULTIMA vertical no puede ensancharse: su ancho es el resto.
  const { sala: conEspacio } = conFranja(api, (p) => api.agregarBandaEnVertical(p, conFranjaSala, 'banda4', 'espacio'));
  const dentro = api.tiradoresDeSala(conEspacio).find((x) => x.banda === 'banda6');
  assert.deepEqual([dentro.tipo, dentro.vertical], ['esquina', null]);
  // El borde va donde acaba la primera vertical y cubre todo el alto de la franja.
  assert.deepEqual(tiradores[1], { tipo: 'borde', banda: null, vertical: 'banda2', x: 8, y: 20, alto: 4 });
});

test('el tirador cambia el alto de la banda y el ancho de su vertical de una vez', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api);
  // Solo el alto.
  const masAlto = api.redimensionarConTirador(plano, sala, { banda: 'banda3', vertical: null, alto: 7 });
  const salaAlta = api.generarPlano('mixta-ambos', masAlto);
  assert.equal(api.ubicar(salaAlta.bandas, 'banda3').item.alto, 7);
  // Alto y ancho en el mismo gesto: la ultima vertical absorbe el resto.
  const ambos = api.redimensionarConTirador(plano, sala, { banda: 'banda3', vertical: 'banda2', alto: 6, ancho: 10 });
  const salaAmbos = api.generarPlano('mixta-ambos', ambos);
  const franja = api.ubicar(salaAmbos.bandas, 'banda1').item;
  assert.deepEqual([franja.verticales[0].anchoOcupado, franja.verticales[1].anchoOcupado], [10, 4]);
  assert.equal(api.ubicar(salaAmbos.bandas, 'banda3').item.alto, 6);
  assert.equal(plano.bandas.at(-1).verticales[0].ancho, 7);   // no toca el plano de entrada
});

test('el tirador respeta los topes: alto de 1 a 40 y una columna para la ultima vertical', () => {
  const api = cargar();
  const { plano, sala } = conFranja(api);
  assert.deepEqual(api.redimensionarConTirador(plano, sala, { banda: 'banda3', alto: 0 }), { motivo: 'ya tiene el mínimo' });
  assert.deepEqual(api.redimensionarConTirador(plano, sala, { banda: 'banda3', alto: 41 }), { motivo: 'ya tiene el máximo (40)' });
  assert.deepEqual(api.redimensionarConTirador(plano, sala, { banda: 'banda5', alto: 3 }),
    { motivo: 'esa banda no tiene un alto propio' });   // es de filas: su alto son sus filas
  assert.deepEqual(api.redimensionarConTirador(plano, sala, { vertical: 'banda2', ancho: 14 }),
    { motivo: 'la última banda vertical se quedaría sin ancho' });
  assert.equal(api.redimensionarConTirador(plano, sala, { vertical: 'banda2', ancho: 13 }).motivo, undefined);
  assert.deepEqual(api.redimensionarConTirador(plano, sala, { vertical: 'banda4', ancho: 3 }),
    { motivo: 'la última banda vertical ocupa el resto; cambia el ancho de las demás' });
});

test('al redimensionar con el tirador, las piezas de dentro viajan con su banda', () => {
  const api = cargar();
  // Una mesa en la zona de mesas de la sala (filas 5 a 17) y otra debajo, en la franja.
  const { plano, sala } = conFranja(api, (p) => ({ ...p, mesas: [...p.mesas, mesa('M7', 1, 20)], siguiente: 8 }));
  const masAlta = api.redimensionarConTirador(plano, sala, { banda: 'mesas', alto: 15 });
  const nueva = api.generarPlano('mixta-ambos', masAlta);
  // La zona de mesas crece 2 filas: la franja baja 2 y su mesa con ella.
  assert.equal(nueva.bandas.at(-1).y, 22);
  assert.equal(masAlta.mesas.find((m) => m.id === 'M7').y, 22);
});

// --- Varias piezas a la vez ---------------------------------------------------------

test('el marco atrapa la pieza que tiene la mitad o mas de su huella dentro', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  api.generarPlano('mixta-ambos', plano);
  // M1 es una mesa de 2 × 3 en la columna 2, fila 7.
  const m1 = api.mesas.find((m) => m.id === 'M1');
  assert.deepEqual([m1.x, m1.y, m1.geo.ancho, m1.geo.alto], [2, 7, 2, 3]);
  const marco = (x1, y1, x2, y2) => api.piezasEnMarco(api.mesas, { x1, y1, x2, y2 });
  // Entera dentro, y justo la mitad (una de sus dos columnas): entra.
  assert.deepEqual(marco(1, 6, 4, 10), ['M1']);
  assert.deepEqual(marco(1, 7, 2, 9), ['M1']);
  // Dos columnas por una fila de tres es un tercio: se queda fuera.
  assert.deepEqual(marco(2, 7, 3, 7), []);
  // Dos de las tres filas pasan; una sola, no.
  assert.deepEqual(marco(2, 7, 3, 8), ['M1']);
  assert.deepEqual(marco(1, 9, 2, 9), []);
  // Sin tocarla, nada.
  assert.deepEqual(marco(20, 20, 25, 25), []);
  assert.deepEqual(api.cajaDePiezas([m1]), { x: 2, y: 7, ancho: 2, alto: 3 });
});

test('mover varias piezas es todo o nada', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const sala = api.generarPlano('mixta-ambos', plano);
  const movido = api.moverPiezas(plano, sala, ['M1', 'M4'], 1, 0);
  assert.deepEqual(movido.mesas.filter((m) => ['M1', 'M4'].includes(m.id)).map((m) => m.x), [3, 3]);
  assert.deepEqual(plano.mesas.find((m) => m.id === 'M1').x, 2);   // no toca el plano de entrada
  // Si una sola no cabe, no se mueve ninguna y se dice cual.
  const fuera = api.moverPiezas(plano, sala, ['M1', 'M4'], -2, 0);
  assert.deepEqual(fuera, { motivo: 'Mesa 1 se sale de la sala' });
  // Las celdas del grupo no se estorban entre ellas: en un lienzo con dos mesas pegadas,
  // la primera cae donde estaba la segunda porque las dos se mueven a la vez.
  const pegadas = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 },
            { id: 'M2', x: 3, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }], siguiente: 3 }));
  const juntas = api.moverPiezas(pegadas.plano, pegadas.sala, ['M1', 'M2'], 2, 0);
  assert.deepEqual(juntas.mesas.map((m) => m.x), [3, 5]);
  assert.deepEqual(api.moverPiezas(plano, sala, ['escenario'], 0, 1), { motivo: 'el escenario se mueve por su cuenta' });
});

test('duplicar varias conserva las distancias y da ids nuevos a todas', () => {
  const api = cargar();
  // En una sala con sitio: el mapa en blanco, con dos mesas juntas.
  const { plano, sala } = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 },
            { id: 'M2', x: 6, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }], siguiente: 3 }));
  const resultado = api.duplicarPiezas(plano, sala, ['M1', 'M2']);
  assert.deepEqual(resultado.ids, ['M3', 'M4']);
  const copias = resultado.plano.mesas.filter((m) => ['M3', 'M4'].includes(m.id));
  // El grupo se copia a la derecha de su caja (7 columnas de ancho): la distancia entre
  // las dos copias es la misma que entre las originales.
  assert.deepEqual(copias.map((m) => [m.x, m.y]), [[8, 1], [13, 1]]);
  assert.equal(plano.mesas.length, 2);   // no toca el plano de entrada
  // Sin sitio a la derecha ni debajo, no se duplica nada: una pista de 19 × 6 en un
  // lienzo de 20 × 10 no cabe ni al lado ni abajo.
  const lleno = { ...plano, mesas: [],
    formas: [{ id: 'P1', tipo: 'forma', forma: 'pista', x: 1, y: 1, ancho: 19, alto: 6 }], siguienteForma: 2 };
  const salaLlena = api.generarPlano('mapa-en-blanco', lleno);
  assert.deepEqual(api.duplicarPiezas(lleno, salaLlena, ['P1']), { motivo: 'no hay sitio libre para las copias' });
});

test('duplicar y eliminar varias copian y quitan tambien sus bloqueadas y zonas', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }],
    bloquesFilas: [bloque('F1', 6, 1, { zona: 'general' })],
    bloqueadas: ['M1-N1'], zonasDeAsiento: { 'F1-1-1': 'luneta' }, siguiente: 2, siguienteBloque: 2 }));
  const resultado = api.duplicarPiezas(plano, sala, ['M1', 'F1']);
  assert.deepEqual(resultado.ids, ['M2', 'F2']);
  assert.ok(resultado.plano.bloqueadas.includes('M2-N1'));
  assert.equal(resultado.plano.zonasDeAsiento['F2-1-1'], 'luneta');
  // Eliminar varias las quita de sus listas y deja el resto igual.
  const sinEllas = api.eliminarPiezas(resultado.plano, ['M1', 'F2']);
  assert.deepEqual(sinEllas.mesas.map((m) => m.id), ['M2']);
  assert.deepEqual(sinEllas.bloquesFilas.map((b) => b.id), ['F1']);
  assert.equal(plano.mesas.length, 1);   // no toca el plano de entrada
});

// --- Acciones de grupo: transformar, zona y venta ------------------------------------

test('aplicarConfigs transforma varias piezas a la vez, o ninguna', () => {
  const api = cargar();
  // Dos mesas pegadas en un lienzo: M1 en las columnas 1-2 y M2 en las 3-4.
  const { plano, sala } = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 },
            { id: 'M2', x: 4, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }], siguiente: 3 }));
  const girados = plano.mesas.map((m) => api.girarPieza(m));
  // Girar una mesa de 2 × 3 sobre su centro la deja en la columna 0: el grupo entero se
  // desplaza una columna para caber, asi que las distancias entre las dos no cambian.
  const { plano: nuevo, dx, dy } = api.aplicarConfigs(plano, sala, girados);
  assert.deepEqual(nuevo.mesas.map((m) => [m.giro, m.x]), [[90, 1], [90, 4]]);
  assert.deepEqual([dx, dy], [1, 0]);
  assert.deepEqual(plano.mesas.map((m) => m.giro), [0, 0]);   // no toca el plano de entrada
  // Sin sitio ni desplazando el grupo, no se escribe nada y se dice cual estorba.
  const ancha = { ...plano, mesas: [{ id: 'M1', x: 1, y: 1, largo: 8, cabeceras: true, unLado: false, giro: 0 }] };
  const salaAncha = api.generarPlano('mapa-en-blanco', ancha);
  const fallo = api.aplicarConfigs(ancha, salaAncha, [api.girarPieza(ancha.mesas[0])]);
  assert.deepEqual(fallo, { motivo: 'Mesa 1 se sale de la sala' });   // girada mide 3 × 10 y la sala tiene 10 filas
  // Las celdas del propio grupo no estorban: M1 crece hacia donde esta M2 si M2 se mueve
  // en el mismo gesto.
  const juntas = api.aplicarConfigs(plano, sala,
    [api.cambiarLargo(plano.mesas[0], 1), { ...plano.mesas[1], x: 5 }]);
  assert.equal(juntas.motivo, undefined);
});

test('transformar un grupo rechaza las colisiones entre sus propias piezas', () => {
  const api = cargar();
  const { plano, sala } = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 },
            { id: 'M2', x: 4, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0 }], siguiente: 3 }));
  const primera = api.aplicarConfigs(plano, sala, plano.mesas.map((m) => api.cambiarLargo(m, 1)));
  assert.ok(primera.plano, 'ambas mesas deben poder crecer una vez');
  const salaPrimera = api.generarPlano('mapa-en-blanco', primera.plano);
  const segunda = api.aplicarConfigs(primera.plano, salaPrimera,
    primera.plano.mesas.map((m) => api.cambiarLargo(m, 1)));
  assert.match(segunda.motivo, /choca con Mesa 1/);
  assert.deepEqual(primera.plano.mesas.map((m) => m.largo), [3, 3]);
});

test('la zona y la venta se pueden cambiar en varias piezas a la vez', () => {
  const api = cargar();
  const { plano } = conLienzo(api, (p) => ({ ...p,
    mesas: [{ id: 'M1', x: 1, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0, zona: 'general' },
            { id: 'M2', x: 4, y: 1, largo: 2, cabeceras: false, unLado: false, giro: 0, completa: true }],
    bloquesFilas: [bloque('F1', 8, 1)],
    formas: [{ id: 'P1', tipo: 'forma', forma: 'pista', x: 14, y: 1, ancho: 4, alto: 4 }],
    siguiente: 3, siguienteBloque: 2, siguienteForma: 2 }));
  // Una zona para las tres piezas con butacas; la forma se queda como esta.
  const conZona = api.cambiarZonaDePiezas(plano, ['M1', 'M2', 'F1', 'P1'], 'luneta');
  assert.deepEqual(conZona.mesas.map((m) => m.zona), ['luneta', 'luneta']);
  assert.equal(conZona.bloquesFilas[0].zona, 'luneta');
  assert.equal('zona' in conZona.formas[0], false);
  assert.equal(plano.mesas[0].zona, 'general');   // no toca el plano de entrada
  // Sin zona, vuelven a heredar la de su banda.
  const heredan = api.cambiarZonaDePiezas(conZona, ['M1', 'F1'], '');
  assert.equal('zona' in heredan.mesas[0], false);
  assert.equal('zona' in heredan.bloquesFilas[0], false);
  assert.equal(heredan.mesas[1].zona, 'luneta');
  // Venta por mesa o por butacas, solo en las mesas indicadas: M2 ya se vende por mesa y
  // M1 por butacas, asi que cada cambio tiene que dejar a la otra como estaba.
  const porMesa = api.marcarVentaDeMesas(plano, ['M1'], true);
  assert.deepEqual(porMesa.mesas.map((m) => Boolean(m.completa)), [true, true]);
  assert.deepEqual(api.marcarVentaDeMesas(plano, ['M2'], true).mesas.map((m) => Boolean(m.completa)), [false, true]);
  assert.deepEqual(api.marcarVentaDeMesas(plano, ['M1'], false).mesas.map((m) => Boolean(m.completa)), [false, true]);
  const porButacas = api.marcarVentaDeMesas(plano, ['M2'], false);
  assert.deepEqual(porButacas.mesas.map((m) => Boolean(m.completa)), [false, false]);
  assert.equal(plano.mesas[1].completa, true);   // no toca el plano de entrada
});

// --- Una zona es una banda ----------------------------------------------------------

test('bandas nuevas reutilizan zonas fisicas sin crear otras', () => {
  const api = cargar();
  const { plano } = planoDe(api, 'mixta-ambos');
  const filas = api.agregarBanda(plano, 'filas');
  assert.equal(filas.bandas.at(-1).zona, 'general');
  assert.deepEqual(filas.zonas, plano.zonas);
  assert.equal(filas.siguienteZona, plano.siguienteZona);
  const mesas = api.agregarBanda(filas, 'mesas');
  assert.deepEqual(mesas.zonas, plano.zonas);
  const { plano: franja, sala } = conFranja(api);
  const dentro = api.agregarBandaEnVertical(franja, sala, 'banda2', 'filas');
  assert.equal(api.ubicar(dentro.bandas, 'banda6').item.zona, 'general');
  assert.deepEqual(dentro.zonas, franja.zonas);
  assert.equal('zona' in api.agregarBanda(mesas, 'espacio').bandas.at(-1), false);
});

test('eliminar una banda conserva su zona aunque quede sin usos', () => {
  const api = cargar();
  const { plano, sala } = planoDe(api, 'mixta-ambos');
  // La zona de la Luneta es solo suya: se va con ella.
  const sinLuneta = api.eliminarBanda(plano, sala, 'luneta');
  assert.deepEqual(sinLuneta.zonas.map((z) => z.id), ['luneta', 'mesas', 'general']);
  assert.deepEqual(plano.zonas.map((z) => z.id), ['luneta', 'mesas', 'general']);   // no toca el de entrada
  // Compartida con otra banda, la zona se queda.
  const compartida = api.cambiarZonaBanda(plano, 'general', 'luneta');
  const salaCompartida = api.generarPlano('mixta-ambos', compartida);
  assert.deepEqual(api.eliminarBanda(compartida, salaCompartida, 'luneta').zonas.map((z) => z.id),
    ['luneta', 'mesas', 'general']);
  // Usada por una pieza o por butacas pintadas, también se queda.
  const conPieza = { ...plano, bloquesFilas: [bloque('F1', 1, 20, { zona: 'luneta' })] };
  assert.ok(api.eliminarBanda(conPieza, api.generarPlano('mixta-ambos', conPieza), 'luneta')
    .zonas.some((z) => z.id === 'luneta'));
  const conPintada = { ...plano, zonasDeAsiento: { 'general-A1': 'luneta' } };
  assert.ok(api.eliminarBanda(conPintada, api.generarPlano('mixta-ambos', conPintada), 'luneta')
    .zonas.some((z) => z.id === 'luneta'));
  // La zona de mesas nunca se va sola: siempre tiene que haber una para los lugares.
  assert.ok(api.eliminarBanda(plano, sala, 'mesas').zonas.some((z) => z.id === 'mesas'));
});

// --- Persistencia: se prueban las funciones reales del tramo con DOM con dobles
// de almacenamiento y de interfaz, sin abrir un navegador. --------------------

const tramoDeScript = (desde, hasta) => {
  const inicio = html.indexOf(desde, fin);
  const final = html.indexOf(hasta, inicio + desde.length);
  assert.ok(inicio >= fin && final > inicio, 'no se encontro el tramo ' + desde);
  return html.slice(inicio, final);
};

test('un mapa llamado __proto__ se guarda como clave propia y sobrevive al JSON', () => {
  const contenido = new Map();
  const localStorage = {
    getItem: (clave) => contenido.get(clave) || null,
    setItem: (clave, valor) => contenido.set(clave, valor),
  };
  const fuenteAlmacen = tramoDeScript('function leerAlmacen()', '// Las opciones salen de TIPOS_DE_SALA');
  const { leerAlmacen, escribirAlmacen } = new Function('localStorage', 'CLAVE_ALMACEN',
    fuenteAlmacen + '\nreturn { leerAlmacen, escribirAlmacen };')(localStorage, 'selector-asientos:mapas');
  const mapas = leerAlmacen();
  mapas.__proto__ = { nombre: '__proto__' };
  assert.equal(escribirAlmacen(mapas), true);
  const guardados = JSON.parse(contenido.get('selector-asientos:mapas'));
  assert.equal(Object.hasOwn(guardados, '__proto__'), true);
  assert.equal(guardados.__proto__.nombre, '__proto__');
  assert.equal(Object.hasOwn(leerAlmacen(), '__proto__'), true);
});

test('si falla guardar la eliminacion, el mapa sigue disponible y se avisa', () => {
  const fuenteEliminar = tramoDeScript('function eliminarMapa()', "document.getElementById('guardar-mapa')");
  const tipos = { 'mapa:Prueba': { nombre: 'Prueba' } };
  const planos = { 'mapa:Prueba': { mesas: [] } };
  const historiales = { 'mapa:Prueba': {} };
  const mensajes = [];
  let redibujos = 0;
  const eliminarMapa = new Function('confirm', 'TIPOS_DE_SALA', 'tipoActual', 'leerAlmacen',
    'escribirAlmacen', 'planos', 'historiales', 'construirSelector', 'redibujar', 'anunciar',
    fuenteEliminar + '\nreturn eliminarMapa;')(
    () => true, tipos, 'mapa:Prueba', () => ({ Prueba: {} }), () => false, planos, historiales,
    () => {}, () => { redibujos++; }, (texto) => mensajes.push(texto));
  eliminarMapa();
  assert.ok(tipos['mapa:Prueba']);
  assert.ok(planos['mapa:Prueba']);
  assert.ok(historiales['mapa:Prueba']);
  assert.equal(redibujos, 0);
  assert.match(mensajes.at(-1), /No se pudo eliminar/);
});

test('al guardar la eliminacion, el mapa desaparece de la sesion y del almacen', () => {
  const fuenteEliminar = tramoDeScript('function eliminarMapa()', "document.getElementById('guardar-mapa')");
  const tipos = { 'mapa:Prueba': { nombre: 'Prueba' } };
  const planos = { 'mapa:Prueba': { mesas: [] } };
  const historiales = { 'mapa:Prueba': {} };
  const almacen = { Prueba: { nombre: 'Prueba' } };
  let guardados = null, seleccionado = null, redibujado = null;
  const eliminarMapa = new Function('confirm', 'TIPOS_DE_SALA', 'tipoActual', 'leerAlmacen',
    'escribirAlmacen', 'planos', 'historiales', 'construirSelector', 'redibujar', 'anunciar',
    fuenteEliminar + '\nreturn eliminarMapa;')(
    () => true, tipos, 'mapa:Prueba', () => almacen,
    (mapas) => { guardados = { ...mapas }; return true; }, planos, historiales,
    (valor) => { seleccionado = valor; }, (valor) => { redibujado = valor; }, () => {});
  eliminarMapa();
  assert.deepEqual(guardados, {});
  assert.equal(tipos['mapa:Prueba'], undefined);
  assert.equal(planos['mapa:Prueba'], undefined);
  assert.equal(historiales['mapa:Prueba'], undefined);
  assert.equal(seleccionado, 'mixta-ambos');
  assert.equal(redibujado, 'mixta-ambos');
});

// ---------------------------------------------------------------------------
// Los documentos, contra el codigo. Sin esto, README.md y AGENTS.md se quedan
// describiendo una version anterior y nadie se entera hasta que estorba.
// ---------------------------------------------------------------------------
const DOCUMENTOS = ['README.md', 'AGENTS.md']
  .map((nombre) => ({ nombre, texto: readFileSync(new URL('./' + nombre, import.meta.url), 'utf8') }));

test('los documentos citan los topes que de verdad tiene el codigo', () => {
  const api = cargar();
  const todo = DOCUMENTOS.map((d) => d.texto).join('\n');
  const miles = (n) => n.toLocaleString('de-DE');   // 20000 -> «20.000»
  // Cada tope, y como tiene que aparecer escrito. Si se cambia la constante y no el
  // texto, esta prueba falla y dice cual.
  const topes = [
    ['BUTACAS_MAXIMAS', miles(api.BUTACAS_MAXIMAS) + ' lugares'],
    ['BUTACAS_MAXIMAS', miles(api.BUTACAS_MAXIMAS) + ' butacas'],
    ['ANCHO_MAXIMO', api.ANCHO_MAXIMO + ' columnas'],
    ['LADO_MAXIMO_HOJA', api.LADO_MINIMO_HOJA + ' a ' + api.LADO_MAXIMO_HOJA + ' celdas por lado'],
    ['ZONAS_MAXIMAS', api.ZONAS_MAXIMAS + ' zonas'],
    ['BUTACAS_POR_BLOQUE', '1 a ' + api.BUTACAS_POR_BLOQUE + ' butacas'],
    ['BLOQUES_MAXIMOS', '1 a ' + api.BLOQUES_MAXIMOS + ' bloques'],
    ['VERSION_MAPA', 'versión ' + api.VERSION_MAPA],
    ['HISTORIAL_ESTADOS_MAXIMOS', api.HISTORIAL_ESTADOS_MAXIMOS + ' estados'],
    ['HISTORIAL_BYTES_MAXIMOS', (api.HISTORIAL_BYTES_MAXIMOS / 1024 / 1024) + ' MiB'],
  ];
  for (const [constante, comoSeEscribe] of topes) {
    assert.ok(todo.includes(comoSeEscribe),
      'los documentos no dicen «' + comoSeEscribe + '»: ¿cambió ' + constante + ' y no el texto?');
  }
});

test('los documentos no citan codigo que ya no existe', () => {
  const fuentes = readFileSync(new URL('./index.html', import.meta.url), 'utf8') + '\n' +
    readFileSync(new URL('./pruebas-navegador.mjs', import.meta.url), 'utf8') + '\n' + fuente;
  // Palabras entre acentos graves que parecen un identificador suelto o una llamada.
  const parece = /^[a-zA-Z_$][A-Za-z0-9_$]*$/;
  // Lo que no es de este proyecto: JavaScript, el DOM, HTML, y los nombres de campo que
  // los documentos usan en prosa al describir la forma de los datos.
  const ajenos = new Set(('true false null undefined object string boolean number function class ' +
    'document window localStorage JSON Set Map Math Array Object RegExp Number String Boolean ' +
    'svg use symbol g rect text path circle title main aside summary details span div input ' +
    'hidden id class style href x y w h dx dy i n b m p r v z k e t d f s ' +
    'ancho alto zona nombre precio tipo filas bloques pasillos mesas lugares giro largo ' +
    'cabeceras unLado completa guias lienzo escenario bandas verticales motivo errores mapa ' +
    'plano sala butaca butacas fila numero seccion estado ocupadas bloqueadas elegidas zonas ' +
    'formas muebles regiones colocadas cambiadas limpias ids siguiente formato version guardado ' +
    'texto forma grupo subtitulo mira geo tablero profundidad item columnas ver data node npm ' +
    'bash js json html css mjs yml sh markdown Enter Esc Tab Supr Alt Ctrl Shift WHERE ' +
    'heredoc return spread __proto__ ' +
    // Estos aparecen en los documentos precisamente porque el proyecto NO los usa.
    'innerHTML insertAdjacentHTML outerHTML eval onclick unsafe-inline').split(' '));
  const huerfanos = [];
  for (const { nombre, texto } of DOCUMENTOS) {
    for (const cita of new Set([...texto.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim()))) {
      const limpio = cita.replace(/\(.*\)$/, '').replace(/^#/, '');
      if (!parece.test(limpio) || ajenos.has(limpio)) continue;
      if (/^[A-Z]\d+$/.test(limpio)) continue;        // un id de ejemplo: M2, F1, B3, N3
      if (/^[0-9a-f]{7,40}$/.test(limpio)) continue;   // un hash de commit
      if (!fuentes.includes(limpio)) huerfanos.push(nombre + ': ' + cita);
    }
  }
  assert.deepEqual(huerfanos, [], 'los documentos nombran cosas que no estan en el codigo');
});
