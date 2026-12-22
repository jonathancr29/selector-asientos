// Recorridos reales en Chrome, sin paquetes ni servidor externo.
// Ejecutar: node --test pruebas-navegador.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const carpeta = fileURLToPath(new URL('.', import.meta.url));
const html = await readFile(join(carpeta, 'index.html'));
const ejemploEvento = JSON.parse(await readFile(join(carpeta, 'docs/ejemplo-conector-evento.json'), 'utf8'));
const ejemploGeneral = JSON.parse(await readFile(join(carpeta, 'docs/ejemplo-conector-general.json'), 'utf8'));
const pausa = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

function chromeDisponible() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  if (process.platform !== 'win32') return 'google-chrome';
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find(existsSync) || null;
}

async function esperar(comprobar, descripcion, limite = 10000) {
  const hasta = Date.now() + limite;
  while (Date.now() < hasta) {
    const valor = await comprobar();
    if (valor) return valor;
    await pausa(50);
  }
  throw new Error('Tiempo agotado al esperar ' + descripcion);
}

class ProtocoloChrome {
  constructor(socket) {
    this.socket = socket;
    this.siguiente = 0;
    this.pendientes = new Map();
    this.eventos = new Map();
    this.excepciones = [];
    socket.addEventListener('message', ({ data }) => {
      const mensaje = JSON.parse(data);
      if (mensaje.id) {
        const pendiente = this.pendientes.get(mensaje.id);
        if (!pendiente) return;
        this.pendientes.delete(mensaje.id);
        if (mensaje.error) pendiente.reject(new Error(mensaje.error.message));
        else pendiente.resolve(mensaje.result);
      } else {
        if (mensaje.method === 'Runtime.exceptionThrown') {
          const detalle = mensaje.params.exceptionDetails;
          this.excepciones.push(detalle.exception?.description || detalle.text);
        }
        const oyentes = this.eventos.get(mensaje.method) || [];
        this.eventos.delete(mensaje.method);
        for (const resolver of oyentes) resolver(mensaje.params);
      }
    });
  }

