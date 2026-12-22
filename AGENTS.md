# AGENTS.md

Guía para asistentes de IA (y personas) que trabajen en este proyecto.

**Si llegas de cero, en este orden:**

1. **[README.md](README.md)** — qué resuelve y por qué, el modelo de datos, la rejilla, las zonas y
   las bandas, el editor y la accesibilidad. Es la referencia del *comportamiento*.
2. **Este archivo**, de arriba abajo. *Cómo se trabaja en este proyecto* y *Cómo verificar un cambio*
   son el listón que se espera; *Reglas que no se deben romper* y *Trampas conocidas* son la memoria
   de los errores ya cometidos, y cada una dice «pasó» cuando viene de uno real.
3. **[CHANGELOG.md](CHANGELOG.md)**, las últimas entradas — por qué está el código como está.
4. ***Qué aguanta, medido*** y ***Pendiente***, al final de este archivo: dónde está el proyecto y qué
   es lo siguiente.

Y una advertencia que ahorra tiempo: **las pruebas comprueban también estos documentos** (que los
topes que citan sean los del código y que no nombren funciones que ya no existen), así que si
renombras algo o cambias una constante, el texto va en el mismo commit o la CI se queja.

## Qué es

Un selector de asientos: plano de butacas interactivo en SVG, **entregado como un solo archivo HTML**,
con fuentes separadas y un generador sin dependencias ni framework. Filas numeradas, mesas y zona general
conviven en el mismo plano. Tiene dos modos: **Previsualizar** (elegir butacas, como quien compra)
y **Editar plano** (mover, girar, alargar, agregar y eliminar mesas, editar las bandas de la
sala y bloquear butacas). Los diseños se guardan con nombre en el navegador o como archivos JSON. Hay salas mixtas, solo filas y solo mesas.

Es la capa visual con conector cliente: consulta disponibilidad y solicita reservas al anfitrión,
pero no implementa su servidor, pagos ni emisión de boletos. La ocupación de las plantillas
autónomas es un ejemplo escrito en el archivo, no disponibilidad comercial.

## Archivos

| Archivo | Contenido |
|---|---|
| `index.html` | Archivo autónomo generado para abrir directamente en el navegador. |
| `src/plantilla.html`, `src/estilos.css` | Estructura y estilos fuente. |
| `src/modelo.js` | Rejilla, geometría, generación de sala y colisiones. |
| `src/mapas.js` | Identidad física, revisiones, formato, validación, migración y catálogo. |
| `src/operaciones-plano.js` | Bandas, zonas, duplicación, selección y compatibilidad de mesas. |
| `src/historial.js` | Deshacer y rehacer, con límites de estados y texto retenido. |
| `src/eventos.js`, `src/exploracion.js` | Motor comercial puro y proyecciones y contornos del visor. |
| `src/dibujo.js`, `src/interfaz.js`, `src/editor.js`, `src/zonas-editor.js`, `src/boletos-editor.js`, `src/comercio-editor.js`, `src/vistas-editor.js`, `src/diseno-editor.js`, `src/tactil-editor.js`, `src/persistencia.js` | Fuentes con DOM, después de las seis partes puras. |
| `construir.mjs` | Genera `index.html` y comprueba que esté sincronizado con `--check`. |
| `src/conector.js`, `integracion/` | API de eventos y entrega generada con HTML/CSS/JS externos para CSP; no editar los archivos generados. |
| `docs/INTEGRACION_EVENTOS_SINTAQUILLA.md` | Snapshot comercial, API pública, transporte y trabajo pendiente de servidor. |
| `medir-render.mjs` | Medición local reproducible del plano de 18.720 butacas en Chrome o Edge; no bloquea la CI. |
| `medir-conector.mjs` | Medición del motor comercial y grupos con fuentes actuales o referencia Git; sin DOM ni red y sin umbrales de CI. |
| `medir-historial.mjs` | Conteo reproducible de texto retenido, con entrega actual o referencia Git; no mide heap. |
| `docs/CIERRE_AUDITORIA.md` | Correcciones trazables, evidencia, límites de la revisión y pendientes. |
| `pruebas.mjs` | Pruebas con `node:test` de la parte del script que no usa el DOM, y dos que vigilan que estos documentos sigan describiendo el código. |
| `pruebas-navegador.mjs` | Recorridos de la interfaz en Chrome o Edge: guardado, recarga, importación, grupo, teclado y accesibilidad. |
| `README.md` | Qué resuelve, modelo de datos, rejilla, accesibilidad, modo editor. |
| `docs/CONTRATO_LUGARES_SINTAQUILLA.md` | Contrato de diseño con Sin Taquilla: identidad, ubicación, tarifa, venta e historial. |
| `CHANGELOG.md` | Historial de cambios. |
| `.github/workflows/pruebas.yml` | Pruebas de lógica y navegador en cada PR. |
| `LICENSE`, `NOTICE` | MIT. El icono de butaca es de Material Icons (Apache 2.0). |

La carpeta `.claude/` (si existe) es de trabajo de Claude Code y no forma parte del proyecto.

## Cómo ejecutar y probar

- **Abrir:** `index.html` directamente en el navegador. Opcional: `python -m http.server 8000`.
- **Editar:** modificar `src/`, ejecutar `node construir.mjs` e incluir el `index.html` generado en
  el mismo commit. `node construir.mjs --check` debe pasar antes de probar.
- **Pruebas:** `node --test pruebas.mjs` (Node 18 o posterior) y
  `node --test pruebas-navegador.mjs` (Node 22 o posterior, Chrome o Edge). Deben pasar todas antes de
  hacer commit.
  Dos de ellas no prueban código sino **documentación**: que los topes que `README.md` y `AGENTS.md`
  citan sean los del código, y que no nombren nada que ya no exista. Si fallan, arregla el texto.
- **Integración continua:** `.github/workflows/pruebas.yml` comprueba el HTML generado y corre ambas
  suites en cada pull request y empujón a `main`. No necesita dependencias instaladas.
- **No hay** `package.json`, linter ni herramientas de compilación externas. No las añadas sin pedirlo.

## Cómo se trabaja en este proyecto

Un cambio, una rama, un pull request. El ritmo es siempre el mismo, y conviene seguirlo porque el
CHANGELOG y los mensajes de commit dependen de él.

1. **Rama** `claude/tema-en-dos-o-tres-palabras`, desde `main`. Nunca se trabaja en `main`.
2. **Se implementa y se verifica** (ver *Cómo verificar un cambio*). La verificación no es opcional
   en este proyecto: es lo que sustituye a los tipos, al linter y a la revisión de otra persona.
3. **Se actualizan los documentos** en el mismo commit: `README.md` si cambia el comportamiento,
   `AGENTS.md` si aparece una regla o una trampa nueva, y `CHANGELOG.md` siempre.
4. **Commit** con el cuerpo contando el problema, la decisión y **cómo se comprobó, con números**.
   Un commit por cambio; no se parte en migajas ni se mezclan dos temas.
5. **Pull request**, y se espera a que la CI esté en verde.
6. **Fusionar solo cuando quien mantiene el proyecto lo pide.** Abrir el PR no autoriza a fusionarlo.
7. Al fusionar: `--delete-branch`, y `git fetch --prune` en local.

### El CHANGELOG lleva un ritual

Mientras el cambio está sin fusionar, su entrada es:

```markdown
## Sin publicar — Título del cambio

Rama `claude/el-tema`.
```

Cuando **empieza el cambio siguiente**, esa entrada pasa a llevar su fecha, su número de PR y el
commit de la fusión, y la nueva se pone encima:

```markdown
## 2026-09-24 — PR #39: título del cambio

[PR #39](https://github.com/jonathancr29/selector-asientos/pull/39), fusionado en `main` con el
commit `ca35a43`.
```

Así el historial queda con una entrada fechada y trazable por cambio, y nunca hay dos «Sin
publicar».

## Cómo editar las fuentes y el archivo generado

Edita `src/`, no `index.html`: el generador sobrescribe este último. Las diecisiete fuentes JavaScript
se concatenan en un único `<script>` clásico, sin `import` ni `export`, para conservar el ámbito y
el orden de inicialización. `src/exploracion.js` termina en la marca «Fin de la parte sin DOM», que usa
`pruebas.mjs`. Ejecuta `node construir.mjs` después de cada cambio y confirma con `--check`.

Si una sustitución extensa requiere un guion de Node, hazla en la fuente apropiada y exige una
coincidencia exacta:

- **Un guion de Node que sustituye texto exacto y falla si no hay exactamente una coincidencia.**
  Así un cambio no se aplica dos veces ni en el sitio equivocado:

```js
const n = t.split(de).length - 1;
if (n !== 1) throw new Error(n + ' coincidencias');
t = t.replace(de, () => a);   // funcion, nunca cadena
```

- **`t.replace(de, () => a)` con una función, nunca con una cadena.** En una cadena de reemplazo,
  `$'` y `$&` son especiales y pueden duplicar medio archivo.
- **El guion se escribe con una herramienta de escritura de archivos, no con un `heredoc` del shell.**
  Las barras invertidas y los acentos graves se estropean por el camino: pasó tres veces en una sola
  sesión. Si el guion necesita una barra invertida, `String.fromCharCode(92)` evita el problema.
- Los guiones son de usar y tirar: van al directorio temporal de trabajo, no al repositorio.

## Cómo está organizado el script

El `<script>` generado une `src/modelo.js`, `src/mapas.js`, `src/operaciones-plano.js`,
`src/historial.js`, `src/eventos.js` y `src/exploracion.js` antes del DOM. Después une
`src/dibujo.js`, `src/interfaz.js`, `src/editor.js`, `src/zonas-editor.js`, `src/boletos-editor.js`, `src/comercio-editor.js`, `src/vistas-editor.js`, `src/diseno-editor.js`, `src/tactil-editor.js`, `src/persistencia.js` y `src/conector.js`,
en ese orden. Las funciones puras comparten ámbito clásico; los archivos separan responsabilidades,
sin importaciones en la aplicación. El generador y las mediciones se ejecutan en Node.
Dentro de cada fuente, las secciones están separadas por
comentarios `// ----`.

