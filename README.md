# insideIOS Cinema

<p align="center">
  <img src="assets/cinema-banner.jpg" alt="insideIOS Cinema — Cine y series en tu iPhone. Mockup de los widgets Cartelera y Mi lista.">
</p>

**Tu cine, tus series y todo lo que tienes pendiente de ver, desde la pantalla de inicio de tu iPhone.**

Cinema convierte Scriptable en un dashboard personal de cine y series. Consulta qué hay en cartelera, descubre próximos estrenos, encuentra dónde ver un título y organiza tu propia colección, sin salir del iPhone.

[Descargar el script](https://raw.githubusercontent.com/insideiosofficial/insideios-cinema/main/insideIOS_Cinema.js) · [Última release](https://github.com/insideiosofficial/insideios-cinema/releases/latest) · [Informar de un problema](https://github.com/insideiosofficial/insideios-cinema/issues)

## Funcionalidades

| | |
| :--- | :--- |
| **Cartelera** | Películas en cines en España, con carteles, títulos y puntuaciones de TMDB. |
| **Próximos estrenos** | Fechas de estreno y cuenta atrás para los próximos lanzamientos. |
| **Mejor valoradas** | Ranking mundial de TMDB con las 20 películas destacadas y un carrusel en el inicio. |
| **Streaming** | Explora películas y series por plataforma y modalidad de acceso. |
| **Buscador** | Encuentra títulos del catálogo de TMDB y consulta sus fichas. |
| **Mi lista** | Guarda pendientes, marca títulos como vistos y puntúalos del 1 al 10. |
| **Mis estadísticas** | Consulta películas y series vistas, géneros más vistos, nota media y duración conocida del cine visto. |
| **¿Qué vemos hoy?** | Obtén sugerencias de tu lista o descubre nuevos títulos mediante filtros. |

## Widgets personalizables

Elige entre **Cartelera**, **Estrenos** y **Mi lista** desde los ajustes del dashboard, sin introducir parámetros en Scriptable.

| Tamaño | Capacidad de la cuadrícula |
| :--- | :--- |
| Pequeño | 1 título |
| Mediano | Hasta 3 títulos |
| Grande | Hasta 6 títulos |
| XL | Hasta 9 títulos en formato vertical, si el dispositivo ofrece ese tamaño |

El diseño se adapta al número de títulos disponibles. Toca el widget para abrir Cinema y utiliza el control de actualización cuando tu versión de Scriptable y iOS lo admita.

> La vista elegida se aplica a todos los widgets del mismo tamaño. Los tamaños disponibles dependen del dispositivo y la versión de iOS.

## Instalación rápida

### Requisitos

- iPhone compatible con [Scriptable](https://scriptable.app/).
- Cuenta de [The Movie Database (TMDB)](https://www.themoviedb.org/).
- Tu propio **API Read Access Token** de TMDB.
- Conexión a Internet para consultar datos nuevos.

### Configuración

1. Instala Scriptable en tu iPhone.
2. Abre [el código del script](https://raw.githubusercontent.com/insideiosofficial/insideios-cinema/main/insideIOS_Cinema.js) y cópialo completo.
3. En Scriptable, crea un script, llámalo `insideIOS Cinema` y pega el código.
4. En TMDB, abre [Configuración de API](https://www.themoviedb.org/settings/api), solicita acceso de desarrollador si corresponde y copia el **API Read Access Token** (no la API Key).
5. Ejecuta el script y entra en **Ajustes → Conexión → TMDB**. Introduce el token en el campo seguro.
6. Añade un widget de Scriptable a la pantalla de inicio, edítalo y selecciona `insideIOS Cinema`. Deja el parámetro vacío.
7. Desde **Ajustes → Widgets** en Cinema, escoge el tamaño y selecciona la vista que quieras utilizar. Guarda la selección y actualiza el widget.

Si ya utilizabas Cinema, sustituye el código del script existente sin borrar sus archivos de datos.

## Privacidad y funcionamiento

- El token se guarda en el almacenamiento seguro de Scriptable mediante Keychain. Nunca debes incorporarlo al código ni compartirlo.
- Las listas, las notas personales y los ajustes se guardan localmente en el dispositivo. No se envían a TMDB ni se sincronizan con una cuenta de TMDB.
- Los catálogos y las fichas utilizan caché local para reducir consultas y permitir mostrar datos guardados ante fallos de conexión.
- La cartelera, los estrenos y la disponibilidad de streaming están configurados para España; el ranking de mejor valoradas es mundial. Los listados se consultan en español.
- Las valoraciones personales no modifican las valoraciones públicas de TMDB.
- Las fechas, catálogos y disponibilidad de plataformas proceden de fuentes externas y pueden cambiar. Cinema no reproduce contenido audiovisual ni muestra sesiones de cines concretos.

## Licencia

Cinema se distribuye bajo una [licencia de uso personal y no comercial](LICENSE).

Puedes instalarlo gratuitamente, estudiar el código y adaptarlo para tu propio uso personal. Comparte el enlace al repositorio oficial en lugar de redistribuir copias o publicar versiones propias sin autorización. No se permite su comercialización. Esta licencia no concede derechos sobre contenidos, marcas ni servicios de terceros.

## Créditos

Desarrollado por **[insideIOS](https://github.com/insideiosofficial)** para Scriptable.

- [The Movie Database (TMDB)](https://www.themoviedb.org/): catálogo, carteles, fichas, fechas y puntuaciones.
- [JustWatch](https://www.justwatch.com/es): datos de disponibilidad de streaming facilitados a través de TMDB.
- [Scriptable](https://scriptable.app/): entorno de ejecución y widgets.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

El uso de la API está sujeto a las [condiciones de TMDB](https://developer.themoviedb.org/docs/faq). El plan de desarrollador gratuito está destinado al uso no comercial con la atribución requerida. Los datos e imágenes de terceros conservan sus propios derechos.

---

¿Tienes sugerencias o has encontrado algún error? [Abre una issue](https://github.com/insideiosofficial/insideios-cinema/issues).