  enviar(method, params = {}) {
    const id = ++this.siguiente;
    return new Promise((resolve, reject) => {
      this.pendientes.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  evento(method) {
    return new Promise((resolver) => {
      const lista = this.eventos.get(method) || [];
      lista.push(resolver);
      this.eventos.set(method, lista);
    });
  }

  async evaluar(expression) {
    const respuesta = await this.enviar('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (respuesta.exceptionDetails) {
      throw new Error(respuesta.exceptionDetails.exception?.description || respuesta.exceptionDetails.text);
    }
    return respuesta.result.value;
  }

  async tecla(key, code, virtual, modifiers = 0) {
    const datos = { key, code, windowsVirtualKeyCode: virtual, modifiers };
    await this.enviar('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...datos });
    await this.enviar('Input.dispatchKeyEvent', { type: 'keyUp', ...datos });
  }

  async clicPieza(id, modifiers = 0) {
    const centro = await this.evaluar(`(() => {
      const r = document.querySelector('.pieza[data-pieza="${id}"]').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    const punto = { ...centro, button: 'left', clickCount: 1, modifiers };
    await this.enviar('Input.dispatchMouseEvent', { type: 'mousePressed', ...punto });
    await this.enviar('Input.dispatchMouseEvent', { type: 'mouseReleased', ...punto });
  }
}

async function abrirPestana(puerto, url) {
  const objetivo = await (await fetch(`http://127.0.0.1:${puerto}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  })).json();
  const socket = new WebSocket(objetivo.webSocketDebuggerUrl);
  await new Promise((resolver, rechazar) => {
    socket.addEventListener('open', resolver, { once: true });
    socket.addEventListener('error', rechazar, { once: true });
  });
  return { protocolo: new ProtocoloChrome(socket), id: objetivo.id };
}

test('interfaz: guardado, recarga, importacion, grupo, teclado y accesibilidad', { timeout: 120000 }, async (t) => {
  const chrome = chromeDisponible();
  assert.ok(chrome, 'Chrome o Edge no esta instalado; fija CHROME_BIN');
  let eventoServidor = structuredClone(ejemploEvento.evento);
  const solicitudesAPI = [];
  const servidor = createServer(async (peticion, respuesta) => {
    if (peticion.url === '/evento' || peticion.url === '/reserva') {
      if (peticion.method === 'POST') {
        let cuerpo=''; for await (const parte of peticion) cuerpo+=parte;
        const solicitud=JSON.parse(cuerpo);solicitudesAPI.push({solicitud,csrf:peticion.headers['x-csrf-token']});
        eventoServidor.evento.versionEstado++;
        for(const p of eventoServidor.lugares) if(solicitud.event_place_ids.includes(p.event_place_id)||
          eventoServidor.grupos.some(g=>solicitud.event_group_ids.includes(g.event_group_id)&&ejemploEvento.mapa.identidadFisica[p.local_place_id]?.grupoId===g.id)) p.estado='reservado';
        for (const acceso of solicitud.accesos_generales || []) eventoServidor.zonas.find(z => z.event_zone_id === acceso.event_zone_id).disponibles -= acceso.cantidad;
      }
      respuesta.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({evento:eventoServidor,resultado:{reserva:'res_ejemplo'}}));return;
    }
    if (peticion.url?.startsWith('/integracion/')) {
      const archivos={'/integracion/index.html':['index.html','text/html'],'/integracion/selector-asientos.js':['selector-asientos.js','text/javascript'],'/integracion/selector-asientos.css':['selector-asientos.css','text/css']};
      const archivo=archivos[peticion.url];if(!archivo){respuesta.writeHead(404).end();return;}
      respuesta.writeHead(200,{'Content-Type':archivo[1]+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'"});
      respuesta.end(await readFile(join(carpeta,'integracion',archivo[0])));return;
    }
    if (peticion.url?.split('?')[0] !== '/index.html') {
      respuesta.writeHead(404).end();
      return;
    }
    respuesta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    respuesta.end(html);
  });
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  const puertoWeb = servidor.address().port;
  const perfil = await mkdtemp(join(tmpdir(), 'selector-navegador-'));
  const proceso = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
    '--remote-debugging-port=0', `--user-data-dir=${perfil}`, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let errorChrome = '';
  proceso.stderr.on('data', (trozo) => { errorChrome = (errorChrome + trozo).slice(-3000); });
  let protocolo;
  try {
    const puerto = await esperar(async () => {
      if (proceso.exitCode !== null) throw new Error('Chrome termino: ' + errorChrome);
      try { return (await readFile(join(perfil, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
      catch { return null; }
    }, 'el puerto de Chrome', 30000).catch((error) => {
      throw new Error(error.message + (errorChrome ? '\n' + errorChrome : ''), { cause: error });
    });
    const url = `http://127.0.0.1:${puertoWeb}/index.html`;
    ({ protocolo } = await abrirPestana(puerto, url));
    await protocolo.enviar('Page.enable');
    await protocolo.enviar('Runtime.enable');
    await esperar(() => protocolo.evaluar('document.readyState === "complete" && !!document.querySelector("#tipo-sala option")'), 'la pagina');

    await t.test('teclado elige y suelta una butaca', async () => {
      await protocolo.evaluar('document.querySelector(".butaca[role=checkbox]:not([aria-disabled=true])").focus()');
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('document.querySelector("#cuenta").textContent'), '1');
      await protocolo.evaluar('dibujarTodo()');
      assert.equal(await protocolo.evaluar('document.activeElement.getAttribute("aria-checked") === "true" && !!document.activeElement.querySelector(".marca")'), true);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('document.querySelector("#cuenta").textContent'), '0');
      await protocolo.evaluar('dibujarTodo()');
      assert.equal(await protocolo.evaluar('document.activeElement.getAttribute("aria-checked") === "false" && !document.activeElement.querySelector(".marca")'), true);
    });

    await t.test('guardar y recargar conserva el mapa', async () => {
      await protocolo.evaluar(`(() => {
        document.querySelector('#modo-editor').click();
        document.querySelector('#agregar-zona').click();
        document.querySelector('#nombre-mapa').value = 'Prueba navegador';
        document.querySelector('#guardar-mapa').click();
      })()`);
      assert.equal(await protocolo.evaluar('document.querySelector("#tipo-sala").value'), 'mapa:Prueba navegador');
      assert.equal(await protocolo.evaluar('JSON.parse(localStorage.getItem("selector-asientos:mapas"))["Prueba navegador"].zonas.some(z => z.nombre === "Zona")'), true);
      const recarga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.reload', { ignoreCache: true });
      await recarga;
      assert.equal(await protocolo.evaluar('[...document.querySelector("#tipo-sala").options].some(o => o.value === "mapa:Prueba navegador")'), true);
      await protocolo.evaluar(`(() => {
        const selector = document.querySelector('#tipo-sala');
        selector.value = 'mapa:Prueba navegador';
        selector.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(await protocolo.evaluar('document.querySelector("#estado-guardado").textContent'), 'Sin cambios pendientes.');
    });

    await t.test('importar JSON mediante el control de archivo', async () => {
      await protocolo.evaluar(`(() => {
        const mapa = JSON.parse(localStorage.getItem('selector-asientos:mapas'))['Prueba navegador'];
        mapa.nombre = 'Mapa importado';
        const datos = new DataTransfer();
        datos.items.add(new File([JSON.stringify(mapa)], 'mapa.json', { type: 'application/json' }));
        const entrada = document.querySelector('#archivo-mapa');
        entrada.files = datos.files;
        entrada.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await esperar(() => protocolo.evaluar('document.querySelector("#tipo-sala").value === "mapa:Mapa importado"'), 'el mapa importado');
      assert.equal(await protocolo.evaluar('!!JSON.parse(localStorage.getItem("selector-asientos:mapas"))["Mapa importado"]'), true);
    });

    await t.test('importacion masiva y fallo inesperado conservan mapa, escena y teclado', async () => {
      await protocolo.evaluar(`(async()=>{window.__tipoImportacion=tipoActual;window.__butacasImportacion=butacas.slice();
        document.querySelector('.butaca').focus();window.__focoImportacion=document.activeElement;
        const m=conservarEscenaGenerada(()=>mapaDesdePlano('Excesivo',planoEditable(),null));
        m.bandas=Array.from({length:150000},(_,i)=>({id:'b'+i,tipo:'espacio',alto:1}));
        await importarMapa(new File([JSON.stringify(m)],'excesivo.json'));})()`);
      assert.match(await protocolo.evaluar('document.getElementById("estado").textContent'), /elementos de dibujo/);
      assert.equal(await protocolo.evaluar('tipoActual===__tipoImportacion&&butacas.every((b,i)=>b===__butacasImportacion[i])&&document.activeElement===__focoImportacion'), true);
      await protocolo.evaluar(`(async()=>{const validarOriginal=validarMapa;validarMapa=()=>{generarPlano('mixta-ambos');throw new Error('fallo simulado')};
        try{await importarMapa(new File(['{}'],'fallido.json'))}finally{validarMapa=validarOriginal}})()`);
      assert.match(await protocolo.evaluar('document.getElementById("estado").textContent'), /no se pudo validar/);
      assert.equal(await protocolo.evaluar('tipoActual===__tipoImportacion&&butacas.every((b,i)=>b===__butacasImportacion[i]&&!!b.nodo)'), true);
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      assert.notEqual(await protocolo.evaluar('document.activeElement.dataset.id'), await protocolo.evaluar('__focoImportacion.dataset.id'));
    });

    await t.test('exportar lugares pide confirmar la zona fisica heredada', async () => {
      await protocolo.evaluar(`(() => {
        document.querySelector('#modo-editor').click();
        planos[tipoActual] = asignarZonaAsiento(planoEditable(), 'luneta-A3', 'general', 'luneta');
        regenerar('');
        document.querySelector('#exportar-lugares').click();
      })()`);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'), /confirma la zona física/);
      await protocolo.evaluar('document.querySelector("#confirmar-zonas-fisicas").click()');
      assert.deepEqual(await protocolo.evaluar('[...lugaresEditor]'), ['luneta-A3']);
      assert.equal(await protocolo.evaluar('!!planoEditable().zonasFisicasConfirmadas?.["luneta-A3"]'), false);
      await protocolo.evaluar('document.querySelector("#aceptar-revision").click(); document.querySelector("#modo-diseno").click()');
      assert.equal(await protocolo.evaluar('planos[tipoActual].zonasFisicasConfirmadas["luneta-A3"]'), 'general');
      await protocolo.evaluar('document.querySelector("#exportar-lugares").click()');
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'), /Catálogo de \d+ lugares validado/);
      await protocolo.evaluar('window.confirm = () => true');
    });

    await t.test('dos mesas numero 1 de zonas distintas no se mezclan en el resumen', async () => {
      const resumen = await protocolo.evaluar(`(() => {
        const plano = planoEditable();
        planos[tipoActual] = cambiarZonaDePiezas(plano, ['M2'], 'luneta');
        regenerar('');
        elegidas.add('M1-N1');
        elegidas.add('M2-N1');
        actualizarResumen();
        const textos = [...document.querySelectorAll('#detalle li')].map(li => li.textContent);
        elegidas.clear();
        actualizarResumen();
        return textos;
      })()`);
      assert.equal(resumen.length, 2);
      assert.ok(resumen.some((t) => t.includes('Mesa 1 · Mesas')));
      assert.ok(resumen.some((t) => t.includes('Mesa 1 · Luneta')));
    });

    await t.test('edicion de grupo y atajo de deshacer', async () => {
      await protocolo.evaluar('document.querySelector("#modo-editor").click()');
      await protocolo.clicPieza('M1');
      await protocolo.clicPieza('M2', 2);
      assert.match(await protocolo.evaluar('document.querySelector("#mesa-activa").textContent'), /2 piezas seleccionadas/);
      await protocolo.evaluar('window.__lugarMesa = butacas.find(b => b.grupo?.id === "M1").nodo');
      await protocolo.evaluar('document.querySelector("[data-accion=girar]").click()');
      assert.equal(await protocolo.evaluar('mesas.filter(m => ["M1", "M2"].includes(m.id)).every(m => m.giro === 90)'), true);
      assert.equal(await protocolo.evaluar('window.__lugarMesa === butacas.find(b => b.grupo?.id === "M1").nodo'), true);
      assert.equal(await protocolo.evaluar('Number(window.__lugarMesa.firstElementChild.getAttribute("x")) === butacas.find(b => b.grupo?.id === "M1").x * PASO'), true);
      await protocolo.evaluar('document.querySelector("#deshacer").focus()');
      await protocolo.tecla('z', 'KeyZ', 90, 2);
      assert.equal(await protocolo.evaluar('mesas.filter(m => ["M1", "M2"].includes(m.id)).every(m => m.giro === 0)'), true);
    });

    await t.test('vista estrecha, nombres accesibles y redibujado', async () => {
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
      });
      assert.equal(await protocolo.evaluar('window.innerWidth'), 390);
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= window.innerWidth'), true);
      assert.equal(await protocolo.evaluar('document.querySelector("#modo-editor").getAttribute("aria-label")'), 'Editar plano');
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca[role=checkbox]").getAttribute("aria-label").includes("fila")'), true);
      const arbolEditor = await protocolo.enviar('Accessibility.getFullAXTree');
      assert.ok(arbolEditor.nodes.some((n) => n.role?.value === 'button' && n.name?.value === 'Guardar el mapa'));
      await protocolo.evaluar('document.querySelector("#modo-vista").click()');
      const arbolVista = await protocolo.enviar('Accessibility.getFullAXTree');
      assert.ok(arbolVista.nodes.some((n) => n.role?.value === 'checkbox' && n.name?.value?.includes('fila A')));
      assert.equal(await protocolo.evaluar(`(() => {
        const asiento = document.querySelector('.butaca[role=checkbox]:not([aria-disabled=true])');
        asiento.focus();
        dibujarTodo();
        return document.activeElement === asiento && porId.get(asiento.dataset.id).nodo === asiento;
      })()`), true);
      await protocolo.evaluar('window.__nodoMesaAntesCambio = document.querySelector(".butaca[data-pieza=M1]")');
      await protocolo.evaluar(`(() => {
        const selector = document.querySelector('#tipo-sala');
        selector.value = 'mixta-ambos';
        selector.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(await protocolo.evaluar('window.__nodoMesaAntesCambio !== document.querySelector(".butaca[data-pieza=M1]")'), true);
      await protocolo.evaluar(`(() => {
        const selector = document.querySelector('#tipo-sala');
        selector.value = 'solo-filas';
        selector.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".butaca[role=checkbox]").length === butacas.length'), true);
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca[data-pieza=M1]") === null'), true);
    });

    await t.test('bandas y zonas independientes sin tarifas; migracion y recarga', async () => {
      await protocolo.evaluar(`(() => {
        redibujar('mixta-ambos');
        cambiarModo('editor');
        window.__bandasAntes = planoEditable().bandas.length;
        document.querySelector('#agregar-zona').click();
      })()`);
      assert.equal(await protocolo.evaluar('planoEditable().bandas.length === window.__bandasAntes'), true);
      assert.equal(await protocolo.evaluar('document.querySelectorAll("#lista-zonas input").length === Object.keys(zonas).length'), true);
      assert.equal(await protocolo.evaluar('document.querySelector(".precio-zona, #venta-mesa, #completa-todas") === null'), true);
      const nombres = await protocolo.evaluar(`(() => {
        const campo = document.querySelector('#lista-bandas input[data-banda="luneta"]');
        campo.value = 'Bloque izquierdo';
        campo.dispatchEvent(new Event('change', { bubbles: true }));
        const nombreZona = document.querySelector('#lista-zonas input[data-zona="luneta"]');
        nombreZona.value = 'Preferente';
        nombreZona.dispatchEvent(new Event('change', { bubbles: true }));
        return [bandaDe(salaActual, 'luneta').nombre, zonas.luneta.nombre, etiquetaDe(butacas.find(b => b.id === 'luneta-A1'))];
      })()`);
      assert.equal(nombres[0], 'Bloque izquierdo');
      assert.equal(nombres[1], 'Preferente');
      assert.match(nombres[2], /Preferente/);
      await protocolo.evaluar(`(() => {
        const antes = Object.keys(zonas).length;
        document.querySelector('#agregar-banda-filas').click();
        window.__sinZonaNueva = Object.keys(zonas).length === antes;
        document.querySelector('#lista-bandas button[data-op="eliminar"][data-banda="luneta"]').click();
      })()`);
      assert.equal(await protocolo.evaluar('window.__sinZonaNueva && zonas.luneta.nombre === "Preferente"'), true);
      await protocolo.evaluar(`(() => {
        const mapa = mapaDesdePlano('Migrado', planoEditable(), null);
        mapa.version = 4;
        mapa.zonas.forEach(z => { z.precio = 12300; });
        mapa.mesas[0].completa = true;
        const clave = registrarMapa(validarMapa(mapa).mapa);
        redibujar(clave);
        document.querySelector('#guardar-mapa').click();
      })()`);
      assert.equal(await protocolo.evaluar('butacas.every(b => !b.grupo?.completa)'), true);
      assert.match(await protocolo.evaluar('document.querySelector("#antecedentes-comerciales").textContent'), /pendientes de revisión/);
      assert.equal(await protocolo.evaluar('document.querySelector("#total").textContent'), 'Precio no disponible');
      assert.equal(await protocolo.evaluar('historiales[tipoActual].tieneCambios()'), false);
      // Otros mapas editados por recorridos anteriores no deben bloquear esta recarga.
      await protocolo.evaluar('Object.entries(historiales).filter(([tipo]) => tipo !== tipoActual).forEach(([, h]) => h.marcarGuardado())');
      const recarga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.reload', { ignoreCache: true });
      await recarga;
      await protocolo.evaluar(`redibujar('mapa:Migrado'); cambiarModo('editor');`);
      assert.equal(await protocolo.evaluar('planoEditable().antecedentesComerciales.mesasCompletas[0]'), 'M1');
      assert.equal(await protocolo.evaluar('document.querySelector("#antecedentes-comerciales").hidden'), false);
      assert.equal(await protocolo.evaluar('planoEditable().zonas.every(z => !("precio" in z)) && butacas.every(b => !b.grupo?.completa)'), true);
    });

    await t.test('numeracion oficial por teclado conserva zona e identidad al mover, guardar y reabrir', async () => {
      await protocolo.evaluar(`(() => {
        redibujar('mixta-ninguno'); cambiarModo('editor');
        window.__confirmOriginal = window.confirm; window.confirm = () => true;
        const selector = document.querySelector('#modo-numeracion');
        selector.value = 'oficial'; selector.dispatchEvent(new Event('change', {bubbles:true}));
        document.querySelector('#herramienta-numeracion').click();
        document.querySelector('.butaca[data-id="luneta-A1"]').focus();
      })()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('document.activeElement.id'), 'fila-oficial');
      await protocolo.evaluar(`(() => {
        document.querySelector('#fila-oficial').value = 'AA';
        document.querySelector('#numero-oficial').value = '03';
        document.querySelector('#formulario-numeracion').requestSubmit();
      })()`);
      assert.match(await protocolo.evaluar('document.querySelector(".butaca[data-id=\\"luneta-A1\\"]").getAttribute("aria-label")'), /fila AA, butaca 03/);
      await protocolo.evaluar(`(() => {
        const antes = butacas.find(b => b.id === 'M1-N1'); window.__zonaAntes = antes.zona;
        const nuevo = cambiarZonaBanda(planoEditable(), 'mesas', 'luneta');
        nuevo.mesas[0].giro = 180; planos[tipoActual] = nuevo; regenerar('');
        document.querySelector('#nombre-mapa').value = 'Oficial navegador'; document.querySelector('#guardar-mapa').click();
      })()`);
      assert.equal(await protocolo.evaluar('butacas.find(b => b.id === "M1-N1").zona === window.__zonaAntes'), true);
      assert.equal(await protocolo.evaluar('butacas.find(b => b.id === "luneta-A1").numero'), '03');
      await protocolo.evaluar('Object.values(historiales).forEach(h => h.marcarGuardado())');
      const carga = protocolo.evento('Page.loadEventFired'); await protocolo.enviar('Page.reload', {ignoreCache:true}); await carga;
      await protocolo.evaluar(`redibujar('mapa:Oficial navegador'); cambiarModo('editor');`);
      assert.deepEqual(await protocolo.evaluar('(() => {const b = butacas.find(b => b.id === "luneta-A1"); return [b.fila,b.numero,b.zona];})()'), ['AA','03','luneta']);
    });

    await t.test('congelar revision cierra la edicion y nuevo borrador conserva la anterior', async () => {
      await protocolo.evaluar(`(() => {
        window.confirm = () => true;
        document.querySelector('#publicar-revision').click();
      })()`);
      assert.equal(await protocolo.evaluar('TIPOS_DE_SALA[tipoActual].revisionFisica.estado'), 'publicada');
      assert.equal(await protocolo.evaluar('document.querySelector("#modo-editor").disabled && modo === "vista"'), true);
      await protocolo.evaluar('document.querySelector("#nuevo-borrador").click()');
      assert.equal(await protocolo.evaluar('modo'), 'editor');
      assert.equal(await protocolo.evaluar('TIPOS_DE_SALA[tipoActual].revisionFisica.numero'), 2);
      assert.equal(await protocolo.evaluar('butacas.find(b => b.id === "luneta-A1").numero'), '03');
      assert.equal(await protocolo.evaluar('JSON.parse(localStorage.getItem("selector-asientos:mapas"))["Oficial navegador"].revisionFisica.estado'), 'publicada');
      await protocolo.evaluar(`(() => {
        document.querySelector('#nombre-mapa').value = 'Oficial navegador'; document.querySelector('#guardar-mapa').click();
      })()`);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'), /otro nombre/);
      assert.equal(await protocolo.evaluar('JSON.parse(localStorage.getItem("selector-asientos:mapas"))["Oficial navegador"].revisionFisica.numero'), 1);
    });

    await t.test('otra pestana no puede sobrescribir una revision congelada mientras editaba su borrador', async () => {
      const nombre = 'Revision entre pestanas';
      const clave = JSON.stringify('mapa:' + nombre);
      const mapaGuardado = `leerAlmacen()[${JSON.stringify(nombre)}]`;
      await protocolo.evaluar(`redibujar('mixta-ninguno'); cambiarModo('editor');
        campoNombre.value = ${JSON.stringify(nombre)}; document.querySelector('#guardar-mapa').click();`);
      const borrador = await protocolo.evaluar(mapaGuardado);
      assert.equal(borrador.revisionFisica.estado, 'borrador');

      const { protocolo: segunda, id } = await abrirPestana(puerto, url);
      try {
        await esperar(() => segunda.evaluar(`document.readyState === 'complete' &&
          typeof TIPOS_DE_SALA !== 'undefined' && Boolean(TIPOS_DE_SALA[${clave}])`), 'el borrador en la segunda pestana');
        await segunda.evaluar(`redibujar(${clave}); cambiarModo('editor');
          window.confirm = () => true;`);
        await protocolo.evaluar('document.querySelector("#publicar-revision").click()');
        const publicada = await protocolo.evaluar(mapaGuardado);
        assert.equal(publicada.revisionFisica.estado, 'publicada');
        assert.equal(await segunda.evaluar('TIPOS_DE_SALA[tipoActual].revisionFisica.estado'), 'borrador');

        const importar = `importarMapa(new File([${JSON.stringify(JSON.stringify(borrador))}], 'borrador.json'))`;
        for (const [operacion, accion] of [
          ['guardar', 'document.querySelector("#guardar-mapa").click()'],
          ['importar', importar],
          ['congelar', 'document.querySelector("#publicar-revision").click()'],
        ]) {
          await segunda.evaluar('document.querySelector("#estado").textContent = ""');
          await segunda.evaluar(accion);
          assert.deepEqual(await segunda.evaluar(mapaGuardado), publicada, operacion);
          assert.match(await segunda.evaluar('document.querySelector("#estado").textContent'), /otro nombre/);
          assert.equal(await segunda.evaluar('modo'), 'editor');
        }
        assert.deepEqual(segunda.excepciones, []);
      } finally {
        segunda.socket.close();
        await fetch(`http://127.0.0.1:${puerto}/json/close/${id}`);
      }
    });

    await t.test('niveles conservan seleccion y vista; editar y guardar tres pisos no mezcla geometria', async () => {
      await protocolo.evaluar(`(() => {
        redibujar('mapa-en-blanco'); cambiarModo('editor'); window.confirm = () => true;
        document.querySelector('#agregar-bloque').click();
        document.querySelector('#buscar-hueco').click();
      })()`);
      // Crear el primer bloque por el control que ya ofrece el editor.
      assert.equal(await protocolo.evaluar('bloquesFilas.length'), 1);
      await protocolo.evaluar(`(() => {
        cambiarModo('vista'); document.querySelector('.butaca').focus(); document.querySelector('.butaca').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        window.__seleccionNivel1 = [...elegidas][0]; cambiarModo('editor');
        document.querySelector('#nombre-nivel').value = 'Palcos'; document.querySelector('#agregar-nivel').click();
        document.querySelector('#agregar-bloque').click();
        document.querySelector('#buscar-hueco').click();
        cambiarModo('vista'); document.querySelector('.butaca').focus(); document.querySelector('.butaca').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        window.__seleccionNivel2 = [...elegidas].find(id => id !== window.__seleccionNivel1); cambiarModo('editor');
        document.querySelector('#nombre-nivel').value = 'Galería'; document.querySelector('#agregar-nivel').click();
      })()`);
      assert.equal(await protocolo.evaluar('salaActual.niveles.length'), 3);
      assert.equal(await protocolo.evaluar('elegidas.size'), 2);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".butaca").length'), 0);
      await protocolo.evaluar(`(() => {
        const elegir = (id) => document.querySelector('#nivel-vista [data-nivel="' + id + '"]').click(); elegir('n1');
        window.__vistaNivel1 = { ...vista };
        elegir('n2');
        document.querySelector('#nombre-mapa').value = 'Tres pisos navegador'; document.querySelector('#guardar-mapa').click();
        elegir('n1');
      })()`);
      assert.equal(await protocolo.evaluar('historiales[tipoActual].tieneCambios()'), false);
      assert.equal(await protocolo.evaluar('elegidas.has(window.__seleccionNivel1) && elegidas.has(window.__seleccionNivel2)'), true);
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca").getAttribute("aria-label").startsWith("Planta baja")'), true);
      assert.deepEqual(await protocolo.evaluar('vista'), await protocolo.evaluar('window.__vistaNivel1'));
      await protocolo.evaluar('Object.values(historiales).forEach(h => h.marcarGuardado())');
      const carga = protocolo.evento('Page.loadEventFired'); await protocolo.enviar('Page.reload',{ignoreCache:true}); await carga;
      await protocolo.evaluar(`redibujar('mapa:Tres pisos navegador'); cambiarModo('editor'); cambiarNivelVista('n2');`);
      assert.equal(await protocolo.evaluar('salaActual.niveles.length'),3);
      assert.equal(await protocolo.evaluar('bloquesFilas[0].id'),'F2');
      await protocolo.evaluar(`(() => {
        cambiarHerramienta('bloquear'); aplicarArea({x1:0,y1:0,x2:30,y2:30});
      })()`);
      assert.equal(await protocolo.evaluar('butacas.filter(b => b.nivel === "n1").every(b => b.estado !== "bloqueada")'),true);
    });

    await t.test('arcos, regiones y ajustes por teclado sobreviven al guardado y rechazan solapamientos', async () => {
      await protocolo.evaluar(`(() => {
        cambiarHerramienta('mesas'); marcarActiva('F2'); document.querySelector('#grupo-geometria').open = true;
        document.querySelector('#geometria-tipo').value = 'arco';
        document.querySelector('#geometria-x').value = '4.2'; document.querySelector('#geometria-y').value = '5.1';
        document.querySelector('#geometria-giro').value = '32'; document.querySelector('#geometria-radio').value = '8';
        document.querySelector('#formulario-geometria').requestSubmit();
      })()`);
      assert.equal(await protocolo.evaluar('bloquesFilas[0].geometria.tipo'),'arco');
      assert.equal(await protocolo.evaluar('bloquesFilas[0].giro'),32);
      await protocolo.evaluar(`(() => {
        document.querySelector('#nombre-region').value = 'Lateral izquierdo'; document.querySelector('#agregar-region').click();
        document.querySelector('#geometria-region').value = document.querySelector('#region-activa').value;
        document.querySelector('#formulario-geometria').requestSubmit();
        document.querySelector('#herramienta-ajustar').click(); document.querySelector('.butaca').focus();
        window.__ajustada = document.querySelector('.butaca').dataset.id;
      })()`);
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      assert.notEqual(await protocolo.evaluar('document.activeElement.dataset.id'),await protocolo.evaluar('window.__ajustada'));
      await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'ajuste-dx');
      await protocolo.evaluar(`(() => {
        document.querySelector('#ajuste-dx').value = '.1'; document.querySelector('#ajuste-giro').value = '7';
        document.querySelector('#formulario-ajuste').requestSubmit(); window.__idAjuste = document.querySelector('#id-lugar-ajuste').value;
        document.querySelector('#guardar-mapa').click();
      })()`);
      assert.equal(await protocolo.evaluar('Object.values(planoEditable().bloquesFilas[0].ajustes)[0].giro'),7);
      await protocolo.evaluar(`(() => {
        cambiarHerramienta('mesas'); marcarActiva('F2');
        document.querySelector('#geometria-x').value = '29.9'; document.querySelector('#formulario-geometria').requestSubmit();
      })()`);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/sale de la sala/);
      assert.equal(await protocolo.evaluar('planoEditable().bloquesFilas[0].x'),4.2);
      const guardado = await protocolo.evaluar('JSON.parse(localStorage.getItem("selector-asientos:mapas"))["Tres pisos navegador"]');
      await protocolo.evaluar(`(() => { const leido = validarMapa(${JSON.stringify(guardado)}); const clave = registrarMapa(leido.mapa); delete planos[clave]; redibujar(clave); cambiarNivelVista('n2'); })()`);
      assert.equal(await protocolo.evaluar('bloquesFilas[0].geometria.tipo'),'arco');
      assert.equal(await protocolo.evaluar('Object.values(bloquesFilas[0].ajustes)[0].giro'),7);
    });

    await t.test('pestanas de niveles: foco, activacion manual, nombres y seleccion compartida', async () => {
      await protocolo.evaluar(`(() => {
        cambiarModo('vista'); document.querySelector('#pestana-n2').focus();
        window.__compraTabs=[...elegidas]; window.__huellaTabs=huellaRevision(mapaDesdePlano(tipoActual,planoEditable()));
      })()`);
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'pestana-n3');
      assert.equal(await protocolo.evaluar('salaActual.nivel'),'n2');
      await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('salaActual.nivel'),'n3');
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'pestana-n3');
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'pestana-n1');
      await protocolo.tecla('End','End',35);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'pestana-n3');
      await protocolo.tecla('Home','Home',36);
      await protocolo.tecla(' ','Space',32);
      assert.equal(await protocolo.evaluar('salaActual.nivel'),'n1');
      assert.equal(await protocolo.evaluar('document.querySelectorAll("#nivel-vista [aria-selected=true]").length'),1);
      assert.equal(await protocolo.evaluar('document.querySelector("#panel-nivel").getAttribute("aria-labelledby")'),'pestana-n1');
      assert.deepEqual(await protocolo.evaluar('[...elegidas]'),await protocolo.evaluar('__compraTabs'));
      assert.equal(await protocolo.evaluar('huellaRevision(mapaDesdePlano(tipoActual,planoEditable()))'),await protocolo.evaluar('__huellaTabs'));
      await protocolo.evaluar(`cambiarModo('editor'); document.querySelector('#nombre-nivel').value='Luneta principal'; document.querySelector('#renombrar-nivel').click();`);
      assert.equal(await protocolo.evaluar('document.querySelector("#pestana-n1").textContent'),'Luneta principal');
    });

    await t.test('laterales amplian solo el piso actual, conservan lugares y se deshacen y guardan', async () => {
      await protocolo.evaluar(`(() => {
        delete planos['mapa-en-blanco']; delete historiales['mapa-en-blanco']; redibujar('mapa-en-blanco'); cambiarModo('editor');
        document.querySelector('#agregar-bloque').click();
        document.querySelector('#buscar-hueco').click();
        planos[tipoActual]=alternarGuias(planoEditable(),planos[tipoActual].bandas[0].id);
        planos[tipoActual].escenario={x:8,y:0,ancho:8,alto:2}; regenerar('');
        window.__guiasLateral=muebles.filter(m=>m.tipo==='guia').map(m=>({texto:m.texto,x:m.x,y:m.y,banda:m.banda}));
        window.__anchoLateral=salaActual.ancho;
        window.__lugaresLateral=butacas.map(b=>({id:b.id,x:b.x,y:b.y,zona:b.zona,fila:b.fila,numero:b.numero}));
        window.__escenarioLateral={...configDeEscenario(escenario)};
        document.querySelector('#nombre-nivel').value='Segundo piso'; document.querySelector('#agregar-nivel').click();
        document.querySelector('#pestana-n1').click(); document.querySelector('#grupo-niveles').open=true;
        document.querySelector('#agregar-lateral-izquierdo').click(); document.querySelector('#agregar-lateral-derecho').click();
      })()`);
      assert.equal(await protocolo.evaluar('salaActual.ancho'),(await protocolo.evaluar('__anchoLateral'))+14);
      assert.deepEqual(await protocolo.evaluar('butacasVisibles().map(b=>({id:b.id,x:b.x,y:b.y,zona:b.zona,fila:b.fila,numero:b.numero}))'),
        (await protocolo.evaluar('__lugaresLateral')).map(b=>({...b,x:b.x+7})));
      assert.deepEqual(await protocolo.evaluar('configDeEscenario(escenario)'),{...(await protocolo.evaluar('__escenarioLateral')),x:15});
      assert.equal(await protocolo.evaluar('document.querySelector("#region-activa").value'),'region2');
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".region-libre").length'),2);
      assert.deepEqual(await protocolo.evaluar('muebles.filter(m=>m.tipo==="guia").map(m=>({texto:m.texto,x:m.x,y:m.y,banda:m.banda}))'),
        (await protocolo.evaluar('__guiasLateral')).map(m=>({...m,x:m.x+7})));
      await protocolo.evaluar(`document.querySelector('#deshacer').click()`);
      assert.equal(await protocolo.evaluar('salaActual.ancho'),(await protocolo.evaluar('__anchoLateral'))+7);
      assert.equal(await protocolo.evaluar('planoEditable().regionesLibres.length'),1);
      await protocolo.evaluar(`document.querySelector('#rehacer').click(); document.querySelector('#pestana-n2').click()`);
      assert.equal(await protocolo.evaluar('salaActual.ancho'),30);
      assert.equal(await protocolo.evaluar('planoEditable().regionesLibres.length'),0);
      await protocolo.evaluar(`document.querySelector('#pestana-n1').click(); document.querySelector('#nombre-mapa').value='Laterales navegador'; document.querySelector('#guardar-mapa').click();`);
      await protocolo.evaluar(`(() => { const guardado=JSON.parse(localStorage.getItem('selector-asientos:mapas'))['Laterales navegador'];
        const r=validarMapa(guardado); if(r.errores)throw Error(r.errores.join(';')); const clave=registrarMapa(r.mapa); delete planos[clave]; redibujar(clave); cambiarModo('editor'); })()`);
      assert.equal(await protocolo.evaluar('salaActual.ancho'),(await protocolo.evaluar('__anchoLateral'))+14);
      assert.equal(await protocolo.evaluar('planoEditable().regionesLibres.length'),2);
      assert.deepEqual(await protocolo.evaluar('muebles.filter(m=>m.tipo==="guia").map(m=>({texto:m.texto,x:m.x,y:m.y,banda:m.banda}))'),
        (await protocolo.evaluar('__guiasLateral')).map(m=>({...m,x:m.x+7})));
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await protocolo.evaluar(`reencuadrar();window.scrollTo(0,0);document.querySelector('#grupo-niveles').open=true;`);
      if (process.env.SELECTOR_CAPTURA_NIVELES) {
        const escritorio = await protocolo.enviar('Page.captureScreenshot', { format: 'png' });
        await writeFile(process.env.SELECTOR_CAPTURA_NIVELES + '-escritorio.png', Buffer.from(escritorio.data, 'base64'));
      }
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await protocolo.evaluar(`reencuadrar();document.querySelector('#pestana-n2').click();document.querySelector('#pestana-n1').click();document.querySelector('#nivel-vista').scrollIntoView({block:'start'});`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll("#nivel-vista [role=tab]").length'),2);
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= innerWidth'),true);
      if (process.env.SELECTOR_CAPTURA_NIVELES) {
        const movil = await protocolo.enviar('Page.captureScreenshot', { format: 'png' });
        await writeFile(process.env.SELECTOR_CAPTURA_NIVELES + '-movil.png', Buffer.from(movil.data, 'base64'));
      }
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await protocolo.evaluar('reencuadrar()');
      await protocolo.evaluar(`planos[tipoActual].distribucion={bloques:[60],pasillos:[]}; regenerar('');window.__rechazoLateral=JSON.stringify(planoEditable());document.querySelector('#agregar-lateral-derecho').click();`);
      assert.equal(await protocolo.evaluar('JSON.stringify(planoEditable())'),await protocolo.evaluar('__rechazoLateral'));
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/No se agregó el lateral/);
      await protocolo.evaluar('Object.values(historiales).forEach(h=>h.marcarGuardado());actualizarEstadoEdicion()');
    });

    await t.test('estructura fisica se crea y asigna por teclado sin cambiar seleccion de compra', async () => {
      await protocolo.evaluar(`(() => {
        delete planos['mapa-en-blanco']; delete historiales['mapa-en-blanco']; redibujar('mapa-en-blanco'); cambiarModo('editor');
        document.querySelector('#agregar-bloque').click(); document.querySelector('#buscar-hueco').click();
        document.querySelector('#grupo-estructura').open=true;
        const crear=(tipo,nombre)=>{ const sel=document.querySelector('#tipo-fisico'); sel.value=tipo; sel.dispatchEvent(new Event('change')); document.querySelector('#nombre-entidad-fisica').value=nombre; document.querySelector('#agregar-entidad-fisica').click(); };
        crear('sector','Izquierdo'); document.querySelector('#herramienta-fisica').click(); document.querySelector('.butaca').focus();
      })()`);
      await protocolo.tecla('Enter','Enter',13); await protocolo.tecla('ArrowRight','ArrowRight',39); await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('seleccionFisica.size'),2);
      assert.equal(await protocolo.evaluar('elegidas.size'),0);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".fisica-seleccionada[aria-checked=true]").length'),2);
      await protocolo.evaluar(`(() => {
        document.querySelector('#asignar-entidad-fisica').click();
        const tipo=document.querySelector('#tipo-fisico'); tipo.value='fila'; tipo.dispatchEvent(new Event('change'));
        document.querySelector('#nombre-entidad-fisica').value='AA'; document.querySelector('#agregar-entidad-fisica').click(); document.querySelector('#asignar-entidad-fisica').click();
      })()`);
      assert.equal(await protocolo.evaluar('miembrosFisicos(planoEditable(),"fila","fila1").length'),2);
      assert.match(await protocolo.evaluar('document.querySelector(".butaca").getAttribute("aria-label")'),/Izquierdo.*fila AA/);
      await protocolo.evaluar(`document.querySelector('#eliminar-entidad-fisica').click()`);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/desvincula/);
      assert.equal(await protocolo.evaluar('planoEditable().filasFisicas.length'),1);
    });

    await t.test('referencias de filas por sector se configuran y deshacen sin cambiar compra', async () => {
      await protocolo.evaluar(`(()=>{window.__lugaresAntesReferencia=JSON.stringify(planoEditable().identidadFisica);window.__seleccionFisicaReferencia=[...seleccionFisica];
        const tipo=document.querySelector('#tipo-fisico');tipo.value='sector';tipo.dispatchEvent(new Event('change'));
        const entidad=document.querySelector('#entidad-fisica');entidad.value='sector1';entidad.dispatchEvent(new Event('change'));
        document.querySelector('#mostrar-filas-visor').click();})()`);
      assert.equal(await protocolo.evaluar('planoEditable().sectores[0].mostrarFilasEnVisor'), true);
      assert.equal(await protocolo.evaluar('JSON.stringify(planoEditable().identidadFisica)'), await protocolo.evaluar('__lugaresAntesReferencia'));
      await protocolo.evaluar(`cambiarModo('vista')`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".rotulo-fila-lateral").length'), 1);
      assert.equal(await protocolo.evaluar('getComputedStyle(document.querySelector(".referencias-filas")).pointerEvents'), 'none');
      assert.equal(await protocolo.evaluar('elegidas.size'), 0);
      await protocolo.evaluar(`cambiarModo('editor');restaurarEdicion('deshacer');`);
      assert.equal(await protocolo.evaluar('planoEditable().sectores[0].mostrarFilasEnVisor'), undefined);
      await protocolo.evaluar(`(()=>{const tipo=document.querySelector('#tipo-fisico');tipo.value='fila';tipo.dispatchEvent(new Event('change'));
        const entidad=document.querySelector('#entidad-fisica');entidad.value='fila1';entidad.dispatchEvent(new Event('change'));
        cambiarHerramienta('fisica');seleccionFisica.clear();__seleccionFisicaReferencia.forEach(id=>seleccionFisica.add(id));actualizarControlesFisicos();
        porId.get(__seleccionFisicaReferencia[0]).nodo.focus();})()`);
    });

    await t.test('palco exige desvincular fila, guarda numeracion propia y mantiene piezas editables', async () => {
      await protocolo.evaluar(`(() => {
        const tipo=document.querySelector('#tipo-fisico'); tipo.value='palco'; tipo.dispatchEvent(new Event('change'));
        document.querySelector('#nombre-entidad-fisica').value='B'; document.querySelector('#agregar-entidad-fisica').click(); document.querySelector('#asignar-entidad-fisica').click();
      })()`);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/desvincula la fila/);
      await protocolo.evaluar(`(() => {
        const tipo=document.querySelector('#tipo-fisico'); tipo.value='fila'; tipo.dispatchEvent(new Event('change')); document.querySelector('#desvincular-entidad-fisica').click();
        tipo.value='palco'; tipo.dispatchEvent(new Event('change')); const sel=document.querySelector('#entidad-fisica'); sel.value='palco1'; sel.dispatchEvent(new Event('change')); document.querySelector('#asignar-entidad-fisica').click();
      })()`);
      assert.equal(await protocolo.evaluar('butacas.filter(b=>b.grupo?.tipo==="palco").length'),2);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".palco-fisico").length'),1);
      await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('seleccionFisica.size'),1);
      await protocolo.evaluar(`(() => {
        document.querySelector('#numero-lugar-palco').value='07'; document.querySelector('#formulario-numero-palco').requestSubmit();
        cambiarHerramienta('mesas'); marcarActiva('F1'); ejecutarAccion('girar');
        document.querySelector('#nombre-mapa').value='Palco navegador'; document.querySelector('#guardar-mapa').click();
      })()`);
      assert.equal(await protocolo.evaluar('miembrosFisicos(planoEditable(),"palco","palco1").length'),2);
      assert.ok(await protocolo.evaluar('butacas.some(b=>b.grupo?.tipo==="palco"&&b.numero==="07")'));
      assert.match(await protocolo.evaluar('butacas.find(b=>b.grupo?.tipo==="palco"&&b.numero==="07").nodo.getAttribute("aria-label")'),/Palco B, lugar 07/);
      const carga=protocolo.evento('Page.loadEventFired'); await protocolo.enviar('Page.reload',{ignoreCache:true}); await carga;
      await protocolo.evaluar(`redibujar('mapa:Palco navegador'); cambiarModo('editor'); document.querySelector('#grupo-estructura').open=true;`);
      assert.equal(await protocolo.evaluar('planoEditable().palcos[0].nombre'),'B');
      assert.ok(await protocolo.evaluar('butacas.some(b=>b.grupo?.tipo==="palco"&&b.numero==="07")'));
      await protocolo.evaluar(`cambiarHerramienta('mesas');marcarActiva('F1');document.querySelector('#fisica-desde-piezas').click();`);
      assert.deepEqual(await protocolo.evaluar('[...seleccionFisica].sort()'), await protocolo.evaluar('butacasVisibles().filter(b=>b.bloque==="F1").map(b=>b.id).sort()'));
      await protocolo.evaluar(`(() => { const tipo=document.querySelector('#tipo-fisico'); tipo.value='palco'; tipo.dispatchEvent(new Event('change')); const sel=document.querySelector('#entidad-fisica'); sel.value='palco1'; sel.dispatchEvent(new Event('change')); document.querySelector('#fisica-miembros').click(); })()`);
      assert.equal(await protocolo.evaluar('seleccionFisica.size'),2);
      assert.equal(await protocolo.evaluar('elegidas.size'),0);
    });

    await t.test('deshacer estructura conserva IDs; salir y cambiar nivel limpian solo seleccion fisica', async () => {
      await protocolo.evaluar(`(() => {
        document.querySelector('#nombre-entidad-fisica').value='C'; document.querySelector('#formulario-entidad-fisica').requestSubmit();
      })()`);
      assert.equal(await protocolo.evaluar('planoEditable().palcos[0].nombre'),'C');
      await protocolo.evaluar(`restaurarEdicion('deshacer')`);
      assert.equal(await protocolo.evaluar('planoEditable().palcos[0].nombre'),'B');
      await protocolo.evaluar(`restaurarEdicion('rehacer')`);
      assert.equal(await protocolo.evaluar('planoEditable().palcos[0].id'),'palco1');
      await protocolo.evaluar(`(() => { cambiarModo('vista'); alternar(document.querySelector('.butaca')); window.__elegidaFisica=[...elegidas][0]; cambiarModo('editor'); document.querySelector('#fisica-miembros').click(); document.querySelector('#nombre-nivel').value='Superior'; document.querySelector('#agregar-nivel').click(); })()`);
      assert.equal(await protocolo.evaluar('seleccionFisica.size'),0);
      assert.equal(await protocolo.evaluar('elegidas.has(window.__elegidaFisica)'),true);
    });

    await t.test('visor de zonas: teclado resalta sin seleccionar y no inventa datos comerciales', async () => {
      await protocolo.evaluar(`cambiarModo('vista');redibujar('mixta-ambos');
        document.querySelector('#zonas-vista button').focus();window.__seleccionAntesZona=[...elegidas];`);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.deepEqual(await protocolo.evaluar('[...elegidas]'), await protocolo.evaluar('__seleccionAntesZona'));
      assert.equal(await protocolo.evaluar('document.activeElement.getAttribute("aria-pressed")'), 'true');
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /Precio no disponible.*Disponibilidad sin confirmar/);
      assert.ok(await protocolo.evaluar('document.querySelectorAll("#realce-zona path").length') > 0);
      assert.equal(await protocolo.evaluar('[...capaRealceZona.children].every(p=>p.getAttribute("d").includes("Q"))'), true);
      assert.equal(await protocolo.evaluar('getComputedStyle(capaRealceZona).pointerEvents'), 'none');
      await protocolo.evaluar('document.querySelector("#quitar-realce-zona").click()');
      assert.equal(await protocolo.evaluar('document.querySelectorAll("#realce-zona path").length'), 0);
      await protocolo.evaluar(`cambiarModo('editor')`);
      assert.equal(await protocolo.evaluar('document.querySelector("#explorador-zonas").hidden'), true);
      await protocolo.evaluar(`cambiarModo('vista')`);
    });

    await t.test('butacas numeradas: opcion local, numeros horizontales, estados y reapertura', async () => {
      await protocolo.evaluar(`(()=>{const m=${JSON.stringify(ejemploEvento.mapa)};m.nombre='Numeracion navegador';m.revisionFisica.estado='borrador';delete m.revisionFisica.huella;
        m.niveles[0].siluetaAmplia=true;
        redibujar(registrarMapa(m));cambiarModo('editor');window.__inventarioNumeros=JSON.stringify(planoEditable().identidadFisica);
        document.querySelector('#butacas-numeradas').click();cambiarModo('vista');})()`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), await protocolo.evaluar('butacasVisibles().length'));
      assert.equal(await protocolo.evaluar('[...document.querySelectorAll(".numero-butaca")].every(n=>!n.hasAttribute("transform"))'), true);
      assert.equal(await protocolo.evaluar('JSON.stringify(planoEditable().identidadFisica)'), await protocolo.evaluar('__inventarioNumeros'));
      await protocolo.evaluar(`window.__numeroElegido=butacasVisibles().find(b=>b.estado==='libre');alternar(__numeroElegido.nodo);dibujarTodo();`);
      assert.equal(await protocolo.evaluar('__numeroElegido.nodo.querySelector(".numero-butaca").textContent'), await protocolo.evaluar('String(__numeroElegido.numero)'));
      assert.equal(await protocolo.evaluar('__numeroElegido.nodo.querySelector(".marca").getAttribute("width")'), '3');
      await protocolo.evaluar(`cambiarNivelVista('n2');`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), 0);
      assert.equal(await protocolo.evaluar('elegidas.has(__numeroElegido.id)'), true);
      await protocolo.evaluar(`cambiarNivelVista('n1');cambiarModo('editor');guardarMapa();
        Object.values(historiales).forEach(h=>h.marcarGuardado());actualizarEstadoEdicion();`);
      const carga = protocolo.evento('Page.loadEventFired'); await protocolo.enviar('Page.reload', {ignoreCache:true}); await carga;
      await protocolo.evaluar(`redibujar('mapa:Numeracion navegador');cambiarModo('vista');`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), await protocolo.evaluar('butacasVisibles().length'));
      await protocolo.evaluar(`cambiarModo('editor');document.querySelector('#butacas-numeradas').click();`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), 0);
      assert.equal(await protocolo.evaluar('document.querySelector("[data-estilo-asiento=amplio]").ariaPressed'), 'true');
      assert.equal(await protocolo.evaluar('[...document.querySelectorAll(".butaca > use:not(.marca)")].every(n=>n.getAttribute("href")==="#butaca-numerada")'), true);
      await protocolo.evaluar(`restaurarEdicion('deshacer');`);
      assert.ok(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length') > 0);
      await protocolo.evaluar(`document.querySelector('[data-estilo-asiento=clasico]').click();`);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), await protocolo.evaluar('butacasVisibles().length'));
      assert.equal(await protocolo.evaluar('[...document.querySelectorAll(".butaca > use:not(.marca)")].every(n=>n.getAttribute("href")==="#butaca")'), true);
      await protocolo.evaluar(`restaurarEdicion('deshacer');`);
      assert.ok(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length') > 0);
      await protocolo.evaluar(`Object.values(historiales).forEach(h=>h.marcarGuardado());actualizarEstadoEdicion();cambiarModo('vista');`);
    });

    await t.test('conector: carga revision publicada con tarifas externas y cierra el editor', async () => {
      await protocolo.evaluar(`window.__fixtureEvento=${JSON.stringify(ejemploEvento)}; window.__cambiosEvento=[];
        SelectorAsientos.cargarEvento({...__fixtureEvento,alSeleccionar:s=>__cambiosEvento.push(s)});`);
      assert.equal(await protocolo.evaluar('document.querySelector("#modo-editor").disabled'),true);
      assert.equal(await protocolo.evaluar('document.querySelector("#tipo-sala").disabled'),true);
      assert.equal(await protocolo.evaluar('document.querySelector("#nuevo-borrador").disabled'),true);
      assert.equal(await protocolo.evaluar('document.querySelector("#revision-publicada").hidden'),true);
      assert.equal(await protocolo.evaluar('modo'),'vista');
      assert.deepEqual(await protocolo.evaluar('SelectorAsientos.seleccion().conteos'),ejemploEvento.esperado);
      assert.match(await protocolo.evaluar('document.querySelector("#aforo").textContent'),/15 inventariados.*13 utilizables.*11 habilitados/);
      await protocolo.evaluar(`cambiarModo('editor')`);assert.equal(await protocolo.evaluar('modo'),'vista');
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/revisión fija/);
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca[data-id=F2-1-1]").getAttribute("aria-disabled")'),'true');
      assert.match(await protocolo.evaluar('document.querySelector(".butaca[data-id=F2-1-1]").getAttribute("aria-label")'),/no habilitado/);
    });

    await t.test('visor de zonas: navega entre pisos, muestra tarifas y conserva compra y revisión', async () => {
      await protocolo.evaluar(`window.__mapaAntesExplorar=JSON.stringify(mapaDesdePlano(TIPOS_DE_SALA[tipoActual].nombre,planoEditable(),null));
        document.querySelector('#zonas-vista button[data-zona="general"]').click();`);
      assert.equal(await protocolo.evaluar('butacasVisibles().some(b=>b.zona==="general")'), true);
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /200.*por lugar/);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      assert.equal(await protocolo.evaluar('document.querySelector("#etiqueta-nivel-zona").hidden'), false);
      await protocolo.evaluar(`document.querySelector('#nivel-zona').value='n3';document.querySelector('#nivel-zona').dispatchEvent(new Event('change'));`);
      assert.equal(await protocolo.evaluar('salaActual.nivel'), 'n3');
      await protocolo.evaluar('document.querySelector("#zonas-vista button[data-zona=luneta]").click()');
      assert.equal(await protocolo.evaluar('salaActual.nivel'), 'n1');
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /700.*por palco completo/);
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      await protocolo.evaluar(`document.querySelector('#zonas-vista button[data-zona=general]').click()`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 2);
      await protocolo.evaluar(`document.querySelector('#quitar-realce-zona').click();cambiarNivelVista('n1');
        document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      assert.equal(await protocolo.evaluar('JSON.stringify(mapaDesdePlano(TIPOS_DE_SALA[tipoActual].nombre,planoEditable(),null))'),
        await protocolo.evaluar('__mapaAntesExplorar'));
    });

    await t.test('visor de palcos: destaca solo un grupo, muestra su precio y conserva compra y mapa', async () => {
      await protocolo.evaluar(`explorarZona('luneta');window.__mapaAntesPalco=JSON.stringify(planoEditable());
        selectorPalcoVista.value='palco1';selectorPalcoVista.dispatchEvent(new Event('change'));`);
      assert.equal(await protocolo.evaluar('document.querySelector("#etiqueta-palco-vista").hidden'), false);
      assert.equal(await protocolo.evaluar('lugaresDeZonaVisible().every(b=>b.grupo?.id==="palco1")'), true);
      assert.equal(await protocolo.evaluar('capaRealceZona.children.length'), 1);
      assert.ok(await protocolo.evaluar('capaRealceZona.firstChild.getAttribute("d").includes("Q")'));
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".palco-fisico rect").length'), 0);
      assert.equal(await protocolo.evaluar('document.querySelector(".rotulo-palco").textContent'), 'B');
      assert.match(await protocolo.evaluar('document.querySelector(".butaca[data-id=F3-1-1]").getAttribute("aria-label")'), /Palco B/);
      assert.equal(await protocolo.evaluar('getComputedStyle(document.querySelector(".divisiones-palcos")).pointerEvents'), 'none');
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".divisiones-palcos line").length'), 0);
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /700.*por palco completo/);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      await protocolo.evaluar(`selectorPalcoVista.value='';selectorPalcoVista.dispatchEvent(new Event('change'));`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 2);
      assert.equal(await protocolo.evaluar('JSON.stringify(planoEditable())'), await protocolo.evaluar('__mapaAntesPalco'));
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
    });

    await t.test('visor de zonas: actualiza gratuito, disponibilidad desconocida y zona excluida', async () => {
      await protocolo.evaluar(`explorarZona('general');window.__zonaEvento=structuredClone(__fixtureEvento.evento);
        __zonaEvento.evento.versionEstado=2;__zonaEvento.categorias.find(c=>c.id==='ett_general').precioCentavos=0;
        for(const p of __zonaEvento.lugares)if(eventoConectado.lugares.get(p.local_place_id).physical_zone.id==='general')p.estado='desconocido';
        SelectorAsientos.actualizarEvento(__zonaEvento);`);
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /Gratis por lugar/);
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /0 lugares comprables.*disponibilidad sin confirmar/);
      await protocolo.evaluar(`__zonaEvento.evento.versionEstado=3;__zonaEvento.exclusiones.zona.push('general');SelectorAsientos.actualizarEvento(__zonaEvento)`);
      assert.match(await protocolo.evaluar('document.querySelector("#resumen-zona").textContent'), /No habilitada para esta función/);
      assert.ok(await protocolo.evaluar('capaRealceZona.children.length') > 0);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento({...__fixtureEvento,alSeleccionar:s=>__cambiosEvento.push(s)})');
    });

    await t.test('conector: validar y actualizar sin cambios conserva nodos, foco y teclado', async () => {
      await protocolo.evaluar(`window.__escenaAntes=butacas.slice();window.__nivelAntes=salaActual.nivel;
        document.querySelector('.butaca[data-id="F1-1-1"]').focus();window.__focoAntes=document.activeElement;
        SelectorAsientos.actualizarEvento(__fixtureEvento.evento);
        SelectorAsientos.evaluarConfiguracion(__fixtureEvento.mapa,__fixtureEvento.evento);`);
      assert.equal(await protocolo.evaluar('butacas.every((b,i)=>b===__escenaAntes[i])&&butacasVisibles().every(b=>b.nodo===porId.get(b.id).nodo)'), true);
      assert.equal(await protocolo.evaluar('document.activeElement===__focoAntes&&salaActual.nivel===__nivelAntes'), true);
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      assert.notEqual(await protocolo.evaluar('document.activeElement.dataset.id'), 'F1-1-1');
      await protocolo.evaluar(`const invalido=structuredClone(__fixtureEvento.evento);invalido.evento.id='otro_evento';
        try{SelectorAsientos.actualizarEvento(invalido)}catch{};
        try{SelectorAsientos.evaluarConfiguracion(__fixtureEvento.mapa,{})}catch{};`);
      assert.equal(await protocolo.evaluar('butacas.every((b,i)=>b===__escenaAntes[i])&&butacasVisibles().every(b=>!!b.nodo)'), true);
      await protocolo.tecla('ArrowLeft','ArrowLeft',37);
      assert.equal(await protocolo.evaluar('document.activeElement.dataset.id'), 'F1-1-1');
      await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 1);
      await protocolo.tecla('Enter','Enter',13);
    });

    await t.test('conector: teclado selecciona palco completo y conserva compra entre niveles', async () => {
      await protocolo.evaluar(`window.__muebleAntes=capaMuebles.firstElementChild;document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);
      await protocolo.tecla('Enter','Enter',13);assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),2);
      assert.equal(await protocolo.evaluar('capaMuebles.firstElementChild===window.__muebleAntes'),true);
      assert.match(await protocolo.evaluar('document.activeElement.getAttribute("aria-label")'),/selecciona el palco completo/);
      assert.match(await protocolo.evaluar('document.querySelector("#total").textContent'),/700/);
      assert.match(await protocolo.evaluar('document.querySelector("#detalle").textContent'),/palco completo/);
      await protocolo.evaluar(`cambiarNivelVista('n2');document.querySelector('.butaca[data-id="F4-1-1"]').focus()`);
      await protocolo.tecla(' ','Space',32);assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),3);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().totalCentavos'),90000);
      await protocolo.evaluar(`cambiarNivelVista('n1')`);
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca[data-id=F3-1-2]").getAttribute("aria-checked")'),'true');
      assert.equal(await protocolo.evaluar('window.__cambiosEvento.at(-1).cantidad'),3);
    });

    await t.test('conector: disponibilidad cambiante suelta todo el grupo y rechaza snapshots antiguos', async () => {
      await protocolo.evaluar(`window.__actualizacion=structuredClone(__fixtureEvento.evento);__actualizacion.evento.versionEstado=2;
        __actualizacion.lugares.find(p=>p.local_place_id==='F3-1-1').estado='reservado';SelectorAsientos.actualizarEvento(__actualizacion);`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),1);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/soltaron 2/);
      assert.match(await protocolo.evaluar('document.querySelector(".butaca[data-id=F3-1-2]").getAttribute("aria-label")'),/conjunto completo no disponible/);
      assert.equal(await protocolo.evaluar(`(()=>{try{SelectorAsientos.actualizarEvento(__fixtureEvento.evento);return false;}catch(e){return /más reciente/.test(e.message);}})()`),true);
      assert.equal(await protocolo.evaluar('SelectorAsientos.actualizarEvento(__actualizacion).cantidad'),1);
      assert.equal(await protocolo.evaluar(`(()=>{const d=structuredClone(__actualizacion);d.lugares[0].estado='vendido';try{SelectorAsientos.actualizarEvento(d);return false;}catch(e){return /datos diferentes/.test(e.message);}})()`),true);
      assert.equal(await protocolo.evaluar('eventoConectado.cabecera.versionEstado'),2);
      assert.equal(await protocolo.evaluar('butacas.find(b=>b.id==="F3-1-2").estado'),'bloqueada');
    });

    await t.test('conector: refresca y reserva por HTTP solo con IDs opacos y CSRF', async () => {
      await protocolo.evaluar(`SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento(__fixtureEvento);`);
      await protocolo.evaluar(`SelectorAsientos.refrescar({url:'/evento'})`);
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F1-1-1"]').focus()`);await protocolo.tecla('Enter','Enter',13);
      const respuesta=await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_de_prueba',requestKey:'solicitud_prueba_1234'})`);
      assert.equal(respuesta.resultado.reserva,'res_ejemplo');assert.equal(respuesta.seleccion.cantidad,0);
      assert.equal(solicitudesAPI.length,1);assert.equal(solicitudesAPI[0].csrf,'csrf_de_prueba');
      assert.equal(solicitudesAPI[0].solicitud.request_key,'solicitud_prueba_1234');
      assert.equal(solicitudesAPI[0].solicitud.event_place_ids.length,1);assert.deepEqual(solicitudesAPI[0].solicitud.event_group_ids,[]);
      assert.ok(!JSON.stringify(solicitudesAPI[0].solicitud).includes('precio'));
      assert.equal(await protocolo.evaluar(`(()=>{try{urlDelConector('https://otro.example/reservar');return false;}catch{return true;}})()`),true);
      assert.equal(await protocolo.evaluar(`(()=>{try{urlDelConector();return false;}catch{return true;}})()`),true);
      assert.equal(await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva'}).then(()=>false,()=>true)`),true);
    });

    await t.test('conector: fallo de red suspende compra, permite recuperar y no guarda tarifas', async () => {
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F1-1-2"]').focus()`);await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar(`SelectorAsientos.refrescar({url:'/no-existe'}).then(()=>false,()=>true)`),true);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),0);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'),0);
      assert.match(await protocolo.evaluar('document.querySelector("#estado").textContent'),/sin confirmar.*soltaron 1/);
      await protocolo.evaluar(`SelectorAsientos.refrescar({url:'/evento'})`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'),10);
      assert.equal(await protocolo.evaluar(`Object.values(JSON.parse(localStorage.getItem('selector-asientos:mapas'))).some(m=>JSON.stringify(m).includes('ett_luneta'))`),false);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
      assert.equal(await protocolo.evaluar('document.querySelector("#modo-editor").disabled'),false);
      assert.equal(await protocolo.evaluar('document.querySelector("#total").textContent'),'Precio no disponible');
    });

    await t.test('conector: mesa completa, modalidad individual y formulario anfitrion', async () => {
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__fixtureEvento);alternarMesaPorTablero('M1');`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),4);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().totalCentavos'),200000);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().solicitud.event_group_ids.length'),1);
      await protocolo.evaluar(`window.__individual=structuredClone(__fixtureEvento.evento);__individual.evento.versionEstado=2;
        __individual.grupos.forEach(g=>g.modalidad='individual');SelectorAsientos.actualizarEvento(__individual);`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),4);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().solicitud.event_place_ids.length'),4);
      await protocolo.evaluar(`alternar(document.querySelector('.butaca[data-id="M1-N1"]'));`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),3);
      const proyeccion=await protocolo.evaluar('SelectorAsientos.evaluarConfiguracion(__fixtureEvento.mapa,__individual)');
      assert.equal(proyeccion.zonas.find(z=>z.id==='luneta').nombre,'Luneta');assert.equal(proyeccion.lugares.find(p=>p.local_place_id==='F2-1-1').habilitado,false);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),3);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('conector: respuestas tardias no alteran otra sesion ni disponibilidad mas reciente', async () => {
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__fixtureEvento);window.__fetchOriginal=window.fetch;
        window.fetch=()=>new Promise(r=>window.__resolverFetch=r);window.__peticion=SelectorAsientos.refrescar({url:'/evento'}).then(()=>false,()=>true);
        SelectorAsientos.cerrarEvento();window.__otroEvento=structuredClone(__fixtureEvento.evento);__otroEvento.evento.id='evt_otro';SelectorAsientos.cargarEvento({mapa:__fixtureEvento.mapa,evento:__otroEvento});
        __resolverFetch({ok:true,json:async()=>({evento:__fixtureEvento.evento})});`);
      assert.equal(await protocolo.evaluar('__peticion'),true);assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().solicitud.event_id'),'evt_otro');
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'),11);
      await protocolo.evaluar(`SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento(__fixtureEvento);
        window.__peticion=SelectorAsientos.refrescar({url:'/evento'}).then(()=>false,()=>true);
        window.__nuevoEvento=structuredClone(__fixtureEvento.evento);__nuevoEvento.evento.versionEstado=2;SelectorAsientos.actualizarEvento(__nuevoEvento);
        __resolverFetch({ok:true,json:async()=>({evento:__fixtureEvento.evento})});`);
      assert.equal(await protocolo.evaluar('__peticion'),true);assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'),11);
      await protocolo.evaluar('window.fetch=__fetchOriginal;SelectorAsientos.cerrarEvento()');
    });

    await t.test('reservas: una sesion nueva compra y la respuesta anterior no libera su bloqueo', async () => {
      await protocolo.evaluar(`window.__fetchReservas=window.fetch;window.__pendientesReservas=[];
        window.fetch=(url,opciones)=>new Promise((resolve,reject)=>__pendientesReservas.push({resolve,reject,opciones}));
        SelectorAsientos.cargarEvento(__fixtureEvento);alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.__reservaA=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a',requestKey:'reserva_sesion_a_123'}).then(()=>({ok:true}),e=>({error:e.message}));
        const eventoB=structuredClone(__fixtureEvento.evento);eventoB.evento.id='evt_reserva_b';
        SelectorAsientos.cargarEvento({mapa:__fixtureEvento.mapa,evento:eventoB});
        alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.__reservaB=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b',requestKey:'reserva_sesion_b_123'}).then(r=>({ok:true,resultado:r.resultado}),e=>({error:e.message}));
        window.__eventoRespuestaB=eventoB;`);
      assert.equal(await protocolo.evaluar('__pendientesReservas.length'), 2);
      assert.deepEqual(await protocolo.evaluar('__pendientesReservas.map(p=>JSON.parse(p.opciones.body).event_id)'), ['evt_ejemplo','evt_reserva_b']);
      await protocolo.evaluar(`__pendientesReservas[0].resolve({ok:true,json:async()=>({evento:__fixtureEvento.evento})});`);
      assert.match((await protocolo.evaluar('__reservaA')).error, /cerrar o cambiar/);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().solicitud.event_id'), 'evt_reserva_b');
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 1);
      assert.match(await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b'}).then(()=>'',e=>e.message)`), /reserva en curso/);
      assert.equal(await protocolo.evaluar('__pendientesReservas.length'), 2);
      await protocolo.evaluar(`__eventoRespuestaB.evento.versionEstado++;
        __eventoRespuestaB.lugares.find(p=>p.local_place_id==='F1-1-1').estado='reservado';
        __pendientesReservas[1].resolve({ok:true,json:async()=>({evento:__eventoRespuestaB,resultado:{reserva:'res_b'}})});`);
      assert.deepEqual(await protocolo.evaluar('__reservaB'), {ok:true,resultado:{reserva:'res_b'}});
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      await protocolo.evaluar('window.fetch=__fetchReservas;SelectorAsientos.cerrarEvento()');
    });

    await t.test('reservas: fallo o cancelacion tardia no afecta la sesion reabierta del mismo evento', async () => {
      await protocolo.evaluar(`window.__fetchReservas=window.fetch;window.__pendientesReservas=[];
        window.fetch=(url,opciones)=>new Promise((resolve,reject)=>{
          __pendientesReservas.push({resolve,reject,opciones});
          opciones.signal?.addEventListener('abort',()=>reject(opciones.signal.reason),{once:true});
        });`);
      for (const fallo of ['red', 'cancelacion']) {
        await protocolo.evaluar(`SelectorAsientos.cargarEvento(__fixtureEvento);alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
          window.__controlA=new AbortController();
          window.__reservaA=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a',signal:__controlA.signal}).then(()=>'',e=>e.name);
          SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento(__fixtureEvento);
          alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
          window.__reservaB=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b'}).then(()=>'',e=>e.name);void 0;`);
        assert.equal(await protocolo.evaluar('__pendientesReservas.length'), 2);
        await protocolo.evaluar(fallo === 'red' ? `__pendientesReservas[0].reject(new TypeError('fallo de red'));` : `__controlA.abort();`);
        assert.equal(await protocolo.evaluar('__reservaA'), fallo === 'red' ? 'TypeError' : 'AbortError');
        assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 1);
        assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'), 11);
        assert.match(await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b'}).then(()=>'',e=>e.message)`), /reserva en curso/);
        await protocolo.evaluar(`__pendientesReservas[1].resolve({ok:true,json:async()=>({evento:__fixtureEvento.evento,resultado:{reserva:'res_b'}})});`);
        assert.equal(await protocolo.evaluar('__reservaB'), '');
        await protocolo.evaluar('SelectorAsientos.cerrarEvento();__pendientesReservas=[]');
      }
      await protocolo.evaluar('window.fetch=__fetchReservas');
    });

    await t.test('reservas: JSON tardio de otra sesion no libera la operacion actual', async () => {
      await protocolo.evaluar(`window.__fetchReservas=window.fetch;window.__pendientesReservas=[];
        window.fetch=(url,opciones)=>new Promise(resolve=>__pendientesReservas.push({resolve,opciones}));
        SelectorAsientos.cargarEvento(__fixtureEvento);alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.__reservaA=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a'}).then(()=>'',e=>e.message);
        __pendientesReservas[0].resolve({ok:true,json:()=>new Promise(resolve=>window.__resolverJsonReserva=resolve)});`);
      await esperar(() => protocolo.evaluar('typeof __resolverJsonReserva === "function"'), 'el JSON de la reserva');
      await protocolo.evaluar(`SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento(__fixtureEvento);
        alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.__reservaB=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b'});
        __resolverJsonReserva({evento:__fixtureEvento.evento});`);
      assert.match(await protocolo.evaluar('__reservaA'), /sesión anterior/);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 1);
      assert.match(await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_b'}).then(()=>'',e=>e.message)`), /reserva en curso/);
      await protocolo.evaluar(`__pendientesReservas[1].resolve({ok:true,json:async()=>({evento:__fixtureEvento.evento,resultado:{reserva:'res_b'}})});`);
      assert.equal((await protocolo.evaluar('__reservaB')).resultado.reserva, 'res_b');
      await protocolo.evaluar('window.fetch=__fetchReservas;SelectorAsientos.cerrarEvento()');
    });

    await t.test('reservas: cancelacion actual libera solo su operacion y permite recuperar disponibilidad', async () => {
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__fixtureEvento);alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.__fetchReservas=window.fetch;window.__controlReserva=new AbortController();window.__llamadasReserva=0;
        window.fetch=(url,opciones)=>{__llamadasReserva++;return new Promise((resolve,reject)=>{
          opciones.signal.addEventListener('abort',()=>reject(opciones.signal.reason),{once:true});
        })};window.__reservaCancelada=SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a',signal:__controlReserva.signal}).then(()=>'',e=>e.name);void 0;`);
      assert.match(await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a'}).then(()=>'',e=>e.message)`), /reserva en curso/);
      assert.equal(await protocolo.evaluar('__llamadasReserva'), 1);
      await protocolo.evaluar('__controlReserva.abort()');
      assert.equal(await protocolo.evaluar('__reservaCancelada'), 'AbortError');
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.comprables'), 0);
      await protocolo.evaluar(`window.fetch=async()=>({ok:true,json:async()=>({evento:__fixtureEvento.evento})});`);
      await protocolo.evaluar(`SelectorAsientos.refrescar({url:'/evento'})`);
      await protocolo.evaluar(`alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));
        window.fetch=async()=>({ok:true,json:async()=>({evento:__fixtureEvento.evento,resultado:{reserva:'res_recuperada'}})});`);
      const respuesta = await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_a'})`);
      assert.equal(respuesta.resultado.reserva, 'res_recuperada');
      await protocolo.evaluar('window.fetch=__fetchReservas;SelectorAsientos.cerrarEvento()');
    });

    await t.test('rendimiento: actualizaciones validas y rechazadas no generan geometria ni comparten mapas externos', async () => {
      await protocolo.evaluar(`(()=>{window.__externo=structuredClone(__fixtureEvento);SelectorAsientos.cargarEvento(__externo);
        window.__tokenFisico=recintoDelEvento;__externo.mapa.zonas[0].nombre='Alterado';
        alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));alternarMesaPorTablero('M1');
        window.__generadorOriginal=generarPlano;window.__generacionesActualizacion=0;
        generarPlano=(...args)=>{__generacionesActualizacion++;return __generadorOriginal(...args)};
        window.__comercio=structuredClone(__fixtureEvento.evento);__comercio.evento.versionEstado++;
        __comercio.categorias.find(c=>c.id==='ett_luneta').precioCentavos=35001;
        __comercio.lugares.find(p=>p.local_place_id==='M1-N1').estado='reservado';
        SelectorAsientos.actualizarEvento(__comercio);SelectorAsientos.actualizarEvento(__comercio);
        const invalido=structuredClone(__comercio);invalido.evento.revision.huella='otra';
        try{SelectorAsientos.actualizarEvento(invalido)}catch{};})()`);
      assert.equal(await protocolo.evaluar('__generacionesActualizacion'),0);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),1);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().totalCentavos'),35001);
      assert.equal(await protocolo.evaluar('recintoDelEvento===__tokenFisico'),true);
      assert.equal(await protocolo.evaluar('eventoConectado.catalogo.lugares.find(p=>p.local_place_id==="F1-1-1").physical_zone.name'),'Luneta');
      await protocolo.evaluar(`generarPlano=__generadorOriginal;
        try{SelectorAsientos.evaluarConfiguracion(__externo.mapa,__comercio);window.__rechazoMapa=false}catch{window.__rechazoMapa=true};
        SelectorAsientos.cerrarEvento();`);
      assert.equal(await protocolo.evaluar('__rechazoMapa'),true);
      assert.equal(await protocolo.evaluar('recintoDelEvento===null'),true);
    });

    await t.test('rendimiento: indices de mesas y grupos se renuevan por nivel, modalidad y recinto', async () => {
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__fixtureEvento);window.__mesaIndexada=mesasPorId.get('M1');alternarMesaPorTablero('M1');`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),4);
      assert.equal(await protocolo.evaluar('lugaresPorGrupo.get("M1").length'),4);
      await protocolo.evaluar(`cambiarNivelVista('n2')`);
      assert.equal(await protocolo.evaluar('mesasPorId.has("M1")||lugaresPorGrupo.has("M1")'),false);
      await protocolo.evaluar(`cambiarNivelVista('n1');alternarMesaPorTablero('M1');
        const individual=structuredClone(__fixtureEvento.evento);individual.evento.versionEstado++;
        individual.grupos.find(g=>g.id==='M1').modalidad='individual';SelectorAsientos.actualizarEvento(individual);`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),0);
      assert.equal(await protocolo.evaluar('lugaresPorGrupo.get("M1").every(b=>!b.grupo.completa)'),true);
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(${JSON.stringify(ejemploGeneral)});`);
      assert.equal(await protocolo.evaluar('mesasPorId.get("M1")!==__mesaIndexada'),true);
      assert.equal(await protocolo.evaluar('[...lugaresPorGrupo.values()].flat().every(b=>butacasVisibles().includes(b))'),true);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('acceso general: visor por cantidad, compra mixta, niveles y etiquetas sin butaca', async () => {
      await protocolo.evaluar(`window.__general=${JSON.stringify(ejemploGeneral)};
        __general.mapa.revisionFisica.estado='borrador';delete __general.mapa.revisionFisica.huella;
        __general.mapa.niveles[1].butacasNumeradas=true;__general.mapa=publicarRevisionFisica(__general.mapa).mapa;
        __general.evento.evento.revision={...__general.mapa.revisionFisica};SelectorAsientos.cargarEvento(__general);explorarZona('general');`);
      assert.equal(await protocolo.evaluar('salaActual.nivel'), 'n2');
      assert.equal(await protocolo.evaluar('document.getElementById("compra-general").hidden'), false);
      assert.match(await protocolo.evaluar('document.getElementById("resumen-zona").textContent'), /2 disponibles en toda la zona/);
      const info = await protocolo.evaluar(`(()=>{const n=document.querySelector('.butaca[data-id="F4-1-1"]');return [n.getAttribute('role'),n.getAttribute('aria-label'),n.querySelector('use').getAttribute('href'),n.querySelector('.numero-butaca')===null];})()`);
      assert.equal(info[0], 'button'); assert.match(info[1], /acceso general, sin asiento asignado/);
      assert.doesNotMatch(info[1], /fila|butaca|lugar [0-9]/); assert.equal(info[2], '#butaca-numerada'); assert.equal(info[3], true);
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F4-1-1"]').focus()`); await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('document.activeElement.id'), 'cantidad-general');
      assert.equal(await protocolo.evaluar('elegidas.size'), 0);
      await protocolo.evaluar(`document.getElementById('cantidad-general').value='2';document.getElementById('cantidad-general').dispatchEvent(new Event('change'));`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 2);
      assert.match(await protocolo.evaluar('document.getElementById("detalle").textContent'), /Acceso general · 2 entradas/);
      await protocolo.evaluar(`cambiarNivelVista('n3');`);
      assert.equal(await protocolo.evaluar('document.getElementById("cantidad-general").value'), '2');
      await protocolo.evaluar(`explorarZona('luneta');alternar(document.querySelector('.butaca[data-id="F1-1-1"]'));`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 3);
      assert.equal(await protocolo.evaluar('document.getElementById("cuenta").textContent'), '3');
      assert.deepEqual(await protocolo.evaluar('SelectorAsientos.seleccion().solicitud.accesos_generales'), [{event_zone_id:'ez_general',cantidad:2}]);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('acceso general: cambios, cantidades inválidas, agotado y consulta fallida', async () => {
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__general);explorarZona('general');SelectorAsientos.cantidadGeneral('general',2);
        window.__reducido=structuredClone(__general.evento);__reducido.evento.versionEstado++;__reducido.zonas[2].disponibles=1;SelectorAsientos.actualizarEvento(__reducido);`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      assert.equal(await protocolo.evaluar('document.getElementById("cantidad-general").value'), '0');
      await protocolo.evaluar(`document.getElementById('cantidad-general').value='1.5';document.getElementById('cantidad-general').dispatchEvent(new Event('change'));`);
      assert.equal(await protocolo.evaluar('document.getElementById("cantidad-general").value'), '0');
      await protocolo.evaluar(`SelectorAsientos.cantidadGeneral('general',1);`);
      assert.equal(await protocolo.evaluar(`SelectorAsientos.refrescar({url:'/sin-disponibilidad'}).then(()=>false,()=>true)`), true);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 0);
      assert.equal(await protocolo.evaluar('document.getElementById("cantidad-general").disabled'), true);
      assert.match(await protocolo.evaluar('document.getElementById("resumen-zona").textContent'), /sin confirmar/);
      await protocolo.evaluar(`SelectorAsientos.actualizarEvento(__reducido);__reducido.evento.versionEstado++;__reducido.zonas[2].disponibles=0;SelectorAsientos.actualizarEvento(__reducido);`);
      assert.match(await protocolo.evaluar('document.getElementById("resumen-zona").textContent'), /Agotado/);
      assert.equal(await protocolo.evaluar('document.getElementById("cantidad-general").disabled'), true);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.habilitados'), 11);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('acceso general: POST envía cantidades sin números ni precios y suelta tras reservar', async () => {
      eventoServidor = await protocolo.evaluar('structuredClone(__general.evento)');
      await protocolo.evaluar(`SelectorAsientos.cargarEvento(__general);SelectorAsientos.cantidadGeneral('general',1);`);
      const respuesta = await protocolo.evaluar(`SelectorAsientos.reservar({url:'/reserva',csrf:'csrf_general',requestKey:'general_prueba_1234'})`);
      assert.equal(respuesta.seleccion.cantidad, 0); assert.equal(respuesta.resultado.reserva, 'res_ejemplo');
      const enviada = solicitudesAPI.at(-1).solicitud;
      assert.deepEqual(enviada.accesos_generales, [{event_zone_id:'ez_general',cantidad:1}]);
      assert.deepEqual(enviada.event_place_ids, []); assert.deepEqual(enviada.event_group_ids, []);
      assert.equal(enviada.totalCentavos, undefined); assert.equal(enviada.numero, undefined);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().conteos.habilitados'), 11);
      assert.equal(await protocolo.evaluar('eventoConectado.generales.get("general").disponibles'), 1);
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('estilos de asiento: mapa anterior, todos los niveles, deshacer y recargar', async () => {
      await protocolo.evaluar(`(() => {
        const m = ${JSON.stringify(ejemploEvento.mapa)};
        m.nombre = 'Estilos navegador';
        m.revisionFisica.estado = 'borrador'; delete m.revisionFisica.huella;
        m.niveles[1].butacasNumeradas = true;
        redibujar(registrarMapa(m)); cambiarModo('editor'); controlZona('modo-diseno').click();
      })()`);
      const estilos = () => protocolo.evaluar('planoEditable().niveles.map(estiloDeNivel)');
      const simbolo = () => protocolo.evaluar('document.querySelector(".butaca > use").getAttribute("href")');
      assert.equal(await simbolo(), '#butaca');
      await protocolo.evaluar('document.querySelector("[data-estilo-asiento=moderno]").click()');
      assert.deepEqual(await estilos(), ['moderno', 'amplio', 'clasico']);
      assert.equal(await simbolo(), '#butaca-moderna');
      await protocolo.evaluar("controlZona('estilo-todos').click()");
      assert.deepEqual(await estilos(), ['moderno', 'moderno', 'moderno']);
      await protocolo.evaluar("restaurarEdicion('deshacer')");
      assert.deepEqual(await estilos(), ['moderno', 'amplio', 'clasico']);
      await protocolo.evaluar("restaurarEdicion('rehacer'); guardarMapa();");
      const carga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.reload', {ignoreCache:true}); await carga;
      await protocolo.evaluar("redibujar('mapa:Estilos navegador'); cambiarModo('vista'); cambiarNivelVista('n2')");
      assert.equal(await simbolo(), '#butaca-moderna');
      assert.ok(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length') > 0);
      await protocolo.evaluar("cambiarNivelVista('n1')");
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), 0);
    });

    await t.test('conector: recursos externos funcionan bajo CSP sin estilos ni scripts inline', async () => {
      await protocolo.evaluar('for(const h of Object.values(historiales))h.marcarGuardado();actualizarEstadoEdicion()');
      await protocolo.enviar('Page.addScriptToEvaluateOnNewDocument',{source:"window.__cspViolaciones=[];document.addEventListener('securitypolicyviolation',e=>__cspViolaciones.push(e.violatedDirective));"});
      await protocolo.enviar('Page.navigate',{url:`http://127.0.0.1:${puertoWeb}/integracion/index.html`});
      await esperar(()=>protocolo.evaluar('location.pathname === "/integracion/index.html" && document.readyState === "complete" && !!window.SelectorAsientos && !!document.querySelector(".butaca")'),'entrega CSP');
      assert.equal(await protocolo.evaluar('document.querySelectorAll("style,script:not([src]),[style],[onclick]").length'),0);
      const estilo=await protocolo.evaluar('getComputedStyle(document.body).backgroundColor');assert.notEqual(estilo,'rgba(0, 0, 0, 0)');
      await protocolo.evaluar(`(()=>{const f=${JSON.stringify(ejemploEvento)};f.mapa.revisionFisica.estado='borrador';
        delete f.mapa.revisionFisica.huella;f.mapa.niveles[0].butacasNumeradas=true;f.mapa.niveles[0].estiloAsiento='moderno';
        f.mapa=publicarRevisionFisica(f.mapa).mapa;f.evento.evento.revision={...f.mapa.revisionFisica};SelectorAsientos.cargarEvento(f);})()`);
      assert.ok(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length') > 0);
      assert.equal(await protocolo.evaluar('document.querySelector(".butaca > use").getAttribute("href")'), '#butaca-moderna');
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="F3-1-1"]').focus()`);await protocolo.tecla('Enter','Enter',13);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'),2);
      await protocolo.evaluar(`SelectorAsientos.cerrarEvento();SelectorAsientos.cargarEvento(${JSON.stringify(ejemploGeneral)});explorarZona('general');SelectorAsientos.cantidadGeneral('general',1);`);
      assert.equal(await protocolo.evaluar('SelectorAsientos.seleccion().cantidad'), 1);
      assert.equal(await protocolo.evaluar('document.getElementById("compra-general").hidden'), false);
      assert.deepEqual(await protocolo.evaluar('window.__cspViolaciones'),[]);
      if(process.env.SELECTOR_CAPTURA){
        await protocolo.enviar('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await protocolo.evaluar('reencuadrar()');
        const captura=await protocolo.enviar('Page.captureScreenshot',{format:'png'});await writeFile(process.env.SELECTOR_CAPTURA,Buffer.from(captura.data,'base64'));
      }
      await protocolo.evaluar('SelectorAsientos.cerrarEvento()');
    });

    await t.test('historial: presupuesto limita pasos sin perder plano, identidad ni guardado', async () => {
      await protocolo.evaluar(`(()=>{
        redibujar('mixta-ambos');cambiarModo('editor');planoEditable();regenerar('');
        const inicial=fotoDelPlano();window.__identidadHistorial=JSON.stringify(planoEditable().identidadFisica);
        const presupuesto=bytesDeEstadoHistorial(inicial)*3+inicial.firma.length*2+500;
        historiales[tipoActual]=crearHistorial(inicial,51,presupuesto);
        for(let n=1;n<=6;n++)aplicarBandas(renombrarBanda(planoEditable(),'luneta','Memoria '+n),'');
      })()`);
      assert.equal(await protocolo.evaluar('historiales[tipoActual].medidas().estados'),3);
      assert.equal(await protocolo.evaluar('historiales[tipoActual].medidas().excedido'),false);
      assert.equal(await protocolo.evaluar('bandaDe(salaActual,"luneta").nombre'),'Memoria 6');
      await protocolo.evaluar('historiales[tipoActual].marcarGuardado();restaurarEdicion("deshacer")');
      assert.equal(await protocolo.evaluar('bandaDe(salaActual,"luneta").nombre'),'Memoria 5');
      assert.equal(await protocolo.evaluar('historiales[tipoActual].tieneCambios()'),true);
      await protocolo.evaluar('restaurarEdicion("rehacer")');
      assert.equal(await protocolo.evaluar('bandaDe(salaActual,"luneta").nombre'),'Memoria 6');
      assert.equal(await protocolo.evaluar('historiales[tipoActual].tieneCambios()'),false);
      await protocolo.evaluar('restaurarEdicion("deshacer");restaurarEdicion("deshacer")');
      assert.equal(await protocolo.evaluar('bandaDe(salaActual,"luneta").nombre'),'Memoria 4');
      assert.equal(await protocolo.evaluar('document.getElementById("deshacer").disabled'),true);
      assert.equal(await protocolo.evaluar('JSON.stringify(planoEditable().identidadFisica)===__identidadHistorial'),true);
      await protocolo.evaluar(`aplicarBandas(renombrarBanda(planoEditable(),'luneta','Otra rama'),'')`);
      assert.equal(await protocolo.evaluar('document.getElementById("rehacer").disabled'),true);
    });

    const abrirEditor = async () => {
      await protocolo.evaluar('for (const h of Object.values(historiales)) h.marcarGuardado()');
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      const carga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.navigate', { url });
      await carga;
      await protocolo.evaluar(`document.querySelector('.butaca[data-id="luneta-A1"]').focus()`);
      await protocolo.tecla('Enter', 'Enter', 13);
      await protocolo.evaluar(`document.querySelector('#modo-editor').click(); document.querySelector('#modo-zonas').click()`);
    };
    const gestoLugar = async (desde, hasta = desde, modifiers = 0) => {
      const centro = (id) => protocolo.evaluar(`(() => {
        const r = document.querySelector('.butaca[data-id="${id}"] .toque').getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      const punto = { button: 'left', clickCount: 1, modifiers };
      await protocolo.enviar('Input.dispatchMouseEvent', { type: 'mousePressed', ...punto, ...await centro(desde) });
      if (desde !== hasta) await protocolo.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', ...punto, ...await centro(hasta) });
      await protocolo.enviar('Input.dispatchMouseEvent', { type: 'mouseReleased', ...punto, ...await centro(hasta) });
    };

    await t.test('zonas: clic, rango, areas, teclado y grupos no cambian mapa ni compra', async () => {
      await abrirEditor();
      const ids = () => protocolo.evaluar('[...lugaresEditor]');
      const original = await protocolo.evaluar('fotoDelPlano().firma');
      assert.deepEqual(await ids(), []);
      await gestoLugar('luneta-A1');
      await gestoLugar('luneta-A3', 'luneta-A3', 8);
      assert.deepEqual(await ids(), ['luneta-A1', 'luneta-A2', 'luneta-A3']);
      await gestoLugar('luneta-A2', 'luneta-A2', 2);
      assert.deepEqual(await ids(), ['luneta-A1', 'luneta-A3']);
      await gestoLugar('luneta-B1', 'luneta-C2');
      assert.deepEqual(await ids(), ['luneta-B1', 'luneta-B2', 'luneta-C1', 'luneta-C2']);
      await gestoLugar('luneta-A1', 'luneta-A2', 2);
      await gestoLugar('luneta-A2', 'luneta-C2', 1);
      assert.deepEqual(await ids(), ['luneta-B1', 'luneta-C1', 'luneta-A1']);
      await protocolo.evaluar('porId.get("luneta-A1").nodo.focus()');
      await protocolo.tecla('Escape', 'Escape', 27);
      await protocolo.tecla('ArrowRight', 'ArrowRight', 39, 8);
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.deepEqual(await ids(), ['luneta-A1', 'luneta-A2']);
      assert.equal(await protocolo.evaluar('document.activeElement.getAttribute("aria-checked")'), 'true');
      await protocolo.tecla('a', 'KeyA', 65, 2);
      assert.equal((await ids()).length, 84);
      await protocolo.tecla('Escape', 'Escape', 27);
      await gestoLugar('M1-N1');
      await protocolo.evaluar('document.querySelector("#zonas-destino [value=general]").click()');
      assert.match(await protocolo.evaluar('document.querySelector("#impacto-zona").textContent'), /dividida/);
      assert.equal(await protocolo.evaluar('document.querySelector("#asignar-lugares").disabled'), true);
      await protocolo.evaluar('document.querySelector("#grupo-lugares").click()');
      assert.equal((await ids()).length, 4);
      assert.equal(await protocolo.evaluar('document.querySelector("#asignar-lugares").disabled'), false);
      const centroMesa = await protocolo.evaluar(`(() => {
        const r = document.querySelector('.mueble[data-pieza=M3]').getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await protocolo.enviar('Input.dispatchMouseEvent', { type, ...centroMesa, button: 'left', clickCount: 1 });
      }
      assert.deepEqual(await ids(), await protocolo.evaluar('butacas.filter(b => b.grupo?.id === "M3").map(b => b.id)'));
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'), original);
      assert.equal(await protocolo.evaluar('historiales[tipoActual].puedeDeshacer()'), false);
      await protocolo.evaluar('document.querySelector("#vista-editor").click()');
      assert.deepEqual(await ids(), []);
      assert.deepEqual(await protocolo.evaluar('[...elegidas]'), ['luneta-A1']);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".butaca.elegida").length'), 1);
    });

    await t.test('zonas: origen, destino, ocupadas, crear y asignar, historial y recarga', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        document.querySelector('#zonas-origen [data-zona=luneta]').click();
        document.querySelector('#zonas-destino [value=general]').click();
      `);
      assert.equal(await protocolo.evaluar('document.querySelector("#cuenta-lugares").textContent'), '36 lugares');
      assert.match(await protocolo.evaluar('document.querySelector("#impacto-zona").textContent'), /33 lugares.*3 sin mover/);
      await protocolo.evaluar('document.querySelector("#asignar-lugares").click()');
      assert.deepEqual(await protocolo.evaluar('[porId.get("luneta-A1").zona, porId.get("luneta-B5").zona]'), ['general', 'luneta']);
      await protocolo.evaluar(`
        document.querySelector('#deshacer').click();
        document.querySelector('#filas-editor button').click();
        document.querySelector('#crear-desde-seleccion').click();
        document.querySelector('#nombre-zona-editor').value = 'Balcón';
        document.querySelectorAll('#paleta-editor input')[4].click();
        document.querySelector('#aceptar-zona-editor').click();
      `);
      const estado = () => protocolo.evaluar('[zonas.zona1?.nombre, zonas.zona1?.color, butacas.filter(b => b.zona === "zona1").length, porId.get("luneta-A1").zona]');
      const esperado = ['Balcón', '#d64c81', 12, 'zona1'];
      assert.deepEqual(await estado(), esperado);
      await protocolo.evaluar('document.querySelector("#deshacer").click()');
      assert.deepEqual(await estado(), [null, null, 0, 'luneta']);
      await protocolo.evaluar('document.querySelector("#rehacer").click()');
      assert.deepEqual(await estado(), esperado);
      await protocolo.evaluar(`
        document.querySelector('#zonas-origen [data-zona=zona1] + button').click();
        document.querySelector('#nombre-zona-editor').value = 'Central';
        document.querySelector('#aceptar-zona-editor').click();
        document.querySelector('#guardar-editor').click();
        document.querySelector('#nombre-guardar').value = 'Editor de zonas';
        document.querySelector('#form-guardar-editor').requestSubmit();
      `);
      const carga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.reload', { ignoreCache: true });
      await carga;
      await protocolo.evaluar(`
        document.querySelector('#tipo-sala').value = 'mapa:Editor de zonas';
        document.querySelector('#tipo-sala').dispatchEvent(new Event('change'));
        document.querySelector('#modo-editor').click();
        document.querySelector('#modo-zonas').click();
      `);
      assert.deepEqual(await estado(), ['Central', '#d64c81', 12, 'zona1']);
      assert.equal(await protocolo.evaluar('lugaresEditor.size'), 0);
      assert.equal(await protocolo.evaluar('porId.get("luneta-A1").nodo.style.getPropertyValue("--zona")'), '#d64c81');
    });

    await t.test('zonas: alta sin lugares, bajas, bandas, cambio de piso y vista movil', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        document.querySelector('#crear-zona-editor').click();
        document.querySelector('#nombre-zona-editor').value = 'Vacía';
        document.querySelector('#aceptar-zona-editor').click();
        document.querySelector('#zonas-origen [data-zona=zona1] + button').click();
        document.querySelector('#borrar-zona-editor').click();
      `);
      assert.equal(await protocolo.evaluar('Object.keys(zonas).length'), 3);
      await protocolo.evaluar(`
        document.querySelector('#modo-diseno').click();
        document.querySelector('#nombre-nivel').value = 'Galería';
        document.querySelector('#agregar-nivel').click();
        document.querySelector('#pestana-n1').click();
        document.querySelector('button[data-op=lugares][data-banda=luneta]').click();
      `);
      assert.equal(await protocolo.evaluar('lugaresEditor.size'), 36);
      await protocolo.evaluar('document.querySelector("#pestana-n2").click()');
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, lugaresEditor.size, ...elegidas]'), ['n2', 0, 'luneta-A1']);
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await protocolo.evaluar('document.querySelector("#pestana-n1").click()');
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= window.innerWidth'), true);
      assert.equal(await protocolo.evaluar('document.querySelector("#zoom-editor").getBoundingClientRect().top >= svg.getBoundingClientRect().bottom'), true);
    });

    await t.test('boletos: lote, reemplazo, quitar, capas e historial independiente', async () => {
      await abrirEditor();
      const plano = await protocolo.evaluar('fotoDelPlano().firma');
      await protocolo.evaluar(`
        document.querySelector('#zonas-origen [data-zona=luneta]').click();
        controlZona('editar-boletos').click();
      `);
      assert.equal(await protocolo.evaluar('lugaresEditor.size'), 36);
      assert.match(await protocolo.evaluar('controlZona("subtotal-boleto").textContent'), /33 × .*1,200.*39,600/);
      assert.match(await protocolo.evaluar('controlZona("impacto-boleto").textContent'), /3 sin cambiar/);
      await protocolo.evaluar('controlZona("asignar-boleto").click()');
      const estado = () => protocolo.evaluar(`[borradorBoletos.asignaciones.size, borradorBoletos.asignaciones.get("luneta-A1"),
        borradorBoletos.asignaciones.has("luneta-B5"), controlZona("asignar-boleto").disabled]`);
      assert.deepEqual(await estado(), [33, 'vip', false, true]);
      await protocolo.evaluar(`
        controlZona("capa-zonas").click();
        document.querySelector('#tipos-boleto [value=preferente]').click();
      `);
      assert.equal(await protocolo.evaluar('porId.get("luneta-A1").nodo.style.getPropertyValue("--zona")'), '#436ee8');
      assert.match(await protocolo.evaluar('controlZona("impacto-boleto").textContent'), /33 reemplazos/);
      await protocolo.evaluar('controlZona("asignar-boleto").click()');
      assert.deepEqual(await estado(), [33, 'preferente', false, true]);
      assert.match(await protocolo.evaluar('porId.get("luneta-A1").nodo.getAttribute("aria-label")'), /Preferente.*850/);
      await protocolo.tecla('z', 'KeyZ', 90, 2);
      assert.deepEqual(await estado(), [33, 'vip', false, false]);
      await protocolo.evaluar('controlZona("rehacer").click(); controlZona("quitar-boleto").click()');
      assert.deepEqual(await estado(), [0, null, false, false]);
      await protocolo.evaluar('controlZona("deshacer").click(); controlZona("sin-boleto").click()');
      assert.deepEqual(await protocolo.evaluar('[lugaresEditor.size, [...lugaresEditor].every(id => porId.get(id).estado === "libre" && !borradorBoletos.asignaciones.has(id))]'), [41, true]);
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'), plano);
      assert.equal(await protocolo.evaluar('historiales[tipoActual].puedeDeshacer()'), false);
      await protocolo.evaluar('borradorBoletos.historial.marcarGuardado()');
    });

    await t.test('boletos: simulacion por lugar conserva seleccion, compra y mapa en escritorio y movil', async () => {
      await abrirEditor();
      await gestoLugar('luneta-A2');
      await protocolo.evaluar('controlZona("editar-boletos").click(); controlZona("asignar-boleto").click(); controlZona("vista-editor").click()');
      assert.equal(await protocolo.evaluar('getComputedStyle(hojaEditor).display'), 'none');
      assert.equal(await protocolo.evaluar('porId.get("luneta-A3").nodo.getAttribute("aria-disabled")'), 'true');
      await gestoLugar('luneta-A3');
      await gestoLugar('luneta-A2');
      assert.deepEqual(await protocolo.evaluar('[...cestaPrueba]'), ['luneta-A2']);
      assert.match(await protocolo.evaluar('controlZona("cuenta-prueba").textContent'), /VIP.*1 lugar.*1,200/);
      await protocolo.evaluar('porId.get("luneta-A2").nodo.focus()');
      await protocolo.tecla('Enter', 'Enter', 13);
      assert.equal(await protocolo.evaluar('cestaPrueba.size'), 0);
      await protocolo.tecla('Escape', 'Escape', 27);
      assert.deepEqual(await protocolo.evaluar('[probandoBoletos, [...lugaresEditor], [...elegidas], eventoConectado]'), [false, ['luneta-A2'], ['luneta-A1'], null]);
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= window.innerWidth'), true);
      await protocolo.evaluar('borradorBoletos.historial.marcarGuardado()');
    });

    await t.test('boletos: identidad al cambiar zona y nivel, guardar el mapa y abrir el archivo de evento', async () => {
      await abrirEditor();
      await gestoLugar('luneta-A1');
      await protocolo.evaluar(`
        controlZona('editar-boletos').click();
        controlZona('asignar-boleto').click();
        controlZona('editar-zonas').click();
        document.querySelector('#zonas-destino [value=general]').click();
        controlZona('asignar-lugares').click();
      `);
      const lugar = () => protocolo.evaluar('[porId.get("luneta-A1").zona, borradorBoletos.asignaciones.get("luneta-A1")]');
      assert.deepEqual(await lugar(), ['general', 'vip']);
      await protocolo.evaluar(`
        controlZona('modo-diseno').click();
        controlZona('nombre-nivel').value = 'Palcos';
        controlZona('agregar-nivel').click();
        controlZona('modo-zonas').click();
        controlZona('editar-boletos').click();
      `);
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, lugaresEditor.size, documentoBoletos(borradorBoletos, butacas).asignaciones.length]'), ['n2', 0, 1]);
      await protocolo.evaluar(`
        controlZona('pestana-n1').click();
        controlZona('editar-zonas').click();
        controlZona('guardar-editor').click();
        controlZona('nombre-guardar').value = 'Prueba boletos';
        controlZona('form-guardar-editor').requestSubmit();
      `);
      assert.deepEqual(await lugar(), ['general', 'vip']);
      assert.doesNotMatch(await protocolo.evaluar('localStorage.getItem(CLAVE_ALMACEN)'), /demo_jazz|borrador-boletos/);
      const documento = await protocolo.evaluar(`(() => {
        controlZona('editar-boletos').click();
        const original = descargarDocumento;
        let dato;
        try {
          descargarDocumento = d => { dato = d; };
          controlZona('guardar-editor').click();
        } finally { descargarDocumento = original; }
        return dato;
      })()`);
      assert.deepEqual(documento.asignaciones, [{ tipo: 'lugar', id: 'luneta-A1', categoriaId: 'vip' }]);
      const carga = protocolo.evento('Page.loadEventFired');
      await protocolo.enviar('Page.reload', { ignoreCache: true });
      await carga;
      await protocolo.evaluar(`
        controlZona('tipo-sala').value = 'mapa:Prueba boletos';
        controlZona('tipo-sala').dispatchEvent(new Event('change'));
        controlZona('modo-editor').click(); controlZona('modo-zonas').click(); controlZona('editar-boletos').click();
      `);
      assert.deepEqual(await lugar(), ['general', null]);
      const abrirArchivo = d => protocolo.evaluar(`(async () => {
        const datos = new DataTransfer();
        datos.items.add(new File([${JSON.stringify(JSON.stringify(d))}], 'evento.json'));
        archivoBoletos.files = datos.files;
        await archivoBoletos.onchange();
      })()`);
      documento.evento.id = 'otro_evento';
      documento.categorias[0].nombre = '<b>Platea</b>';
      await abrirArchivo(documento);
      assert.deepEqual(await lugar(), ['general', 'vip']);
      assert.equal(await protocolo.evaluar('document.querySelector("#tipos-boleto b")'), null);
      documento.evento.revision.numero++;
      documento.asignaciones = [];
      await abrirArchivo(documento);
      assert.match(await protocolo.evaluar('controlZona("estado").textContent'), /otro recinto o revisión/);
      assert.deepEqual(await lugar(), ['general', 'vip']);
    });

    await t.test('vistas: capas, realce, encuadre, numeros y teclado conservan las selecciones', async () => {
      await abrirEditor();
      const original = await protocolo.evaluar('fotoDelPlano().firma');
      await protocolo.evaluar(`
        window.__butacaVista = porId.get('luneta-A1').nodo;
        document.querySelector('#zonas-origen [data-zona=luneta]').click();
      `);
      assert.equal(await protocolo.evaluar('svg.classList.contains("realzando") && document.querySelectorAll("#realce-editor path").length > 1'), true);
      await protocolo.evaluar('controlZona("enfocar-lugares").click()');
      assert.equal(await protocolo.evaluar('vista.w < vistaInicial.w'), true);
      await protocolo.evaluar('controlZona("ajustar-editor").click()');
      assert.deepEqual(await protocolo.evaluar('[vista.w === vistaInicial.w, lugaresEditor.size, controlZona("realce-editor").childElementCount]'), [true, 36, 0]);
      await protocolo.evaluar('controlZona("capa-estructura").click(); controlZona("numeros-editor").click()');
      assert.match(await protocolo.evaluar('controlZona("leyenda-vista").textContent'), /Filas · 60.*Mesas · 24/);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".numero-butaca").length'), 84);
      assert.equal(await protocolo.evaluar('porId.get("luneta-A1").nodo === __butacaVista'), true);
      await protocolo.evaluar('controlZona("capa-disponibilidad").click()');
      assert.match(await protocolo.evaluar('controlZona("leyenda-vista").textContent'), /Libres · 74.*Ocupados · 8.*Bloqueados · 2.*Estado local/);
      await protocolo.evaluar('controlZona("capa-boletos").click()');
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".butaca.sin-boleto").length'), 74);
      await protocolo.evaluar('controlZona("capa-validacion").click()');
      assert.match(await protocolo.evaluar('controlZona("resumen-revision").textContent'), /Sin avisos/);
      assert.deepEqual(await protocolo.evaluar('[lugaresEditor.size, [...elegidas], historiales[tipoActual].puedeDeshacer()]'), [36, ['luneta-A1'], false]);
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'), original);
      await protocolo.evaluar('controlZona("capa-disponibilidad").click(); controlZona("leyenda-vista").children[1].click()');
      assert.equal(await protocolo.evaluar('lugaresEditor.size === 8 && [...lugaresEditor].every(id => porId.get(id).estado === "ocupada")'), true);
      await protocolo.evaluar('controlZona("numeros-editor").click(); __butacaVista.focus()');
      await protocolo.tecla('ArrowRight', 'ArrowRight', 39);
      assert.match(await protocolo.evaluar('tooltip.hidden ? "" : tooltip.textContent'), /Luneta.*butaca 2.*libre/);
      await protocolo.evaluar('controlZona("modo-diseno").click()');
      assert.deepEqual(await protocolo.evaluar('[revisionEditor, numerosEditor, controlZona("realce-editor").childElementCount, document.querySelectorAll(".numero-butaca").length]'), [null, null, 0, 0]);
      assert.equal(await protocolo.evaluar('controlZona("leyenda-vista").hidden && !controlZona("leyenda-vista").childElementCount'), true);
      await protocolo.evaluar('controlZona("vista-editor").click()');
      assert.equal(await protocolo.evaluar('controlZona("leyenda-vista").getClientRects().length'), 0);
    });

    await t.test('validacion: revisa por nivel y zona con confirmacion expresa, cancelacion e historial', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        controlZona('modo-diseno').click();
        for (const id of ['luneta-A1', 'luneta-A2', 'luneta-A3']) {
          planos[tipoActual] = asignarZonaAsiento(planoEditable(), id, id === 'luneta-A3' ? 'mesas' : 'general', 'luneta');
        }
        regenerar('');
        controlZona('nombre-nivel').value = 'Galería';
        controlZona('agregar-nivel').click();
        controlZona('modo-zonas').click();
        controlZona('capa-validacion').click();
      `);
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, revisionEditor.lotes.length, lugaresEditor.size]'), ['n2', 2, 0]);
      await protocolo.evaluar('controlZona("siguiente-revision").click()');
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, [...lugaresEditor], controlZona("aceptar-revision").hidden]'), ['n1', ['luneta-A1', 'luneta-A2'], false]);
      assert.equal(await protocolo.evaluar('document.querySelectorAll(".butaca.con-aviso").length'), 3);
      await protocolo.evaluar('controlZona("limpiar-lugares").click()');
      assert.equal(await protocolo.evaluar('controlZona("detalle-revision").hidden'), true);
      await protocolo.evaluar('controlZona("siguiente-revision").click(); controlZona("siguiente-revision").click()');
      assert.deepEqual(await protocolo.evaluar('[...lugaresEditor]'), ['luneta-A3']);
      await protocolo.evaluar('controlZona("aceptar-revision").click()');
      const confirmadas = () => protocolo.evaluar('planoEditable().zonasFisicasConfirmadas || {}');
      assert.deepEqual(await confirmadas(), { 'luneta-A3': 'mesas' });
      assert.equal(await protocolo.evaluar('revisionEditor.avisos.size'), 2);
      await protocolo.evaluar('controlZona("deshacer").click()');
      assert.deepEqual(await confirmadas(), {});
      assert.equal(await protocolo.evaluar('revisionEditor.avisos.size'), 3);
      await protocolo.evaluar('controlZona("rehacer").click(); controlZona("siguiente-revision").click(); controlZona("aceptar-revision").click()');
      assert.equal(await protocolo.evaluar('revisionEditor.avisos.size'), 0);
      assert.deepEqual(await protocolo.evaluar('[...elegidas]'), ['luneta-A1']);
    });

    await t.test('validacion: destaca una mesa dividida y corrige un nombre provisional en vista estrecha', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        planos[tipoActual] = cambiarZonaDePiezas(agregarZona(planoEditable()), ['M1'], 'zona1');
        planos[tipoActual] = asignarZonaAsiento(planoEditable(), 'M3-N1', 'luneta', 'mesas');
        regenerar('');
        controlZona('capa-validacion').click();
        revisarLote(revisionEditor.lotes.find(l => l.tipo === 'mixta'));
      `);
      assert.equal(await protocolo.evaluar('lugaresEditor.size === 4 && [...lugaresEditor].every(id => porId.get(id).grupo.id === "M3")'), true);
      assert.equal(await protocolo.evaluar('controlZona("aceptar-revision").hidden'), true);
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await protocolo.evaluar('controlZona("lotes-revision").firstElementChild.click()');
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= innerWidth && !controlZona("renombrar-revision").hidden'), true);
      await protocolo.evaluar(`
        controlZona('renombrar-revision').click();
        controlZona('nombre-zona-editor').value = 'Frente';
        controlZona('aceptar-zona-editor').click();
      `);
      assert.deepEqual(await protocolo.evaluar('[zonas.zona1.nombre, revisionEditor.lotes.some(l => l.tipo === "provisional"), revisionEditor.lotes.some(l => l.tipo === "mixta")]'), ['Frente', false, true]);
    });

    await t.test('estilos de asiento: formas, giro, selección y números temporales en el mismo plano', async () => {
      await abrirEditor();
      await protocolo.evaluar(`controlZona('modo-diseno').click();
        window.__lugaresEstilo = butacasVisibles().map(b => [b,b.nodo]);
        window.__indiceEstilo = indiceEditor;
        window.__celdas = () => butacasVisibles().map(b => [b.id, b.numero, b.zona, b.estado,
          b.nodo.firstElementChild.outerHTML, b.mira]);`);
      const antes = await protocolo.evaluar('__celdas()');
      assert.equal(await protocolo.evaluar('salaActual.estiloAsiento'), 'moderno');
      for (const [estilo, simbolo] of [['clasico','#butaca'], ['amplio','#butaca-numerada'], ['moderno','#butaca-moderna']]) {
        await protocolo.evaluar(`document.querySelector('[data-estilo-asiento=${estilo}]').click()`);
        assert.deepEqual(await protocolo.evaluar('__celdas()'), antes);
        assert.equal(await protocolo.evaluar('__indiceEstilo === indiceEditor && __lugaresEstilo.every(([b,g]) => porId.get(b.id) === b && b.nodo === g)'), true);
        assert.equal(await protocolo.evaluar(`butacasVisibles().every(b => {
          const giro = b.nodo.children[1].transform.baseVal;
          return (giro.numberOfItems ? giro.getItem(0).angle : 0) === ('${estilo}' === 'moderno' ? (b.mira + 180) % 360 : b.mira);
        })`), true);
        assert.equal(await protocolo.evaluar(`[...document.querySelectorAll('.butaca > use:not(.marca), .leyenda .muestra > use:first-child')]
          .every(n => n.getAttribute('href') === '${simbolo}')`), true);
        assert.deepEqual(await protocolo.evaluar('[...elegidas]'), ['luneta-A1']);
        await protocolo.evaluar("cambiarHerramienta('zona'); controlZona('zona-pincel').value = 'luneta'; controlZona('zona-pincel').dispatchEvent(new Event('change'))");
        const pincel = await protocolo.evaluar(`(() => {
          const g = porId.get('luneta-A4').nodo;
          return [getComputedStyle(g.firstChild).fill.includes('trama-pincel'), !!g.querySelector('.marca'),
            getComputedStyle(g).getPropertyValue('--relleno-moderno').includes('trama-pincel-moderna')];
        })()`);
        assert.deepEqual(pincel, [estilo === 'clasico', estilo === 'amplio', estilo === 'moderno']);
        await protocolo.evaluar("cambiarHerramienta('mesas'); window.__indiceEstilo = indiceEditor");
      }
      await protocolo.evaluar("controlZona('ver-colores-zonas').click(); seleccionarLugares([porId.get('luneta-A2')],false,false)");
      const marca = () => protocolo.evaluar(`(() => {
        const g = porId.get('luneta-A2').nodo;
        return [g.children[1].getAttribute('href'),g.querySelector('.marca').getAttribute('width'),!!g.querySelector('.numero-butaca')];
      })()`);
      assert.deepEqual(await marca(), ['#butaca-moderna','10',false]);
      await protocolo.evaluar("controlZona('numeros-editor').click()");
      assert.deepEqual(await marca(), ['#butaca-moderna','3',true]);
      assert.equal(await protocolo.evaluar(`[...document.querySelectorAll('#butacas .marca')].every(m => {
        const caja = m.getBoundingClientRect(), celda = m.parentNode.firstElementChild.getBoundingClientRect();
        return caja.width > 0 && caja.left >= celda.left && caja.right <= celda.right + .1 &&
          caja.top >= celda.top - .1 && caja.bottom <= celda.bottom;
      })`), true);
      assert.equal(await protocolo.evaluar('butacasVisibles().every(b => !b.nodo.querySelector(".numero-butaca").hasAttribute("transform"))'), true);
      await protocolo.evaluar("controlZona('numeros-editor').click()");
      assert.deepEqual(await marca(), ['#butaca-moderna','10',false]);
    });

    await t.test('editor: seleccionar, pintar y reasignar filas sin regenerar ni tocar otra zona', async () => {
      await abrirEditor();
      const resultado = await protocolo.evaluar(`(() => {
        const original = generarPlano;
        let veces = 0;
        generarPlano = (...args) => { veces++; return original(...args); };
        const mesa = porId.get('M1-N1').nodo;
        const observador = new MutationObserver(() => {});
        const observar = () => observador.observe(mesa, {subtree:true, attributes:true, childList:true});
        const foto = () => JSON.stringify([butacas.map(b => [b.id, b.fila, b.numero, b.zona,
          b.nodo.getAttribute('aria-checked'), b.nodo.getAttribute('aria-label')]),
          [...rotulosDeFila.values()].map(n => n.textContent), fotoDelPlano().firma]);
        try {
          observar();
          const a = porId.get('luneta-A2');
          const b = porId.get('luneta-A3');
          const marco = areaDeCeldas(a, b);
          const area = lugaresEnMarco(marco).map(b => b.id);
          aplicarArea(marco, false);
          const h = historiales[tipoActual];
          const inicio = h.medidas().estados;
          confirmarLugares(planoEditable(), 'general');
          const lote = [h.medidas().estados - inicio, ...lugaresEditor, planoEditable().zonasFisicasConfirmadas[a.id]];
          const sinTocar = observador.takeRecords().length;
          observador.disconnect();
          cambiarHerramienta('zona');
          observar();
          const pincel = controlZona('zona-pincel');
          pincel.value = 'luneta';
          pincel.dispatchEvent(new Event('change'));
          const ocupada = porId.get('luneta-B5').nodo;
          const marcas = [ocupada.getAttribute('aria-checked'), !!ocupada.querySelector('.marca-ocupada'),
            getComputedStyle(porId.get('luneta-A4').nodo).getPropertyValue('--relleno-moderno').includes('trama-pincel-moderna')];
          pintarZona(a.nodo);
          const foco = document.activeElement === a.nodo;
          aplicarArea(marco, true);
          const datos = [area, lote, sinTocar, marcas, foco, veces, observador.takeRecords().length,
            indiceEditor.porZona.get('luneta').length, planoEditable().zonasFisicasConfirmadas];
          const parcial = foto();
          regenerar('');
          return [...datos, parcial === foto(), [...elegidas]];
        } finally { generarPlano = original; observador.disconnect(); }
      })()`);
      assert.deepEqual(resultado, [['luneta-A2','luneta-A3'], [1,'luneta-A2','luneta-A3','general'],
        0, ['true',true,true], true, 0, 0, 36, {}, true, ['luneta-A1']]);
    });

    await t.test('editor: renombrar, recolorear y mover conservan los nodos y etiquetas ajenos', async () => {
      await abrirEditor();
      assert.deepEqual(await protocolo.evaluar(`(() => {
        const observar = nodo => {
          const o = new MutationObserver(() => {});
          o.observe(nodo, {subtree:true, attributes:true, childList:true});
          return () => { const n = o.takeRecords().length; o.disconnect(); return n; };
        };
        const mesa = porId.get('M1-N1').nodo;
        const mutacionesMesa = observar(mesa);
        abrirDialogoZona('luneta');
        controlZona('nombre-zona-editor').value = 'Frente';
        document.querySelectorAll('#paleta-editor input')[4].click();
        controlZona('aceptar-zona-editor').click();
        const asiento = porId.get('luneta-A2').nodo;
        const resultado = [mutacionesMesa(), asiento.getAttribute('aria-label').includes('Frente'),
          asiento.style.getPropertyValue('--zona')];
        abrirSeccionEditor('mesas');
        const mutacionesFila = observar(asiento);
        const m = piezaPorId('M1');
        const sitio = buscarSitioLibre(salaActual, celdasOcupadas(null), configDePieza(m));
        marcarActivas(['M1']);
        moverMesa('M1', sitio.x, sitio.y);
        const foto = () => JSON.stringify(butacas.map(b => [b.id,b.x,b.y,b.numeroMesa,
          b.nodo.getAttribute('aria-label'),b.nodo.children[1].getAttribute('x')]));
        const parcial = foto();
        resultado.push(mutacionesFila(), mesa === porId.get('M1-N1').nodo, piezaPorId('M1').y === sitio.y,
          indiceEditor.porPieza.get('M1').every(b => porId.get(b.id) === b && b.nodo.classList.contains('de-pieza-activa')));
        regenerar('');
        return [...resultado, parcial === foto()];
      })()`), [0, true, '#d64c81', 0, true, true, true, true]);
    });

    await t.test('centro: prevision bajo demanda para asignar y crear sin cambiar el plano, compra ni historial', async () => {
      await abrirEditor();
      await gestoLugar('luneta-A2');
      const datos = await protocolo.evaluar(`(async () => {
        const foto = fotoDelPlano().firma;
        const h = historiales[tipoActual];
        const pasos = h.medidas().estados;
        const nodo = porId.get('luneta-A2').nodo;
        const abrir = async id => {
          const panel = controlZona(id);
          const abierto = new Promise(r => panel.addEventListener('toggle', r, { once:true }));
          panel.querySelector('summary').click();
          await abierto;
          return panel;
        };
        document.querySelector('#zonas-destino [value=general]').click();
        const previa = await abrir('numeracion-prevista');
        const n = () => previa.querySelectorAll('li').length;
        const datos = [n(), previa.querySelector('p').textContent];
        previa.querySelector('button').click();
        datos.push(n(), previa.querySelector('li').textContent);
        document.querySelector('#zonas-destino [value=luneta]').click();
        datos.push(previa.hidden, n());
        controlZona('crear-desde-seleccion').click();
        const nueva = await abrir('numeracion-nueva');
        datos.push(nueva.querySelectorAll('li').length);
        controlZona('cancelar-zona-editor').click();
        return [...datos, nodo === porId.get('luneta-A2').nodo, foto === fotoDelPlano().firma,
          h.medidas().estados - pasos, [...lugaresEditor], [...elegidas]];
      })()`);
      assert.deepEqual(datos, [20, '35 lugares cambian de numeración. 34 quedan fuera de la selección.',
        35, 'luneta-A2Fila A · 2 → Fila A · 1', true, 0, 11, true, true, 0, ['luneta-A2'], ['luneta-A1']]);
    });

    await t.test('centro: filtra errores y advertencias, guia la correccion y vuelve a validar al exportar', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        planos[tipoActual] = asignarZonaAsiento(planoEditable(), 'M3-N1', 'luneta', 'mesas');
        regenerar('');
        controlZona('modo-diseno').click();
        controlZona('exportar-lugares').click();
      `);
      assert.deepEqual(await protocolo.evaluar(`[capaEditor, loteActivo.tipo, lugaresEditor.size,
        controlZona('salida-revision').hidden, controlZona('resultado-revision').hidden]`), ['validacion','mixta',4,true,false]);
      await protocolo.evaluar(`document.querySelector('[data-filtro=pendiente]').click(); controlZona('siguiente-revision').click()`);
      assert.deepEqual(await protocolo.evaluar('[loteActivo.tipo, [...lugaresEditor], controlZona("lotes-revision").childElementCount]'),
        ['pendiente', ['M3-N1'], 1]);
      await protocolo.evaluar(`document.querySelector('[data-filtro=error]').click(); controlZona('siguiente-revision').click();
        controlZona('unificar-revision').click()`);
      assert.equal(await protocolo.evaluar('document.activeElement.name'), 'destino-zona');
      await protocolo.evaluar(`document.querySelector('#zonas-destino [value=mesas]').click();
        controlZona('asignar-lugares').click(); controlZona('comprobar-revision').click()`);
      assert.deepEqual(await protocolo.evaluar('[revisionEditor.avisos.size, controlZona("salida-revision").hidden, [...elegidas]]'), [0,false,['luneta-A1']]);
      await protocolo.evaluar('controlZona("deshacer").click()');
      assert.equal(await protocolo.evaluar('controlZona("salida-revision").hidden'), true);
      await protocolo.evaluar('controlZona("publicar-revision").click()');
      assert.match(await protocolo.evaluar('controlZona("resultado-revision").textContent'), /No se congeló/);
      assert.equal(await protocolo.evaluar('planoEditable().revisionFisica.estado'), 'borrador');
    });

    await t.test('centro: corrige una etiqueta oficial desde el lugar afectado', async () => {
      await abrirEditor();
      await protocolo.evaluar(`
        controlZona('modo-diseno').click();
        planos[tipoActual] = cambiarNumeracion(planoEditable(), 'oficial');
        regenerar(''); agregarButacaNueva();
        controlZona('modo-zonas').click(); controlZona('capa-validacion').click();
        revisarLote(revisionEditor.lotes.find(l => l.tipo === 'incompleta'));
        controlZona('numerar-revision').click();
      `);
      assert.deepEqual(await protocolo.evaluar(`[herramienta, document.activeElement.id, controlZona('id-lugar-oficial').value]`),
        ['numeracion','fila-oficial','B1']);
      await protocolo.evaluar(`controlZona('fila-oficial').value = 'Norte'; controlZona('numero-oficial').value = '99';
        controlZona('guardar-etiqueta').click(); controlZona('modo-zonas').click(); controlZona('capa-validacion').click()`);
      assert.deepEqual(await protocolo.evaluar('[revisionEditor.avisos.size, porId.get("B1").numero]'), [0,'99']);
    });

    await t.test('centro: recomienda boletos entre niveles y actualiza cobertura al asignar y deshacer', async () => {
      await abrirEditor();
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await protocolo.evaluar(`
        controlZona('modo-diseno').click(); controlZona('nombre-nivel').value = 'Arriba';
        controlZona('agregar-nivel').click(); agregarButacaNueva();
        controlZona('modo-zonas').click(); controlZona('capa-validacion').click();
        document.querySelector('[data-filtro=sinBoleto]').click();
      `);
      const cobertura = () => protocolo.evaluar(`[revisionEditor.boletos.pendientes.size, revisionEditor.boletos.lotes.length,
        revisionEditor.avisos.size, document.documentElement.scrollWidth <= innerWidth]`);
      assert.deepEqual(await cobertura(), [75,4,0,true]);
      await protocolo.evaluar(`controlZona('siguiente-revision').click(); controlZona('boleto-revision').click()`);
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, lugaresEditor.size, document.activeElement.name, editandoBoletos]'),
        ['n1',33,'tipo-boleto',true]);
      const firma = await protocolo.evaluar('fotoDelPlano().firma');
      await protocolo.evaluar('controlZona("asignar-boleto").click()');
      assert.deepEqual(await cobertura(), [42,3,0,true]);
      await protocolo.evaluar('controlZona("deshacer").click()');
      assert.deepEqual(await cobertura(), [75,4,0,true]);
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'), firma);
      await protocolo.evaluar('controlZona("lotes-revision").lastElementChild.click()');
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel, [...lugaresEditor], [...elegidas]]'), ['n2',['B1'],['luneta-A1']]);
    });

    await t.test('centro: validar conserva escena y permite exportar o congelar aun con boletos pendientes', async () => {
      await abrirEditor();
      const resultado = await protocolo.evaluar(`(() => {
        controlZona('nombre-mapa').value = 'Centro navegador';
        controlZona('capa-validacion').click();
        const inicial = fotoDelPlano().firma;
        const asiento = porId.get('luneta-A1');
        controlZona('comprobar-revision').click();
        const datos = [controlZona('salida-revision').hidden, revisionEditor.boletos.pendientes.size,
          inicial === fotoDelPlano().firma, asiento === butacas.find(b => b.id === asiento.id)];
        controlZona('catalogo-revision').click();
        datos.push(controlZona('estado').textContent);
        window.confirm = () => false;
        controlZona('congelar-revision').click();
        datos.push(planoEditable().revisionFisica.estado);
        window.confirm = () => true;
        controlZona('congelar-revision').click();
        return [...datos, modo, planoEditable().revisionFisica.estado];
      })()`);
      assert.deepEqual(resultado, [false,74,true,true,'Catálogo de 84 lugares validado y exportado.', 'borrador','vista','publicada']);
    });

    await t.test('comercial: crear evento y tipo, editar precio, desactivar con reemplazo y deshacer sin tocar el mapa', async () => {
      await abrirEditor();
      const plano = await protocolo.evaluar('fotoDelPlano().firma');
      await gestoLugar('luneta-A2');
      await protocolo.evaluar(`
        controlZona('editar-boletos').click(); controlZona('configurar-evento').click();
        controlZona('evento-nombre').value = 'Concierto';
        controlZona('evento-id').value = 'concierto_1';
        controlZona('evento-fecha').value = 'Viernes';
        controlZona('evento-limpiar').click();
        controlZona('form-evento').requestSubmit();
        controlZona('nuevo-tipo').click();
        controlZona('tipo-nombre').value = 'Estudiante';
        controlZona('tipo-precio').value = '10.009';
        controlZona('form-tipo').requestSubmit();
      `);
      assert.deepEqual(await protocolo.evaluar(`[controlZona('dialogo-tipo').open, controlZona('error-tipo').hidden,
        borradorBoletos.evento.nombre, borradorBoletos.categorias.size]`), [true,false,'Concierto',1]);
      await protocolo.evaluar(`
        controlZona('tipo-precio').value = '10,29'; controlZona('form-tipo').requestSubmit();
        controlZona('asignar-boleto').click();
        controlZona('configurar-tipos').click(); controlZona('tipo-precio').value = '15.45';
        controlZona('form-tipo').requestSubmit();
      `);
      const monto = () => protocolo.evaluar(`[balanceBoletos.totalCentavos, borradorBoletos.asignaciones.get('luneta-A2')]`);
      assert.deepEqual(await monto(), [1545,'tipo_1']);
      await protocolo.evaluar(`
        controlZona('configurar-tipos').click(); controlZona('tipo-activo').click();
        controlZona('form-tipo').requestSubmit();
      `);
      assert.match(await protocolo.evaluar('controlZona("error-tipo").textContent'), /reemplazo/);
      await protocolo.evaluar(`controlZona('tipo-reemplazo').value = 'general'; controlZona('form-tipo').requestSubmit()`);
      assert.deepEqual(await monto(), [0,'general']);
      await protocolo.evaluar(`controlZona('deshacer').click(); controlZona('deshacer').click()`);
      assert.deepEqual(await monto(), [1029,'tipo_1']);
      await protocolo.evaluar(`controlZona('rehacer').click(); controlZona('rehacer').click(); controlZona('configurar-tipos').click();
        controlZona('tipo-actual').value = 'tipo_1'; mostrarTipo();
        const confirmarTipo = window.confirm;
        try { window.confirm = () => true; controlZona('eliminar-tipo').click(); }
        finally { window.confirm = confirmarTipo; }`);
      assert.equal(await protocolo.evaluar('borradorBoletos.categorias.size'), 1);
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'), plano);
      await protocolo.evaluar('borradorBoletos.historial.marcarGuardado()');
    });

    await t.test('comercial: venta completa, exclusion y simulacion de la mesa sin recortar el grupo', async () => {
      await abrirEditor();
      await gestoLugar('M1-N1');
      const n = await protocolo.evaluar(`(() => {
        controlZona('editar-boletos').click(); controlZona('grupo-lugares').click();
        controlZona('asignar-boleto').click(); controlZona('modalidades-editor').open = true;
        controlZona('venta-completa').click();
        controlZona('vista-editor').click();
        return lugaresEditor.size;
      })()`);
      assert.ok(n > 1);
      await gestoLugar('M1-N1');
      assert.deepEqual(await protocolo.evaluar('[cestaPrueba.size, balanceBoletos.aforo, balanceBoletos.totalCentavos]'), [n,n,n*120000]);
      await gestoLugar('M1-N1');
      assert.equal(await protocolo.evaluar('cestaPrueba.size'), 0);
      await protocolo.evaluar(`controlZona('volver-boletos').click(); controlZona('limpiar-lugares').click()`);
      await gestoLugar('M1-N1');
      await protocolo.evaluar(`controlZona('excluir-lugares').click(); controlZona('vista-editor').click()`);
      await gestoLugar('M1-N2');
      assert.deepEqual(await protocolo.evaluar(`[balanceBoletos.aforo, balanceBoletos.excluidos, cestaPrueba.size,
        porId.get('M1-N2').nodo.getAttribute('aria-disabled')]`), [0,1,0,'true']);
      await protocolo.evaluar(`controlZona('volver-boletos').click(); controlZona('venta-individual').click()`);
      assert.equal(await protocolo.evaluar('balanceBoletos.aforo'), n-1);
      await protocolo.evaluar(`controlZona('incluir-lugares').click(); borradorBoletos.historial.marcarGuardado()`);
      assert.equal(await protocolo.evaluar('balanceBoletos.aforo'), n);
    });

    await t.test('comercial: cupo compartido, recomendacion, cantidades sin IDs y reapertura del archivo v2', async () => {
      await abrirEditor();
      await gestoLugar('luneta-A2');
      await protocolo.evaluar(`
        controlZona('editar-boletos').click(); controlZona('asignar-boleto').click();
        controlZona('modalidades-editor').open = true; controlZona('configurar-general').click();
        controlZona('general-cupo').value = '34'; controlZona('form-general').requestSubmit();
      `);
      assert.match(await protocolo.evaluar('controlZona("error-general").textContent'), /33/);
      await protocolo.evaluar(`
        controlZona('general-cupo').value = '3'; controlZona('form-general').requestSubmit();
        controlZona('capa-validacion').click();
      `);
      assert.deepEqual(await protocolo.evaluar(`[balanceBoletos.aforo, balanceBoletos.pendientes, revisionEditor.boletos.pendientes.size,
        controlZona('asignar-boleto').disabled]`), [3,41,41,true]);
      await protocolo.evaluar(`controlZona('vista-editor').click()`);
      await gestoLugar('luneta-A2');
      assert.equal(await protocolo.evaluar('document.activeElement === entradasPrueba.get("luneta")'), true);
      const cantidad = n => protocolo.evaluar(`(() => {
        const entrada = entradasPrueba.get('luneta');
        entrada.value = ${n}; entrada.dispatchEvent(new Event('input'));
        return [cantidadesPrueba.get('luneta'), cestaPrueba.size, controlZona('cuenta-prueba').textContent];
      })()`);
      for (const n of [4,1.5,-1]) assert.equal((await cantidad(n))[0], null);
      const prueba = await cantidad(2);
      assert.deepEqual(prueba.slice(0,2), [2,0]);
      assert.match(prueba[2], /2 lugares.*2,400/);
      await protocolo.evaluar(`controlZona('volver-boletos').click(); controlZona('editar-boletos').click()`);
      const datos = await protocolo.evaluar(`(() => {
        const original = descargarDocumento;
        let dato;
        try { descargarDocumento = d => { dato = d; }; controlZona('guardar-editor').click(); }
        finally { descargarDocumento = original; }
        return dato;
      })()`);
      assert.equal(datos.version, 2);
      assert.deepEqual(datos.generales, [{zona:'luneta', categoriaId:'vip', cupo:3}]);
      await protocolo.evaluar(`controlZona('configurar-general').click(); controlZona('quitar-general').click()`);
      assert.equal(await protocolo.evaluar('balanceBoletos.aforo'), 1);
      await protocolo.evaluar(`(async () => {
        borradorBoletos.historial.marcarGuardado();
        const archivos = new DataTransfer();
        archivos.items.add(new File([${JSON.stringify(JSON.stringify(datos))}], 'evento.json'));
        archivoBoletos.files = archivos.files;
        await archivoBoletos.onchange();
      })()`);
      assert.deepEqual(await protocolo.evaluar(`[balanceBoletos.aforo, cantidadesPrueba.size, [...elegidas], eventoConectado]`), [3,0,['luneta-A1'],null]);
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await protocolo.evaluar(`controlZona('configurar-general').click()`);
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= window.innerWidth && controlZona("dialogo-general").scrollWidth <= controlZona("dialogo-general").clientWidth'), true);
    });

    await t.test('comercial: elegir por leyenda y corregir un cupo que deja de caber tras excluir', async () => {
      await abrirEditor();
      await gestoLugar('luneta-A2');
      await protocolo.evaluar(`
        controlZona('editar-boletos').click(); controlZona('asignar-boleto').click();
        controlZona('limpiar-lugares').click(); controlZona('leyenda-boletos').firstElementChild.click();
      `);
      assert.deepEqual(await protocolo.evaluar('[...lugaresEditor]'), ['luneta-A2']);
      await protocolo.evaluar(`
        controlZona('modalidades-editor').open = true; controlZona('configurar-general').click();
        controlZona('form-general').requestSubmit(); controlZona('excluir-lugares').click();
        controlZona('limpiar-lugares').click(); controlZona('leyenda-boletos').lastElementChild.click();
        controlZona('guardar-editor').click();
      `);
      assert.deepEqual(await protocolo.evaluar(`[[...lugaresEditor], balanceBoletos.aforo, balanceBoletos.conflictos.size,
        controlZona('dialogo-general').open, controlZona('general-cupo').value, borradorBoletos.historial.tieneCambios()]`),
      [['luneta-A2'],0,1,true,'33',true]);
      await protocolo.evaluar(`controlZona('general-cupo').value = '32'; controlZona('form-general').requestSubmit()`);
      assert.equal(await protocolo.evaluar('balanceBoletos.aforo'), 32);
      await protocolo.evaluar(`controlZona('deshacer').click(); controlZona('deshacer').click()`);
      assert.deepEqual(await protocolo.evaluar(`[balanceBoletos.aforo, balanceBoletos.excluidos, balanceBoletos.conflictos.size]`), [33,0,0]);
      await protocolo.evaluar('borradorBoletos.historial.marcarGuardado()');
    });

    const iniciarDiseno = async () => {
      await abrirEditor();
      // En equipos con puntero grueso, 1280 px aun activa el editor compacto.
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', {width:1440,height:800,deviceScaleFactor:1,mobile:false});
      await protocolo.evaluar(`controlZona('modo-diseno').click(); redibujar('mapa-en-blanco');`);
    };
    const puntoDiseno = (x,y) => protocolo.evaluar(`(() => {
      const r = svg.getBoundingClientRect();
      return { x:r.left + ((${x} * PASO - vista.x) / vista.w) * r.width, y:r.top + ((${y} * PASO - vista.y) / vista.h) * r.height };
    })()`);
    const ratonDiseno = (type, punto, button='left') => protocolo.enviar('Input.dispatchMouseEvent', {
      type, ...punto, button, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1, clickCount:1,
    });
    const arrastrarDesde = async (boton, x,y, cancelar=false) => {
      const inicio = await protocolo.evaluar(`(() => {
        const r = controlZona('${boton}').getBoundingClientRect();
        return { x:r.left+r.width/2, y:r.top+r.height/2 };
      })()`);
      const destino = await puntoDiseno(x,y);
      await ratonDiseno('mousePressed',inicio);
      await ratonDiseno('mouseMoved',destino);
      const previa = await protocolo.evaluar('[sombra.classList.contains("invalida"), trazosDiseno.childElementCount, butacas.length]');
      if (cancelar) await protocolo.tecla('Escape','Escape',27);
      await ratonDiseno('mouseReleased',destino);
      return previa;
    };

    const hojaEncuadrada = () => protocolo.evaluar(`(() => {
      const caja = svg.getBoundingClientRect(), papel = document.querySelector('.papel-hoja').getBoundingClientRect();
      const borde = document.querySelector('.borde-hoja').getBoundingClientRect();
      const escala = caja.width / vista.w;
      const cerca = (a,b) => Math.abs(a-b) < .01;
      return [papel.left > caja.left && papel.right < caja.right && papel.top > caja.top && papel.bottom < caja.bottom,
        cerca(papel.left, caja.left + (PASO-vista.x)*escala) && cerca(papel.top, caja.top-vista.y*escala),
        cerca(papel.width,salaActual.hoja.ancho*PASO*escala) && cerca(papel.height,salaActual.hoja.alto*PASO*escala),
        cerca(papel.x,borde.x) && cerca(papel.y,borde.y) && cerca(papel.width,borde.width) && cerca(papel.height,borde.height),
        cerca(vista.w/vista.h,caja.width/caja.height), getComputedStyle(hojaEditor).pointerEvents === 'none'];
    })()`);
    const pulsarCelda = async (x,y) => {
      const p = await puntoDiseno(x+.5,y+.5);
      await ratonDiseno('mousePressed',p);
      await ratonDiseno('mouseReleased',p);
    };
    const elegirPieza = async id => {
      const punto = await protocolo.evaluar(`(() => {
        const b=controlZona('${id}'); b.scrollIntoView({block:'nearest'});
        const r=b.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      })()`);
      await ratonDiseno('mousePressed',punto);
      await ratonDiseno('mouseReleased',punto);
    };
    await t.test('colocacion: la biblioteca deja elegir destino, reintentar y cancelar sin crear IDs', async () => {
      await iniciarDiseno();
      const estado = () => protocolo.evaluar(`[planoEditable().siguienteButaca,butacas.map(b=>[b.id,b.x,b.y]),
        barraColocacion.hidden,!!insercionDiseno]`);
      await elegirPieza('agregar-butaca');
      assert.deepEqual(await estado(),[1,[],false,true]);
      await ratonDiseno('mouseMoved',await puntoDiseno(12.5,7.5));
      assert.equal(await protocolo.evaluar("controlZona('detalle-colocacion').textContent"),'Columna 12 · Fila 7');
      await pulsarCelda(12,7);
      assert.deepEqual(await estado(),[2,[['B1',12,7]],true,false]);
      await elegirPieza('agregar-butaca');
      await pulsarCelda(12,7);
      assert.deepEqual(await estado(),[2,[['B1',12,7]],false,true]);
      assert.equal(await protocolo.evaluar("sombra.classList.contains('invalida')"),true);
      await pulsarCelda(30,19);
      assert.deepEqual(await estado(),[3,[['B1',12,7],['B2',30,19]],true,false]);
      await elegirPieza('agregar-butaca');
      await protocolo.tecla('Escape','Escape',27);
      assert.deepEqual(await estado(),[3,[['B1',12,7],['B2',30,19]],true,false]);
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.equal(await protocolo.evaluar('butacas.length'),1);
    });

    await t.test('colocacion: esquinas, arrastre de varias celdas, escenario y teclado', async () => {
      await iniciarDiseno();
      await elegirPieza('alternar-escenario');
      await pulsarCelda(1,0);
      assert.deepEqual(await protocolo.evaluar('[escenario.x,escenario.y,escenario.ancho,escenario.alto]'),[1,0,10,2]);
      await elegirPieza('agregar-bloque');
      await pulsarCelda(30,0);
      assert.deepEqual(await protocolo.evaluar('bloquesFilas.map(p=>[p.x,p.y,p.geo.ancho,p.geo.alto,p.giro])'),[[29,0,2,5,270]]);
      assert.equal((await arrastrarDesde('agregar-pista',30.5,19.5))[0],false);
      assert.deepEqual(await protocolo.evaluar('formas.map(p=>[p.id,p.x,p.y])'),[['P1',27,16]]);
      await elegirPieza('agregar-lados');
      await pulsarCelda(1,19);
      assert.deepEqual(await protocolo.evaluar('mesas.map(p=>[p.id,p.x,p.y])'),[['M1',1,17]]);
      await protocolo.evaluar("controlZona('agregar-butaca').focus()");
      // El boton nativo necesita el evento de caracter que rawKeyDown omite.
      await protocolo.enviar('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
      await protocolo.enviar('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'panel-nivel');
      await protocolo.tecla('ArrowRight','ArrowRight',39);
      const previa = await protocolo.evaluar('[insercionDiseno.destino.x,insercionDiseno.destino.y]');
      await protocolo.tecla('ArrowDown','ArrowDown',40);
      await protocolo.tecla('Enter','Enter',13);
      assert.deepEqual(await protocolo.evaluar('butacasSueltas.map(p=>[p.id,p.x,p.y])'),[['B1',previa[0],previa[1]+1]]);
      await protocolo.evaluar("controlZona('alternar-escenario').click()");
      assert.deepEqual(await protocolo.evaluar('[escenario.ausente,barraColocacion.hidden]'),[true,true]);
    });

    await t.test('colocacion: ampliar y colocar requiere confirmacion, se deshace y rehace en un paso', async () => {
      await iniciarDiseno();
      const original = await protocolo.evaluar('fotoDelPlano().firma');
      await elegirPieza('agregar-pista');
      await pulsarCelda(31,8);
      assert.deepEqual(await protocolo.evaluar('[ampliarBoton.hidden,formas.length,planoEditable().siguienteForma,fotoDelPlano().firma]'),[false,0,1,original]);
      await protocolo.evaluar("controlZona('cancelar-colocacion').click()");
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'),original);
      await arrastrarDesde('agregar-pista',31.5,8.5);
      await protocolo.evaluar("controlZona('ampliar-colocar').click()");
      const resultado = () => protocolo.evaluar('[salaActual.hoja,formas.map(p=>[p.id,p.x,p.y]),barraColocacion.hidden]');
      assert.deepEqual(await resultado(),[{ancho:34,alto:20},[['P1',31,6]],true]);
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.deepEqual(await resultado(),[{ancho:30,alto:20},[],true]);
      await protocolo.evaluar("controlZona('rehacer').click()");
      assert.deepEqual(await resultado(),[{ancho:34,alto:20},[['P1',31,6]],true]);
      const a = await puntoDiseno(32.5,7.5), b = await puntoDiseno(32.5,19.5);
      await ratonDiseno('mousePressed',a);
      await ratonDiseno('mouseMoved',b);
      await ratonDiseno('mouseReleased',b);
      assert.equal(await protocolo.evaluar('ampliarBoton.hidden'),false);
      await protocolo.evaluar('ampliarBoton.click()');
      assert.deepEqual(await resultado(),[{ancho:34,alto:22},[['P1',31,18]],true]);
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.deepEqual(await resultado(),[{ancho:34,alto:20},[['P1',31,6]],true]);
    });

    await t.test('hoja: el papel termina en las cuatro esquinas y el exterior no admite piezas', async () => {
      await iniciarDiseno();
      assert.deepEqual(await hojaEncuadrada(), Array(6).fill(true));
      assert.deepEqual(await protocolo.evaluar(`[controlZona('tamano-hoja').textContent, controlZona('cota-ancho').textContent,
        controlZona('cota-alto').textContent, getComputedStyle(controlZona('panel-nivel')).backgroundImage,
        getComputedStyle(document.querySelector('.papel-hoja')).fill !== getComputedStyle(controlZona('panel-nivel')).backgroundColor]`),
        ['30 × 20 celdas','30','20','none',true]);
      for (const [x,y] of [[.5,1.5],[31.5,1.5],[1.5,-.5],[1.5,20.5]]) {
        assert.equal((await arrastrarDesde('agregar-butaca',x,y))[0],true);
      }
      assert.equal(await protocolo.evaluar('butacas.length'),0);
      for (const [x,y] of [[1,0],[30,0],[30,19],[1,19]]) {
        assert.equal((await arrastrarDesde('agregar-butaca',x+.5,y+.5))[0],false);
      }
      assert.deepEqual(await protocolo.evaluar('butacas.map(b=>[b.x,b.y])'),[[1,0],[30,0],[30,19],[1,19]]);
      await protocolo.evaluar("controlZona('vista-editor').click()");
      assert.equal(await protocolo.evaluar('getComputedStyle(hojaEditor).display'),'none');
    });

    await t.test('hoja: refleja las dimensiones confirmadas, el rechazo y el historial de bandas', async () => {
      await iniciarDiseno();
      const tamano = () => protocolo.evaluar(`[superficieHoja.width.baseVal.value/PASO,superficieHoja.height.baseVal.value/PASO,
        controlZona('tamano-hoja').textContent, butacas.length]`);
      await arrastrarDesde('agregar-butaca',20.5,9.5);
      await protocolo.evaluar("controlZona('ancho-lienzo').value='12'; controlZona('aplicar-ancho-lienzo').click()");
      assert.deepEqual(await tamano(),[30,20,'30 × 20 celdas',1]);
      await protocolo.evaluar(`controlZona('ancho-lienzo').value='40'; controlZona('aplicar-ancho-lienzo').click();
        controlZona('agregar-espacio').click()`);
      assert.deepEqual(await tamano(),[40,24,'40 × 24 celdas',1]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
      await protocolo.evaluar("controlZona('deshacer').click(); controlZona('deshacer').click()");
      assert.deepEqual(await tamano(),[30,20,'30 × 20 celdas',1]);
      await protocolo.evaluar("controlZona('rehacer').click()");
      assert.deepEqual(await tamano(),[40,20,'40 × 20 celdas',1]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
    });

    const medidasHoja = () => protocolo.evaluar(`[salaActual.hoja.ancho,salaActual.hoja.alto,
      anchoHoja.valueAsNumber,altoHoja.valueAsNumber,butacasVisibles().map(b=>[b.id,b.x,b.y])]`);
    const proponerHoja = (ancho,alto) => protocolo.evaluar(`anchoHoja.value=${ancho}; altoHoja.value=${alto};
      altoHoja.dispatchEvent(new Event('input')); [botonAplicarHoja.disabled,controlZona('aviso-hoja').textContent]`);

    // Coordenadas de pantalla de los agarres visibles, sin leer la logica del gesto.
    const agarreHoja = (lado, dx=0, dy=0) => protocolo.evaluar(`(() => {
      const g = document.querySelector('#tiradores-hoja [data-lado="${lado}"]');
      const r = g.querySelector('rect:not(.toque-hoja)').getBoundingClientRect();
      const x = r.left + r.width/2, y = r.top + r.height/2;
      if (!r.width || !g.contains(document.elementFromPoint(x,y))) throw Error('No se puede agarrar ' + g.dataset.lado);
      const paso = document.querySelector('.papel-hoja').getBoundingClientRect().width / salaActual.hoja.ancho;
      return [{x,y},{x:x+${dx}*paso, y:y+${dy}*paso}];
    })()`);
    const arrastrarHoja = async (lado, dx, dy) => {
      const [inicio, fin] = await agarreHoja(lado,dx,dy);
      await ratonDiseno('mousePressed',inicio);
      await ratonDiseno('mouseMoved',fin);
      return fin;
    };
    const estadoHoja = () => protocolo.evaluar(`[fotoDelPlano().firma,[...piezasActivas],bandaActiva,
      historiales[tipoActual].tieneCambios(),punteros.size,!!arrastreTirador,
      lecturaHoja.hidden, getComputedStyle(propuestaHoja).display]`);

    await t.test('tiradores de hoja: cada eje, esquina, vista previa, historial y tamano confirmado', async () => {
      await iniciarDiseno();
      for (const [lado,dx,dy,w,h] of [['ancho',3,2,33,20],['alto',-4,-2,33,18],['ambos',-6,4,27,22]]) {
        const antes = await medidasHoja();
        const firma = await protocolo.evaluar('fotoDelPlano().firma');
        const fin = await arrastrarHoja(lado,dx,dy);
        assert.deepEqual(await medidasHoja(),antes);
        assert.equal(await protocolo.evaluar('fotoDelPlano().firma'),firma);
        assert.deepEqual(await protocolo.evaluar(`[lecturaHoja.hidden,lecturaHoja.textContent,
          propuestaHoja.lastElementChild.width.baseVal.value/PASO, propuestaHoja.lastElementChild.height.baseVal.value/PASO,
          svg.classList.contains('recorte-invalido')]`),[false,w+' × '+h+' celdas',w,h,false]);
        await ratonDiseno('mouseReleased',fin);
        assert.deepEqual(await medidasHoja(),[w,h,w,h,[]]);
        assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
        assert.deepEqual((await estadoHoja()).slice(-4),[0,false,true,'none']);
      }
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.deepEqual(await medidasHoja(),[33,18,33,18,[]]);
      await protocolo.evaluar("controlZona('rehacer').click()");
      assert.deepEqual(await medidasHoja(),[27,22,27,22,[]]);
    });

    await t.test('tiradores de hoja: respetan las piezas y no consumen historial al rechazar o cancelar', async () => {
      await iniciarDiseno();
      await arrastrarDesde('agregar-butaca',26.5,17.5);
      const antes = await estadoHoja();
      const fin = await arrastrarHoja('ambos',-7,-6);
      assert.equal(await protocolo.evaluar("svg.classList.contains('recorte-invalido')"),true);
      assert.match(await protocolo.evaluar('lecturaHoja.textContent'),/26 × 18/);
      await ratonDiseno('mouseReleased',fin);
      assert.deepEqual(await estadoHoja(),antes);
      for (const accion of ['clic','Escape','captura','desenfoque']) {
        const p = await arrastrarHoja('ancho',accion==='clic'?0:2,0);
        if (accion==='Escape') await protocolo.tecla('Escape','Escape',27);
        if (accion==='captura') {
          await protocolo.evaluar('svg.releasePointerCapture(arrastreTirador.pointerId)');
          await ratonDiseno('mouseMoved',{x:p.x+4,y:p.y});
        }
        if (accion==='desenfoque') await protocolo.evaluar("window.dispatchEvent(new Event('blur'))");
        await ratonDiseno('mouseReleased',p);
        assert.deepEqual(await estadoHoja(),antes,accion);
      }
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.deepEqual(await medidasHoja(),[30,20,30,20,[]]);
    });

    await t.test('tiradores de hoja: zoom, topes y visibilidad por capa, herramienta y modo', async () => {
      await iniciarDiseno();
      const visible = () => protocolo.evaluar("tiradoresHoja.getBoundingClientRect().width > 0");
      await protocolo.evaluar("document.querySelector('[data-capa-diseno=tiradores]').click()");
      assert.equal(await visible(),false);
      await protocolo.evaluar("document.querySelector('[data-capa-diseno=tiradores]').click(); controlZona('lazo-diseno').click()");
      assert.equal(await visible(),false);
      await protocolo.evaluar("controlZona('seleccionar-diseno').click(); controlZona('modo-zonas').click()");
      assert.equal(await visible(),false);
      await protocolo.evaluar("controlZona('modo-diseno').click(); escalar(.7,{x:31*PASO,y:20*PASO})");
      assert.equal(await visible(),true);
      assert.ok(await protocolo.evaluar('vista.w < vistaInicial.w'));
      const fin = await arrastrarHoja('ambos',-3,-4);
      await ratonDiseno('mouseReleased',fin);
      assert.deepEqual(await medidasHoja(),[27,16,27,16,[]]);
      const minimo = await arrastrarHoja('ambos',-26,-15);
      await ratonDiseno('mouseReleased',minimo);
      assert.deepEqual(await medidasHoja(),[5,5,5,5,[]]);
      await proponerHoja(290,260);
      await protocolo.evaluar('botonAplicarHoja.click()');
      const maximo = await arrastrarHoja('ambos',16,43);
      await ratonDiseno('mouseReleased',maximo);
      assert.deepEqual(await medidasHoja(),[300,300,300,300,[]]);
      await protocolo.evaluar("controlZona('vista-editor').click()");
      assert.equal(await visible(),false);
    });

    await t.test('hoja: formatos, medidas personalizadas, minimo seguro y un paso por cambio', async () => {
      await iniciarDiseno();
      assert.equal(await protocolo.evaluar('formatoHoja.value'),'30x20');
      for (const [w,h] of [[4,5],[5,301],[5.1,5]]) {
        assert.equal((await proponerHoja(w,h))[0],true);
        await protocolo.evaluar("controlZona('dimensiones-hoja').requestSubmit()");
        assert.deepEqual((await medidasHoja()).slice(0,2),[30,20]);
      }
      await protocolo.evaluar("formatoHoja.value='60x40';formatoHoja.dispatchEvent(new Event('change'))");
      assert.deepEqual(await medidasHoja(),[30,20,60,40,[]]);
      await protocolo.evaluar('botonAplicarHoja.click()');
      assert.deepEqual(await medidasHoja(),[60,40,60,40,[]]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
      assert.equal((await arrastrarDesde('agregar-butaca',54.5,35.5))[0],false);
      const lugares = (await medidasHoja())[4];
      assert.deepEqual(lugares.map(b=>b.slice(1)),[[54,35]]);
      assert.match((await proponerHoja(53,35))[1],/54 × 36/);
      assert.equal(await protocolo.evaluar('botonMinimoHoja.hidden'),false);
      await protocolo.evaluar("controlZona('dimensiones-hoja').requestSubmit(); botonMinimoHoja.click()");
      assert.deepEqual(await medidasHoja(),[60,40,54,36,lugares]);
      await protocolo.evaluar('botonAplicarHoja.click()');
      assert.deepEqual(await medidasHoja(),[54,36,54,36,lugares]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
      await protocolo.evaluar("controlZona('deshacer').click()");
      assert.deepEqual(await medidasHoja(),[60,40,60,40,lugares]);
      await protocolo.evaluar("controlZona('rehacer').click()");
      assert.deepEqual(await medidasHoja(),[54,36,54,36,lugares]);
    });

    await t.test('hoja: dos niveles guardados desde el segundo conservan medidas y lugares al recargar', async () => {
      await iniciarDiseno();
      await proponerHoja(5,5);
      await protocolo.evaluar('botonAplicarHoja.click()');
      assert.deepEqual(await medidasHoja(),[5,5,5,5,[]]);
      await arrastrarDesde('agregar-butaca',5.5,4.5);
      const primero = await medidasHoja();
      assert.equal(primero[4].length,1);
      await protocolo.evaluar("controlZona('nombre-nivel').value='Palcos'; controlZona('agregar-nivel').click()");
      await proponerHoja(77,42);
      await protocolo.evaluar("botonAplicarHoja.click(); controlZona('nombre-mapa').value='Hojas distintas'; controlZona('guardar-mapa').click()");
      assert.equal(await protocolo.evaluar('historiales[tipoActual].tieneCambios()'),false);
      await abrirEditor();
      await protocolo.evaluar("controlZona('modo-diseno').click(); redibujar('mapa:Hojas distintas')");
      assert.deepEqual(await medidasHoja(),primero);
      await protocolo.evaluar("controlZona('pestana-n2').click()");
      assert.deepEqual(await medidasHoja(),[77,42,77,42,[]]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
    });

    await t.test('hoja: la trama comparte la rejilla, el zoom y el desplazamiento sin editar el mapa', async () => {
      await iniciarDiseno();
      const firma = await protocolo.evaluar('fotoDelPlano().firma');
      const trama = () => protocolo.evaluar(`(() => {
        const x = rejillaHoja.x.baseVal.value + puntoHoja.cx.baseVal.value + 8*PASO;
        const y = puntoHoja.cy.baseVal.value + 4*PASO;
        const p = new DOMPoint(x,y).matrixTransform(svg.getScreenCTM());
        const c = celdaBajo({clientX:p.x,clientY:p.y});
        return [x/PASO,y/PASO,c.x,c.y,rejillaHoja.width.baseVal.value/PASO,
          rejillaHoja.height.baseVal.value/PASO,getComputedStyle(controlZona('medidas-hoja')).display !== 'none'];
      })()`);
      assert.deepEqual(await trama(),[9.5,4.5,9,4,1,1,true]);
      await protocolo.evaluar("controlZona('mas-editor').click(); vista.x+=PASO; aplicarVista()");
      assert.deepEqual(await trama(),[9.5,4.5,9,4,1,1,false]);
      await protocolo.evaluar("controlZona('ajustar-editor').click(); document.querySelector('[data-cuadricula=lineas]').click()");
      assert.deepEqual(await hojaEncuadrada(), Array(6).fill(true));
      assert.deepEqual(await protocolo.evaluar(`[getComputedStyle(puntoHoja).display, getComputedStyle(lineasHoja).display,
        lineasHoja.getBBox().width, lineasHoja.getBBox().height,controlZona('escala-editor').textContent]`),['none','inline',12,12,'100%']);
      await protocolo.evaluar("document.querySelector('[data-cuadricula=oculta]').click(); controlZona('mostrar-medidas').click()");
      assert.deepEqual(await protocolo.evaluar(`[getComputedStyle(controlZona('trama-hoja')).display,
        getComputedStyle(controlZona('medidas-hoja')).display, document.querySelector('.borde-hoja').getBoundingClientRect().width > 0,
        historiales[tipoActual].puedeDeshacer(),fotoDelPlano().firma]`),['none','none',true,false,firma]);
      await protocolo.evaluar("document.querySelector('[data-cuadricula=puntos]').click(); controlZona('mostrar-medidas').click()");
      assert.deepEqual(await trama(),[9.5,4.5,9,4,1,1,true]);
    });

    await t.test('diseno: arrastrar desde la biblioteca, cancelar y rechazar colisiones sin consumir IDs', async () => {
      await iniciarDiseno();
      assert.deepEqual(await arrastrarDesde('agregar-butaca',3.5,2.5), [false,0,0]);
      const estado = () => protocolo.evaluar('[butacas.map(b=>[b.id,b.x,b.y]), planoEditable().siguienteButaca]');
      assert.deepEqual(await estado(), [[['B1',3,2]],2]);
      assert.deepEqual(await arrastrarDesde('agregar-butaca',3.5,2.5), [true,2,1]);
      await arrastrarDesde('agregar-butaca',8.5,6.5,true);
      assert.deepEqual(await estado(), [[['B1',3,2]],2]);
      await protocolo.evaluar('controlZona("iman-diseno").click()');
      assert.deepEqual(await arrastrarDesde('agregar-butaca',8.5,4.5), [false,1,1]);
      assert.deepEqual(await estado(), [[['B1',3,2],['B2',8,3]],3]);
      await protocolo.evaluar('controlZona("deshacer").click()');
      assert.equal(await protocolo.evaluar('butacas.length'),1);
      await protocolo.evaluar('controlZona("rehacer").click()');
      assert.deepEqual(await estado(), [[['B1',3,2],['B2',8,3]],3]);
    });

    await t.test('diseno: el borde desplaza la vista ampliada hasta cancelar la insercion', async () => {
      await iniciarDiseno();
      const [inicio, borde, x] = await protocolo.evaluar(`(() => {
        controlZona('mas-editor').click();
        const b = controlZona('agregar-butaca').getBoundingClientRect();
        const r = svg.getBoundingClientRect();
        return [{x:b.left+b.width/2, y:b.top+b.height/2}, {x:r.right-5, y:r.top+r.height/2}, vista.x];
      })()`);
      const trasDosCuadros = () => protocolo.evaluar('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(vista.x))))');
      await ratonDiseno('mousePressed',inicio);
      await ratonDiseno('mouseMoved',borde);
      assert.ok(await trasDosCuadros() > x);
      await protocolo.tecla('Escape','Escape',27);
      const parada = await protocolo.evaluar('vista.x');
      assert.equal(await trasDosCuadros(), parada);
      await ratonDiseno('mouseReleased',borde);
      assert.equal(await protocolo.evaluar('butacas.length'),0);
    });

    await t.test('diseno: propiedades numericas, fijar, capas, paneles y atajos del portapapeles', async () => {
      await iniciarDiseno();
      await protocolo.evaluar(`
        controlZona('agregar-lados').click();
        controlZona('buscar-hueco').click();
        controlZona('pieza-x').value = 4; controlZona('pieza-y').value = 3;
        controlZona('pieza-giro').value = 90; controlZona('pieza-ancho').value = 3;
        controlZona('posicion-diseno').requestSubmit();
      `);
      const mesa = () => protocolo.evaluar('[mesas[0].x,mesas[0].y,mesas[0].giro,mesas[0].largo,mesas[0].cabeceras]');
      assert.deepEqual(await mesa(),[4,3,90,3,false]);
      await protocolo.evaluar(`
        controlZona('pieza-x').value = 30; controlZona('posicion-diseno').requestSubmit();
        controlZona('fijar-diseno').click();
        capaPiezas.querySelector('.pieza').focus();
      `);
      for (const tecla of [['ArrowRight','ArrowRight',39],['r','KeyR',82],['Delete','Delete',46],['c','KeyC',67,2]]) await protocolo.tecla(...tecla);
      assert.deepEqual(await mesa(),[4,3,90,3,false]);
      assert.equal(await protocolo.evaluar('controlZona("pieza-x").disabled'),true);
      await protocolo.tecla('v','KeyV',86,2);
      assert.deepEqual(await protocolo.evaluar('mesas.map(m=>[m.id,m.x,m.y,m.cabeceras])'),[['M1',4,3,false],['M2',7,3,false]]);
      await protocolo.evaluar(`
        document.querySelector('[data-capa-diseno=tiradores]').click();
        document.querySelector('[aria-controls=panel-bandas]').click();
      `);
      assert.deepEqual(await protocolo.evaluar('[getComputedStyle(capaTiradores).display, listaBandas.offsetWidth > 0, bibliotecaDiseno.offsetWidth]'), ['none',true,0]);
      await protocolo.evaluar(`
        document.querySelector('[aria-controls=grupo-mapa]').click();
        controlZona('nombre-mapa').focus();
      `);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'nombre-mapa');
      await protocolo.evaluar(`controlZona('modo-zonas').click(); controlZona('modo-diseno').click();
        controlZona('nombre-nivel').value='Balcón';
        controlZona('agregar-nivel').click();`);
      assert.deepEqual(await protocolo.evaluar('[salaActual.nivel,posicionesFijas.size,!!portapiezas,piezasActivas.size]'),['n2',0,false,0]);
    });

    await t.test('diseno: serie atomica, lazo, alineacion, distribucion y menu sobre el plano', async () => {
      await iniciarDiseno();
      await protocolo.evaluar(`
        controlZona('agregar-butaca').click(); controlZona('buscar-hueco').click(); controlZona('serie-diseno').click();
        controlZona('serie-copias').value = 15; controlZona('form-serie').requestSubmit();
      `);
      assert.deepEqual(await protocolo.evaluar('[butacas.length,controlZona("error-serie").hidden]'),[1,false]);
      await protocolo.evaluar(`controlZona('serie-copias').value=2; controlZona('form-serie').requestSubmit();
        controlZona('deshacer').click();`);
      assert.equal(await protocolo.evaluar('butacas.length'),1);
      await protocolo.evaluar(`controlZona('rehacer').click(); marcarActiva('B3');
        controlZona('pieza-x').value=9; controlZona('pieza-y').value=3; controlZona('posicion-diseno').requestSubmit();
        controlZona('lazo-diseno').click();`);
      const inicio = await puntoDiseno(.8,-.1);
      await ratonDiseno('mousePressed',inicio);
      for (const p of [[11,-.1],[11,5],[.8,5],[.8,-.1]]) await ratonDiseno('mouseMoved',await puntoDiseno(...p));
      await ratonDiseno('mouseReleased',inicio);
      assert.deepEqual(await protocolo.evaluar('[...piezasActivas]'),['B1','B2','B3']);
      await protocolo.evaluar(`document.querySelector('[data-orden=y]').click(); document.querySelector('[data-repartir=x]').click();
        controlZona('seleccionar-diseno').click(); controlZona('copiar-diseno').click();`);
      assert.deepEqual(await protocolo.evaluar('butacas.map(b=>[b.x,b.y])'),[[1,0],[5,0],[9,0]]);
      const destino = await puntoDiseno(4.5,6.5);
      await ratonDiseno('mousePressed',destino,'right');
      await ratonDiseno('mouseReleased',destino,'right');
      assert.equal(await protocolo.evaluar('menuDiseno.hidden'),false);
      await protocolo.evaluar('document.querySelector("[data-menu=pegar]").click()');
      assert.deepEqual(await protocolo.evaluar('butacas.slice(3).map(b=>[b.x,b.y])'),[[4,6],[8,6],[12,6]]);
    });

    await t.test('diseno: asistente de filas en curva, diagonal y recta con etiquetas oficiales y rechazo sin cambios', async () => {
      await iniciarDiseno();
      await protocolo.evaluar(`(() => {
        const original=window.confirm; window.confirm=()=>true;
        try { controlZona('modo-numeracion').value='oficial'; controlZona('modo-numeracion').dispatchEvent(new Event('change')); }
        finally {window.confirm=original;}
        controlZona('crear-filas').click(); controlZona('filas-forma').value='arco'; prepararFilas();
        controlZona('filas-inicio').value='Z'; controlZona('filas-numero').value='01';
        controlZona('form-filas').requestSubmit();
      })()`);
      assert.equal(await protocolo.evaluar('controlZona("error-filas").textContent'),'');
      assert.equal(await protocolo.evaluar('!!controlZona("filas-zona").querySelector("[value=mesas]")'),false);
      assert.deepEqual(await protocolo.evaluar('conservarEscenaGenerada(() => validarMapa(mapaDesdePlano("Filas",planoEditable(),null)).errores || [])'), []);
      assert.deepEqual(await protocolo.evaluar('[controlZona("asistente-diseno").open, butacas.length, butacas[0]?.fila, butacas.at(-1)?.fila, butacas[0]?.numero, bloquesFilas[0]?.geometria.tipo]'),[false,10,'Z','AA','01','arco']);
      await protocolo.evaluar('controlZona("fijar-diseno").click()');
      assert.equal(await protocolo.evaluar('controlZona("geometria-x").disabled'),true);
      const antes = await protocolo.evaluar('fotoDelPlano().firma');
      await protocolo.evaluar(`controlZona('crear-filas').click(); controlZona('form-filas').requestSubmit()`);
      assert.match(await protocolo.evaluar('controlZona("error-filas").textContent'),/etiqueta/);
      assert.equal(await protocolo.evaluar('fotoDelPlano().firma'),antes);
      await protocolo.evaluar(`controlZona('cancelar-filas').click(); controlZona('deshacer').click()`);
      assert.equal(await protocolo.evaluar('butacas.length'),0);
      assert.equal(await protocolo.evaluar('posicionesFijas.size'),0);
      for (const forma of ['diagonal','recta']) {
        await protocolo.evaluar(`controlZona('crear-filas').click(); controlZona('filas-forma').value='${forma}'; prepararFilas();
          controlZona('filas-paso').value=1.5; controlZona('filas-distancia').value=1.5; controlZona('form-filas').requestSubmit()`);
        assert.deepEqual(await protocolo.evaluar('[butacas.length, bloquesFilas[0]?.giro]'),[10,forma === 'diagonal' ? 30 : 0]);
        await protocolo.evaluar(`controlZona('deshacer').click()`);
      }
      await protocolo.enviar('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      await protocolo.evaluar(`controlZona('crear-filas').click()`);
      assert.equal(await protocolo.evaluar('document.documentElement.scrollWidth <= innerWidth && controlZona("asistente-diseno").scrollWidth <= controlZona("asistente-diseno").clientWidth'),true);
    });

    // Punteros del navegador, incluida la captura real al salir del elemento inicial.
    const emularPantalla = async (width, height, tactil = true) => {
      await protocolo.enviar('Emulation.setTouchEmulationEnabled', {enabled:tactil, maxTouchPoints:5});
      await protocolo.enviar('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:tactil});
      await protocolo.evaluar('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    };
    const centroTactil = selector => protocolo.evaluar(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const objetivo = el.closest('.butaca') || el;
      if (!r.width || !objetivo.contains(document.elementFromPoint(x,y))) throw Error('Control oculto ' + el.outerHTML.slice(0,100));
      return {x,y};
    })()`);
    // Separar los gestos en el reloj de entrada de Chrome. Un arrastre instantaneo
    // se interpreta como lanzamiento y el siguiente toque solo frena la inercia.
    let instante = Date.now() / 1000 - 60;
    const dedo = (type,...puntos) => {
      instante += type === 'touchStart' ? .4 : .12;
      return protocolo.enviar('Input.dispatchTouchEvent', {
        type, timestamp:instante, touchPoints:puntos.map((p,i) => ({...p, id:i+1})),
      });
    };
    const tocar = async selector => {
      await dedo('touchStart', await centroTactil(selector));
      await dedo('touchEnd');
      await protocolo.evaluar('new Promise(r => requestAnimationFrame(() => r(true)))');
    };
    const deslizar = async (a,b,cancelar=false) => {
      await dedo('touchStart',a);
      await dedo('touchMove',b);
      await dedo(cancelar ? 'touchCancel' : 'touchEnd');
      await protocolo.evaluar('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    };
    const lugarTactil = id => '.butaca[data-id="' + id + '"] .toque';
    const iniciarTactil = async (ancho=390,alto=844) => {
      await emularPantalla(1280,800,false);
      await abrirEditor();
      await emularPantalla(ancho,alto);
    };
    await t.test('tiradores de hoja tactiles: pellizco y cancelacion descartan la propuesta, soltar confirma', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      await protocolo.evaluar("redibujar('mapa-en-blanco')");
      const previo = await estadoHoja();
      const [a,b] = await agarreHoja('ambos',-6,-3);
      await deslizar(a,b,true);
      assert.deepEqual(await estadoHoja(),previo);
      await dedo('touchStart',a);
      await dedo('touchMove',b);
      assert.equal(await protocolo.evaluar('lecturaHoja.textContent'),'24 × 17 celdas');
      const segundo = {x:b.x-100,y:b.y-40};
      await dedo('touchStart',b,segundo);
      await dedo('touchMove',b,{x:segundo.x-40,y:segundo.y});
      await dedo('touchEnd');
      assert.deepEqual(await estadoHoja(),previo);
      await tocar('#ajustar-editor');
      await deslizar(a,b);
      assert.deepEqual(await medidasHoja(),[24,17,24,17,[]]);
      assert.deepEqual(await hojaEncuadrada(),Array(6).fill(true));
      await tocar('[data-gesto=mover]');
      assert.equal(await protocolo.evaluar('tiradoresHoja.getBoundingClientRect().width'),0);
    });

    await t.test('tiradores de hoja: la esquina sigue accesible en horizontal y el cambio pertenece al nivel visible', async () => {
      await iniciarTactil(568,320);
      await tocar('#modo-diseno');
      await protocolo.evaluar(`redibujar('mapa-en-blanco'); controlZona('nombre-nivel').value='Balcón';
        controlZona('agregar-nivel').click(); reencuadrar()`);
      const [a,b] = await agarreHoja('ambos',-9,-8);
      await agarreHoja('alto');
      assert.equal(await protocolo.evaluar(`(() => {
        const r = tiradoresHoja.lastElementChild.querySelector('rect:not(.toque-hoja)').getBoundingClientRect();
        return r.bottom <= svg.getBoundingClientRect().bottom;
      })()`),true);
      await deslizar(a,b);
      assert.deepEqual(await medidasHoja(),[21,22,21,22,[]]);
      await tocar('#pestana-n1');
      assert.deepEqual(await medidasHoja(),[30,20,30,20,[]]);
      const [inicio,fin] = await agarreHoja('ancho',-10,0);
      await dedo('touchStart',inicio);
      await dedo('touchMove',fin);
      await protocolo.evaluar("controlZona('pestana-n2').click()");
      await dedo('touchEnd');
      assert.deepEqual(await medidasHoja(),[21,22,21,22,[]]);
      assert.deepEqual((await estadoHoja()).slice(-4),[0,false,true,'none']);
      await tocar('#pestana-n1');
      assert.deepEqual(await medidasHoja(),[30,20,30,20,[]]);
    });

    await t.test('hoja tactil: niveles, orientacion, trama adaptativa y encuadre', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      await protocolo.evaluar("redibujar('mapa-en-blanco'); controlZona('nombre-nivel').value='Balcón'; controlZona('agregar-nivel').click()");
      assert.equal(await protocolo.evaluar("controlZona('tamano-hoja').textContent"),'30 × 30 celdas');
      await tocar('#mas-editor');
      await tocar('#pestana-n1');
      await emularPantalla(844,390);
      await tocar('#pestana-n2');
      assert.equal(await protocolo.evaluar(`vista.w < vistaInicial.w && Math.abs(vista.w/vista.h-svg.clientWidth/svg.clientHeight)<.01`),true);
      await tocar('#ajustar-editor');
      assert.deepEqual(await hojaEncuadrada(), Array(6).fill(true));
      assert.equal(await protocolo.evaluar(`rejillaHoja.width.baseVal.value > PASO &&
        rejillaHoja.width.baseVal.value % PASO === 0 && puntoHoja.cx.baseVal.value % PASO === PASO/2`),true);
      await emularPantalla(390,844);
      await tocar('#pestana-n1');
      await tocar('#abrir-propiedades');
      await protocolo.evaluar("controlZona('grupo-hoja').scrollIntoView({block:'center'})");
      await tocar('[data-cuadricula=lineas]');
      assert.equal(await protocolo.evaluar('hojaEditor.dataset.cuadriculaActiva'),'lineas');
      await proponerHoja(33,24);
      await tocar('#aplicar-hoja');
      assert.deepEqual(await medidasHoja(),[33,24,33,24,[]]);
      await protocolo.tecla('Escape','Escape',27);
      assert.deepEqual(await hojaEncuadrada(), Array(6).fill(true));
      assert.equal(await protocolo.evaluar("controlZona('tamano-hoja').textContent"),'33 × 24 celdas');
      await emularPantalla(1280,800,false);
    });

    await t.test('tactil: paneles, foco, orientacion, controles y retorno al escritorio', async () => {
      await iniciarTactil();
      const cabe = () => protocolo.evaluar(`(() => {
        const barra = barraTactil.getBoundingClientRect(), plano = svg.getBoundingClientRect();
        return [document.documentElement.scrollWidth <= innerWidth, barra.bottom <= innerHeight + 1,
          plano.height > 90, plano.bottom <= barra.top, [...barraTactil.querySelectorAll('button:not([hidden])')]
            .every(b => b.offsetHeight >= 44 && b.offsetWidth >= 44)];
      })()`);
      for (const [w,h] of [[390,844],[320,568],[568,320],[844,390],[1024,768],[768,1024]]) {
        await emularPantalla(w,h);
        assert.deepEqual(await cabe(),[true,true,true,true,true], w + 'x' + h);
      }
      const nombres = async () => (await protocolo.enviar('Accessibility.getFullAXTree')).nodes
        .filter(n => !n.ignored && n.role.value === 'button').map(n => n.name.value);
      const barra = await nombres();
      for (const nombre of ['Elegir','Sumar','Restar','Mover','Asignar']) assert.ok(barra.includes(nombre),nombre);
      assert.equal(barra.includes('Cerrar herramientas'),false);
      await tocar('#abrir-herramientas');
      assert.ok((await nombres()).includes('Cerrar herramientas'));
      assert.deepEqual(await protocolo.evaluar(`[botonHerramientas.ariaExpanded,document.activeElement.getAttribute('aria-label')]`),['true','Cerrar herramientas']);
      await protocolo.tecla('Escape','Escape',27);
      assert.equal(await protocolo.evaluar('document.activeElement.id'),'abrir-herramientas');
      await tocar('#abrir-herramientas');
      await tocar('#zonas-origen [data-zona=luneta]');
      assert.deepEqual(await protocolo.evaluar('[panelTactil, lugaresEditor.size, controlZona("cuenta-tactil").textContent]'),[null,36,'36']);
      await tocar('#abrir-propiedades');
      assert.ok(await protocolo.evaluar('controlZona("limpiar-lugares").offsetHeight <= 48'));
      await tocar('#editar-boletos');
      await emularPantalla(844,390);
      assert.equal(await protocolo.evaluar('panelTactil.panel.id'),'lateral-configuracion');
      await tocar('#lateral-configuracion .cabecera-panel button');
      assert.deepEqual(await cabe(),[true,true,true,true,true]);
      await emularPantalla(1440,800,false);
      assert.deepEqual(await protocolo.evaluar('[barraTactil.offsetHeight,controlZona("catalogo-editor").offsetWidth>0,controlZona("inspector-editor").offsetWidth>0, lugaresEditor.size]'),[0,true,true,36]);
    });

    await t.test('tactil: sumar y restar por toque y area, cancelar sin modificar compra ni plano', async () => {
      await iniciarTactil();
      const firma = await protocolo.evaluar('fotoDelPlano().firma');
      const ids = () => protocolo.evaluar('[...lugaresEditor].sort()');
      const centro = id => centroTactil(lugarTactil('luneta-' + id));
      await tocar(lugarTactil('luneta-A1'));
      await tocar('[data-gesto=sumar]');
      await tocar(lugarTactil('luneta-A1'));
      await deslizar(await centro('B1'),await centro('C2'));
      assert.deepEqual(await ids(),['luneta-A1','luneta-B1','luneta-B2','luneta-C1','luneta-C2']);
      await tocar('[data-gesto=restar]');
      assert.equal(await protocolo.evaluar('gestoTactil'),'restar');
      await tocar(lugarTactil('luneta-A2'));
      await deslizar(await centro('B2'),await centro('C2'));
      assert.deepEqual(await ids(),['luneta-A1','luneta-B1','luneta-C1']);
      await deslizar(await centro('A1'),await centro('C2'),true);
      await tocar('[data-gesto=mover]');
      await tocar(lugarTactil('luneta-A1'));
      assert.deepEqual(await ids(),['luneta-A1','luneta-B1','luneta-C1']);
      assert.deepEqual(await protocolo.evaluar('[punteros.size,arrastre,[...elegidas],fotoDelPlano().firma]'),[0,null,['luneta-A1'],firma]);
    });

    await t.test('tactil: pellizco cancela el area, acerca y permite desplazar sin seleccionar', async () => {
      await iniciarTactil();
      const desde = await centroTactil(lugarTactil('luneta-A1'));
      const a = await centroTactil(lugarTactil('luneta-C3'));
      const b = await centroTactil(lugarTactil('luneta-C8'));
      await dedo('touchStart',desde);
      await dedo('touchMove',a);
      assert.equal(await protocolo.evaluar('!!arrastre?.area?.hasta'),true);
      await dedo('touchStart',a,b);
      await dedo('touchMove',{x:a.x-35,y:a.y},{x:b.x+60,y:b.y});
      await dedo('touchEnd');
      assert.deepEqual(await protocolo.evaluar('[vista.w < vistaInicial.w, lugaresEditor.size, punteros.size]'),[true,0,0]);
      await tocar('[data-gesto=mover]');
      const x = await protocolo.evaluar('vista.x');
      await deslizar({x:200,y:400},{x:130,y:400});
      assert.ok(await protocolo.evaluar('vista.x') > x);
      await emularPantalla(844,390);
      assert.deepEqual(await protocolo.evaluar('[vista.w < vistaInicial.w, lugaresEditor.size, [...elegidas]]'),[true,0,['luneta-A1']]);
    });

    await t.test('tactil: seleccionar varias piezas, pellizcar sobre pieza o tirador y cancelar un arrastre', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      const firma = await protocolo.evaluar('fotoDelPlano().firma');
      const pieza = id => '.pieza[data-pieza=' + id + ']';
      await tocar(pieza('M1'));
      await tocar('[data-gesto=sumar]');
      await tocar(pieza('M2'));
      await tocar('[data-gesto=elegir]');
      const estado = () => protocolo.evaluar('[[...piezasActivas],punteros.size,!!arrastreTirador,!!arrastreMesa, fotoDelPlano().firma]');
      const original = [['M1','M2'],0,false,false,firma];
      assert.deepEqual(await estado(),original);
      for (const selector of [pieza('M3'),'[data-tirador]']) {
        const a = await centroTactil(selector);
        const b = {x:a.x-90, y:a.y};
        await dedo('touchStart',a);
        if (selector === '[data-tirador]') assert.equal(await protocolo.evaluar('!!arrastreTirador'),true);
        await dedo('touchStart',a,b);
        await dedo('touchMove',{x:a.x,y:a.y+30},{x:b.x-45,y:b.y});
        await dedo('touchEnd');
        assert.deepEqual(await estado(),original);
        await tocar('#ajustar-editor');
      }
      const m = await centroTactil(pieza('M1'));
      await deslizar(m,{x:m.x,y:m.y+40},true);
      assert.deepEqual(await estado(),original);
      const tercera = await centroTactil(pieza('M3'));
      await deslizar(tercera,{x:tercera.x,y:tercera.y+40},true);
      assert.deepEqual(await estado(),original);
    });

    await t.test('tactil: asignar un boleto, simular y volver sin perder la seleccion de trabajo', async () => {
      await iniciarTactil();
      const firma = await protocolo.evaluar('fotoDelPlano().firma');
      await tocar(lugarTactil('luneta-A2'));
      await tocar('#abrir-propiedades');
      await tocar('#editar-boletos');
      await protocolo.evaluar("controlZona('asignar-boleto').scrollIntoView({block:'center'})");
      await tocar('#asignar-boleto');
      assert.deepEqual(await protocolo.evaluar('[panelTactil, borradorBoletos.asignaciones.has("luneta-A2")]'),[null,true]);
      await tocar('#vista-editor');
      await tocar(lugarTactil('luneta-A2'));
      assert.deepEqual(await protocolo.evaluar('[...cestaPrueba]'),['luneta-A2']);
      await tocar('#abrir-propiedades');
      assert.match(await protocolo.evaluar('controlZona("cuenta-prueba").textContent'),/VIP.*1 lugar/);
      await tocar('#volver-boletos');
      assert.deepEqual(await protocolo.evaluar('[probandoBoletos,panelTactil,[...lugaresEditor],[...elegidas],fotoDelPlano().firma]'),
        [false,null,['luneta-A2'],['luneta-A1'],firma]);
      await protocolo.evaluar('borradorBoletos.historial.marcarGuardado()');
    });

    await t.test('tactil: elegir estilo y activar números en el inspector', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      await tocar('#abrir-propiedades');
      await protocolo.evaluar("controlZona('grupo-asientos').scrollIntoView({block:'center'})");
      await tocar('[data-estilo-asiento=clasico]');
      await tocar('#butacas-numeradas');
      assert.deepEqual(await protocolo.evaluar('[salaActual.estiloAsiento,!!document.querySelector(".clasico .numero-butaca")]'), ['clasico',true]);
      await emularPantalla(1280,800,false);
    });

    await t.test('colocacion tactil: tocar y soltar para colocar, segundo dedo o captura perdida para cancelar', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      await protocolo.evaluar("redibujar('mapa-en-blanco')");
      const elegir = async () => {
        await tocar('#abrir-herramientas');
        await tocar('#agregar-butaca');
        assert.deepEqual(await protocolo.evaluar('[panelTactil,!!insercionDiseno,butacas.length]'),[null,true,0]);
      };
      const a = await puntoDiseno(11.5,5.5), b = await puntoDiseno(15.5,8.5);
      await elegir();
      await dedo('touchStart',a);
      await dedo('touchStart',a,b);
      await dedo('touchEnd');
      assert.deepEqual(await protocolo.evaluar('[punteros.size,!!insercionDiseno,butacas.length]'),[0,false,0]);
      await elegir();
      await deslizar(a,b,true);
      await elegir();
      await deslizar(a,b);
      assert.deepEqual(await protocolo.evaluar('butacas.map(p=>[p.id,p.x,p.y])'),[['B1',15,8]]);
      await emularPantalla(1440,800,false);
    });

    await t.test('tactil: colocar una butaca, moverla y deshacer desde la cabecera', async () => {
      await iniciarTactil();
      await tocar('#modo-diseno');
      await protocolo.evaluar("redibujar('mapa-en-blanco')");
      await tocar('#abrir-herramientas');
      await tocar('#agregar-butaca');
      await tocar('#buscar-hueco');
      const posicion = () => protocolo.evaluar('[panelTactil===null,butacas.map(b=>[b.id,b.x,b.y])]');
      assert.deepEqual(await posicion(),[true,[['B1',1,0]]]);
      await deslizar(await centroTactil('.pieza[data-pieza=B1]'),await puntoDiseno(6.5,4.5));
      assert.deepEqual(await posicion(),[true,[['B1',6,4]]]);
      assert.equal(await protocolo.evaluar('controlZona("deshacer").disabled'),false);
      await tocar('#deshacer');
      assert.deepEqual(await posicion(),[true,[['B1',1,0]]]);
      await emularPantalla(1280,800,false);
    });

    assert.deepEqual(protocolo.excepciones, [], 'errores JavaScript en el navegador');
  } finally {
    protocolo?.socket.close();
    proceso.kill();
    await new Promise((resolver) => servidor.close(resolver));
    await rm(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
});