1. **Constantes:** `PASO` (12 unidades del viewBox por celda), `GLIFO`, `ANCHO_SALA` (14 columnas).
2. **Rejilla:** `rejillaDeBloques({ bloques, pasillos })` devuelve `ancho`, `bloques` y `columnas`. Es
   la **única fuente de verdad** de las columnas. `distribucionDePasillos` convierte las disposiciones
   con nombre de las plantillas ('ambos'...) para pasarlas a `rejillaDeBloques`;
   `distribucionDeSala` hace el camino inverso. `motivoDistribucion` y `leerDistribucion` validan y
   leen lo que se escribe en el editor. `repartirMesas` coloca mesas dentro de los bloques.
3. **Datos y tipos de sala:** `zonas` (índice de la sala generada), `ZONAS_POR_DEFECTO`, `usarZonas`,
   `zonaParaFilas`, `zonaDeMesasActual`, `zonaDeBanda` (zona efectiva de una banda), `butacas`,
   `muebles`, `TIPOS_DE_SALA` (pasillos y bandas de cada tipo), `altoDeBanda`, `agregarFilas`.
4. **Mesas:** `geometriaMesa({ largo, cabeceras, unLado, giro })` calcula huella, tablero y lugares,
   cada uno con `mira` (giro del icono hacia el tablero); `girar90` da el cuarto de vuelta.
   `ESTILOS` (lados, cruz, barra), `agregarMesa`, `mesasAutomaticas`. `generarPlano(tipo, plano)`
   apila las bandas y rellena `butacas`, `muebles` y `mesas`; la sala devuelta trae `bandas` (con
   `y`, `alto` y `nombre`), `alto` y `filas` (rango de filas de rejilla donde caben mesas).
   **Escenario:** `escenario` (pieza `{ x, y, ancho, alto }`), `centroDelEscenario`, `miraHaciaEscenario`,
   `miraDeFrente`, `giroHaciaEscenario`, `girarEscenario`, `cambiarTamanoEscenario`, `configDeEscenario`.
   **Bloques de filas:** `geometriaBloqueFilas`, `agregarBloqueFilas`, `huellaDe` (huella de cualquier
   pieza), `numerarFilas` (etiquetas por zona) y `letraDeFila`.
5. **Editor sin DOM:** `celdasOcupadas`, `motivoNoCabe`, `buscarHueco`, `colocarCerca`, `girarPieza`,
   `anclarTablero`, `cambiarLargo`, `alternarCabeceras`, `alternarUnLado`, `anclarPrimeraButaca`,
   `cambiarAncho`, `cambiarFilasBloque`, `buscarSitioLibre`, `primeraPiezaQueNoCabe`. Reciben y
   devuelven configuraciones de pieza (mesa `{ id, x, y, largo, cabeceras, unLado, giro }` o bloque
   `{ id, tipo: 'filas', x, y, ancho, filas, zona, giro, nombre? }`); nunca modifican la actual.
   **Bandas y columnas:** `planoDesdeSala`, `cambiarDistribucion`, `redimensionarBanda`, `moverBanda`, `eliminarBanda`, `agregarBanda`,
   `cambiarZonaBanda`, `zonaNueva`, `zonaNuevaParaBanda`, `agregarZona`, `editarZona`, `eliminarZona`, `usosDeZona`, `agregarVertical`, `cambiarAnchoVertical`, `agregarBandaEnVertical`,
   `renombrarBanda`, `duplicarBanda` y `duplicarPieza`. Devuelven un plano nuevo o `{ motivo }`.
   **Butacas sueltas y formas:** `agregarButacaSuelta`, `configDeButaca`, `agregarForma`,
   `configDeForma`, `cambiarTamanoForma` y `FORMAS`. `LISTAS_DE_PIEZAS` (lista, prefijo y contador de
   cada tipo), `listaDeId` y `nuevoIdDe`.
   **Lienzo y escenario opcional:** `cambiarAnchoLienzo`, `alternarGuias`, `agregarGuias`,
   `quitarEscenario`, `agregarEscenario` y `tieneAlto` (mesas y espacios guardan su alto).
   **Capas y subtítulos:** `capasDe` (orden de color), `bandaEnCelda` (selección por clic),
   `agregarSubtitulos` (muebles `subtitulo`), `copiarBloqueadas` y `sitioParaCopia`.
   **Árbol de bandas:** `disponerBandas` (coloca el árbol y devuelve bandas colocadas, regiones y error),
   `hojasDe`, `ubicar`, `idsDentro`, `copiarBandas`, `columnasDeBanda` y `reanclarPiezas`.
   **Varias piezas:** `piezasEnMarco` (la regla de la mitad), `cajaDePiezas`, `moverPiezas` (todo o
   nada), `duplicarPiezas` (conserva las distancias), `eliminarPiezas`, `aplicarConfigs` (transformar
   varias, con desplazamiento comun si hace falta), `piezaDeButaca`, `cambiarZonaDePiezas` y `marcarVentaDeMesas`.
   **Tiradores:** `tiradoresDeSala` (donde va cada agarre) y `redimensionarConTirador` (aplica el
   alto de la banda y el ancho de su vertical de una vez, o ninguno).
   **Areas:** `areaDeCeldas` (rectangulo con las esquinas en cualquier orden), `butacasEnArea`,
   `recorrerArea` (el recorrido comun), `asignarZonaEnArea`, `bloquearEnArea` y
   `mesasConZonasMezcladas`.
   **Bloqueos y mapas:** `idsBloqueadosPorBandas`, `alternarBloqueada`, `mapaDesdePlano`,
   `validarMapa`, `definicionDeMapa`, `registrarMapa`, `claveDeMapa`, `nombreDeArchivo`.
   **Validacion del mapa, por partes:** `motivoDeCabecera` (formato y version), `listaDeMapa` (el
   recorrido con id y repetidos), `listaOpcionalDeMapa`, y una por seccion: `columnasDeMapa`,
   `zonasDeMapa`, `bandasDeMapa`, `mesasDeMapa`, `bloquesDeMapa`, `formasDeMapa`,
   `butacasSueltasDeMapa`, `escenarioDeMapa` y `zonasDeAsientoDeMapa`.
6. **Selección sin DOM:** `elegidas` (un `Set` de ids) y `conciliarSeleccion`.
7. **Marca `// === Fin de la parte sin DOM`.** `pruebas.mjs` evalúa en Node todo lo anterior a
   esta línea.
8. **Render:** `dibujarMuebles` (con límites de banda en el editor), `dibujarButacas` (con
   `ponerMarca`), `dibujarPiezas`,
   `dibujarTodo`, y el panel de bandas: `dibujarBandas`, `aplicarBandas`.
9. **Zoom y desplazamiento:** mueven el `viewBox` (`vista`, `aplicarVista`, `escalar`), con rueda,
   punteros (arrastre y pellizco) y botones.
10. **Selección y teclado:** `alternar`, `moverFoco`, `asegurarVisible`, manejadores `focusin` y
    `keydown`.
11. **Modo editor:** `modo`, `mesaActiva`, `planos` (por tipo de sala), sombra de destino, arrastre, `regenerar`,
    `transformarMesa`, `agregarPiezaNueva` (con `agregarMesaNueva`, `agregarBloqueNuevo`,
    `agregarButacaNueva` y `agregarFormaNueva`), `eliminarMesa`, atajos (`ATAJOS`), `cambiarModo`,
    `herramienta` (mesas o bloquear), `cambiarHerramienta`, `alternarBloqueo`. `historiales` conserva
    las versiones de cada plano; `regenerar` registra el estado confirmado y actualiza el aviso de
    cambios pendientes. `restaurarEdicion` repone una versión sin registrarla de nuevo.
12. **Resumen y cambio de tipo de sala:** `actualizarResumen`, `actualizarAforo`, `redibujar`, y el
    selector de tipos, que se construye desde `TIPOS_DE_SALA` (`construirSelector`).
13. **Mapas guardados:** `leerAlmacen`, `escribirAlmacen` (`localStorage`), `guardarMapa`,
    `exportarMapa`, `importarMapa`, `eliminarMapa`, y la carga de mapas guardados al abrir.
14. **Evento conectado:** motor puro `resolverEventoDeMapa`, `conteosDeEvento`,
    `alternarLugarEvento`, `conciliarSeleccionEvento`, `solicitudDeSeleccionEvento`,
    `firmaDeEvento` y `motivoCambioDeEvento` en `src/eventos.js`; API y transporte en `src/conector.js`.

## Reglas que no se deben romper

- **Hoja del editor.** La superficie va de la columna 1 a `salaActual.hoja.ancho` y de la fila 0
  a `salaActual.hoja.alto - 1`. Usa `anchoUtil` y `sala.filas` al colocar piezas. Reserva
  `sala.ancho` y `sala.alto` para la distribución y las bandas. Cambiar la hoja conserva el
  origen, el escenario, los pasillos y el inventario. Solo se recorta el fondo de un lienzo
  con un espacio único sin guías ni zona. Valida la huella de piezas y regiones giradas.
  El margen de rótulos no es una celda útil. El patrón comparte
  `PASO` y el `viewBox` con las piezas. Al espaciar referencias, mantén los puntos en centros
  de celda y las líneas en bordes. La hoja no recibe eventos ni se muestra al comprar o simular.
  La presentación es temporal. Al volver a un piso restaura el zoom relativo al encuadre
  actual para que girar la pantalla no desplace los toques.
- **Tiradores de hoja.** Usa `arrastreTirador` con tipo `hoja` y deja las tres áreas de
  toque fuera del papel, a escala de pantalla. Calcula el desplazamiento en celdas desde
  el contacto inicial. La propuesta solo cambia el contorno, los agarres y el aviso.
  Al soltar vuelve a validar con `aplicarTamanoHoja`, igual que el formulario. Esc, un
  segundo dedo, la pérdida de captura y el cambio de nivel descartan la propuesta. Un
  reencuadre diferido de la ventana anterior no debe cancelar un gesto nuevo (pasó).

- **Editor táctil.** Reutiliza los dos laterales y sus controles. Antes de enfocar
  un destino oculto abre su panel. La barra compacta conserva los modificadores de gesto
  fuera del mapa, la compra y el historial. En un pellizco cancela también el tirador,
  además de la pieza y del área. Actualiza las coordenadas de cada dedo durante el arrastre
  y descarta el toque al quedar un dedo. Nunca confirmar al perder la captura. Comprueba
  estos casos con `Input.dispatchTouchEvent` en el navegador.

