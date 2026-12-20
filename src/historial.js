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
