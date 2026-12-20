# Rendimiento del editor y texto retenido por el historial

## Selección, zonas y colisiones

Comparación de `7291981` con `claude/rendimiento-editor` en Windows, Node v24.24.0 y Chrome
159 sin interfaz gráfica ni aceleración por GPU. Se ejecutó el mismo guion en ambos HTML.
Cada valor es la mediana de cinco ejecuciones síncronas con `performance.now()`. Se observa
el árbol SVG de butacas durante las acciones de edición. El tiempo depende del equipo y
excluye la espera hasta el siguiente fotograma.

| Operación | Antes | Después | Objetivo inicial |
|---|---:|---:|---:|
| Validar las posiciones de 300 mesas | 137,3 ms | 4,5 ms | < 75 ms |
| Cambiar la zona activa del pincel | 357,6 ms | 18,6 ms | < 50 ms |
| Pintar una butaca | 436,8 ms | 72,1 ms | < 100 ms |
| Asignar diez lugares ya seleccionados en un lote | 341,2 ms | 76,7 ms | < 150 ms |

El escenario de filas automáticas tiene 78 filas de 240 lugares, 18.720 en total.
Se alterna el pincel entre Luneta y General, se pintan cinco lugares y se alterna la
asignación de los diez siguientes. Las cinco acciones de cada tipo producen, respectivamente,
93.600, 4.769 y 4.750 registros de mutación bajo `#butacas`. Antes eran 561.600, 5.964 y
5.925. Un nodo puede generar varios registros. El cambio de pincel toca los atributos
accesibles de todas las butacas del ejemplo porque todas están en las dos zonas afectadas.
En las pruebas de navegador se comprueba que una tercera zona queda intacta.

Después se asignan veinte lotes distintos de diez lugares, fuera de la medición de tiempos.
Tras los 30 cambios de inventario se conservan 31 estados con 6.867.448 bytes de texto.
Antes se conservaban 3 con 14.554.354 bytes. La prueba adicional de 60 cambios de nombre
conserva 51 estados con 4.215.572 bytes frente a 3 con 14.458.052 bytes. El ejemplo de
15 lugares sigue conservando 51 estados con 844.600 bytes.

Para repetir la comparación, guarda el HTML de referencia en UTF-8 en un directorio temporal
y pasa su URL local al guion. Desde la raíz del repositorio se pueden ejecutar estos comandos.

```bash
node medir-render.mjs file:///ruta/temporal/anterior.html --editor
node medir-render.mjs --editor
node medir-historial.mjs 7291981
node medir-historial.mjs
```

El historial comparte tramos idénticos en cadenas de al menos 65.536 unidades UTF-16.
Se contabiliza cada tramo una vez mientras haya referencias y la firma guardada por separado.
El inventario empieza en un corte propio para que las excepciones de zona que crecen antes
de él no desplacen los demás cortes. Cada versión se recupera directamente y conserva
el texto exacto. El presupuesto cubre texto, excluye el coste de las referencias y puede
retener menos pasos cuando se reemplaza gran parte del mapa.

## Medición histórica del límite de texto

Comparación del 14 de octubre de 2026 en Windows, Node v24.19.0. Antes: `80ca772` (PR #66).
Después: `claude/modelo-historial`. Ambos casos registran 60 cambios de nombre en el mismo
diseño, manteniendo planos y firmas completos. No se modifican archivos de mapas.

```bash
node medir-historial.mjs 80ca772
node medir-historial.mjs 7291981
```

| Inventario | Estados antes | Estados después | Texto antes | Texto después |
|---|---:|---:|---:|---:|
| Ejemplo de 15 lugares | 51 | 51 | 844.600 bytes (0,81 MiB) | 844.600 bytes (0,81 MiB) |
| Filas de 18.720 lugares | 51 | 3 | 212.739.908 bytes (202,88 MiB) | 14.458.052 bytes (13,79 MiB) |

Son conteos deterministas de texto: dos bytes por unidad UTF-16 de plano y firma de cada
estado retenido, más la referencia de guardado. No es una medición del heap: el motor puede
compartir cadenas, comprimirlas o añadir estructuras. No se atribuye una reducción igual al
proceso completo del navegador, ni se mide tiempo de renderizado. Los ejemplos son sintéticos;
el número de pasos real depende del tamaño del diseño. No hay umbrales temporales en CI.

El límite sigue siendo 51 estados (hasta 50 pasos), ahora con un presupuesto adicional de
16 MiB por mapa. Registrar después de deshacer descarta la rama de rehacer. Si hace falta
recortar, se retira primero el pasado más antiguo; al actualizar un estado intermedio, después
se retira el futuro más lejano. Las versiones restantes siempre son contiguas.

El estado actual y la referencia exacta de guardado nunca se descartan para satisfacer el
presupuesto. Si ellos solos lo exceden, se conserva un estado y se informa el exceso mediante
las medidas internas. Al guardar, la referencia se actualiza y vuelve a aplicarse el límite.
Esto conserva la restauración, la indicación de cambios pendientes y las identidades retiradas.
El límite es por mapa, no un límite global de memoria de toda la sesión.