- **Diseño del recinto.** El lazo usa el centro de cada pieza. Las capas, el portapapeles
  y las posiciones fijas son transitorios. Fijar una pieza protege de cambios directos y
  es independiente de bloquear una butaca. Respeta Ctrl+C al escuchar el atajo C de cabeceras.
  Las sombras no consumen IDs. Al pegar usa la identidad de origen y las colisiones del
  destino. Valida la serie entera antes de registrar un paso de historial. Alinear y repartir
  exigen posiciones exactas, sin el desplazamiento de rescate de las transformaciones.
  El asistente asigna etiquetas iniciales solo en modo oficial y conserva la escena al probarlas.

- **Edición incremental.** Reconstruye `indiceEditor` al generar otra escena y descártalo en
  el visor. Sus listas apuntan a los objetos vigentes. El área conserva el orden del plano
  y comprueba las coordenadas exactas tras filtrar por altura. Al cambiar una zona en filas
  automáticas, renumera las dos zonas del nivel visible, incluidos los rótulos, y actualiza
  las confirmaciones del inventario. Si intervienen piezas, numeración oficial o vínculos
  afectados, conserva la regeneración completa. En ambos recorridos hay un paso por lote.
  Para comprobar todas las piezas, `primeraPiezaQueNoCabe` calcula una sola ocupación.
  Ignora solo la huella de la propia pieza al consultar el índice común. Las colisiones
  internas de filas libres se siguen comprobando aparte.

- **Capas y revisión visual.** `capaEditor`, `numerosEditor` y el realce son transitorios.
  Disponibilidad muestra el estado local. La simulación siempre usa boletos. El editor y la
  exportación comparten `problemasDeCatalogo`. Conserva el orden de errores al exportar.
  `revisionDeLugares` agrupa por nivel y zona, y mantiene cada grupo mixto entero. Cambiar
  de piso exige recuperar el lote por clave sobre los objetos regenerados. Elegir un aviso
  solo selecciona y encuadra. La confirmación explícita revisa los IDs y la zona del lote
  antes de registrar un solo cambio. Nunca confirmar otros lotes al revisar uno.
  Los contadores de errores y advertencias son de grupos físicos. Ambos impiden exportar
  el catálogo o congelar la revisión. Las recomendaciones de `revisionDeBoletos` se limitan
  a los lugares libres de todos los niveles sin categoría activa, salvo excluidos y accesos generales. Nunca bloquear el catálogo
  por el borrador comercial. Revalidar el candidato en cada salida y conservar las dos
  lecturas del destino al congelar. Usar `conservarEscenaGenerada` al validar y al
  previsualizar la numeración. Calcular esta última solo al desplegarla, incluidos los
  cambios indirectos de vecinos. Conservar las referencias del SVG, la compra y el historial.

- **Borrador de boletos por evento.** El inspector comparte `lugaresEditor` con zonas.
  `preverBoletos` y `asignarBoletos` operan por ID sobre los lugares libres del nivel visible.
  Cambiar de zona conserva los boletos. El archivo de trabajo y el historial del evento se
  mantienen fuera del plano y de `localStorage`. La simulación usa `cestaPrueba` y `cantidadesPrueba` y nunca
  modifica `elegidas`, conecta el evento ni solicita reservas. No aceptar estos borradores
  parciales como snapshots de venta ni tomar sus importes como autorización de cobro.
  `resumenComercial` comparte el aforo y los precios en centavos entre balance y simulación.
  No recortar grupos por exclusión u ocupación ni duplicar cupos entre niveles. Conservar
  las tarifas en pausa al excluir o pasar a general. Revalidar el cupo si cambia la geometría
  o la exclusión. Sustituir un tipo en uso requiere otra categoría activa y un único paso de
  historial para todas sus referencias. Conservar la lectura de borradores individuales v1.

- **Zonas y lugares.** `lugaresEditor` guarda solo IDs del nivel visible, separado de
  `elegidas`, de las piezas y de la selección para entidades físicas. Cambiar nivel, recinto,
  modo o herramienta y restaurar el historial vacían la selección de trabajo. El SVG refleja
  la selección sin ocultar ocupaciones o bloqueos. La celda sigue admitiendo clics en el
  centro aunque el foco de teclado deje sin relleno el rectángulo de toque (pasó).
  `preverZonaDeLugares` y `asignarZonaDeLugares` comparten reglas. Una operación confirmada
  ocupa un paso incluso si crea la zona. Solo confirma los IDs modificados. Una mesa partida,
  vínculo incompatible o etiqueta oficial duplicada impide aplicar el lote. Mantén opcional
  el color hexadecimal de zona para conservar la huella de mapas anteriores.

- **Acceso general conectado:** la versión 2 declara modalidad por zona. La cantidad vive en
  `cantidadesGenerales`, nunca en el mapa ni en `elegidas`. No fabricar IDs de butacas para
  reservas generales. Cupo se limita a inventario físicamente utilizable y no excluido;
  disponibilidad desconocida suspende compra. Cantidad inválida tras actualizar se suelta,
  no se recorta. Una reserva exitosa suelta la cantidad enviada aunque quede disponibilidad.
  Modalidad e identidad de zona permanecen fijas durante la sesión; recargar es explícito.
  Las zonas con grupos físicos siguen venta individual o completa, no general.

- **Estilo de asiento por nivel.** Solo las plantillas nuevas empiezan con
  `estiloAsiento` moderno. Al leer un mapa sin ese campo, `estiloDeNivel` resuelve amplio si
  tiene `siluetaAmplia` o `butacasNumeradas` activadas y clásico en los demás casos. Evita
  materializar el valor al validar o abrir, pues cambiaría la huella de revisiones congeladas.
  Cambiar el estilo en todos los pisos conserva la numeración de cada uno en un solo paso.
  `butacasNumeradas` usa la etiqueta vigente y conserva la forma. El texto permanece horizontal.
  Busca las marcas por clase y colócalas aparte del texto, dentro de la celda.
  El evento general oculta números y etiquetas individuales sin borrar los del inventario.
  Conserva área de clic, foco, selección y los iconos clásicos de niveles sin las opciones.

- **Realce de palcos:** zona y palco explorados son estado transitorio, independiente de compra.
  El contorno público sigue las butacas con esquinas suaves; los recuadros físicos solo aparecen
  en el editor. Una franja radial requiere varios grupos alrededor de un escenario finito;
  otras disposiciones conservan envolventes separadas, sin llenar el centro del recinto.
  Destacar un palco filtra encuadre y resumen, nunca habilitación, tarifas ni selección.
  Las divisiones punteadas del visor se dibujan una vez entre vecinos de la franja y se
  recortan contra ella. No interceptan clics ni atraviesan butacas para inventar una separación.
  Los rótulos breves del visor no renombran entidades físicas ni etiquetas accesibles.
  Se colocan hacia el exterior de las butacas; sin escenario usan una referencia superior.
  Las referencias de filas laterales requieren activación explícita por sector
  (`mostrarFilasEnVisor`), usan IDs y letras de filas físicas y no mezclan sectores o niveles.
  Nunca inferir la función por nombres como «Platea» o por los IDs de un teatro particular.

- **Explorar zonas no compra ni edita:** `zonaExplorada` es estado transitorio del visor, separado
  de `elegidas` y del mapa. El realce no intercepta clics; se calcula por filas, tramos y grupos,
  sin un rectángulo que rellene el centro de una herradura. Una zona en varios pisos conserva
  selección y permite elegir el nivel. El resumen comercial usa comprables del evento y suma
  todos los requeridos al mostrar precio de conjunto; sin evento no supone precio ni disponibilidad.
  Actualizar o perder disponibilidad refresca el resumen, y cambiar de recinto limpia la exploración.

- **Laterales conservan el centro:** `agregarLateral` amplía solo el nivel visible, conserva
  los IDs de bandas y lugares y materializa el escenario con sus medidas anteriores. Añadir
  por la izquierda traslada también piezas y regiones existentes; nunca cambia su pertenencia
  física ni genera lugares. Las bandas centrales conservan el ancho dentro de verticales.
  La ampliación izquierda cambia el origen común del dibujo en 7 columnas, una excepción
  deliberada al reanclaje por región de las operaciones habituales sobre bandas.
  No anidar divisiones dentro de verticales: el formato no lo admite. Los límites se rechazan
  antes de consumir IDs y las revisiones publicadas requieren borrador.
  `ladoRotulo` conserva el lado de las letras y guías al convertir una banda de borde
  en interior. Solo se guarda en bandas de filas o espacios y se valida al importar;
  sin esa referencia desaparecían al añadir ambos laterales (pasó en la revisión del PR #53).
- **Pestañas de niveles:** los botones se conservan por ID al actualizar los controles para
  mantener el foco. Flechas e Inicio/Fin solo mueven el foco; Enter/Espacio activan. Cambiar de
  piso conserva selección de compra, vista e historial, y no modifica la revisión física.

- **Entrega autónoma, sin dependencias.** `index.html` debe abrirse con doble clic. Las fuentes se
  unen con `construir.mjs`; el script de la aplicación no usa librerías, CDN ni módulos ES. Incluye
  siempre el HTML generado y pasa `node construir.mjs --check`.
- **Los datos mandan; el SVG se genera.** Nunca se guarda ni se lee estado del SVG. La selección es
  `elegidas` (ids) y las mesas editadas son `planos`: el DOM los refleja, no los contiene.
- **Nada del DOM antes de la marca «Fin de la parte sin DOM».** Si una función de esa parte usa
  `document`, `svg` o similares, las pruebas fallan al evaluarla en Node.
- **Las pruebas ven toda la parte sin DOM sin tener que apuntarla.** `pruebas.mjs` escanea las
  declaraciones de la columna 0 y las devuelve todas, así que una función nueva se puede probar sin
  tocar el arnés (antes había una lista de 103 nombres a mano y se olvidaba). A cambio, **una
  sentencia declara un solo nombre**: con `const a = 1, b = 2;` en la columna 0 el escaneo se
  quedaría con `a`, así que el arnés lo detecta y falla diciéndolo. Si mueves la marca o rompes el
  patrón, salta un aviso con el número de declaraciones encontradas en vez de fallar todo a ciegas.
- **Cada tipo de sala define sus pasillos y sus bandas.** Para una sala nueva, agrega una entrada a
  `TIPOS_DE_SALA`; el selector la muestra solo.
- **Toda columna sale de `rejillaDeBloques`.** Una butaca de fila va a `columnas[numero - 1]`, nunca a
  la columna `numero`.
- **Una mesa nunca queda partida por un pasillo**, ni en el reparto automático ni en el editor:
  `motivoNoCabe` lo decide con `esMesa` (sin `tipo`, o `tipo: 'redonda'`).
- **La zona se hereda de la banda:** cada banda colocada lleva su `zona` efectiva (`zonaDeBanda`: la
  suya y, en una zona de mesas sin zona propia, la de mesas) y la pasa a sus regiones. `zonaEnCelda`
  devuelve la de la banda **más profunda** que cubre una celda, y `generarPlano` resuelve con ella la
  zona de cada mesa, bloque y butaca suelta: manda la propia de la pieza, si no la heredada, si no
  `zonaParaFilas`. La pieza generada guarda `zonaEfectiva` (para mostrar) y `zona` solo si es propia
  (es lo que guardan `configDeMesa`, `configDeBloque` y `configDeButaca`): **nunca escribas la zona
  heredada en la configuración geométrica de la pieza**. Desde fase 3, la pertenencia inicial
  se materializa por lugar en el inventario y mover no la cambia. Lo que muestra la zona de una pieza usa
  `zonaEfectiva`, no `zona`.
- **Ninguna pieza con butacas se queda sin zona:** si no cae dentro de ninguna banda con zona,
  `fijarZonasSueltas` (que llama `regenerar`) le escribe la suya y el aviso lo dice. Si añades una
  forma de crear o mover piezas, no la saltes.
- **El tirador no aplica nada hasta soltar:** `arrastreTirador` guarda el gesto, `medidasDeTirador`
  traduce la celda bajo el puntero a medidas **ya topadas** (1…`ALTO_MAXIMO`, y dejando una columna a
  la última vertical), `dibujarFantasma` las enseña y `terminarArrastreTirador` llama una sola vez a
  `aplicarBandas`, que es quien revierte si algo deja de caber. Sin cambio de medidas, el gesto vale
  como clic y selecciona su banda. Los dos ayudantes reciben el gesto por parámetro porque al terminar
  `arrastreTirador` ya es `null` (pasó: se leía después de limpiarlo).
- **Solo se agarra lo que tiene medida propia:** la esquina, en las bandas con alto propio
  (`tieneAlto`); el ancho, solo si la banda está en una vertical **que no es la última** (la última
  ocupa el resto, así que su ancho se deduce). Una banda de filas no lleva tirador: su alto son sus
  filas.
- **Las dos operaciones por area comparten el recorrido:** `recorrerArea(lista, area, aplicar)` va
  butaca a butaca por el rectangulo, aparta las ocupadas y se queda con las que `aplicar` dice que
  cambiaron de verdad (devolviendo `true`). Lo demas es de cada una: el mapa de zonas o el conjunto
  de bloqueadas.
- **Las operaciones por area devuelven lo que pasó:** `asignarZonaEnArea` y `bloquearEnArea` dan
  `{ plano, cambiadas, ocupadas }` (y la primera, `mesas` con las mesas completas que quedan con dos
  zonas). Las **ocupadas nunca cambian**, ni de zona ni de bloqueo, y se devuelven para avisar. Pintar
  la zona que una butaca ya tiene no cuenta como cambio, y asignar la de siempre **borra** la entrada
  de `zonasDeAsiento`: el mapa no guarda lo que ya se hereda.
- **Con una herramienta de butacas, el arrastre es del rectángulo, no del plano:** `arrastre.area` lo
  marca en `pointerdown`, `pointermove` lo dibuja y sale antes de mover la vista, y `pointerup` lo
  aplica si hubo movimiento (si no, sigue siendo un clic sobre la butaca). El plano se mueve con la
  barra espaciadora (`espacioPulsado`), el botón central (`e.button === 1`) o dos dedos, y un segundo
  dedo cancela el área. Por eso, con estas herramientas la barra espaciadora **no** activa la butaca
  enfocada: se reserva para desplazar, y Enter es lo que aplica.
- **El área se borra al cambiar de modo o de herramienta** (`limpiarArea` en `cambiarModo` y
  `cambiarHerramienta`) y al mover el foco sin Mayús. Vive en su propia capa, `#area`, que
  `dibujarTodo` no toca.
- **Zona por asiento (`plano.zonasDeAsiento`):** se aplica en `generarPlano` **antes** de
  `numerarFilas`, así que su zona física determina `fila`, `numero` y `seccion`. Cada butaca guarda
  `zonaOriginal`; `planoDesdeSala` extrae las que difieren. Asignar la zona original quita la entrada
  (`asignarZonaAsiento`). Cuenta en `usosDeZona` y se copia al duplicar (`copiarZonasDeAsiento`).
  `zonasFisicasConfirmadas` guarda el valor revisado de cada asignación para el catálogo; las
  asignaciones heredadas sin esa confirmación no son publicables porque podían ser solo tarifa.
  La herramienta es `herramienta === 'zona'`; `conButacas()` agrupa las que trabajan sobre butacas.
- **Bandas y zonas físicas son independientes:** el panel de distribución modifica bandas,
  y el de zonas lista todo el catálogo. Renombrar banda no renombra zona. Agregar o eliminar banda
  no crea ni elimina zonas; agregar zona no crea espacio. La herencia se materializa al crear;
  mover conserva pertenencias y reasignar es explícito. No reintroducir precios en las zonas ni en el plano.
- **Venta agrupada:** los ayudantes históricos de mesas se conservan para mapas autónomos.
  Aunque no tengan controles en el editor, `marcarMesaCompleta`, `marcarTodasLasMesas`,
  `marcarMesasDeBanda` y `marcarVentaDeMesas` conservan sus pruebas y comparten `marcarVenta`.
  Los atajos que solo preparan casos de prueba viven en `pruebas.mjs`, fuera de la entrega.
  Un evento usa `alternarLugarEvento` y `conciliarSeleccionEvento`: mesas y palcos requieren
  todos sus lugares físicamente utilizables, sin recortar por exclusiones ni disponibilidad.
  Una selección parcial se suelta, nunca se completa automáticamente. El evento fija tarifas
  y modalidad. El servidor aún debe reservar atómicamente.
- **Conector de evento:** `eventoConectado` y sus datos no se guardan en el mapa ni localStorage.
  La revisión publicada y los IDs de evento permanecen fijos. Estado ausente significa desconocido.
  Al validar una respuesta se conservan los objetos generados y sus referencias al SVG, incluso
  cuando se rechaza. Un fallo de consulta suspende disponibilidad; una respuesta tardía no altera
  otra sesión ni una versión más reciente. La selección envía solo IDs opacos, nunca precio.
  La reserva pendiente lleva sesión e identidad de operación: solo bloquea otra reserva de esa
  sesión y su `finally` libera únicamente su propio token. Una reserva anterior bloqueaba un
  evento nuevo (pasó); liberar sin comparar identidad permitiría duplicar el POST de la nueva
  sesión. Cerrar el visor no confirma cancelación en servidor; el anfitrión conserva la clave.
  `prepararRecintoEvento` valida la revisión publicada y crea un token opaco con catálogo
  inmutable e índices privados. Cada carga crea otro token y cerrar lo descarta; no cachear
  mapas arbitrarios por nombre o huella. `actualizarEvento` valida el snapshot con ese recinto,
  sin generar geometría; el evaluador del anfitrión siempre valida el mapa que recibe.
  Los índices de mesas y grupos se reconstruyen al dibujar, después de aplicar el evento.
  Los índices del visor apuntan a los objetos vigentes, no a copias de disponibilidad;
  no conservarlos después de generar otro nivel ni cachear comercio en el catálogo físico.
- **Entrega con CSP:** `construir.mjs` genera también `integracion/index.html`, CSS y JS externos;
  `--check` comprueba las cuatro salidas. No introducir scripts/estilos inline en la entrega externa.
- **Una mesa redonda solo guarda sus lugares** (un número par de 2 a 16); el diámetro sale de
  `diametroRedonda` (los lugares entre cuatro, hacia arriba) y las sillas van por parejas en cada
  lado, sin esquinas (`ladosDeRedonda`, `geometriaMesaRedonda`). `cambiarLugaresRedonda` recibe pasos
  de ±1 que valen dos sillas. Su huella es cuadrada, así que
  todo lo demás (caber, arrastrar, duplicar, bandas) funciona sin casos especiales. `configDeMesa`
  guarda la forma que toque.
- **El ancho de la sala llega a 300 columnas:** `BLOQUES_MAXIMOS` (20), `BUTACAS_POR_BLOQUE` (60) y
  `ANCHO_MAXIMO` (300), que es tambien el tope del escenario (`ESCENARIO_ANCHO_MAXIMO`), porque un
  escenario tiene que poder cruzar la sala entera. Lo que **no** sube con ellos es lo que se coloca
  como pieza: `ANCHO_BLOQUE_MAXIMO` (40) y `FORMA_ANCHO_MAXIMO` (40) son de un bloque o una forma
  suelta, no de la sala. El ancho de bandas del lienzo lo topa `BUTACAS_POR_BLOQUE`, porque es un
  bloque unico. **El aforo sigue topado en `BUTACAS_MAXIMAS` (20.000)**: subir el ancho cambia la
  forma del recinto, no cuanta gente cabe.
- **El tope de acercamiento va en celdas, no en veces:** `VISTA_MINIMA` (`ANCHO_SALA * PASO`) es lo
  mas cerca que deja llegar `escalar`, y se topa con el encuadre si el recinto entero cabe en menos.
  **No lo ates a `vistaInicial`**: ese encuadre se estira a la proporcion del hueco del plano, asi
  que en un recinto alto es enormemente ancho y un tope relativo acerca cada vez menos (paso: con
  20.000 butacas el maximo dejaba 2,6 px por butaca, ilegible).
- **Las columnas son de toda la sala:** `plano.distribucion` (o la del mapa, o la de la plantilla).
  Nunca por banda: es lo que mantiene las filas alineadas. Al cambiarlas, `cambiarDistribucion`
  recoloca las mesas y `aplicarBandas` rechaza el cambio si alguna no cabe.
- **Las mesas pueden ir en cualquier hueco libre de la sala**, no solo en una zona de mesas.
- **Ningún cambio de bandas o columnas deja una pieza que no cabe:** `aplicarBandas` genera,
  comprueba con `primeraPiezaQueNoCabe` (mesas y bloques) y, si falla, vuelve al plano anterior.
- **Id estable, numeración con dos modos.** `id` no depende de la posición: la selección, las reservas y
  las bloqueadas usan solo el id. `fila`, `numero` y `seccion` se recalculan en `numerarFilas` por
  zona en modo automático, también para bloques girados. `numerarMesas` asigna el número visible
  por zona y posición; en modo oficial, `aplicarNumeracionOficial` repone las etiquetas del inventario.
  Nunca uses la etiqueta como clave. Los lugares retirados reciben otra identidad si se recrean.
- **Una mesa respeta los pasillos; un bloque de filas y el escenario no:** en un bloque, los pasillos
  son el espacio entre bloques.
- **Las bandas son un árbol:** la sala apila bandas; una `division` reparte su ancho en verticales, y
  cada vertical apila bandas de filas o mesas. Recorre siempre con `hojasDe` o `ubicar`, nunca con
  `sala.bandas` a secas, o te saltarás las bandas de dentro de las verticales.
- **Las piezas se recolocan con `reanclarPiezas`:** toda operación de bandas la llama. No desplaces
  piezas a mano por `y`: el anclaje por región es lo que las hace viajar también en horizontal.
- **Disposición siempre válida:** `disponerBandas` devuelve `error` si las verticales no caben;
  `aplicarBandas` y `validarMapa` lo comprueban antes de aceptar un cambio.
- **Duplicar da ids nuevos a todo:** banda, verticales, bandas interiores, mesas y bloques. Las
  bloqueadas se copian cambiando el prefijo del id (`F1-1-2` → `F2-1-2`); la ocupación nunca. El id
  de la copia es el valor del contador antes de llamar (`'banda' + plano.siguienteBanda`, `M` +
  `siguiente`, `F` + `siguienteBloque`): el DOM lo usa para seleccionarla después.
- **El nombre de una banda es solo un subtítulo:** la etiqueta de las butacas sigue saliendo de su
  zona. No uses `nombre` para numerar ni para etiquetar butacas.
- **Varias piezas, una sola banda:** `piezasActivas` es el conjunto de piezas seleccionadas y
  `mesaActiva` la **principal** (la última que se tocó), que es la que mandan los controles de una
  sola pieza y la que lleva el `tabindex`. Todo lo que pinta la selección (`dibujarPiezas`,
  `dibujarButacas`, `pintarActivas`) mira el conjunto, no `mesaActiva`. `marcarActivas` la reemplaza,
  `alternarPiezaActiva` es el Ctrl+clic y `aplicarMarco` la marquesina. El **escenario** no entra en
  el grupo (`piezasDelPlano` lo deja fuera): es único y no se duplica ni se elimina.
- **`focusin` no deshace el grupo:** si la pieza que recibe el foco ya está en `piezasActivas`, solo
  pasa a ser la principal. Si no, la selección se queda en ella (pasó: el foco del clic colapsaba lo
  que Ctrl+clic acababa de sumar).
- **Mover varias es todo o nada:** `moverPiezas` comprueba todas contra `celdasOcupadas(new Set(ids))`
  —las celdas del propio grupo no estorban, porque viajan juntas— y si una falla no mueve ninguna.
  `excluida` es lo que permite excluir un id o un conjunto.
- **Transformar varias pasa por `aplicarConfigs`:** el que llama calcula las configuraciones nuevas
  con las mismas funciones puras que una sola pieza (`TRANSFORMACIONES[accion].calcular`) y
  `aplicarConfigs` las escribe si caben. Si no caben donde están, prueba desplazar el **grupo entero**
  hasta dos celdas (`DESPLAZAMIENTOS_DE_GRUPO`, de menos a más) en vez de mover una sola, que
  desbarataría las distancias. Devuelve `{ plano, dx, dy }` o `{ motivo }`, y el motivo es el de
  quedarse en su sitio, que es el que explica algo. **Cada intento usa un mapa nuevo de celdas y
  añade la huella de cada pieza transformada antes de comprobar la siguiente**: excluir las huellas
  antiguas de todo el grupo sin añadir las nuevas permitió que dos mesas se solaparan al alargarlas.
- **Una acción de grupo solo se ofrece si todas la admiten** (`aplica(accion, pieza)` para cada una);
  el panel las desactiva y `ejecutarAccion` lo vuelve a comprobar.
- **Los textos de grupo van en femenino plural** (`HECHO_EN_GRUPO`): los de una sola pieza concuerdan
  con ella («girada», «alargado») y no sirven para varias.
- **Estados mixtos del panel:** con varias seleccionadas, `comun(valor)` devuelve el valor compartido
  o `undefined`; el selector de zona añade «— varias zonas —» (`mezcla`) y el de venta, «Venta
  mixta». Elegir una opción la aplica a todas. El nombre no se edita con varias: es de cada pieza.
- **Una sola banda seleccionada:** `bandaActiva` y la selección de piezas se excluyen
  (`marcarBandaActiva` y `marcarActivas` limpian la otra). Todo se vacía al cambiar de modo,
  herramienta o sala.
- **El escenario es una pieza, no una banda:** la banda `escenario` solo es la franja inicial. Todo lo
  que depende de «hacia dónde está el escenario» (mira de las filas de banda, qué bloques miran de
  frente, orden de las letras) se calcula desde `escenario` en `generarPlano` y `numerarFilas`.
  Nunca supongas que está arriba.
- **El escenario puede no existir:** `plano.escenario === null` → `escenario.ausente`. Sin campo
  (`undefined`) se usa el de por defecto; no confundas los dos. Con `ausente`, no ocupa celdas, no
  se dibuja, `piezaPorId('escenario')` es null y `centroDelEscenario` devuelve `y: -Infinity` para
  que todo mire y se numere desde arriba sin casos especiales. Filtra `escenario` de las listas de
  piezas con `escenario.ausente`.
- **Un lienzo no tiene pasillos:** `lienzo: true` con `distribucion` de un solo bloque. Su ancho se
  cambia con `cambiarAnchoLienzo`, no con `cambiarDistribucion` (que recolocaría las piezas).
- **Las guías de fila son decorado** (muebles `guia`): no son butacas, no ocupan celdas ni se numeran.
- **Las piezas en listas se recorren con `LISTAS_DE_PIEZAS`:** mesas (`M`), bloques (`F`), formas
  (`P`) y butacas sueltas (`B`). Copiar, reanclar, duplicar, crear y buscar su lista (`listaDeId`)
  salen de ahí; ninguna función toca `plano.siguiente` ni empuja a `plano.mesas` a mano. Si añades un tipo de pieza, agrégalo a la tabla y a `piezaPorId`, `primeraPiezaQueNoCabe`,
  `dibujarPiezas`, `planoDesdeSala`, `mapaDesdePlano` y `validarMapa`.
- **Colocación directa.** `origenDeInsercion` ajusta la huella orientada solo si la celda está
  dentro de la hoja. Mantén el exterior fuera del ajuste magnético. La sombra y la oferta
  de ampliación son transitorias. `ampliacionParaColocar` comprueba el grupo entero,
  con los pasillos originales, y solo excluye del índice las piezas que se mueven. Nunca
  excluyas un ID provisional de la biblioteca. Al confirmar, vuelve a comprobar el plano y
  el nivel y registra todo en un paso. Al cancelar o perder la captura no consumas IDs.
  La creación directa y la automática comparten `registrarPiezaNueva` para las piezas con ID.
- **Buscar hueco pasa por `agregarPiezaNueva(prefijo, base, sinSitio, colocar)`:** saca el id y
  el contador de `LISTAS_DE_PIEZAS` con `nuevoIdDe`, busca el primer hueco libre y, si cabe, guarda
  la pieza en su lista y la deja seleccionada; devuelve `{ id, sitio }`, o `null` tras decir por que
  no cabia. **El contador solo avanza si cupo**, asi que un intento fallido no quema un id. Lo propio
  de cada tipo va en `colocar(hueco, buscarCon)`: un bloque se orienta hacia el escenario y **vuelve
  a buscar** con ese giro (girado puede no caber donde cabia derecho, y entonces se queda sin girar);
  una butaca solo mira hacia el escenario, porque ocupa una celda y girarla nunca la deja fuera. El
  aviso y `mostrarPiezaNueva` van despues de `regenerar`, que es cuando la pieza tiene huella y zona
  heredada.
- **Solo las mesas respetan los pasillos:** `motivoNoCabe` lo decide por `!pieza.tipo` (las mesas son
  las únicas piezas sin `tipo`).
- **Una butaca suelta no lleva guion en su id** (`B3`): `copiarBloqueadas` usa el id entero como
  prefijo cuando no hay guion.
- **Las formas no tienen lugares** pero ocupan celdas (`celdasOcupadas`) con su nombre.
- **Los ids son estables.** Bloques: bloque + fila + butaca locales (`F1-2-3`). Filas de banda: banda + fila + número dentro de la banda
  (`luneta-A1`), aunque la etiqueta visible siga la numeración por zona. Mesas: mesa + lado (`M2-N1`, `M2-S2`,
  `M2-C1`), nunca un número de orden. Mover, girar o cambiar de sala mixta no renombra lugares;
  alargar solo añade. El número que se muestra («lugar 3») es solo presentación.
- **Los ids de mesa, banda y bloque no se reutilizan.** `siguiente`, `siguienteBanda` y `siguienteBloque` solo crecen.
- **Las esquinas vacías de una mesa están reservadas:** la huella es el rectángulo completo.
- **Nada desaparece en silencio.** Si se suelta una butaca elegida, el aviso la nombra y dice por
  qué. Si una mesa no cabe, se anuncia el motivo. Si acortar, quitar cabeceras o eliminar quita
  lugares ocupados, se avisa.
- **La marca de una butaca solo existe si se ve.** `ponerMarca(b)` la crea y la cuelga de su `<g>`, y
  no hace nada si ya esta. `dibujarButacas` la pone en las ocupadas y bloqueadas (que la ensenan
  siempre) y en las elegidas o marcadas por el pincel; en una butaca libre sin elegir **no se crea**,
  porque estaba ahi oculta por CSS y era la cuarta parte de los nodos del plano (74.880 a 56.160 con
  18.720 butacas). Quien encienda la clase `elegida` a mano tiene que llamar antes a `ponerMarca`:
  hoy solo lo hace `alternar`, porque el pincel y el bloqueo pasan por `regenerar`. Al soltar la
  butaca la marca queda oculta hasta el siguiente redibujado; este la quita si ya no corresponde.
- **La primera pintura usa `DocumentFragment`; los redibujados del mismo mapa conservan nodos por ID.**
  `dibujarButacas` actualiza la geometría, apariencia y marca si cambiaron, reordena los nodos
  necesarios y elimina los IDs ausentes. Un cambio de definición empieza desde cero: el mismo ID
  puede nombrar otro lugar en otro mapa. Así conserva el foco cuando una butaca sigue en el plano.
  El coste dominante era crear nodos: clonar un molde solo mejoró 12 % en una medición anterior;
  conservarlos redujo 44 % la mediana del redibujado repetido en esta fase.
- **Accesibilidad:**
  - Cada butaca es `role="checkbox"` con `aria-label`; cada mesa del editor, `role="button"` con
    `aria-pressed` si es la activa.
  - Nada de `title` en botones: algunos lectores lo anuncian en su lugar. Los atajos van en
    `aria-keyshortcuts`.
  - **Botones del panel:** los crea `boton(icono, etiqueta, op, banda, deshabilitado)`, que pone el
    icono del sprite con `iconoDe`, y `aria-label` y `data-tooltip` con la etiqueta. Cada banda
    reparte su fila en dos: nombre y detalle arriba, y `.banda-controles` con los botones debajo.
  - **Botones de icono:** clase `icono`, `aria-label` con el nombre y `data-tooltip` con el nombre y el
    atajo. Lo muestra el script en un único `.tooltip` con `position: fixed` (al pasar el ratón,
    buscando con `elementFromPoint` para que funcione en botones desactivados, o con `:focus-visible`),
    porque un `::after` quedaría recortado por el scroll de los laterales. El icono es
    `<svg class="ico" aria-hidden="true"><use href="#i-..."></use></svg>`; los `<symbol>` están en el
    `<svg class="sprite">` del principio del `<body>`. Si un botón cambia de función (escenario), cambia
    `aria-label`, `data-tooltip` y el `href` del `<use>`, nunca `textContent` (borraría el icono).
    Un icono de Material Symbols nuevo se añade a `NOTICE`.
  - `tabindex` móvil: una sola parada de tabulación por capa, gestionada en `focusin`.
  - **Disposición.** En Diseño del recinto el lateral izquierdo contiene Piezas, Plano
    (`#panel-bandas`) y Archivo (`#grupo-mapa`). El inspector de la derecha se actualiza con
    `actualizarDiseno`. El tipo de sala se conserva en los dos modos. Mantén los nombres
    accesibles de los botones de cabecera aunque el panel Archivo esté oculto. Si se enfoca
    un campo de numeración desde el plano, abre antes el grupo que lo contiene (pasó).
  - **Los textos de ayuda de un grupo van tras un boton de informacion** en su `<summary>`
    (`#info-columnas`, `#info-zonas`): el clic hace `preventDefault` y `stopPropagation`, o abriria y
    cerraria tambien el `<details>`. Es el mismo boton que el del encabezado (`#i-info`).
  - **La flecha de plegar la dibuja el CSS** (`.grupo > summary::before`, ▾ y ▸): con `display: flex`
    en el `<summary>` el navegador deja de pintar su marcador, y la flecha tiene que ir **delante**
    del titulo (paso: se perdio al meter el boton de informacion).
  - **La paleta va en `:root`:** los colores que se repiten tres veces o mas son variables CSS
    (`--fondo`, `--fondo-panel`, `--fondo-control`, `--fondo-plano`, `--borde`, `--borde-suave`,
    `--texto`, `--texto-claro`, `--texto-tenue`, `--texto-apagado`, `--acento`, `--acento-fuerte`,
    `--realce`, `--realce-velo`, `--rojo`). Los de una sola vez (estados de butaca, madera, guias)
    siguen escritos donde se usan, y la paleta de las capas es del script (`COLORES_DE_CAPA`), no del
    CSS. Un color nuevo que aparezca por tercera vez se sube a `:root`.
  - **Una regla, un sitio:** no declares dos veces el mismo selector fuera de las media queries. Si
    una clase deja de usarse en el HTML y en el script, su regla se va con ella (se fueron `.modos`,
    `.casilla` y `.separador`); ojo con las que se componen a mano, como `.forma-<nombre>`, que si
    estan vivas aunque no aparezcan escritas enteras.
  - **`.subtitulo` es del SVG** (nombres de banda, letra de 4 px). El subtítulo de la página es
    `.bajada`; no reutilices la clase o la letra se queda diminuta (pasó).
  - **Escritorio = una pantalla:** con más de 900 px de ancho y 600 px de alto, una media query pone
    `overflow: hidden` al `body`, `height: 100dvh` a `.app` y convierte `.centro` en una rejilla de
    tres filas (encabezado, plano y la barra del pie, `footer.barra-estado`). El alto del plano lo da el
    CSS, no el script: `ajustarAltoDelPlano` solo limpia un alto en línea. Ahí los `.panel` (hojas de
    información en el encabezado, detalle en el pie) van `position: absolute` sobre el plano, así que el
    plano no se mueve. Por debajo de esos tamaños todo vuelve al flujo con scroll de página.
  - **Paneles del centro:** `abrirPanel(panel, boton, abrir)` los muestra u oculta, actualiza
    `aria-expanded` y llama a `reencuadrar` (en flujo cambian el hueco; en escritorio no).
    `cerrarPlegables` cierra los dos (Esc, clic en el plano). Las hojas son `<article class="hoja">`
    dentro de `#hojas-info`; `mostrarHoja` enseña una y marca su punto con `aria-current`. `#pista`
    vive en la hoja «Cómo se usa» y el script sigue cambiando su texto según el modo.
  - **El encuadre se adapta a la caja del `<svg>`** siempre, no solo cuando el alto es fijo.
  - **El viewBox tiene la proporción del `<svg>`:** en Previsualizar, `ajustarAltoDelPlano` fija el alto
    del plano y `calcularEncuadre` ensancha o alarga el encuadre hasta esa proporción. Si no, el
    navegador dejaría franjas y `enUnidades` (clics, arrastre, zoom) apuntaría a otra celda. Tras
    cambiar algo que mueva el hueco del plano (modo, encabezado, ventana), llama a `reencuadrar`.
  - `#estado` y `#aviso` son `role="status"`; el resumen es `aria-live`.
  - El estado no depende solo del color (palomita, aspa, raya; sombra roja con contorno discontinuo).
  - Los colores de estado contrastan al menos 3:1 con el fondo del plano.

- **Un mapa guarda diseño, no venta:** pasillos, bandas, mesas, bloqueadas y contadores. Nunca la
  ocupación ni la selección. La ocupación de ejemplo vive en las plantillas (`ocupadas`,
  `mesasOcupadas`).
- **El historial registra cambios confirmados:** solo después de `regenerar`, nunca al calcular un
  destino o al fallar `aplicarBandas`. Al añadir una acción nueva del editor, pasa por `regenerar`;
  deshacer restaura bloqueos, zonas e identidades anteriores; los contadores nunca retroceden y
  los IDs descartados permanecen retirados para impedir su reutilización. La selección de compra y el foco
  no forman parte de las versiones. Guardar o exportar marca la versión actual como guardada.
  `HISTORIAL_ESTADOS_MAXIMOS` (51 estados, hasta 50 pasos) y `HISTORIAL_BYTES_MAXIMOS` (16 MiB)
  se aplican también al actualizar el estado y marcar guardado. El presupuesto suma texto UTF-16
  de estados y firma guardada, no heap real. En cadenas largas cada fragmento compartido se cuenta
  una vez y se libera al perder su última referencia. La firma guardada cuenta por separado.
  Primero se retira el pasado más antiguo y después
  el futuro más lejano, sin saltos entre versiones ni pérdida del actual. El actual y la referencia
  de guardado pueden exceder solos el presupuesto; `medidas()` informa ese exceso. No recortar
  identidades, contadores ni geometría para ajustar la memoria; los límites son por mapa.
- **Una zona nueva se estrena en un solo sitio:** `zonaNueva(lista, siguiente, nombreBase)` decide el
  id (`zonaN`, saltando los que ya existen aunque el contador se haya quedado corto) y el nombre
  (numerado si choca: «General 2»), y no toca el plano. Lo usa `agregarZona` (una zona suelta).
  `zonaNuevaParaBanda` (la que nace atada a una banda) pasa por `agregarZona`, que comparte
  límite, copia y contador. Crear una zona para banda conserva nombres y pertenencias existentes.
- **Crear zona es explícito:** las bandas de filas nuevas usan una zona existente; las de mesas
  conservan su zona efectiva de mesas. Eliminar una banda conserva el catálogo físico.
- **El color es de la zona:** `colorDeCapa` indexa la paleta por la zona de la banda, y solo cae al
  orden del arbol (`capasDe`) para las que no tienen. Dos bandas que comparten zona se ven del mismo
  color, en el panel y en el plano.
- **Las zonas son del plano:** `plano.zonas` es una lista `[{ id, nombre }]`, sin tarifas. `generarPlano` la vuelca en el índice `zonas` con `usarZonas` antes de disponer las
  bandas, así que `zonas[id]` siempre es de la sala actual. `validarMapa` también llama a
  `usarZonas` antes de `disponerBandas`. No escribas ids de zona fijos (`'luneta'`, `'general'`):
  valida contra la lista y usa `zonaParaFilas` para las filas nuevas. La zona `mesas` es la que toman
  las zonas de mesas que no llevan otra: siempre existe y no se asigna a filas. `usosDeZona` cuenta
  las bandas, piezas con zona propia, asignaciones por asiento e inventario materializado. Una
  zona con lugares físicos no se elimina aunque su banda cambie. El tope es `ZONAS_MAXIMAS` (40).
- **Aforo máximo: `BUTACAS_MAXIMAS` (20.000).** `validarMapa` lo comprueba con `motivoDeAforo`;
  `aplicarBandas` lo trata como un error de bandas y revierte; los cambios de piezas (agregar,
  transformar, duplicar) pasan por `conTopeDeAforo`, que copia el plano antes y lo restaura si se
  pasa. Si añades una acción que agrega butacas, envuélvela igual. `importarMapa` rechaza archivos de
  más de `ARCHIVO_MAXIMO` (8 MB) antes de leerlos. `ELEMENTOS_MAPA_MAXIMOS` (22.000) limita el
  dibujo completo, incluidos los niveles y las verticales, antes de recorrer listas masivas.
  El aforo se cuenta con medidas limpias antes de generar y se acumula entre niveles.
  `conservarEscenaGenerada` restaura referencias, zonas, escenario y piso incluso ante excepciones;
  regenerar después de validar dejaba butacas sin nodo al recibir la misma versión (pasó).
- **Nada de recorridos anidados sobre todas las butacas** en lo que corre al generar (`generarPlano`,
  `numerarFilas`): agrupa antes con un `Map`. Filtrar la lista dentro de otro recorrido llegó a tardar
  6 s con 100.000 butacas; hay una prueba de tiempo que lo detecta.
- **La validacion va por partes y ninguna corta:** cada `...DeMapa` recibe la lista de `errores` y la
  va llenando, para que un archivo malo diga de una vez todo lo que le pasa; `validarMapa` decide al
  final con `if (errores.length) return { errores }`. **El orden en que se llaman es el orden en que
  salen los errores**, asi que no las reordenes por gusto. Las que recorren una lista de piezas pasan
  por `listaDeMapa`, que comprueba el id contra su patron y aparta los repetidos: mientras no hay id
  de fiar la pieza se nombra por su sitio («mesa 2: id no válido») y a partir de ahi por su id («M2:
  giro no válido»), salvo que se pase otra `etiqueta` (las zonas van siempre por su sitio, porque su
  id no se ve). Con el id malo **no se sigue mirando la pieza**: un error por ella, no una cascada.
- **Todo mapa que entra se valida** con `validarMapa`, venga de un archivo o de `localStorage`: se
  descartan los campos desconocidos y se comprueba que las mesas quepan. No se confía en el archivo.
- **Las bloqueadas son una lista de ids** (`plano.bloqueadas`). `bloqueadasAlFinal` de las plantillas
  solo se usa si no hay lista.
- **Formato del mapa, versión 9.** La propiedad opcional `hoja` pertenece a cada nivel y entra
  en `huellaRevision`. Si falta, deriva las medidas de la distribución sin escribirlas al
  guardar. Los mapas anteriores conservan su tamaño y las revisiones de versión 8 su huella.
  La versión 8 incorporó sectores, filas físicas y palcos independientes del dibujo.
  La versión 7 añadió niveles y regiones independientes, filas libres y correcciones.
  La versión 6 añadió inventario físico, numeración oficial, IDs retirados y revisiones.
  La versión 5 quitó precios activos y venta completa activa; conserva
  antecedentes comerciales validados de mapas antiguos. En versión 4, `zona` es opcional en mesas, bloques y butacas sueltas (sin ella,
  heredan) y las bandas que no son de filas pueden llevarla. La versión 3 añadió `lienzo`,
  `escenario: null` y bandas `espacio` (con `guias`), y el escenario dejó de ser banda obligatoria;
  hasta la versión 2 se exige el escenario como primera banda y no se admiten espacios. La versión 2
  guarda `distribucion`; `validarMapa` convierte la versión 1 (`pasillos` con nombre). Un mapa de la
  versión 3 no se toca al leerlo: sus mesas no traían zona, así que pasan a heredar la de su banda. Si cambias el formato otra vez, sube `VERSION_MAPA` y convierte los mapas
  viejos en lugar de
  rechazarlos.

- **Nivel visible e inventario completo son distintos:** `butacas` conserva todos los niveles;
  `butacasVisibles` alimenta dibujo, teclado, encuadre, colisiones y acciones por área. Las listas
  de piezas, muebles y escenario representan el nivel activo. Selección y aforo son del recinto.
  Guardar pasa por `cambiarNivelPlano` hacia el primer nivel; cambiar de vista no cambia la revisión.
- **La geometría libre conserva correcciones por ID:** `ajustes` contiene desplazamiento relativo
  y giro, asociado al ID físico; `sincronizarIdentidad` elimina las de lugares retirados. Duplicar
  conserva desplazamientos con IDs nuevos. Nunca deducir identidad ni numeración de las coordenadas.
  Las filas clásicas conservan giros de 90°; solo los bloques libres admiten fracciones y arcos.
- **Colisiones por huellas:** `ocuparRectangulo` indexa cuadrados por celdas y conserva sus medidas
  exactas. `choqueDeRectangulo` distingue compartir una celda de solaparse. `ocuparPieza` registra
  las huellas nuevas al transformar varias piezas; no reservar el rectángulo vacío de un arco.
- **Región gráfica no cambia pertenencia:** solo transforma sus bloques vinculados; una transformación
  imposible no mueve ninguno. Al eliminarla sobreviven los lugares y su identidad física.
- **Pertenencias físicas por lugar:** `sectorId`, `filaId` y `grupoId` se guardan en el inventario.
  Una fila puede atravesar sectores; fila y palco son excluyentes, y una mesa conserva su identidad.
  Cada entidad y sus integrantes comparten nivel y zona. Duplicar conserva sector, pero no asigna
  las copias a la fila o palco originales. Reasignar zona desvincula pertenencias incompatibles.
- **Entidades retiradas:** los contadores físicos y `entidadesRetiradas` impiden reutilizar IDs,
  también después de deshacer. Eliminar una entidad usada exige desvincular sus lugares;
  eliminar nivel retira sus entidades. Las entidades vacías sujetan su zona pero no añaden aforo.
- **Palco no es mesa ni fila:** el grupo se resuelve después de generar todos los niveles. Conserva
  `numeroGrupo` explícito por ID; no necesita fila ficticia. Sus butacas siguen colisionando y sus
  piezas geométricas siguen siendo editables. El contorno es una referencia sin área sensible.
  `piezaDeButaca` resuelve el bloque o butaca suelta que lo dibuja; úsalo para seleccionar
  lugares desde piezas y para reasignar sus zonas, sin confundir el ID del palco con una pieza.

## Trampas conocidas

- **`letraDeFila` no tiene límite:** sigue AA… ZZ, AAA como las columnas de una hoja de cálculo. La
  versión anterior daba «undefined» a partir de la fila 703 de una zona (hay prueba).
- **`String.replace` con un texto de reemplazo interpreta `$'`, `$&`…:** en scripts que editan el
  código, pasa una función (`t.replace(de, () => a)`) o el reemplazo puede duplicar medio archivo.
- **`setPointerCapture` retargetea los eventos al `<svg>`:** la butaca o la mesa agarrada se anota
  en `pointerdown`; en `pointerup`, `e.target` ya es el `<svg>`.
- **El atributo `hidden` no funciona en elementos SVG:** usa la clase `.oculta`.
- **La rueda solo llama a `preventDefault` si el zoom cambió** (o con Ctrl), para no bloquear el
  scroll de la página en el tope del zoom.
- **No reencuadrar durante un arrastre:** `focusin` no llama a `asegurarVisible` si hay `arrastre`
  o `arrastreMesa`, o el plano salta bajo el puntero.
- **Redibujar destruye el foco:** tras una acción con teclado, hay que volver a enfocar la pieza (lo
  hacen `moverMesaConTeclado` y el manejador de `keydown`).
- **`display: flex` pisa el atributo `hidden`:** por eso existe `.herramientas[hidden]`.
- **Girar sobre el centro redondea distinto según el giro** (hacia abajo al quedar en 90° o 270°,
  hacia arriba en 0° o 180°), para que cuatro giros no desplacen la mesa.
- **Las marcas de estado giran solo con sillas a 90° o 270°:** ahí el hueco del icono es vertical y
  una marca derecha se pisa con respaldo y asiento. A 0° o 180° se quedan derechas.
- **Transformaciones que no mueven el tablero** pasan por `anclarTablero`; si añades una, úsalo.
- **En `planoDesdeSala`, `alto` es un dato solo en las zonas de mesas:** en las demás bandas se
  calcula. Quitarlo de todas rompe las zonas de mesas (pasó; hay prueba).
- **Nombres de banda:** solo se guardan los propios (`nombrePropio` en la banda colocada: de la
  plantilla, como Platea, o puestos a mano). Los demás se calculan al generar, para numerar bien
  (General, General 2). Quitar `nombrePropio` en `planoDesdeSala` pierde los nombres (hay prueba).
- **Subtítulos en dos capas:** los del margen van en `#muebles` (bajo las butacas, no las tocan);
  las etiquetas de borde van en `#subtitulos`, sobre las butacas para leerse, con
  `pointer-events: none` fuera del editor de piezas para no robar clics a las butacas. El nombre de
  la banda seleccionada va en `#rotulo-seleccion`, la última capa del plano (sobre las piezas), en
  su borde inferior y sin eventos de puntero; su subtítulo normal se oculta con `.oculta`.
- **El doble clic llega después de dos clics:** cada clic en el fondo sube un nivel en la selección
  de bandas; el `dblclick` de un subtítulo selecciona su banda directamente y lleva a su campo.
- **`validarMapa` genera un plano para comprobar las mesas**: cambia `butacas`, `muebles` y
  `mesas`. Después hay que volver a generar y dibujar la sala actual (lo hace `importarMapa`).
- **`localStorage` puede lanzar excepciones** (páginas `data:`, modo privado, cuota llena): todo acceso
  va en `try/catch` y la página tiene que funcionar sin él. El objeto de mapas leído usa prototipo
  nulo: con uno normal, guardar un mapa llamado `__proto__` cambiaba su prototipo y el JSON lo perdía.
  Al eliminar, **no quites el mapa de la interfaz hasta que `escribirAlmacen` confirme la escritura**;
  si falla, el mapa seguiría en el navegador y reaparecería al recargar.
- **El selector de mapas puede quedar desactualizado entre pestañas.** Antes de guardar, importar o
  congelar con un nombre existente, `leerDestinoDeMapa` comprueba también el almacenamiento y repite
  la lectura después de confirmar. Una pestaña que aún muestra un borrador no puede reemplazar la
  revisión que ya se congeló en otra.
- **`confirm` bloquea las pruebas automáticas:** en el navegador, sustitúyelo antes de guardar o
  importar sobre un nombre existente.
- **`escalar` asigna el ancho exacto** en vez de multiplicar, para que el tope del zoom no falle por
  redondeo.

## Convenciones

- **Idioma:** español en nombres, comentarios, textos de la interfaz y documentación.
- **Comentarios del código sin tildes** (ASCII, por ejemplo `tamano`, `posicion`); los textos
  visibles en la interfaz sí llevan tildes.
- **Los comentarios explican el porqué**, no repiten el qué.
- **Colores:** el estado de una butaca va en la propiedad `color` y se pinta con `currentColor`.
- **Mensajes de commit:** en español, sin tildes, con título corto y cuerpo que explica el cambio.
- **Documentación:** si cambias el comportamiento, actualiza `README.md` y añade la entrada en
  `CHANGELOG.md`.

## Cómo verificar un cambio

El listón de este proyecto es más alto que «pasan las pruebas», porque no hay tipos ni linter que
recojan lo que se escape. Según lo que hayas tocado:

**Si tocaste la parte sin DOM** (antes de la marca), además de las pruebas:

- **Prueba de mutación.** Estropea a propósito cada regla nueva (invierte una condición, quita un
  `return`, salta un aviso) y comprueba que **alguna prueba falla**. Si una mutación sobrevive, o
  falta una prueba y hay que escribirla, o la mutación es equivalente y no se observa desde fuera;
  en ese segundo caso, dilo en el PR y descártala. Así se encontraron cuatro huecos de pruebas.
- **Si el cambio es un refactor**, compara la salida con la de antes en vez de confiar en la
  lectura: carga las dos versiones en el mismo proceso y pásales los mismos casos. Para
  `validarMapa` fueron 679 (7 tipos de sala × 97 archivos estropeados), comparando la lista de
  errores **en su orden** y el mapa limpio.

**Si tocaste la parte con DOM**, amplía los recorridos de `pruebas-navegador.mjs` para las acciones
afectadas y además:

- **Compara contra la versión anterior servida en paralelo:** `git show HEAD:index.html > antes.html`,
  y pasa el mismo guion por las dos anotando lo que importe (avisos, ids, posiciones, contadores).
  Tienen que salir iguales. Borra `antes.html` antes del commit.
- **Mide antes y después** si el cambio es de rendimiento, y **desconfía del reloj del navegador**:
  en una misma sesión, el mismo redibujado midió 337 ms y 2.504 ms. Prefiere una cifra determinista
  —número de nodos, de recorridos— y si das milisegundos, di en qué condiciones.

Y en todos los casos, el repaso de siempre:

La numeración masiva se protege con accesos contados a los datos y etiquetas esperadas,
sin un umbral de milisegundos. Sus 104.000 lugares sintéticos prueban el algoritmo, no aumentan
el aforo admitido. No sustituir esa comprobación por más tiempo de espera: al mutarla a una
búsqueda completa por rótulo debe fallar por exceso de accesos. Los tiempos se miden
con los guiones locales, fuera de CI.

1. `node --test pruebas.mjs` y `node --test pruebas-navegador.mjs`: todas en verde. Añade pruebas
   si tocas la parte sin DOM o un recorrido de la interfaz.
2. Abre `index.html` y comprueba, según lo que hayas tocado:
   - **Previsualizar:** elegir y soltar butacas (clic, Enter, Espacio), recorrer con flechas,
     zoom con rueda y botones, arrastre del plano sin elegir butaca, cambio de tipo de sala con aviso.
   - **Editar plano:** arrastrar una mesa a un sitio válido y a uno inválido (pasillo, otra mesa),
     Esc, flechas, girar, alargar y acortar, cabeceras, agregar Lados y Cruz, eliminar,
     «Restablecer sala», y que la selección se conserve. Deshacer y rehacer por botón y atajo,
     una edición tras deshacer, aviso de cambios pendientes, guardado y confirmación al restablecer.
   - **Zonas físicas:** renombrar todas las zonas, compartir desde bandas, crear sin espacio,
     conservar al eliminar banda y rechazar eliminación de zonas usadas. Sin campos de precio.
   - **Bandas:** − / +, zona, subir y bajar, eliminar, agregar; que no se aplique un cambio que deja
     una mesa sin caber, y que el foco vuelva al mismo control.
   - **Mapa en blanco:** elegirlo abre el editor; ancho del lienzo, agregar espacios y guías, agregar
     y quitar escenario, guardar y recargar.
   - **Butacas sueltas y formas:** agregar, mover, girar (una barra junto al borde), cambiar tamaño,
     zona y nombre, duplicar, guardar, y elegir una butaca suelta en Previsualizar.
   - **Herencia de zona:** crear dentro de una banda toma su zona; mover o girar conserva esa
     pertenencia. Reasignar explícitamente una zona o elegir heredar de la región actual; crear
     fuera de toda zona muestra el aviso. Guardar y recargar conserva las pertenencias oficiales.
   - **Identidad y revisión:** retirar y recrear no reutiliza IDs; numerar con letras y ceros
     iniciales, mover, guardar y abrir conserva etiquetas. Congelar impide editar; nuevo borrador
     conserva identidades e incrementa la revisión sin sobrescribir la anterior.
   - **Duplicar y nombres:** Duplicar y Ctrl+D en una mesa, un bloque, una banda, una vertical y una
     franja; clic en el fondo para seleccionar bandas (y subir de nivel); renombrar en el panel y con
     doble clic en un subtítulo; que los subtítulos se lean en Previsualizar sin tapar clics.
   - **Varias piezas:** marquesina en el fondo (y con Ctrl, sumando), Ctrl+clic, arrastrar el grupo,
     flechas, Ctrl+D y Supr; que un destino imposible no mueva nada y diga cuál estorba; girar y
     alargar el grupo (y que se desplace entero si hace falta); zona y venta con estado mixto
     («— varias zonas —», «Venta mixta»); que una acción que no admiten todas quede desactivada; que
     un clic seco en una pieza del grupo deje solo esa; y que un clic seco en el fondo siga
     seleccionando bandas.
   - **Tiradores:** arrastrar la esquina de un espacio (alto), la de un espacio dentro de una vertical
     (alto y ancho a la vez), y el borde entre verticales; que el fantasma se tope en los límites, que
     Esc cancele, que un clic seco seleccione la banda, que no haya tiradores en Previsualizar ni con
     las herramientas de butacas, y que un cambio que deja una mesa sin caber se revierta con su aviso.
     En la hoja, probar cada eje y la esquina con zoom, los topes, el recorte inválido y
     la cancelación. Verificar que deshacer restaura ambas medidas en un paso.
   - **Por área:** con *Asignar zona* y con *Bloquear butacas*, arrastrar un rectángulo y aplicarlo,
     Alt para deshacerlo, Mayús+flechas y Enter con el teclado, Esc para cancelar, el conteo mientras
     se arrastra, que las ocupadas no cambien y se avisen, y que el plano siga moviéndose con la barra
     espaciadora, el botón central y dos dedos.
   - **Mapas:** bloquear y desbloquear butacas; guardar con nombre y recargar; exportar e importar;
     importar un archivo dañado; eliminar. `localStorage` no funciona en páginas `data:`: para
     probar el guardado, sirve la carpeta por HTTP.
3. Revisa que no haya errores en la consola del navegador.

## Qué aguanta, medido

Arena de 249 columnas con 18.720 butacas de fila en cuatro bloques. Las mediciones de generación y
validación son históricas; el redibujado se comparó en Chrome sin interfaz el 26 de septiembre de
2026, antes y después del cambio, en el mismo equipo. No extrapoles milisegundos a otro equipo.

| | |
|---|---:|
| Tope de aforo (`BUTACAS_MAXIMAS`) | 20.000 lugares |
| Ancho de la sala (`ANCHO_MAXIMO`) | 300 columnas |
| Redibujado histórico, 26-09-2026 | mediana 1.119 → 625 ms, 56.160 nodos |
| Elegir una butaca en Previsualizar | actualiza el nodo existente |
| Zoom y desplazamiento | mueven el `viewBox` |
| JSON de un mapa así | la medición anterior no incluía inventario; desde v6 crece por lugar |
| Acercamiento máximo | ~40 px por butaca en cualquier recinto |

Elegir una butaca actualiza el nodo existente sin redibujar el plano. Esto no incluye validación
de selección, transporte ni venta en servidor. Cada acción del editor pasa
por `regenerar` → `dibujarTodo`: ahora conserva los nodos de butacas con el mismo ID y solo rehace
los otros elementos del plano. La primera pintura no se acelera. Desde v6 el JSON guarda diseño
e identidad física por lugar; ya no tiene el tamaño de las bandas geométricas solamente.

Repite la medición con `node medir-render.mjs`; el guion informa una primera pintura y cinco
redibujados y toma la mediana de estos últimos. La duración no bloquea CI porque depende del equipo.

Con `node medir-render.mjs --editor` se miden también las colisiones de 300 mesas, los cambios
de pincel, las asignaciones y las mutaciones SVG de 18.720 lugares. Para comparar dos versiones
usa el mismo guion pasando la ruta del HTML anterior. Ver [mediciones](docs/MEDICION_HISTORIAL.md).

## Pendiente

Lo grande, por orden de valor:

- **Validar la integración en Sin Taquilla**: el conector y la entrega externa ya existen.
  Formulario de eventos, persistencia, endpoints, reservas y boletos pertenecen al anfitrión;
  comprobar su estado y sus pruebas en aquel proyecto antes de desplegar.
- **Medir antes de otra optimización del SVG**: la reconciliación de butacas redujo el redibujado
  repetido aproximadamente un 44 % en la comparación de esta fase. El resto del plano aún se rehace.

El [cierre de auditoría](docs/CIERRE_AUDITORIA.md) distingue correcciones y pendientes externos.
Lo demás, sin prisa:

- Probar el pellizco en un móvil o tablet real.
- Guardar los mapas en un servidor: hoy se guardan en el navegador o como archivos JSON.
- Desplazar el plano solo al arrastrar una mesa hasta el borde con zoom.
- Decidir si una mesa con lugares ocupados se puede mover, acortar o eliminar (hoy sí, con aviso).
- Más formas: escenario secundario, cabina de DJ, columna.

## A dónde va esto

El destino previsto es **Sin Taquilla**, el sistema anfitrión de ticketing. El selector entrega
asientos identificados y solicitudes de reserva; transacciones, caducidad, cobro y control de
acceso se verifican en ese proyecto, fuera de esta auditoría.

La entrega externa de fase 6 resuelve el obstáculo técnico de sus recursos inline:
la entrega se prueba con una política del mismo origen, como

```
default-src 'self'; style-src 'self'; script-src 'self' 'nonce-…'
```

`style-src 'self'` sin permiso para estilos en línea exige servir la hoja como recurso externo.
La entrega de `integracion/` ya incluye CSS y JavaScript separados; el HTML autónomo conserva
sus recursos en línea para abrirse sin servidor.

Lo llamativo es que **todo lo demás ya es compatible**: cero `innerHTML`, cero `eval`, cero
manejadores `onclick=` en el HTML, cero atributos `style=`, y las pocas escrituras a `.style` desde
el script son CSSOM, que esa cabecera no bloquea. La suite de navegador comprueba la entrega
externa bajo CSP; esto no verifica autenticación ni transacciones del servidor anfitrión.
