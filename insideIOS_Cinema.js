// insideIOS Cinema
// Versión 1.1.0 · Cine, series, streaming, listas personales y widgets para Scriptable.
// No incluyas tu token en el código ni lo compartas en GitHub.

const TOKEN_KEY = "insideIOS.cinema.tmdb.readAccessToken.v1";
const API_BASE = "https://api.themoviedb.org/3";
const LANGUAGE = "es-ES";
const REGION = "ES";

async function showMessage(title, message) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction("Aceptar");
  await alert.presentAlert();
}

function storedToken() {
  return Keychain.contains(TOKEN_KEY) ? Keychain.get(TOKEN_KEY) : null;
}

async function promptToken() {
  const alert = new Alert();
  alert.title = "insideIOS Cinema";
  alert.message = "Pega tu API Read Access Token de TMDB. Se guardará en el almacenamiento seguro de Scriptable después de verificarlo.";
  alert.addSecureTextField("API Read Access Token", "");
  alert.addAction("Conectar");
  alert.addCancelAction("Cancelar");

  const choice = await alert.presentAlert();
  if (choice !== 0) return null;

  const token = alert.textFieldValue(0)
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim();

  if (!token || /\s/.test(token)) {
    throw new Error("Introduce un token válido, sin espacios.");
  }

  return token;
}

const UPCOMING_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const SPAIN_DATE_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit"
});
function todayInSpain() {
  const parts = SPAIN_DATE_FORMAT.formatToParts(new Date());
  const get = type => parts.find(p => p.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

function dateNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time)) return NaN;
  return new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

function daysUntil(value, today = todayInSpain()) {
  return Math.round((dateNumber(value) - dateNumber(today)) / DAY_MS);
}

function upcomingEnd(today) {
  return new Date(dateNumber(today) + UPCOMING_DAYS * DAY_MS).toISOString().slice(0, 10);
}

function shortDate(value, year = false) {
  const time = dateNumber(value);
  if (!Number.isFinite(time)) return "Fecha sin confirmar";
  const date = new Date(time);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return date.getUTCDate() + " " + months[date.getUTCMonth()] + (year ? " " + date.getUTCFullYear() : "");
}

function countdown(value) {
  const days = daysUntil(value);
  if (!Number.isFinite(days)) return "Sin fecha";
  if (days === 0) return "Hoy";
  if (days === 1) return "Mañana";
  if (days < 0) return "Estrenada";
  return days + " días";
}

function upcomingSelection(movies) {
  const today = todayInSpain();
  return movies.filter(movie => {
    const days = daysUntil(movie.release_date, today);
    return Number.isFinite(days) && days >= 0 && days <= UPCOMING_DAYS;
  }).sort((a, b) => a.release_date.localeCompare(b.release_date));
}

async function getMovieList(token, mode) {
  let path;
  if (mode === "upcoming") {
    const today = todayInSpain();
    // Tipo 3: estreno en cines. region=ES hace que Discover devuelva la fecha regional.
    path = "/discover/movie" +
      "?language=" + LANGUAGE +
      "&region=" + REGION +
      "&include_adult=false" +
      "&with_release_type=3" +
      "&release_date.gte=" + today +
      "&release_date.lte=" + upcomingEnd(today) +
      "&sort_by=popularity.desc&page=1";
  } else if (mode === "topRated") {
    // Clasificación mundial de TMDB; títulos traducidos al español.
    path = "/movie/top_rated?language=" + LANGUAGE + "&page=1";
  } else {
    path = "/movie/now_playing?language=" + LANGUAGE + "&region=" + REGION + "&page=1";
  }
  const data = await cinemaAPI(path, token, { catalog: true, timeout: 20 });
  if (!Array.isArray(data.results)) throw new Error("TMDB no ha devuelto un listado válido de películas.");
  return data.results;
}

// Caché local: no contiene el token.
const fm = FileManager.local();
const cacheDir = fm.joinPath(fm.documentsDirectory(), "insideIOS_Cinema_Cache");
function modeCachePath(mode) {
  const name = mode === "topRated" ? "top-rated-es.json"
    : mode === "upcoming" ? "upcoming-es.json" : "now-playing-es.json";
  return fm.joinPath(cacheDir, name);
}
const CACHE_MS = 3 * 60 * 60 * 1000;
const TOP_RATED_CACHE_MS = 24 * 60 * 60 * 1000;
const DASHBOARD_CATALOGS = ["now", "upcoming", "topRated"];
function catalogCacheFresh(mode, cache) {
  return !!cache && cache.schema === 2 &&
    Date.now() - cache.savedAt < (mode === "topRated" ? TOP_RATED_CACHE_MS : CACHE_MS);
}
const SETTINGS_PATH = fm.joinPath(fm.documentsDirectory(), "insideIOS_Cinema_Settings.json");
const SIZE_KEYS = ["small", "medium", "large", "xl"];
const DEFAULT_VIEWS = { small: "now", medium: "now", large: "now", xl: "now" };
const WIDGET_VIEWS = ["now", "upcoming", "watchlist"];
const WATCHLIST_PATH = fm.joinPath(fm.documentsDirectory(), "insideIOS_Cinema_Watchlist.json");

function readSettings() {
  let saved = {};
  try {
    if (fm.fileExists(SETTINGS_PATH)) saved = JSON.parse(fm.readString(SETTINGS_PATH));
  } catch (_) {}
  const views = { ...DEFAULT_VIEWS };
  for (const key of SIZE_KEYS) {
    if (WIDGET_VIEWS.includes(saved?.views?.[key])) views[key] = saved.views[key];
  }
  return { version: 1, views };
}

function saveWidgetView(size, mode) {
  if (!SIZE_KEYS.includes(size) || !WIDGET_VIEWS.includes(mode)) throw new Error("Vista no válida.");
  const settings = readSettings();
  if (settings.views[size] === mode) return settings;
  settings.views[size] = mode;
  fm.writeString(SETTINGS_PATH, JSON.stringify(settings, null, 2));
  // Confirmar el archivo que el widget leerá en su siguiente ejecución.
  const stored = JSON.parse(fm.readString(SETTINGS_PATH));
  if (stored?.version !== settings.version || !SIZE_KEYS.every(key => stored?.views?.[key] === settings.views[key])) {
    throw new Error("No se pudo confirmar la vista guardada. Inténtalo de nuevo.");
  }
  return settings;
}

function sizeKey(family) {
  if (family === "extraLargePortrait" || family === "extraLarge") return "xl";
  return SIZE_KEYS.includes(family) ? family : "medium";
}

function widgetMode(family = config.widgetFamily || "medium") {
  return readSettings().views[sizeKey(family)];
}

// Todos los tamaños y todas las zonas del widget abren el Inicio de Cinema.
function dashboardURL() {
  return "scriptable:///run?scriptName=" + encodeURIComponent(Script.name()) + "&section=home";
}

function prepareCache() {
  if (!fm.fileExists(cacheDir)) fm.createDirectory(cacheDir, true);
}

function normalizeCatalogMovies(raw) {
  return raw.filter(m => m && movieDetailId(m.id) && m.adult !== true).map(m => ({
    id: m.id,
    title: detailText(m.title,300) || detailText(m.original_title,300) || "Sin título",
    poster_path: watchlistPoster(m.poster_path),
    vote_average: Number.isFinite(m.vote_average) ? m.vote_average : null,
    vote_count: Number.isFinite(m.vote_count) ? m.vote_count : 0,
    release_date: Number.isFinite(dateNumber(m.release_date)) ? m.release_date : "",
    overview: detailText(m.overview,8000),
    original_title: detailText(m.original_title,300),
    ...collectionMetadata(m,"movie")
  }));
}
function readCache(mode) {
  try {
    const cachePath = modeCachePath(mode);
    if (!fm.fileExists(cachePath)) return null;
    const cache = JSON.parse(fm.readString(cachePath));
    if (!Array.isArray(cache?.movies) || !Number.isFinite(cache.savedAt)) return null;
    return { ...cache, movies: normalizeCatalogMovies(cache.movies) };
  } catch (_) { return null; }
}

function saveCatalogResult(mode, raw) {
  const movies = normalizeCatalogMovies(raw), savedAt = Date.now();
  try {
    prepareCache();
    fm.writeString(modeCachePath(mode), JSON.stringify({ schema: 2, movies, savedAt }));
  } catch (_) {}
  return { movies, stale: false, mode, savedAt };
}
async function loadMovies(token, mode = "now", force = false) {
  const cached = readCache(mode);
  if (!force && token && catalogCacheFresh(mode, cached)) {
    return { movies: cached.movies, stale: false, mode, savedAt: cached.savedAt };
  }
  try {
    return saveCatalogResult(mode, await getMovieList(token, mode));
  } catch (error) {
    if (error.statusCode === 401) {
      // Una petición antigua no puede borrar ni restaurar otra credencial.
      if (storedToken() === token) Keychain.remove(TOKEN_KEY);
      throw new Error("Token no válido. Abre Cinema y vuelve a configurarlo en Ajustes.");
    }
    if (cached && storedToken()) {
      return { movies: cached.movies, stale: true, mode, savedAt: cached.savedAt, error: error.message || null };
    }
    throw error;
  }
}

async function getPoster(movie) {
  const poster = movie.poster_path, url = detailImage(poster,"w342");
  if (!url) return null;

  const path = fm.joinPath(cacheDir, "poster-w342-" + poster.slice(1));
  try {
    if (fm.fileExists(path)) return fm.readImage(path);
  } catch (_) {}

  try {
    // Los carteles se obtienen del CDN de TMDB sin enviar credenciales.
    const request = new Request(url);
    request.timeoutInterval = 10;
    const image = await request.loadImage();
    if (image) {
      try { fm.writeImage(path, image); } catch (_) {}
    }
    return image || null;
  } catch (_) {
    return null;
  }
}

function trimImageCache(movies) {
  try {
    // Mantener carteles de ambos modos para que no se borren entre sí.
    const allMovies = [
      ...movies,
      ...(readCache("now")?.movies || []),
      ...(readCache("upcoming")?.movies || []),
      ...safeWatchlistEntries()
    ];
    const retained = new Set(allMovies
      .filter(m => typeof m.poster_path === "string")
      .map(m => "poster-w342-" + m.poster_path.slice(1)));
    for (const name of fm.listContents(cacheDir)) {
      if (name.startsWith("poster-") && !retained.has(name)) {
        try { fm.remove(fm.joinPath(cacheDir, name)); } catch (_) {}
      }
    }
  } catch (_) {}
}

// Diseño
const COLORS = {
  background: "#111116",
  top: "#1E1E27",
  card: "#2B2B35",
  white: "#F5F5F7",
  muted: "#A3A3AF",
  accent: "#F5C45A"
};

function addText(parent, value, size, color, weight = "regular", lines = 1) {
  const element = parent.addText(String(value));
  element.font = weight === "bold"
    ? Font.boldSystemFont(size)
    : weight === "semibold"
      ? Font.semiboldSystemFont(size)
      : Font.systemFont(size);
  element.textColor = new Color(color);
  element.lineLimit = lines;
  element.minimumScaleFactor = 0.75;
  return element;
}

function baseWidget(family = config.widgetFamily || "medium") {
  const widget = new ListWidget();
  widget.url = dashboardURL();
  // El control nativo tiene un círculo visual mayor que su caja de layout.
  // En mediano, dar margen superior extra evita que roce la esquina redondeada.
  widget.setPadding(family === "medium" ? 16 : 9, 12, 8, 12);
  const gradient = new LinearGradient();
  gradient.colors = [new Color(COLORS.top), new Color(COLORS.background)];
  gradient.locations = [0, 1];
  widget.backgroundGradient = gradient;
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return widget;
}

function rating(movie) {
  return Number.isFinite(movie.vote_average) && movie.vote_count > 0
    ? "★ " + movie.vote_average.toFixed(1)
    : "Sin nota";
}

function header(widget, stale, small = false, mode = "now", family = config.widgetFamily || "medium") {
  const row = widget.addStack();
  row.centerAlignContent();
  const headerTitle = mode === "watchlist" ? "Mi lista" : mode === "upcoming" ? (small ? "Estrenos" : "Próximos estrenos") : "Cartelera";
  // El botón nativo ejecuta de nuevo el widget y lee la vista recién guardada.
  // iOS controla su apariencia y la compatibilidad con cada familia.
  const canRefresh = typeof row.addRefreshButton === "function";
  addText(row, headerTitle, small ? (canRefresh ? 12 : 14) : 16, COLORS.white, "bold");
  row.addSpacer();
  addText(row, stale ? "Caché" : (small ? "TMDB" : "ES · TMDB"), small && canRefresh ? 8 : 9, COLORS.muted, "semibold");
  if (canRefresh) {
    try {
      row.addSpacer(3);
      row.addRefreshButton("↻");
      if (family === "medium") row.addSpacer(6);
    } catch (_) {}
  }
}

function poster(parent, image, width, height) {
  const frame = parent.addStack();
  frame.size = new Size(width, height);
  frame.backgroundColor = new Color(COLORS.card);
  frame.cornerRadius = 7;
  frame.centerAlignContent();
  if (image) {
    const el = frame.addImage(image);
    el.imageSize = new Size(width, height);
    el.cornerRadius = 7;
    el.applyFillingContentMode();
  } else {
    frame.addSpacer();
    addText(frame, "Sin cartel", 9, COLORS.muted, "semibold", 2);
    frame.addSpacer();
  }
  return frame;
}

// Adaptación de tamaños y de tarjetas: menos contenido, mayor protagonismo.
function layoutSpec(family) {
  let screenWidth = 390;
  try { screenWidth = Device.screenSize().width; } catch (_) {}
  const compact = screenWidth < 390;
  if (family === "small") return { columns: 1, rows: 1, posterW: compact ? 53 : 59, posterH: compact ? 79.5 : 88.5, small: true, compact };
  if (family === "extraLargePortrait") return { columns: 3, rows: 3, posterW: compact ? 66 : 74, posterH: compact ? 99 : 111, cardW: compact ? 88 : 100, gap: 7, compact };
  if (family === "extraLarge") return { columns: 4, rows: 2, posterW: 76, posterH: 114, cardW: 112, gap: 10, compact };
  if (family === "large") return { columns: 3, rows: 2, posterW: compact ? 63 : 70, posterH: compact ? 94.5 : 105, cardW: compact ? 86 : 100, gap: 7, compact };
  return { columns: 3, rows: 1, posterW: compact ? 43 : 48, posterH: compact ? 64.5 : 72, cardW: compact ? 85 : 100, gap: 0, compact };
}
function rowPlan(count, columns) {
  if (!count) return [];
  const rows = Math.ceil(count / columns), base = Math.floor(count / rows), extra = count % rows;
  return Array.from({length:rows}, (_,i)=>base+(i<extra?1:0));
}
function adaptiveSpec(family, base, count) {
  const spec={...base, titleSize:10.5,titleH:27,scoreSize:10};
  const c=base.compact;
  if (base.small) return {...spec, presentation:"small"};
  if (count===1 && family==="medium") return {...spec,presentation:"horizontal",posterW:c?53:58,posterH:c?79.5:87,titleSize:15};
  if (count===1) {
    const w=family==="extraLargePortrait"?(c?142:160):family==="extraLarge"?132:(c?100:115);
    return {...spec,presentation:"solo",cardW:c?225:255,posterW:w,posterH:w*1.5,titleSize:15,titleH:38,scoreSize:12};
  }
  if (family==="extraLargePortrait" && count<=3) {
    const w=count===2?(c?91:103):(c?75:83);
    return {...spec,presentation:"horizontalList",posterW:w,posterH:w*1.5,titleSize:14};
  }
  if(family==="medium"&&count===2) {
    const w=c?47:51;
    return {...spec,presentation:"grid",columns:2,cardW:c?119:138,posterW:w,posterH:w*1.5,titleSize:11.5,titleH:29};
  }
  if((family==="large"||family==="extraLarge")&&count===2) {
    const w=c?94:104;
    return {...spec,presentation:"grid",columns:2,cardW:c?120:138,posterW:w,posterH:w*1.5,titleSize:12,titleH:32,scoreSize:11};
  }
  if(family==="large"&&count===3) {
    const w=c?71:78;
    return {...spec,presentation:"grid",posterW:w,posterH:w*1.5,titleSize:11.5,titleH:30};
  }
  if(family==="extraLargePortrait"&&count===4) {
    const w=c?86:96;
    return {...spec,presentation:"grid",columns:2,cardW:c?118:135,posterW:w,posterH:w*1.5,titleSize:12,titleH:32,scoreSize:11};
  }
  if(family==="extraLargePortrait"&&count<=6) {
    const w=c?73:81;
    return {...spec,presentation:"grid",posterW:w,posterH:w*1.5,titleSize:11.5,titleH:30};
  }
  return {...spec,presentation:"grid"};
}
// Dos líneas explícitas y centradas. Se conserva el título completo en el dashboard.
function estimatedTextWidth(value, size) {
  let width=0;
  for(const char of Array.from(value)) {
    if(/\s/.test(char)) width+=.30;
    else if(/[ilI1.,:;!'|]/.test(char)) width+=.29;
    else if(/[MW@%]/.test(char)) width+=.92;
    else if(/[A-ZÁÉÍÓÚÜÑ0-9]/.test(char)) width+=.66;
    else if(char.codePointAt(0)>0x2ff) width+=.92;
    else width+=.54;
  }
  return width*size;
}
function widgetTitleLines(value, width, fontSize) {
  const text=String(value||"Sin título").trim().replace(/\s+/g," ")||"Sin título";
  const limit=width-5, fits=t=>estimatedTextWidth(t,fontSize)<=limit;
  if(fits(text))return [text];
  const words=text.split(" ");
  let first="", remaining=text;
  for(let i=1;i<=words.length;i++){
    const prefix=words.slice(0,i).join(" ");
    if(!fits(prefix))break;
    first=prefix;remaining=words.slice(i).join(" ");
  }
  if(!first){
    const chars=Array.from(text);let n=0;
    while(n<chars.length&&fits(chars.slice(0,n+1).join("")))n++;
    first=chars.slice(0,Math.max(1,n)).join("");remaining=chars.slice(Math.max(1,n)).join("").trim();
  }
  if(!remaining)return [first];
  if(!fits(remaining)){
    const chars=Array.from(remaining);
    while(chars.length>1&&!fits(chars.join("").trimEnd()+"…"))chars.pop();
    remaining=chars.join("").trimEnd()+"…";
  }
  return [first,remaining];
}
function centeredWidgetText(parent,value,size,color,weight="semibold") {
  const line=parent.addStack();line.centerAlignContent();line.addSpacer();
  const t=addText(line,value,size,color,weight,1);t.centerAlignText();t.minimumScaleFactor=.82;
  line.addSpacer();return t;
}
function movieSubtitle(movie,mode) {
  if(mode==="upcoming")return countdown(movie.release_date)+" · "+shortDate(movie.release_date);
  if(mode==="watchlist")return (movie.mediaType==="tv"?"Serie":"Película")+(rating(movie)==="Sin nota"?"":" · "+rating(movie));
  return rating(movie);
}
function movieCard(row, movie, image, spec, mode) {
  const column = row.addStack();
  column.layoutVertically();
  column.size = new Size(spec.cardW, 0);
  const imageRow = column.addStack();
  imageRow.layoutHorizontally();imageRow.addSpacer();
  poster(imageRow, image, spec.posterW, spec.posterH);imageRow.addSpacer();
  column.addSpacer(spec.presentation==="solo"?7:3);
  const titleBox=column.addStack();titleBox.layoutVertically();
  titleBox.size=new Size(spec.cardW,spec.titleH);
  titleBox.addSpacer();
  for(const line of widgetTitleLines(movie.title,spec.cardW,spec.titleSize)){
    centeredWidgetText(titleBox,line,spec.titleSize,COLORS.white);
  }
  titleBox.addSpacer();
  centeredWidgetText(column,movieSubtitle(movie,mode),spec.scoreSize,COLORS.accent);
}
function movieRow(widget, movies, images, spec, mode) {
  const row=widget.addStack();row.layoutHorizontally();row.topAlignContent();row.addSpacer();
  movies.forEach((movie,index)=>{
    if(index)row.addSpacer();
    movieCard(row,movie,images[index],spec,mode);
  });
  row.addSpacer();
}
function featuredMovie(widget,movie,image,spec,mode) {
  const row=widget.addStack();row.layoutHorizontally();row.centerAlignContent();
  if(spec.presentation==="horizontalList")row.addSpacer(8);
  poster(row,image,spec.posterW,spec.posterH);
  row.addSpacer(spec.presentation==="small"?8:12);
  const info=row.addStack();info.layoutVertically();
  addText(info,movie.title,spec.presentation==="small"?13:spec.titleSize,COLORS.white,"semibold",spec.presentation==="small"?3:4);
  info.addSpacer(5);
  if(mode==="upcoming"){
    addText(info,countdown(movie.release_date),12,COLORS.accent,"semibold");
    info.addSpacer(3);addText(info,shortDate(movie.release_date,true),10,COLORS.muted,"regular",2);
  }else{
    addText(info,rating(movie),12,COLORS.accent,"semibold");
    if(movie.release_date||mode==="watchlist"){
      info.addSpacer(3);
      const year=movie.release_date?movie.release_date.slice(0,4):"";
      addText(info,mode==="watchlist"?(movie.mediaType==="tv"?"Serie":"Película")+(year?" · "+year:""):year,10,COLORS.muted,"regular",2);
    }
  }
  row.addSpacer();
}

function emptyWidget(message, subtitle, mode = "now") {
  const widget = baseWidget();
  header(widget, false, sizeKey(config.widgetFamily)==="small", mode);
  widget.addSpacer();
  addText(widget, message, 14, COLORS.white, "semibold", 3);
  widget.addSpacer(4);
  addText(widget, subtitle, 10, COLORS.muted, "regular", 4);
  widget.addSpacer();
  // En un mensaje de configuración, tocar el widget deja actuar a Scriptable.
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return widget;
}

async function makeWidget(bundle, family) {
  const widget = baseWidget(family);
  const mode = bundle.mode || "now";
  const base = layoutSpec(family);
  const pool = mode === "upcoming" ? upcomingSelection(bundle.movies) : bundle.movies;
  const movies = pool.slice(0, base.rows * base.columns);
  if (!movies.length) return mode === "watchlist"
    ? emptyWidget("Aún no tienes pendientes", "Añade películas o series desde Cinema.", mode)
    : emptyWidget(mode === "upcoming" ? "Sin próximos estrenos" : "Sin películas", "No hay películas disponibles en TMDB.", mode);

  const spec=adaptiveSpec(family,base,movies.length);
  const images=await Promise.all(movies.map(getPoster));
  trimImageCache(bundle.movies);
  header(widget,bundle.stale,!!spec.small,mode,family);
  // Repartir el espacio sobrante arriba y abajo; en listas cortas, centrar el contenido.
  widget.addSpacer();
  if(spec.presentation==="small"||spec.presentation==="horizontal"){
    featuredMovie(widget,movies[0],images[0],spec,mode);
  }else if(spec.presentation==="horizontalList"){
    for(let i=0;i<movies.length;i++){
      if(i)widget.addSpacer();
      featuredMovie(widget,movies[i],images[i],spec,mode);
    }
  }else{
    const rows=rowPlan(movies.length,spec.columns);
    let offset=0;
    rows.forEach((count,index)=>{
      if(index)widget.addSpacer(spec.gap);
      movieRow(widget,movies.slice(offset,offset+count),images.slice(offset,offset+count),spec,mode);
      offset+=count;
    });
  }
  widget.addSpacer();

  if (bundle.stale) {
    widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  }
  return widget;
}

// Datos que se comparten con el dashboard. Nunca se envía el token.
function dashboardMovie(movie, mode) {
  return {
    id: movie.id,
    title: movie.title,
    original_title: movie.original_title || "",
    poster: detailImage(movie.poster_path, "w342"),
    overview: movie.overview || "",
    rating: rating(movie),
    date: movie.release_date ? shortDate(movie.release_date, true) : "Fecha sin confirmar",
    dateShort: movie.release_date ? shortDate(movie.release_date) : "Sin fecha",
    countdown: mode === "upcoming" ? countdown(movie.release_date) : "",
    year: movie.release_date ? movie.release_date.slice(0, 4) : "",
    releaseDate: movie.release_date || "",
    voteAverage: Number.isFinite(movie.vote_average) ? movie.vote_average : null,
    voteCount: Number.isFinite(movie.vote_count) ? movie.vote_count : 0,
    ...collectionMetadata(movie, movie.mediaType === "tv" ? "tv" : "movie"),
    mediaType: movie.mediaType === "tv" ? "tv" : "movie",
    mode
  };
}

// Fichas ampliadas: caché local de hasta 60 títulos y actualización bajo demanda.
// No se solicitan créditos al cargar listados ni al renderizar widgets.
const DETAILS_PATH = fm.joinPath(cacheDir, "movie-details-es.json");
const DETAILS_TTL = 24 * 60 * 60 * 1000;
const DETAILS_LIMIT = 60;

function movieDetailId(value) {
  const id = String(value ?? "");
  return /^[1-9]\d{0,9}$/.test(id) ? id : null;
}

function readEntryCache(path) {
  try {
    if (!fm.fileExists(path)) return {};
    const data = JSON.parse(fm.readString(path));
    return data?.schema === 1 && data.entries && typeof data.entries === "object" && !Array.isArray(data.entries)
      ? data.entries : {};
  } catch (_) { return {}; }
}
function writeEntryCache(path, key, data, limit) {
  try {
    prepareCache();
    const entries = readEntryCache(path);
    entries[key] = { savedAt: Date.now(), data };
    const recent = Object.entries(entries).sort((a,b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0)).slice(0, limit);
    fm.writeString(path, JSON.stringify({ schema: 1, entries: Object.fromEntries(recent) }));
  } catch (_) {}
}
function readMovieDetailsCache() { return readEntryCache(DETAILS_PATH); }

function detailText(value, maxLength = 220) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function detailImage(path, size) {
  return typeof path === "string" && /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png)$/i.test(path)
    ? "https://image.tmdb.org/t/p/" + size + path : "";
}

function runtimeLabel(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const mins = Math.round(minutes);
  const h = Math.floor(mins / 60), m = mins % 60;
  return (h ? h + " h" : "") + (h && m ? " " : "") + (m ? m + " min" : "");
}

const WATCH_OFFERS = ["flatrate", "free", "ads", "rent", "buy"];

function validMediaType(value) {
  return value === "tv" ? "tv" : value === "movie" || value == null ? "movie" : null;
}

function watchLink(value, kind, id) {
  const match = typeof value === "string" && value.match(/^https:\/\/www\.themoviedb\.org\/(movie|tv)\/(\d+)(?:-[^/?#\s]+)?\/watch(?:\?[^#\s]*)?$/);
  return match && match[1] === kind && match[2] === id
    ? value : "https://www.themoviedb.org/" + kind + "/" + id + "/watch?locale=ES";
}

function normalizeProvider(provider) {
  const id = movieDetailId(provider?.provider_id);
  const name = detailText(provider?.provider_name, 100);
  if (!id || !name) return null;
  const priority = provider.display_priorities?.[REGION] ?? provider.display_priority;
  return { id, name, logo: detailImage(provider.logo_path, "w92"),
    priority: Number.isFinite(priority) ? priority : 9999 };
}

function uniqueProviders(list) {
  const result = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const item = normalizeProvider(raw);
    if (item && !result.has(item.id)) result.set(item.id, item);
  }
  return [...result.values()].sort((a,b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

function normalizeWatchProviders(response, kind, id) {
  const known = !!response?.results && typeof response.results === "object" && !Array.isArray(response.results);
  const region = known ? response.results[REGION] : null;
  const groups = {};
  for (const offer of WATCH_OFFERS) groups[offer] = uniqueProviders(region?.[offer]);
  return { known, groups, link: watchLink(region?.link, kind, id) };
}

async function cinemaAPI(path, token, { catalog = false, timeout = 15 } = {}) {
  if (!token) throw new Error("Configura TMDB en Ajustes para consultar estos datos.");
  const req = new Request(API_BASE + path);
  req.method = "GET";
  req.headers = { Authorization: "Bearer " + token, Accept: "application/json" };
  req.timeoutInterval = timeout;
  let data, failed = false;
  try { data = await req.loadJSON(); } catch (_) { failed = true; }
  const status = req.response?.statusCode;
  const fail = (message, code) => {
    const error = new Error(message);
    error.statusCode = code;
    throw error;
  };
  if (status === 401 || data?.status_code === 7) fail(catalog ? "Token no válido (401)." : "Revisa tu conexión con TMDB en Ajustes.", 401);
  if (status === 403) fail(catalog ? "Acceso denegado (403). Comprueba los permisos de tu cuenta de TMDB." : "Revisa tu conexión con TMDB en Ajustes.", 403);
  if (status === 429) fail("Demasiadas consultas. Inténtalo más tarde.", 429);
  if (status === 404 || data?.status_code === 34) fail("El contenido ya no está disponible en TMDB.", 404);
  if (status >= 400) fail(catalog ? "TMDB ha devuelto el error HTTP " + status + "." : "Respuesta de TMDB no válida.", status);
  if (failed) fail("No se pudo conectar con TMDB. Comprueba tu conexión.", status);
  if (!data || typeof data !== "object" || data.success === false) fail("Respuesta de TMDB no válida.", status);
  return data;
}

function normalizeMovieDetails(movie, kind = "movie") {
  const isTV = kind === "tv";
  const credits = isTV ? (movie.aggregate_credits || movie.credits) : movie.credits;
  const crew = Array.isArray(credits?.crew) ? credits.crew : [];
  const cast = Array.isArray(credits?.cast) ? credits.cast : [];
  const creators = Array.isArray(movie.created_by) ? movie.created_by : [];
  const directors = [...new Set((isTV ? creators : crew.filter(person => person?.job === "Director"))
    .map(person => detailText(person?.name)).filter(Boolean))].slice(0, 8);
  const genres = [...new Set((Array.isArray(movie.genres) ? movie.genres : [])
    .map(genre => detailText(genre?.name, 80)).filter(Boolean))].slice(0, 12);
  return {
    id: movieDetailId(movie.id),
    mediaType: kind,
    title: detailText(isTV ? movie.name : movie.title),
    originalTitle: detailText(isTV ? movie.original_name : movie.original_title),
    poster: detailImage(movie.poster_path, "w342"),
    overview: detailText(movie.overview, 8000),
    runtime: runtimeLabel(isTV ? (Array.isArray(movie.episode_run_time) ? movie.episode_run_time.find(n => Number.isFinite(n) && n > 0) : null) : movie.runtime),
    seasons: isTV && Number.isFinite(movie.number_of_seasons) && movie.number_of_seasons > 0 ? movie.number_of_seasons : null,
    episodes: isTV && Number.isFinite(movie.number_of_episodes) && movie.number_of_episodes > 0 ? movie.number_of_episodes : null,
    genres,
    runtimeMinutes: runtimeMinutes(movie,kind),
    directors,
    cast: cast.filter(person => person && detailText(person.name))
      .sort((a,b) => (Number.isFinite(a.order) ? a.order : 9999) - (Number.isFinite(b.order) ? b.order : 9999))
      .slice(0, 12)
      .map(person => ({
        name: detailText(person.name),
        character: detailText(person.character || (Array.isArray(person.roles) ? person.roles[0]?.character : "")),
        photo: detailImage(person.profile_path, "w185")
      })),
    rating: rating(movie),
    voteAverage: Number.isFinite(movie.vote_average) ? movie.vote_average : null,
    voteCount: Number.isFinite(movie.vote_count) && movie.vote_count > 0 ? Math.floor(movie.vote_count) : 0,
    watch: normalizeWatchProviders(movie["watch/providers"], kind, movieDetailId(movie.id))
  };
}

async function fetchMovieDetails(token, id, kind = "movie") {
  const credits = kind === "tv" ? "aggregate_credits" : "credits";
  const movie = await cinemaAPI("/" + kind + "/" + id + "?language=" + LANGUAGE + "&append_to_response=" + credits + ",watch/providers", token);
  if (movieDetailId(movie.id) !== id) throw new Error("TMDB no ha devuelto una ficha válida.");
  // Si el apéndice no está disponible, probar el endpoint específico sin perder la ficha.
  let info = normalizeMovieDetails(movie, kind);
  if (!info.watch.known) {
    try {
      const providers = await cinemaAPI("/" + kind + "/" + id + "/watch/providers", token);
      info.watch = normalizeWatchProviders(providers, kind, id);
    } catch (_) {}
  }
  return info;
}

async function loadMovieDetails(value, force = false, mediaType = "movie") {
  const id = movieDetailId(value), kind = validMediaType(mediaType);
  if (!id || !kind) throw new Error("Película o serie no válida.");
  const cacheKey = kind + ":" + id;
  const entries = readMovieDetailsCache();
  // Compatibilidad con la caché de películas de la versión anterior.
  const item = entries[cacheKey] || (kind === "movie" ? entries[id] : null);
  const cached = item?.data?.id === id && Number.isFinite(item.savedAt) &&
    Array.isArray(item.data.cast) && Array.isArray(item.data.genres) && Array.isArray(item.data.directors) ? item : null;
  if (!force && cached && cached.data.watch?.known && !cached.data.watch.stale && Date.now() - cached.savedAt < DETAILS_TTL) {
    return { id, mediaType: kind, data: cached.data, stale: false, error: null };
  }
  try {
    const token = storedToken();
    const data = await fetchMovieDetails(token, id, kind);
    // Si TMDB no devuelve disponibilidad pero se conoce una consulta anterior, conservarla marcada como antigua.
    if (!data.watch.known && cached?.data?.watch?.known) {
      data.watch = { ...cached.data.watch, stale: true };
    }
    writeEntryCache(DETAILS_PATH, cacheKey, data, DETAILS_LIMIT);
    return { id, mediaType: kind, data, stale: false, error: null };
  } catch (error) {
    return { id, mediaType: kind, data: cached?.data || null, stale: !!cached, error: error.message || "No se pudo cargar la ficha." };
  }
}

// Catálogo de streaming, separado de las vistas de widgets y consultado solo al abrir su pestaña.
const STREAM_CACHE_PATH = fm.joinPath(cacheDir, "streaming-es.json");
const STREAM_CACHE_LIMIT = 40;


async function streamingCache(key, ttl, force, fetch) {
  const item = readEntryCache(STREAM_CACHE_PATH)[key];
  const cached = Array.isArray(item?.data) && Number.isFinite(item.savedAt) ? item : null;
  if (!force && cached && Date.now() - cached.savedAt < ttl) return { data: cached.data, stale: false, error: null };
  try {
    const data = await fetch();
    writeEntryCache(STREAM_CACHE_PATH, key, data, STREAM_CACHE_LIMIT);
    return { data, stale: false, error: null };
  } catch (error) {
    return { data: cached?.data || [], stale: !!cached, error: error.message || "No se pudo consultar el catálogo." };
  }
}

function streamingTitle(raw, kind, mode = "streaming") {
  const tv = kind === "tv";
  return dashboardMovie({
    id: raw.id,
    title: detailText(tv ? raw.name : raw.title) || detailText(tv ? raw.original_name : raw.original_title) || "Sin título",
    original_title: detailText(tv ? raw.original_name : raw.original_title),
    poster_path: raw.poster_path,
    overview: detailText(raw.overview, 4000),
    release_date: detailText(tv ? raw.first_air_date : raw.release_date, 10),
    vote_average: raw.vote_average, vote_count: raw.vote_count, genre_ids: raw.genre_ids, mediaType: kind
  }, mode);
}

async function loadStreamingCatalog(mediaType, providerValue, offer, force = false) {
  const kind = validMediaType(mediaType);
  const provider = providerValue === "all" ? "all" : movieDetailId(providerValue);
  if (!kind || !provider || !WATCH_OFFERS.includes(offer)) throw new Error("Filtro de streaming no válido.");
  const key = kind + ":" + provider + ":" + offer;
  const token = storedToken();
  const [providers, titles] = await Promise.all([
    loadProviders(kind, force, token),
    streamingCache("catalog:" + key, CACHE_MS, force, async () => {
      const path = "/discover/" + kind + "?language=" + LANGUAGE + "&watch_region=" + REGION +
        "&with_watch_monetization_types=" + offer + "&include_adult=false&sort_by=popularity.desc&page=1" +
        (provider === "all" ? "" : "&with_watch_providers=" + provider);
      const data = await cinemaAPI(path, token);
      if (!Array.isArray(data.results)) throw new Error("No se pudo consultar el catálogo.");
      return data.results.filter(x => x && movieDetailId(x.id) && x.adult !== true).slice(0, 20).map(x => streamingTitle(x, kind));
    })
  ]);
  return { key, mediaType: kind, provider, offer, providers: providers.data, titles: titles.data,
    stale: providers.stale || titles.stale, error: titles.error || providers.error || null,
    providersError: providers.error || null, titlesError: titles.error || null };
}

// Búsqueda bajo demanda; no se guarda un historial de consultas en disco.
async function searchCinemaTitles(queryValue, filter, pageNumber) {
  const query = typeof queryValue === "string" ? queryValue.trim().slice(0, 120) : "";
  if (!query || !["all", "movie", "tv"].includes(filter) ||
      !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 500) {
    throw new Error("Búsqueda no válida.");
  }
  const token = storedToken();
  const endpoint = filter === "all" ? "multi" : filter;
  const path = "/search/" + endpoint + "?query=" + encodeURIComponent(query) +
    "&language=" + LANGUAGE + "&include_adult=false&page=" + pageNumber;
  const data = await cinemaAPI(path, token);
  if (!Array.isArray(data.results)) throw new Error("TMDB no ha devuelto resultados válidos.");
  const titles = [], keys = new Set();
  for (const raw of data.results) {
    if (!raw || raw.adult === true || !movieDetailId(raw.id)) continue;
    const kind = filter === "all" ? raw.media_type : filter;
    // El endpoint multi también devuelve personas: mostrar únicamente títulos.
    if (!["movie", "tv"].includes(kind)) continue;
    const key = kind + ":" + raw.id;
    if (keys.has(key)) continue;
    keys.add(key);
    titles.push(streamingTitle(raw, kind, "search"));
  }
  const totalPages = Number.isFinite(data.total_pages) ? Math.min(500, Math.max(0, Math.floor(data.total_pages))) : pageNumber;
  return { query, filter, page: pageNumber, totalPages, titles };
}

// Lista personal. No depende de una cuenta TMDB ni de la caché de cartelera.
function watchlistKey(kind, id) { return kind + ":" + id; }

function watchlistPoster(value) {
  const match = typeof value === "string" && value.match(/^(?:https:\/\/image\.tmdb\.org\/t\/p\/w342)?(\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png))$/i);
  return match ? match[1] : null;
}

// Metadatos opcionales: mantienen la compatibilidad con listas antiguas.
const GENRE_FILTERS = [
  ["action","Acción","28","10759"],["adventure","Aventura","12","10759"],
  ["animation","Animación","16","16"],["comedy","Comedia","35","35"],
  ["crime","Crimen","80","80"],["documentary","Documental","99","99"],
  ["drama","Drama","18","18"],["family","Familia","10751","10751"],
  ["fantasy","Fantasía","14","10765"],["scifi","Ciencia ficción","878","10765"],
  ["mystery","Misterio","9648","9648"],["western","Western","37","37"],
  ["horror","Terror","27",null],["romance","Romance","10749",null],
  ["thriller","Suspense","53",null],["history","Historia","36",null],
  ["music","Música","10402",null],["war","Bélica","10752","10768"]
];
function genreNames(raw, kind) {
  const values = Array.isArray(raw?.genres) ? raw.genres.map(g => detailText(typeof g === "string" ? g : g?.name,80)).filter(Boolean) : [];
  if (values.length) return [...new Set(values)].slice(0,20);
  const ids = Array.isArray(raw?.genre_ids) ? raw.genre_ids.map(String) : [];
  const tvNames = {"10759":"Acción y aventura","10765":"Ciencia ficción y fantasía","10768":"Guerra y política","10762":"Infantil","10763":"Noticias","10764":"Reality","10766":"Soap","10767":"Talk"};
  return [...new Set(ids.map(id => (kind === "tv" && tvNames[id]) || GENRE_FILTERS.find(g => g[kind === "tv" ? 3 : 2] === id)?.[1]).filter(Boolean))].slice(0,20);
}
function runtimeMinutes(raw, kind) {
  if (kind !== "movie") return null;
  const n = raw?.runtimeMinutes ?? raw?.runtime;
  if (Number.isFinite(n) && n > 0 && n <= 20000) return Math.round(n);
  if (typeof n === "string" && /^(?:\d+ h(?: \d+ min)?|\d+ min)$/.test(n)) {
    const total = Number(n.match(/(\d+) h/)?.[1] || 0)*60 + Number(n.match(/(\d+) min/)?.[1] || 0);
    return total > 0 && total <= 20000 ? total : null;
  }
  return null;
}
function collectionMetadata(raw, kind) {
  return {genres:genreNames(raw,kind),runtimeMinutes:runtimeMinutes(raw,kind),metadataChecked:raw?.metadataChecked===true};
}
function enrichEntry(entry, cache) {
  const info = cache[watchlistKey(entry.mediaType,entry.id)]?.data || (entry.mediaType==="movie"?cache[entry.id]?.data:null);
  const meta = collectionMetadata(info,entry.mediaType);
  return {...entry, genres:meta.genres.length?meta.genres:entry.genres||[], runtimeMinutes:meta.runtimeMinutes??entry.runtimeMinutes??null};
}
function normalizeWatchlistEntry(raw, addedAt) {
  const id = movieDetailId(raw?.id);
  const kind = raw?.mediaType;
  const title = detailText(raw?.title, 300);
  if (!id || !["movie", "tv"].includes(kind) || !title) throw new Error("Película o serie no válida.");
  const date = typeof raw.release_date === "string" ? raw.release_date : raw.releaseDate;
  const score = raw.vote_average ?? raw.voteAverage;
  const votes = raw.vote_count ?? raw.voteCount;
  return {
    id, mediaType: kind, title,
    original_title: detailText(raw.original_title || raw.originalTitle, 300),
    poster_path: watchlistPoster(raw.poster_path || raw.poster),
    release_date: Number.isFinite(dateNumber(date)) ? date : "",
    overview: detailText(raw.overview, 8000),
    vote_average: Number.isFinite(score) && score >= 0 && score <= 10 ? score : null,
    vote_count: Number.isFinite(votes) && votes >= 0 ? Math.floor(votes) : 0,
    ...collectionMetadata(raw,kind),
    addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now()
  };
}

function validPersonalRating(value) {
  return value === null || (Number.isInteger(value) && value >= 1 && value <= 10);
}

function readPersonalCollection() {
  if (!fm.fileExists(WATCHLIST_PATH)) return { entries: [], watched: [] };
  let data;
  try { data = JSON.parse(fm.readString(WATCHLIST_PATH)); } catch (_) {
    throw new Error("No se pudo leer Mi lista. Los datos no se han sobrescrito.");
  }
  if (![1, 2].includes(data?.version) || !Array.isArray(data.entries) ||
      (data.version === 2 && !Array.isArray(data.watched))) {
    throw new Error("El archivo de Mi lista no es válido. Los datos no se han sobrescrito.");
  }
  const entries = [], watched = [], keys = new Set();
  for (const raw of data.entries) {
    let entry;
    try { entry = normalizeWatchlistEntry(raw, raw?.addedAt); }
    catch (_) { throw new Error("Mi lista contiene datos no válidos. No se ha modificado el archivo."); }
    const key = watchlistKey(entry.mediaType, entry.id);
    if (!keys.has(key)) { keys.add(key); entries.push(entry); }
  }
  // Una lista de versión 1 (anterior) se conserva intacta y empieza sin historial.
  for (const raw of data.version === 2 ? data.watched : []) {
    let entry;
    try { entry = normalizeWatchlistEntry(raw, raw?.addedAt); }
    catch (_) { throw new Error("El historial contiene datos no válidos. No se ha modificado el archivo."); }
    const key = watchlistKey(entry.mediaType, entry.id);
    if (keys.has(key) || !validPersonalRating(raw.personalRating) ||
        !Number.isFinite(raw.watchedAt) || raw.watchedAt <= 0) {
      throw new Error("El historial no es válido. No se ha modificado el archivo.");
    }
    keys.add(key);
    watched.push({ ...entry, watchedAt: raw.watchedAt, personalRating: raw.personalRating });
  }
  return {
    entries: entries.sort((a,b) => b.addedAt - a.addedAt),
    watched: watched.sort((a,b) => b.watchedAt - a.watchedAt)
  };
}

function readWatchlist() { return readPersonalCollection().entries; }
function safeWatchlistEntries() {
  try { return readWatchlist(); } catch (_) { return []; }
}

function writePersonalCollection(collection) {
  // La transición pendientes → vistas y la nota se guardan en la misma escritura.
  if (fm.fileExists(WATCHLIST_PATH)) {
    fm.writeString(WATCHLIST_PATH + ".bak", fm.readString(WATCHLIST_PATH));
  }
  fm.writeString(WATCHLIST_PATH, JSON.stringify({
    version: 2, entries: collection.entries, watched: collection.watched
  }, null, 2));
}

function watchlistDashboard() {
  try {
    const collection = readPersonalCollection(), cache = readMovieDetailsCache();
    return {
      watchlist: collection.entries.map(entry => ({ ...dashboardMovie(enrichEntry(entry,cache), "watchlist"), addedAt: entry.addedAt })),
      watched: collection.watched.map(entry => ({
        ...dashboardMovie(enrichEntry(entry,cache), "watched"), addedAt: entry.addedAt,
        watchedAt: entry.watchedAt, personalRating: entry.personalRating
      })),
      watchlistError: null
    };
  } catch (error) {
    return { watchlist: [], watched: [], watchlistError: error.message || "No se pudo abrir Mi lista." };
  }
}

function changeWatchlist(event) {
  const id = movieDetailId(event.id), kind = event.mediaType;
  if (!id || !["movie", "tv"].includes(kind) || typeof event.add !== "boolean") {
    throw new Error("Selección no válida.");
  }
  const collection = readPersonalCollection(), list = collection.entries;
  const key = watchlistKey(kind, id);
  const index = list.findIndex(entry => watchlistKey(entry.mediaType, entry.id) === key);
  if (event.add) {
    if (index >= 0) return "Ya está en Mi lista.";
    if (collection.watched.some(entry => watchlistKey(entry.mediaType, entry.id) === key)) {
      throw new Error("Ya está en Vistas. Puedes volver a pendientes desde su valoración.");
    }
    const entry = normalizeWatchlistEntry(event.entry || {}, Date.now());
    if (entry.id !== id || entry.mediaType !== kind) throw new Error("Los datos del título no coinciden.");
    list.unshift(enrichEntry(entry,readMovieDetailsCache()));
  } else {
    if (index < 0) return "El título ya no está en Mi lista.";
    list.splice(index, 1);
  }
  writePersonalCollection(collection);
  return event.add ? "Añadido a Mi lista." : "Eliminado de Mi lista.";
}

function changeWatched(event) {
  const id = movieDetailId(event.id), kind = event.mediaType, intent = event.intent;
  if (!id || !["movie", "tv"].includes(kind) || !["save", "pending", "remove"].includes(intent)) {
    throw new Error("Selección no válida.");
  }
  const collection = readPersonalCollection();
  const matches = entry => entry.mediaType === kind && entry.id === id;
  const old = collection.watched.find(matches);
  const pending = collection.entries.find(matches);
  if (intent === "save") {
    if (!validPersonalRating(event.score)) throw new Error("Elige una nota del 1 al 10 o deja el título sin puntuar.");
    const entry = normalizeWatchlistEntry(event.entry || old || pending || {}, old?.addedAt || pending?.addedAt || Date.now());
    if (entry.id !== id || entry.mediaType !== kind) throw new Error("Los datos del título no coinciden.");
    collection.entries = collection.entries.filter(entry => !matches(entry));
    collection.watched = collection.watched.filter(entry => !matches(entry));
    const previous=old||pending;
    if(previous){if(!entry.genres.length)entry.genres=previous.genres;entry.runtimeMinutes=entry.runtimeMinutes??previous.runtimeMinutes;entry.metadataChecked=entry.metadataChecked||previous.metadataChecked;}
    collection.watched.unshift({ ...enrichEntry(entry,readMovieDetailsCache()), watchedAt: old?.watchedAt || Date.now(), personalRating: event.score });
    writePersonalCollection(collection);
    if (old) return event.score === null ? "Valoración eliminada. Sigue en Vistas." : "Tu valoración se ha actualizado.";
    return event.score === null ? "Marcado como visto." : "Marcado como visto y valoración guardada.";
  }
  if (!old) return "El título ya no está en Vistas.";
  collection.watched = collection.watched.filter(entry => !matches(entry));
  if (intent === "pending") {
    collection.entries = collection.entries.filter(entry => !matches(entry));
    collection.entries.unshift(normalizeWatchlistEntry(old, Date.now()));
  }
  writePersonalCollection(collection);
  return intent === "pending" ? "Devuelto a Pendientes." : "Eliminado del historial de Vistas.";
}

// Completar metadatos de registros antiguos bajo petición, sin alterar notas ni fechas.
async function completeCollectionMetadata(section) {
  if (!["watched","pending"].includes(section)) throw new Error("Sección no válida.");
  const collection=readPersonalCollection(), cache=readMovieDetailsCache();
  const list=section==="watched"?collection.watched:collection.entries;
  const token=storedToken();
  let changed=0, failed=0;
  const pending=[];
  for(let i=0;i<list.length;i++){
    const entry=list[i], enriched=enrichEntry(entry,cache);
    if(JSON.stringify(entry)!==JSON.stringify(enriched)){list[i]=enriched;changed++;}
    if(!enriched.metadataChecked&&(!enriched.genres.length||(enriched.mediaType==="movie"&&!enriched.runtimeMinutes)))pending.push(i);
  }
  const batch=pending.slice(0,4);
  if(batch.length&&!token&&changed===0)throw new Error("Configura TMDB para completar los datos.");
  if(token)await Promise.all(batch.map(async i=>{
    const entry=list[i];
    try{
      const data=await cinemaAPI("/"+entry.mediaType+"/"+entry.id+"?language="+LANGUAGE,token);
      if(movieDetailId(data.id)!==entry.id)throw new Error("Ficha no válida.");
      const meta=collectionMetadata(data,entry.mediaType);
      list[i]={...entry,genres:meta.genres.length?meta.genres:entry.genres,runtimeMinutes:meta.runtimeMinutes??entry.runtimeMinutes,metadataChecked:true};
      changed++;
    }catch(_){failed++;}
  }));
  if(changed)writePersonalCollection(collection);
  const remaining=pending.length-(token?batch.length-failed:0);
  return (changed?"Datos actualizados. ":"")+(failed?"No se pudieron consultar "+failed+" títulos. ":"")+(remaining?remaining+" títulos pendientes de completar.":"No hay más datos pendientes de consultar.");
}
async function loadProviders(kind, force = false, token = storedToken()) {
  if (!["movie","tv"].includes(kind)) throw new Error("Tipo no válido.");
  return streamingCache("providers:" + kind, DETAILS_TTL, force, async () => {
    const data = await cinemaAPI("/watch/providers/" + kind + "?language=" + LANGUAGE + "&watch_region=" + REGION, token);
    if (!Array.isArray(data.results)) throw new Error("No se pudieron consultar las plataformas.");
    return uniqueProviders(data.results);
  });
}

async function recommendTitles(event) {
  const kind=event.mediaType, source=event.source, genre=event.genre, provider=event.provider;
  const score=event.score, duration=event.duration;
  const selected=GENRE_FILTERS.find(g=>g[0]===genre);
  const gid=selected?.[kind==="tv"?3:2];
  if(!["movie","tv"].includes(kind)||!["pending","discover"].includes(source)||
    (genre!=="all"&&!gid)||!["all","5","6","7","8","9"].includes(score)||
    !["all","90","120","150","180"].includes(duration)||(kind==="tv"&&duration!=="all")||
    !(provider==="all"||movieDetailId(provider))||(source==="pending"&&provider!=="all"))throw new Error("Filtros no válidos.");
  const collection=readPersonalCollection(), cache=readMovieDetailsCache(), seen=new Set(collection.watched.map(m=>watchlistKey(m.mediaType,m.id)));
  const today=todayInSpain();
  let titles=[], missing=0, stale=false, error=null;
  if(source==="pending"){
    const label=selected?.[1].toLowerCase();
    for(const entry of collection.entries){
      if(entry.mediaType!==kind||(entry.release_date&&entry.release_date>today)||seen.has(watchlistKey(kind,entry.id)))continue;
      const m=enrichEntry(entry,cache);
      if(score!=="all"&&(!m.vote_count||!Number.isFinite(m.vote_average)||m.vote_average<Number(score)))continue;
      if(genre!=="all"&&!m.genres.length||duration!=="all"&&!m.runtimeMinutes){missing++;continue}
      if(genre!=="all"&&!m.genres.some(g=>g.toLowerCase()===label||(genre==="thriller"&&/thriller|suspense/i.test(g))||(genre==="war"&&/b[eé]lica|guerra/i.test(g))||(kind==="tv"&&((["action","adventure"].includes(genre)&&/acci[oó]n|aventura/i.test(g))||(["scifi","fantasy"].includes(genre)&&/ciencia ficci[oó]n|fantas[ií]a/i.test(g))||(genre==="war"&&/guerra|pol[ií]tica|b[eé]lica/i.test(g))))))continue;
      if(duration!=="all"&&m.runtimeMinutes>Number(duration))continue;
      titles.push(dashboardMovie(m,"recommend"));
    }
  }else{
    const token=storedToken();
    const dateParam=kind==="movie"?"primary_release_date.lte":"first_air_date.lte";
    const path="/discover/"+kind+"?language="+LANGUAGE+"&watch_region="+REGION+"&with_watch_monetization_types=flatrate&include_adult=false&sort_by=popularity.desc&"+dateParam+"="+today+"&vote_count.gte=10"+
      (provider==="all"?"":"&with_watch_providers="+provider)+(gid?"&with_genres="+gid:"")+
      (score==="all"?"":"&vote_average.gte="+score)+(duration==="all"?"":"&with_runtime.lte="+duration);
    const result=await streamingCache("recommend:"+kind+":"+genre+":"+provider+":"+score+":"+duration,CACHE_MS,false,async()=>{
      const data=await cinemaAPI(path+"&page=1",token);
      if(!Array.isArray(data.results))throw new Error("No se pudieron consultar sugerencias.");
      return data.results.filter(x=>x&&movieDetailId(x.id)&&x.adult!==true).map(x=>streamingTitle(x,kind,"recommend"));
    });
    stale=result.stale;error=result.error;
    titles=result.data.filter(m=>!seen.has(watchlistKey(kind,m.id))&&(score==="all"||(m.voteCount>0&&m.voteAverage>=Number(score)))&&(!m.releaseDate||m.releaseDate<=today));
  }
  const unique=new Map();
  for(const m of titles)unique.set(watchlistKey(m.mediaType,m.id),m);
  return {titles:[...unique.values()],missing,stale,error};
}

// Renderizar primero con la caché; las peticiones de red se hacen bajo demanda.
function makeDashboardState(connected) {
  return { views: readSettings().views, connected, lists: {}, status: {}, needsRefresh: false, ...watchlistDashboard() };
}
function setDashboardList(state, result) {
  const mode = result.mode;
  const pool = mode === "upcoming" ? upcomingSelection(result.movies) : result.movies;
  state.lists[mode] = pool.map(movie => dashboardMovie(movie, mode));
  state.status[mode] = { stale: !!result.stale, savedAt: result.savedAt || null, error: result.error || null };
}
function cachedDashboardState() {
  const state = makeDashboardState(!!storedToken());
  for (const mode of DASHBOARD_CATALOGS) {
    const cache = readCache(mode), stale = !catalogCacheFresh(mode, cache);
    setDashboardList(state, {mode, movies:cache?.movies || [], stale, savedAt:cache?.savedAt,
      error:state.connected ? null : "Configura tu token de TMDB para actualizar."});
    if (state.connected && stale) state.needsRefresh = true;
  }
  return state;
}
async function dashboardState(force = false, preloaded = {}) {
  const token = storedToken(), state = makeDashboardState(!!token);
  const results = await Promise.all(DASHBOARD_CATALOGS.map(async mode => {
    if(preloaded[mode]) return preloaded[mode];
    try {
      if (!token) {
        const cache = readCache(mode);
        return { mode, movies: cache?.movies || [], stale: true, savedAt: cache?.savedAt, error: "Configura tu token de TMDB para actualizar." };
      }
      return await loadMovies(token, mode, force);
    } catch (error) {
      const cache = readCache(mode);
      return { mode, movies: cache?.movies || [], stale: true, savedAt: cache?.savedAt, error: error.message || "No se pudo actualizar." };
    }
  }));
  for (const result of results) setDashboardList(state, result);
  state.connected = !!storedToken();
  return state;
}

function safeJSON(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function dashboardHTML(state) {
  return DASHBOARD_TEMPLATE.replace("__INITIAL_STATE__", () => safeJSON({...state,genreFilters:GENRE_FILTERS}));
}

async function showDashboard(initialSection = "home", movieId = null, mediaType = "movie") {
  let state = cachedDashboardState();
  state.initialSection = ["home", "now", "upcoming", "topRated", "streaming", "watchlist", "search", "settings", "stats", "recommend"].includes(initialSection) ? initialSection : "home";
  state.initialMovieId = movieId === null ? null : String(movieId);
  state.initialMediaType = mediaType === "tv" ? "tv" : "movie";
  const web = new WebView();
  const prefix = "cinema-action://local/";
  let closed = false, active = null;
  const processed = new Set();

  // Mismo mecanismo de navegación local que PocketOS: sin callbacks JS en espera.
  // La URL solamente contiene un identificador de petición, nunca el token ni los datos.
  async function process(event) {
    if (!event || !/^\d+-\d+$/.test(event.bridgeId) || processed.has(event.bridgeId)) return null;
    processed.add(event.bridgeId);
    let message = "", saved = false, movieDetail = null, streaming = null, searched = null, recommendations = null, recProviders = null, watchlistSaved = false, watchedSaved = false;
    try {
      if (event.action === "saveView") {
        state.views = saveWidgetView(event.size, event.mode).views;
        message = "Vista guardada · " + ({small:"Pequeño",medium:"Mediano",large:"Grande",xl:"XL"}[event.size]) + ". Pulsa ↻ en el widget para recargarlo.";
        saved = true;
      } else if (event.action === "refresh" || event.action === "initialRefresh") {
        state = await dashboardState(event.action === "refresh");
        const warning = DASHBOARD_CATALOGS.map(mode => state.status[mode].error).find(Boolean) ||
          (DASHBOARD_CATALOGS.some(mode => state.status[mode].stale) ? "Mostrando datos guardados; no se pudo actualizar todo." : "");
        message = warning || (event.action === "refresh" ? "Cartelera, estrenos y ranking actualizados." : "");
      } else if (event.action === "token") {
        const newToken = await promptToken();
        if (newToken) {
          const verified = await getMovieList(newToken, "now");
          Keychain.set(TOKEN_KEY, newToken);
          state = await dashboardState(true, {now: saveCatalogResult("now", verified)});
          message = state.connected ? "Token verificado y guardado." : "No se pudo mantener la conexión. Revisa el token en Ajustes.";
        }
      } else if (event.action === "watchlistSet") {
        message = changeWatchlist(event);
        watchlistSaved = true;
        Object.assign(state, watchlistDashboard());
      } else if (event.action === "watchedSet") {
        message = changeWatched(event);
        watchedSaved = true;
        Object.assign(state, watchlistDashboard());
      } else if (event.action === "refreshWatchlist") {
        Object.assign(state, watchlistDashboard());
        message = state.watchlistError || "Mi lista actualizada.";
      } else if (event.action === "completeMetadata") {
        message = await completeCollectionMetadata(event.section);
        Object.assign(state, watchlistDashboard());
      } else if (event.action === "recommendProviders") {
        recProviders = await loadProviders(event.mediaType, event.force === true);
      } else if (event.action === "recommendTitles") {
        recommendations = await recommendTitles(event);
      } else if (event.action === "movieDetails") {
        movieDetail = await loadMovieDetails(event.movieId, event.force === true, event.mediaType);
        Object.assign(state, watchlistDashboard());
      } else if (event.action === "streamingCatalog") {
        streaming = await loadStreamingCatalog(event.mediaType, event.provider, event.offer, event.force === true);
      } else if (event.action === "searchTitles") {
        searched = await searchCinemaTitles(event.query, event.filter, event.pageNumber);
      } else if (event.action === "openWatch") {
        const id = movieDetailId(event.id), kind = validMediaType(event.mediaType);
        if (!id || !kind) throw new Error("Contenido no válido.");
        Safari.open(watchLink(event.link, kind, id));
      } else if (event.action === "openMovie") {
        const id = movieDetailId(event.id), kind = validMediaType(event.mediaType);
        if (id && kind) Safari.open("https://www.themoviedb.org/" + kind + "/" + id + "?language=es-ES");
      } else if (event.action === "openTMDB") {
        Safari.open("https://www.themoviedb.org/");
      } else {
        throw new Error("Acción no reconocida.");
      }
      return { bridgeId: event.bridgeId, state, message, saved, movieDetail, streaming, searched, recommendations, recProviders, watchlistSaved, watchedSaved };
    } catch (error) {
      return { bridgeId: event.bridgeId, state, message: error.message || "No se pudo completar la acción.", saved: false };
    }
  }

  web.shouldAllowRequest = request => {
    const url = String(request.url || "");
    if (!url.startsWith(prefix)) return true;
    const id = url.slice(prefix.length);
    if (!closed && /^\d+-\d+$/.test(id)) {
      const previous = active || Promise.resolve();
      const task = previous.then(async () => {
        if (closed) return;
        const raw = await web.evaluateJavaScript("JSON.stringify(window.cinemaPending())", false);
        const event = JSON.parse(raw);
        if (!event || event.bridgeId !== id) return;
        const result = await process(event);
        if (result && !closed) await web.evaluateJavaScript("window.cinemaReply(" + safeJSON(result) + ")", false);
      }).catch(async () => {
        if (!closed) {
          try { await web.evaluateJavaScript("window.cinemaBridgeError(" + safeJSON(id) + ")", false); } catch (_) {}
        }
      });
      active = task;
      task.then(() => { if (active === task) active = null; });
    }
    return false;
  };

  // La primera renderización no carga imágenes remotas; se habilitan después de abrir la página.
  await web.loadHTML(dashboardHTML(state));
  await web.present(true);
  closed = true;
  if (active) await active;
  // Conservar un cambio explícito de vista si se cerró justo al pulsar Guardar.
  // No repetir acciones de red ni abrir enlaces al cerrar.
  try {
    const raw = await web.evaluateJavaScript("JSON.stringify(window.cinemaPending())", false);
    const pending = JSON.parse(raw);
    if (pending?.action === "saveView" || pending?.action === "watchlistSet" || pending?.action === "watchedSet") {
      const result = await process(pending);
      if (result && ((pending.action === "saveView" && !result.saved) || (pending.action === "watchlistSet" && !result.watchlistSaved) || (pending.action === "watchedSet" && !result.watchedSaved))) await showMessage("Cinema", result.message);
    }
  } catch (_) {}
}

const DASHBOARD_TEMPLATE = String.raw`
<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>insideIOS Cinema</title>
<style>
:root{color-scheme:dark;--bg:#0e0e13;--panel:#1a1b24;--line:#2c2d37;--white:#f7f7fa;--muted:#a0a1ae;--gold:#f3c776;--radius:20px}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;min-height:100%;background:var(--bg);color:var(--white);font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif}
body{padding:env(safe-area-inset-top) 0 calc(83px + env(safe-area-inset-bottom))}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
button:disabled{opacity:.45}
h1,h2,h3,p{margin:0}
header{height:80px;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.brand small{display:block;color:var(--muted);font-size:11px;font-weight:600;letter-spacing:1.6px}
.brand h1{font-size:34px;letter-spacing:-1.6px;font-weight:760;line-height:1.05}
.iconButton{width:44px;height:44px;background:var(--panel);border:1px solid var(--line);border-radius:16px;font-size:23px}
.headerActions{display:flex;align-items:center;gap:8px}
.headerActions .searchToggle{display:grid;place-items:center}
.headerActions .searchToggle svg{width:22px;height:22px}
.searchToggle.active{color:var(--gold);border-color:#68543a;background:#342b24}
.searchForm{display:flex;align-items:center;gap:8px;margin:2px 0 15px}
.searchField{display:flex;align-items:center;gap:8px;flex:1;min-width:0;background:#252632;border:1px solid #3b3d48;border-radius:16px;padding:0 12px}
.searchField:focus-within{border-color:#a88c62}
.searchField>svg{width:20px;height:20px;flex:0 0 20px;color:var(--muted)}
.searchInput{border:0;outline:0;background:transparent;color:var(--white);font:inherit;font-size:16px;padding:14px 0;width:100%;min-width:0;appearance:none;-webkit-appearance:none}
.searchInput::placeholder{color:#838496}
.searchInput::-webkit-search-cancel-button{display:none}
.searchClear{color:var(--muted);font-size:20px;line-height:1;width:24px;height:28px;flex:0 0 24px}
.searchClear[hidden]{display:none}
.searchSubmit{color:#15110c;background:var(--gold);border:1px solid var(--gold);padding:13px 15px;border-radius:15px;font-size:14px;font-weight:750}
.searchFilters{margin:0 0 17px}
.searchResults{display:grid;gap:10px}
.searchRow{display:flex;align-items:center;gap:12px;padding:10px 12px;background:var(--panel);border:1px solid var(--line);border-radius:17px;width:100%;text-align:left}
.searchRow .poster{width:53px;flex:0 0 53px;border-radius:9px}
.searchRow .searchMeta{flex:1;min-width:0}
.searchRow h3{font-size:15px;line-height:1.28;margin-bottom:5px;overflow-wrap:anywhere}
.searchRow .subtle{font-size:12px;margin-bottom:3px}
.searchRow .score{font-size:11px}
.searchMore{display:block;width:100%;border:1px solid #514b40;border-radius:14px;background:#302a23;color:var(--gold);font-size:14px;font-weight:700;padding:13px;margin-top:3px}
.searchEmpty{text-align:center;border:1px solid var(--line);border-radius:20px;background:var(--panel);padding:29px 20px;color:var(--muted);font-size:14px;line-height:1.5}
.searchEmpty svg{display:block;margin:0 auto 13px;width:30px;height:30px;color:var(--gold)}
.searchNotice{margin:3px 0 0}
.searchResultTitle{font-size:13px;color:var(--muted);margin:0 0 9px;overflow-wrap:anywhere}

main{padding:0 18px 24px;max-width:760px;margin:auto}
.section{margin-top:24px}
.sectionHead{display:flex;gap:10px;justify-content:space-between;align-items:center;margin-bottom:12px}
.sectionHead h2{font-size:20px;letter-spacing:-.4px}
.sectionHead button{font-size:13px;font-weight:650;color:var(--gold)}
.pageIntro{padding:7px 2px 15px}
.pageIntro h2{font-size:28px;letter-spacing:-.8px}
.pageIntro p{font-size:13px;color:var(--muted);margin-top:5px}
.hero{width:100%;min-height:228px;position:relative;text-align:left;background:#20212a;border-radius:25px;overflow:hidden;border:1px solid #33333e;display:flex;align-items:flex-end}
.hero .heroPoster{position:absolute;width:55%;height:100%;right:0;top:0;object-fit:cover;opacity:.9}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#181820 24%,#181820bf 44%,#18182011 100%),linear-gradient(0deg,#181820 0%,transparent 55%);pointer-events:none}
.heroText{position:relative;z-index:1;width:70%;padding:22px}
.heroText .eyebrow{font-size:11px;color:var(--gold);font-weight:750;letter-spacing:.5px}
.heroText h2{font-size:25px;line-height:1.12;letter-spacing:-.5px;margin:9px 0}
.heroText p{font-size:13px;line-height:1.4;color:#ceced8}
.heroText .tag{display:inline-block;margin-top:12px;color:var(--gold);font-weight:700;font-size:13px}
.horizontal{display:flex;gap:12px;overflow-x:auto;scrollbar-width:none;padding-bottom:3px}
.horizontal::-webkit-scrollbar{display:none}
.horizontal .movie{flex:0 0 116px}
.movieGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 12px}
.movie{display:block;text-align:left;min-width:0;width:100%}
.poster{position:relative;width:100%;aspect-ratio:2/3;background:#252632;border-radius:13px;overflow:hidden;border:1px solid #343440}
.poster img{height:100%;width:100%;object-fit:cover;display:block;position:relative}
.poster .placeholder{position:absolute;inset:0;display:grid;place-items:center;color:#696d7c;font-size:12px}
.movie .movieTitle{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:14px;font-weight:650;line-height:1.3;margin:7px 0 4px;min-height:35px}
.horizontal .movieTitle{font-size:12px;min-height:31px}
.score{color:var(--gold);font-size:12px;line-height:1.3;font-weight:700}
.subtle{color:var(--muted);font-size:12px;line-height:1.4}
.list{display:grid;gap:9px}
.listItem{display:flex;align-items:center;gap:13px;padding:11px;background:var(--panel);border:1px solid var(--line);border-radius:17px;text-align:left;width:100%}
.listItem .poster{width:46px;flex:0 0 46px;border-radius:8px}
.listText{flex:1;min-width:0}
.listText h3{font-size:15px;line-height:1.25;margin-bottom:4px}
.listCount{font-size:13px;font-weight:700;color:var(--gold);text-align:right;white-space:nowrap}
.notice{padding:13px 15px;border:1px solid #49414b;background:#24212b;border-radius:15px;margin-bottom:14px;font-size:12px;line-height:1.45;color:#e0d0da}
.empty{padding:30px 18px;text-align:center;border:1px solid var(--line);border-radius:20px;background:var(--panel);color:var(--muted);font-size:14px;line-height:1.4}
.tabbar{position:fixed;left:0;right:0;bottom:0;padding:10px 5px calc(13px + env(safe-area-inset-bottom));display:flex;justify-content:space-around;z-index:8;background:#15151eea;backdrop-filter:blur(20px);border-top:1px solid var(--line)}
.tabbar button{display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;color:#9798a9;font-size:10px;white-space:nowrap;letter-spacing:-.15px;font-weight:650;padding:4px 0}
.tabbar .active{color:var(--gold)}
.tabbar .navIcon{width:26px;height:25px;display:grid;place-items:center;font-size:22px;font-weight:450;line-height:25px}
.tabbar .navIcon svg{width:24px;height:24px;display:block}
@media(min-width:390px){.tabbar button{font-size:11px}}
.watchlistHead{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}
.watchlistCount{height:44px;min-width:44px;border-radius:14px;padding:4px 11px;display:grid;place-items:center;background:#302a23;border:1px solid #554832;color:var(--gold);font-size:21px;font-weight:700}
.watchlistFilters{margin:8px 0 16px}
.watchlistRows{display:grid;gap:10px}
.watchlistRow{display:flex;align-items:center;gap:10px;padding:10px;background:var(--panel);border:1px solid var(--line);border-radius:18px}
.watchlistTitle{display:flex;align-items:center;gap:12px;min-width:0;flex:1;text-align:left}
.watchlistTitle .poster{width:53px;flex:0 0 53px;border-radius:9px}
.watchlistTitle .watchInfo{flex:1;min-width:0}
.watchlistTitle h3{font-size:14px;line-height:1.28;margin:0 0 6px;overflow-wrap:anywhere}
.watchlistTitle .subtle{font-size:11px;margin-bottom:4px}
.watchlistRemove{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border-radius:12px;border:1px solid #3c3d48;background:#272833;color:#a6a7b3}
.watchlistRemove svg,.watchlistAction svg,.watchlistEmpty svg,.savedBadge svg{width:20px;height:20px;display:block}
.watchlistRemove:disabled{opacity:.4}
.watchlistEmpty{text-align:center;border:1px solid var(--line);border-radius:22px;background:var(--panel);padding:31px 22px;margin-top:8px}
.watchlistEmpty .emptyIcon{display:grid;place-items:center;margin:0 auto 15px;width:56px;height:56px;border-radius:18px;color:var(--gold);background:#342d23;border:1px solid #5b4b34}
.watchlistEmpty .emptyIcon svg{width:27px;height:27px}
.watchlistEmpty h3{font-size:18px;margin-bottom:8px}
.watchlistEmpty p{font-size:13px;color:var(--muted);line-height:1.5;margin:0 0 18px}
.watchlistAction{display:flex;justify-content:center;align-items:center;gap:8px;width:100%;border:1px solid #a68a58;border-radius:14px;background:#3e3426;color:var(--gold);font-size:14px;font-weight:700;padding:12px;margin:0 0 15px}
.watchlistAction.saved{background:#282a35;border-color:#494c59;color:#e4e4ed}
.watchlistAction:disabled{opacity:.45}
.savedBadge{position:absolute;top:6px;right:6px;z-index:2;border-radius:8px;display:grid;place-items:center;width:25px;height:25px;background:#15151ce8;color:var(--gold);border:1px solid #5a4a30}
.savedBadge svg{width:14px;height:14px}
.seenBadge{width:auto;min-width:28px;padding:3px 6px;font-size:10px;font-weight:700;color:#a6e2bb;background:#14291fe8;border-color:#427253;white-space:nowrap}
.historySwitch{margin:2px 0 12px}
.watchlistHead h2{margin-bottom:3px}
.watchedSummary{display:flex;align-items:center;gap:12px;padding:13px 15px;background:#1f2429;border:1px solid #39463f;border-radius:16px;margin:2px 0 14px}
.watchedSummary strong{font-size:23px;line-height:1;color:#a6e2bb;font-weight:750}
.watchedSummary p{font-size:12px;color:var(--muted);line-height:1.4}
.watchedSort{display:flex;gap:7px;margin:0 0 14px}
.watchedSort button{font-size:12px;padding:8px 11px;border:1px solid #353641;border-radius:12px;color:var(--muted);background:#22232b}
.watchedSort button.on{color:var(--gold);border-color:#705b42;background:#332b24}
.personalScore{min-width:54px;text-align:center;padding:8px 6px;border-radius:12px;border:1px solid #756044;background:#322a21;color:var(--gold)}
.personalScore b{display:block;font-size:18px;line-height:1.1;font-weight:750}
.personalScore small{display:block;font-size:10px;margin-top:3px;color:#cebb96}
.personalScore.unrated{background:#24252d;border-color:#3e404a;color:var(--muted)}
.personalScore.unrated b{font-size:14px}
.personalScore.unrated small{color:var(--muted)}
.personalActions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:0 0 15px}
.personalActions .watchlistAction{margin:0;font-size:12px;line-height:1.3;padding:11px 6px}
.personalActions .watchlistAction svg{width:17px;height:17px;flex:0 0 17px}
.markWatched{display:flex;align-items:center;justify-content:center;gap:6px;border:1px solid #455e51;border-radius:14px;background:#24332b;color:#b1e2c2;font-size:12px;line-height:1.3;font-weight:700;padding:10px 6px}
.markWatched svg{width:18px;height:18px;flex:0 0 18px}
.personalRated{display:flex;align-items:center;gap:12px;border:1px solid #485b4d;border-radius:16px;background:#232f28;padding:11px 12px;margin:0 0 16px}
.personalRated>div:first-child{flex:1;min-width:0}
.personalRated h3{font-size:14px;color:#bce9cc;margin:0 0 4px}
.personalRated p{font-size:12px;color:var(--muted)}
.personalRated button{border:1px solid #627d6a;background:#304335;color:#def1e4;border-radius:11px;padding:9px 10px;font-weight:650;font-size:12px}
.ratingIntro{display:flex;gap:13px;align-items:center;margin-bottom:18px}
.ratingIntro .poster{width:58px;flex:0 0 58px;border-radius:10px}
.ratingIntro h3{font-size:17px;line-height:1.25;margin-bottom:5px}
.ratingPanel{border:1px solid #494134;border-radius:20px;background:#222025;padding:19px 14px;margin-bottom:16px;text-align:center}
.ratingValue{font-size:45px;font-weight:780;letter-spacing:-2px;color:var(--gold);line-height:1.12;margin:3px 0 17px}
.ratingValue small{font-size:20px;font-weight:600;letter-spacing:0;color:var(--muted)}
.ratingValue.unrated{font-size:25px;letter-spacing:-.4px;margin:12px 0 20px}
.ratingChoices{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.ratingChoices button{font-size:17px;font-weight:700;padding:12px 0;border-radius:12px;border:1px solid #47434d;background:#2c2b34;color:var(--white)}
.ratingChoices button.on{background:var(--gold);border-color:var(--gold);color:#17130d}
.ratingChoices button:disabled{opacity:.55}
.clearRating{font-size:12px;font-weight:650;color:var(--muted);margin:15px 0 1px;padding:5px}
.ratingBack{margin:10px auto 0;color:var(--muted);font-size:13px;padding:12px;display:block}
.ratingManage{border-top:1px solid var(--line);margin-top:17px;padding-top:13px}
.ratingManage button{display:block;width:100%;text-align:left;color:#e0e0e8;padding:11px 0;font-size:14px}
.ratingManage button.danger{color:#eaa0a0}


.streamFilters{padding:13px;border:1px solid var(--line);border-radius:20px;background:var(--panel);margin-bottom:18px}
.streamFilters .segment{margin:0 0 12px}
.streamLabel{display:block;color:var(--muted);font-size:11px;font-weight:650;margin:10px 0 6px}
.streamSelect{display:block;appearance:none;-webkit-appearance:none;width:100%;background:#272934;color:var(--white);font:inherit;font-size:14px;border:1px solid #41434e;border-radius:12px;padding:12px 30px 12px 12px}
.streamField{position:relative}
.streamField:after{content:"⌄";pointer-events:none;position:absolute;right:13px;top:10px;color:var(--muted)}
.streamProviderTop{display:flex;align-items:center;gap:8px;margin:12px 0 0;color:var(--muted);font-size:12px}
.streamProviderTop img,.watchLogo img{width:100%;height:100%;object-fit:cover}
.streamProviderTop img{width:29px;height:29px;border-radius:8px}
.streamOffers{display:flex;gap:7px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
.streamOffers::-webkit-scrollbar{display:none}
.streamOffers button{flex:0 0 auto;padding:8px 11px;background:#272934;border:1px solid #383a46;border-radius:12px;color:var(--muted);font-size:12px}
.streamOffers button.on{background:#40372b;border-color:#8f7246;color:var(--gold);font-weight:650}
.streamGrid{grid-template-columns:repeat(3,minmax(0,1fr));gap:15px 9px}
.streamGrid .movieTitle{font-size:12px;min-height:31px}
.streamCredit{margin:16px 2px;color:var(--muted);font-size:11px;line-height:1.5}
.streamRetry{display:block;margin:10px 0;color:var(--gold);font-size:13px;font-weight:650}
.watchGroup{margin:13px 0}
.watchGroup h4{font-size:12px;color:var(--muted);margin:0 0 8px;font-weight:650}
.watchGrid{display:flex;flex-wrap:wrap;gap:12px}
.watchProvider{width:74px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;font-size:11px;color:var(--white);overflow-wrap:anywhere;line-height:1.25}
.watchLogo{position:relative;width:49px;height:49px;display:grid;place-items:center;border:1px solid #3b3d48;border-radius:13px;overflow:hidden;background:#272833;color:var(--muted);font-size:15px}
.watchLogo img{position:absolute;inset:0}
.watchButton{display:block;width:100%;margin-top:13px;padding:12px;border:1px solid #5b5140;border-radius:13px;background:#2c2823;color:var(--gold);font-weight:650;font-size:13px;text-align:center}

.settingsCard{border-radius:20px;overflow:hidden;border:1px solid var(--line);background:var(--panel)}
.settingRow{display:flex;align-items:center;gap:10px;padding:15px 14px;width:100%;text-align:left;border-bottom:1px solid var(--line)}
.settingRow:last-child{border-bottom:0}
.sizeIcon{width:43px;display:grid;place-items:center;color:var(--gold)}
.sizeIcon i{display:block;border:1.5px solid currentColor;border-radius:6px}
.settingText{flex:1;min-width:0}
.settingText h3{font-size:15px;margin-bottom:3px}
.settingText p{font-size:12px;color:var(--muted)}
.chevron{font-size:22px;color:#777888}
.statusDot{height:8px;width:8px;border-radius:50%;background:#7ad6a3;display:inline-block;flex:0 0 8px}
.statusDot.off{background:#e8a56c}
.credit{padding:16px;font-size:12px;line-height:1.5;color:var(--muted)}
.credit img{display:block;width:52px;height:auto;margin:0 0 12px}
.credit button{color:var(--gold);margin-top:10px;text-align:left}
#sheet{display:none;position:fixed;inset:0;overflow:hidden;background:rgba(0,0,0,var(--sheet-dim,.6));z-index:20;padding:env(safe-area-inset-top) 0 0;align-items:flex-end;justify-content:center;transition:background-color .26s ease}
#sheet.show{display:flex}
#sheet.closing{--sheet-dim:0;pointer-events:none}
#sheet.dragging{transition:none}
#sheet.opening{animation:sheetFadeIn .26s ease}
body.sheetOpen{overflow:hidden;overscroll-behavior:none}
.sheetBody{background:#171820;border:1px solid #30313d;border-radius:28px 28px 0 0;padding:7px 18px calc(24px + env(safe-area-inset-bottom));width:100%;max-width:550px;max-height:92%;overflow:hidden;box-shadow:0 -10px 40px #0007;display:flex;flex-direction:column;transform:translateY(0);transition:transform .28s cubic-bezier(.22,.85,.25,1)}
.sheetBody.enter{animation:sheetSlideIn .3s cubic-bezier(.22,.85,.25,1)}
#sheet.closing .sheetBody{transform:translateY(108%)}
#sheet.dragging .sheetBody{transition:none;will-change:transform}
.sheetTop{flex:0 0 auto;touch-action:none}
.sheetGrab{height:16px;display:grid;place-items:start center;cursor:grab;touch-action:none}
.sheetGrab:before{content:"";width:35px;height:4px;border-radius:5px;background:#565762}
.sheetContent{min-height:0;flex:0 1 auto;overflow-y:auto;overflow-x:hidden;overscroll-behavior-y:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}
.sheetHead{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:12px}
.sheetHead h2{font-size:23px;letter-spacing:-.5px}
.close{width:32px;height:32px;flex-shrink:0;background:#2c2d36;border-radius:50%;color:#e1e1e9;font-size:21px}
.currentView{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;color:var(--gold);background:#26242a;border:1px solid #453c32;border-radius:16px;font-size:14px;font-weight:650}
.currentView svg{width:17px;height:17px;flex:0 0 17px}
@keyframes sheetSlideIn{from{transform:translateY(105%)}to{transform:translateY(0)}}
@keyframes sheetFadeIn{from{background:transparent}to{background:rgba(0,0,0,.6)}}
@media(prefers-reduced-motion:reduce){#sheet,.sheetBody{transition-duration:.01s!important}#sheet.opening,.sheetBody.enter{animation:none!important}}
.detailHero{display:flex;gap:16px;align-items:center;margin-bottom:18px}
.detailHero .poster{width:116px;flex:0 0 116px}
.detailHero h2{font-size:23px;line-height:1.2;margin-bottom:7px}
.detailHero .score{font-size:15px;margin-top:8px}
.detailHero>div:last-child{flex:1;min-width:0}
.detailOriginal{font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.35}
.detailFacts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 15px}
.detailFact{background:#24252e;border:1px solid #34353e;border-radius:14px;padding:11px 12px;min-width:0}
.detailFact span{display:block;color:var(--muted);font-size:11px;margin-bottom:4px}
.detailFact b{display:block;font-size:14px;font-weight:650;overflow-wrap:anywhere;line-height:1.3}
.detailFact.full{grid-column:1/-1}
.detailGenres{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 18px}
.detailGenres span{display:inline-block;border:1px solid #41404a;background:#2c2930;color:#e8d5b3;border-radius:12px;padding:6px 10px;font-size:12px}
.detailSection{margin:19px 0 21px}
.detailSection h3{margin:0 0 10px;font-size:18px;letter-spacing:-.3px}
.castStrip{display:flex;overflow-x:auto;gap:12px;scrollbar-width:none;padding-bottom:5px}
.castStrip::-webkit-scrollbar{display:none}
.castCard{flex:0 0 92px;min-width:0}
.castPhoto{position:relative;display:grid;place-items:center;aspect-ratio:3/4;border-radius:12px;overflow:hidden;background:#272833;border:1px solid #35353f;color:#87889a;font-size:23px;font-weight:650}
.castPhoto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.castCard b{display:block;font-size:12px;line-height:1.25;margin:6px 0 3px;overflow-wrap:anywhere}
.castCard small{display:block;font-size:11px;line-height:1.3;color:var(--muted);overflow-wrap:anywhere}
.detailLoading{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:13px;padding:12px 0}
.detailLoading i{width:15px;height:15px;border:2px solid #4b4d59;border-top-color:var(--gold);border-radius:50%;animation:detailSpin .85s linear infinite;flex:0 0 15px}
@keyframes detailSpin{to{transform:rotate(360deg)}}
.detailRetry{color:var(--gold);font-size:13px;font-weight:650;margin-top:10px;display:block}
.description{font-size:15px;line-height:1.6;color:#dddde5;margin:12px 0 22px}
.primary{display:block;width:100%;background:var(--gold);color:#16150f;font-weight:760;border-radius:15px;padding:15px;text-align:center}
.secondary{display:block;width:100%;background:#282a35;color:var(--white);font-weight:650;border-radius:15px;padding:14px;text-align:center;margin-top:10px}
.segment{display:flex;background:#282932;padding:4px;gap:4px;border-radius:13px;margin:12px 0 18px}
.segment button{flex:1;padding:10px 4px;border-radius:10px;font-size:13px;color:var(--muted);font-weight:650}
.segment .on{background:#46434a;color:var(--gold)}
.previewWrap{display:flex;justify-content:center;margin:15px 0 20px}
.previewWidget{width:100%;max-width:330px;border-radius:22px;background:linear-gradient(150deg,#24242e,#121217);padding:11px;aspect-ratio:2.08/1;display:flex;flex-direction:column;overflow:hidden;border:1px solid #393944}
.previewWidget.small{width:180px;aspect-ratio:1/1}
.previewWidget.large{aspect-ratio:1/1}
.previewWidget.xl{aspect-ratio:2/3}
.previewHeader{display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:700;font-size:13px;margin-bottom:7px}
.previewHeader small{font-size:8px;color:var(--muted)}
.previewGrid{display:flex;flex-direction:column;justify-content:center;gap:6px;flex:1;min-height:0}
.previewRow{display:flex;justify-content:center;align-items:flex-start;gap:5px;min-height:0}
.previewMovie{display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0;width:31%}
.previewMovie .poster{width:53%;max-height:92px;border-radius:5px}
.previewWidget.large .previewMovie .poster,.previewWidget.xl .previewMovie .poster{width:60%;max-height:110px}
.previewMovie p{font-size:9px;line-height:11px;width:100%;height:22px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin:2px 0}
.previewMovie b{color:var(--gold);font-size:8px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.previewRow.two .previewMovie{width:45%}
.previewRow.two .previewMovie .poster{width:44%}
.previewWidget.large .previewRow.two .previewMovie .poster,.previewWidget.xl .previewRow.two .previewMovie .poster{width:63%;max-height:145px}
.previewGrid.solo .previewMovie{width:85%}
.previewGrid.solo .previewMovie .poster{width:50%;max-height:210px}
.previewWidget.xl .previewGrid.solo .previewMovie .poster{width:58%;max-height:230px}
.previewGrid.solo .previewMovie p{font-size:11px;line-height:13px;height:26px}
.previewGrid.solo .previewMovie b{font-size:10px}
.previewSmall{display:flex;gap:9px;justify-content:center;align-items:center;flex:1;min-height:0}
.previewSmall .poster{width:43%;flex-shrink:0}
.previewSmall .previewInfo{min-width:0;max-width:55%;font-size:12px}
.previewSmall .previewInfo p{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.previewSmall b{color:var(--gold);font-size:11px}
.previewWidget.medium .previewSmall .poster{width:20%;max-height:98px}
.previewGrid.featuredList{justify-content:space-evenly}
.previewGrid.featuredList .previewSmall{flex:0 1 auto;padding:0 9px;justify-content:flex-start}
.previewGrid.featuredList .previewSmall .poster{width:27%;max-height:125px}
.previewGrid.featuredList.three .previewSmall .poster{width:23%;max-height:105px}
.toolLink{display:flex;align-items:center;text-align:left;width:100%;gap:12px;padding:14px;background:var(--panel);border:1px solid var(--line);border-radius:18px;margin:12px 0}
.toolIcon{width:42px;height:42px;border-radius:13px;background:#342c24;color:var(--gold);display:grid;place-items:center;flex-shrink:0}
.toolIcon svg{width:23px;height:23px}
.toolLink span:nth-child(2){min-width:0;flex:1}
.toolLink strong{display:block;font-size:15px;margin-bottom:4px}
.toolLink .subtle{display:block;font-size:12px}
.backPage{color:var(--gold);font-size:13px;font-weight:650;margin:0 0 12px}
.statsGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:16px}
.statTile{border:1px solid var(--line);background:var(--panel);border-radius:18px;padding:15px;min-width:0}
.statTile strong{font-size:28px;display:block;letter-spacing:-.8px;color:var(--gold);margin:7px 0 4px;overflow-wrap:anywhere}
.statTile small{color:var(--muted);font-size:11px;display:block;line-height:1.35}
.statsPanel,.recPanel{border:1px solid var(--line);background:var(--panel);border-radius:19px;padding:15px;margin-bottom:14px}
.statsPanel h3{font-size:17px;margin-bottom:12px}
.genreStat{margin:12px 0}
.genreLabel{display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;gap:8px}
.genreTrack{height:7px;border-radius:9px;overflow:hidden;background:#34343e}
.genreFill{height:100%;background:var(--gold);border-radius:9px}
.statsNote{font-size:12px;color:var(--muted);line-height:1.5;margin:8px 0}
.recPanel .segment{margin:5px 0 14px}
.recField{margin:12px 0}
.recField label{display:block;font-size:12px;color:var(--muted);margin:0 0 6px}
.recField select{width:100%;min-width:0;background:#252632;color:var(--white);border:1px solid #3b3d48;border-radius:12px;padding:11px 9px;font:inherit;font-size:14px}
.recGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.recResult{display:flex;gap:15px;align-items:center;margin:10px 0 12px}
.recResult .poster{width:105px;flex:0 0 105px;border-radius:12px}
.recResult h3{font-size:21px;line-height:1.2;margin-bottom:7px;overflow-wrap:anywhere}
.recResult p{font-size:12px;color:var(--muted);margin:5px 0;line-height:1.45}
.recButtons{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.recButtons .primary{margin:0;font-size:13px;padding:12px 5px}
.secondaryButton{width:100%;border:1px solid #514b40;border-radius:14px;background:#302a23;color:var(--gold);font-size:13px;font-weight:650;padding:12px 8px}
#toast{display:none;position:fixed;z-index:40;bottom:calc(88px + env(safe-area-inset-bottom));left:18px;right:18px;padding:13px 16px;border:1px solid #514937;background:#302c23;color:#f8e1ae;border-radius:14px;font-size:13px;box-shadow:0 6px 25px #0008}
#toast.show{display:block}
@media(min-width:520px){.movieGrid{grid-template-columns:repeat(3,minmax(0,1fr))}}
</style>
</head>
<body>
<header>
  <div class="brand"><small>insideIOS</small><h1>Cinema</h1></div>
  <div class="headerActions">
    <button class="iconButton searchToggle" id="searchToggle" data-action="openSearch" aria-label="Buscar películas y series"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg></button>
    <button class="iconButton" data-action="refresh" aria-label="Actualizar datos">↻</button>
  </div>
</header>
<main id="content"><div class="notice">Abriendo Cinema…</div></main>
<nav class="tabbar" aria-label="Navegación">
  <button data-action="nav" data-page="home"><span class="navIcon">⌂</span>Inicio</button>
  <button data-action="nav" data-page="now"><span class="navIcon">▦</span>Cartelera</button>
  <button data-action="nav" data-page="streaming"><span class="navIcon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="13" rx="3"/><path d="M10 9l5 2.5L10 14z" fill="currentColor" stroke-width=".8"/><path d="M9 21h6"/></svg></span>Streaming</button>
  <button data-action="nav" data-page="watchlist"><span class="navIcon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16l-6-4-6 4z"/></svg></span>Mi lista</button>
  <button data-action="nav" data-page="settings"><span class="navIcon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.2h4l.6 2.5 1.6.9 2.4-.7 2 3.4-1.8 1.8v1.8l1.8 1.8-2 3.4-2.4-.7-1.6.9-.6 2.5h-4l-.6-2.5-1.6-.9-2.4.7-2-3.4 1.8-1.8v-1.8L3.4 9.3l2-3.4 2.4.7 1.6-.9z"/><circle cx="12" cy="12" r="3.1"/></svg></span>Ajustes</button>
</nav>
<div id="sheet" role="dialog" aria-modal="true"></div>
<div id="toast" role="status"></div>
<script>
window.addEventListener('error',function(event){
 if(!event.message)return;
 var el=document.getElementById('content');
 if(el)el.textContent='No se pudo cargar la interfaz de Cinema. '+event.message;
});
</script>
<script>
let state=__INITIAL_STATE__;
let page=state.initialSection || 'home', detail=null, preview=null, busy=false, toastTimer, imagesEnabled=false;
let initialMovieId=state.initialMovieId, initialMediaType=state.initialMediaType||'movie', dashboardStarted=false, initialRefreshRequested=false;
let watchlistFilter='all', watchlistSection='pending', watchedSort='recent', ratingDraft=null;
let searchText='', searchQuery='', searchFilter='all';
let recFilters={source:(state.watchlist||[]).length?'pending':'discover',mediaType:'movie',genre:'all',provider:'all',score:'all',duration:'all'};
let recRecord=null, recPick=null, recUsed=new Set();
const recProviderRecords=Object.create(null), genreFilters=state.genreFilters||[];
const searchRecords=Object.create(null);
const detailRecords=Object.create(null), streamRecords=Object.create(null), streamProviders=Object.create(null);
let streamType='movie', streamProvider='all', streamOffer='flatrate';
const offerLabels={flatrate:'Suscripción',free:'Gratis',ads:'Con anuncios',rent:'Alquiler',buy:'Compra'};
function detailType(m){return m&&m.mediaType==='tv'?'tv':'movie'}
function detailKey(m){return detailType(m)+':'+String(m.id)}
function streamKey(type=streamType,provider=streamProvider,offer=streamOffer){return type+':'+provider+':'+offer}
function currentStreaming(){return streamRecords[streamKey()]||null}
const content=document.getElementById('content'), sheet=document.getElementById('sheet');
let sheetClosing=false, sheetCloseTimer=null, sheetTitle='', sheetDrag=null;
const sizeLabels={small:'Pequeño',medium:'Mediano',large:'Grande',xl:'XL vertical'};
const sizeCounts={small:1,medium:3,large:6,xl:9};
const sizeDimensions={small:[22,22],medium:[35,17],large:[31,31],xl:[26,38]};
let pendingRequest=null, requestCount=0, bridgeTimer;
function send(action,data){
 if(pendingRequest)return;
 const bridgeId=Date.now()+'-'+(++requestCount);
 pendingRequest=Object.assign({action:action,bridgeId:bridgeId},data||{});
 busy=true;
 clearTimeout(bridgeTimer);
 bridgeTimer=setTimeout(function(){window.cinemaBridgeError(bridgeId)},45000);
 window.location.href='cinema-action://local/'+bridgeId;
}
window.cinemaPending=function(){return pendingRequest};
function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function modeName(mode){return mode==='watchlist'?'Mi lista':mode==='upcoming'?'Próximos estrenos':mode==='topRated'?'Mejor valoradas':'Cartelera'}
function movies(mode){if(mode==='recommend')return recRecord?.titles||[];if(mode==='search')return currentSearch()?.titles||[];if(mode==='watchlist')return state.watchlist||[];if(mode==='watched')return state.watched||[];if(mode==='streaming')return currentStreaming()?.titles||[];return (state.lists&&state.lists[mode])||[]}
function poster(m){return '<div class="poster"><span class="placeholder">Sin cartel</span>'+(imagesEnabled&&m.poster?'<img loading="lazy" src="'+esc(m.poster)+'" alt="" onerror="this.style.display=\'none\'">':'')+'</div>'}
function key(m){return ' data-id="'+esc(m.id)+'" data-mode="'+esc(m.mode)+'" data-type="'+detailType(m)+'"'}
function bookmarkIcon(filled){
 return '<svg viewBox="0 0 24 24" stroke="currentColor" fill="'+(filled?'currentColor':'none')+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16l-6-4-6 4z"/></svg>';
}
const emptyCollection=[], personalIndex={pending:null,watched:null,saved:new Set(),seen:new Map()};
function syncPersonalIndex(){
 const pending=state.watchlist||emptyCollection, watched=state.watched||emptyCollection;
 if(personalIndex.pending!==pending){personalIndex.pending=pending;personalIndex.saved=new Set(pending.map(detailKey))}
 if(personalIndex.watched!==watched){personalIndex.watched=watched;personalIndex.seen=new Map(watched.map(m=>[detailKey(m),m]))}
}
function isSaved(m){syncPersonalIndex();return personalIndex.saved.has(detailKey(m))}
function watchedRecord(m){syncPersonalIndex();return personalIndex.seen.get(detailKey(m))||null}
function validScore(score){return Number.isInteger(score)&&score>=1&&score<=10}
function checkIcon(){
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg>';
}
function viewedDate(value){
 if(!Number.isFinite(value))return '';
 try{return new Date(value).toLocaleDateString('es-ES',{day:'numeric',month:'short',year:'numeric'})}catch(_){return ''}
}
function displayPoster(m){
 const markup=poster(m), seen=watchedRecord(m);
 if(seen)return markup.slice(0,-6)+'<span class="savedBadge seenBadge" aria-label="'+(validScore(seen.personalRating)?'Tu nota '+seen.personalRating+' de 10':'Ya visto')+'">'+(validScore(seen.personalRating)?'Tu '+seen.personalRating+'/10':checkIcon())+'</span></div>';
 return isSaved(m)?markup.slice(0,-6)+'<span class="savedBadge" aria-label="En Mi lista">'+bookmarkIcon(true)+'</span></div>':markup;
}
function watchlistEntry(m){
 const record=detailRecords[detailKey(m)], info=record&&record.data;
 return {id:String(m.id),mediaType:detailType(m),title:(info&&info.title)||m.title,
  original_title:(info&&info.originalTitle)||m.original_title||'',poster:(info&&info.poster)||m.poster||'',
  overview:(info&&info.overview)||m.overview||'',releaseDate:m.releaseDate||'',
  voteAverage:info&&Number.isFinite(info.voteAverage)?info.voteAverage:m.voteAverage,
  voteCount:info&&Number.isFinite(info.voteAverage)?info.voteCount:m.voteCount,genres:info?.genres?.length?info.genres:m.genres||[],runtimeMinutes:info?.runtimeMinutes??m.runtimeMinutes??null};
}
function requestWatchlist(m,add){
 if(!m||busy||state.watchlistError)return;
 send('watchlistSet',{id:String(m.id),mediaType:detailType(m),add:!!add,entry:add?watchlistEntry(m):null});
 render();if(detail)renderDetail();if(preview)renderPreview();
}
function movieCard(m){return '<button class="movie" data-action="detail"'+key(m)+'>'+displayPoster(m)+'<div class="movieTitle">'+esc(m.title)+'</div><div class="score">'+esc(m.mode==='upcoming'?m.countdown+' · '+m.dateShort:m.rating)+'</div></button>'}
function listItem(m){return '<button class="listItem" data-action="detail"'+key(m)+'>'+displayPoster(m)+'<div class="listText"><h3>'+esc(m.title)+'</h3><div class="subtle">'+esc(m.date)+'</div></div><div class="listCount">'+esc(m.countdown)+'</div></button>'}
function statusNotice(mode){let s=state.status[mode]||{};if(state.connected&&state.needsRefresh&&!s.error&&!s.savedAt)return '';return s.error||s.stale?'<div class="notice">'+esc(s.error||(mode==='topRated'?'Mostrando el ranking guardado.':'Mostrando datos guardados. Las fechas pueden cambiar.'))+'</div>':''}
function noMovies(){return '<div class="empty">'+(state.needsRefresh?'Consultando películas…':'No hay películas disponibles.')+'</div>'}
function sectionHead(title,target){return '<div class="sectionHead"><h2>'+title+'</h2><button data-action="nav" data-page="'+target+'">Ver todo ›</button></div>'}
function renderHome(){
 const up=movies('upcoming'), now=movies('now'), top=movies('topRated'), hero=up[0]||now[0];
 let html='';
 if(state.connected&&state.needsRefresh)html+='<div class="notice">Actualizando películas…</div>';
 else if(state.connected&&(state.status.now.error||state.status.upcoming.error))html+='<div class="notice">'+esc(state.status.now.error||state.status.upcoming.error)+'</div>';
 if(!state.connected)html+='<div class="notice">Conecta TMDB desde Ajustes para consultar la cartelera actualizada.</div>';
 if(hero)html+='<button class="hero" data-action="detail"'+key(hero)+'>'+(imagesEnabled&&hero.poster?'<img loading="lazy" class="heroPoster" src="'+esc(hero.poster)+'" alt="">':'')+'<div class="heroText"><div class="eyebrow">'+(hero.mode==='upcoming'?'PRÓXIMO ESTRENO':'EN CINES')+'</div><h2>'+esc(hero.title)+'</h2><p>'+esc(hero.mode==='upcoming'?hero.date:hero.year)+'</p><div class="tag">'+esc(hero.mode==='upcoming'?hero.countdown:hero.rating)+'</div></div></button>';
 else html+=noMovies();
 html+=toolLink('recommend','¿Qué vemos hoy?','Encuentra algo según tus gustos');
 html+='<section class="section">'+sectionHead('En cines','now')+(now.length?'<div class="horizontal">'+now.slice(0,6).map(movieCard).join('')+'</div>':noMovies())+'</section>';
 html+='<section class="section">'+sectionHead('Mejor valoradas','topRated')+(state.connected?statusNotice('topRated'):'')+(top.length?'<div class="horizontal">'+top.slice(0,6).map(movieCard).join('')+'</div>':noMovies())+'</section>';
 html+='<section class="section">'+sectionHead('Próximamente','upcoming')+(up.length?'<div class="list">'+up.slice(0,4).map(listItem).join('')+'</div>':noMovies())+'</section>';
 return html;
}
function renderList(mode){
 const list=movies(mode);let html='<div class="pageIntro"><h2>'+modeName(mode)+'</h2><p>'+(mode==='upcoming'?'Estrenos cinematográficos destacados · próximos 90 días':mode==='topRated'?'Ranking de TMDB · '+list.length+' películas':'Películas en cines · España')+'</p></div>'+statusNotice(mode);
 if(!list.length)return html+noMovies();
 return html+(mode==='upcoming'?'<div class="list">'+list.map(listItem).join('')+'</div>':'<div class="movieGrid">'+list.map(movieCard).join('')+'</div>');
}
function watchlistRow(m){
 const kind=detailType(m), type=kind==='tv'?'Serie':'Película';
 return '<div class="watchlistRow"><button class="watchlistTitle" data-action="detail"'+key(m)+'>'+poster(m)+'<div class="watchInfo"><h3>'+esc(m.title)+'</h3><div class="subtle">'+type+(m.year?' · '+esc(m.year):'')+'</div><div class="score">'+esc(m.rating||'Sin nota')+'</div></div></button><button class="watchlistRemove" data-action="removeWatchlist" data-id="'+esc(m.id)+'" data-type="'+kind+'" aria-label="Quitar '+esc(m.title)+' de Mi lista" title="Quitar" '+(busy||state.watchlistError?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6h14M9 6V3.5h6V6M7 6l.8 15h8.4L17 6M10 10v7m4-7v7"/></svg></button></div>';
}
function watchedRow(m){
 const mine=validScore(m.personalRating), type=detailType(m)==='tv'?'Serie':'Película', date=viewedDate(m.watchedAt);
 return '<div class="watchlistRow"><button class="watchlistTitle" data-action="detail"'+key(m)+'>'+poster(m)+'<div class="watchInfo"><h3>'+esc(m.title)+'</h3><div class="subtle">'+type+(m.year?' · '+esc(m.year):'')+'</div><div class="subtle">TMDB · '+esc(m.rating||'Sin nota')+'</div>'+(date?'<div class="subtle">Vista: '+esc(date)+'</div>':'')+'</div><div class="personalScore'+(mine?'':' unrated')+'"><b>'+(mine?m.personalRating+'/10':'—')+'</b><small>'+(mine?'Tu nota':'Sin nota')+'</small></div></button></div>';
}
function renderWatchlist(){
 const pending=movies('watchlist'), watched=movies('watched'), seen=watchlistSection==='watched';
 const all=seen?watched:pending, films=all.filter(m=>detailType(m)==='movie'), series=all.filter(m=>detailType(m)==='tv');
 let visible=watchlistFilter==='movie'?films:watchlistFilter==='tv'?series:all;
 let html='<div class="pageIntro watchlistHead"><div><h2>Mi lista</h2><p>Tu colección personal.</p></div><div class="watchlistCount" aria-label="'+all.length+(seen?' vistas':' pendientes')+'">'+all.length+'</div></div>';
 if(state.watchlistError)return html+'<div class="notice">'+esc(state.watchlistError)+'</div>';
 html+=toolLink('stats','Mis estadísticas','Tu historial y valoraciones');
 html+='<div class="segment historySwitch"><button data-action="watchlistSection" data-section="pending" class="'+(!seen?'on':'')+'">Pendientes · '+pending.length+'</button><button data-action="watchlistSection" data-section="watched" class="'+(seen?'on':'')+'">Vistas · '+watched.length+'</button></div>';
 html+='<div class="segment watchlistFilters"><button data-action="watchlistFilter" data-filter="all" class="'+(watchlistFilter==='all'?'on':'')+'">Todo · '+all.length+'</button><button data-action="watchlistFilter" data-filter="movie" class="'+(watchlistFilter==='movie'?'on':'')+'">Películas · '+films.length+'</button><button data-action="watchlistFilter" data-filter="tv" class="'+(watchlistFilter==='tv'?'on':'')+'">Series · '+series.length+'</button></div>';
 if(!all.length)return html+'<div class="watchlistEmpty"><span class="emptyIcon">'+(seen?checkIcon():bookmarkIcon(false))+'</span><h3>'+(seen?'Empieza tu historial':'Tu próxima película empieza aquí')+'</h3><p>'+(seen?'Abre una ficha, marca el título como visto y guarda tu valoración.':'Abre una ficha y pulsa Añadir a mi lista para guardarla.')+'</p><button class="primary" data-action="nav" data-page="streaming">Explorar películas y series</button></div>';
 if(!visible.length)return html+'<div class="empty">'+(seen?'No tienes '+(watchlistFilter==='movie'?'películas':'series')+' vistas.':'Todavía no tienes '+(watchlistFilter==='movie'?'películas':'series')+' pendientes.')+'</div>';
 if(seen){
  const scored=visible.filter(m=>validScore(m.personalRating));
  if(scored.length){const mean=(scored.reduce((sum,m)=>sum+m.personalRating,0)/scored.length).toFixed(1).replace('.',',');html+='<div class="watchedSummary"><strong>'+mean+'/10</strong><p>Tu nota media<br>'+scored.length+' puntuados de '+visible.length+'</p></div>'}
  html+='<div class="watchedSort"><button class="'+(watchedSort==='recent'?'on':'')+'" data-action="watchedSort" data-sort="recent">Recientes</button><button class="'+(watchedSort==='rating'?'on':'')+'" data-action="watchedSort" data-sort="rating">Mejor nota</button></div>';
  if(watchedSort==='rating')visible=visible.slice().sort((a,b)=>(validScore(b.personalRating)?b.personalRating:0)-(validScore(a.personalRating)?a.personalRating:0)||(b.watchedAt||0)-(a.watchedAt||0));
  return html+'<div class="watchlistRows">'+visible.map(watchedRow).join('')+'</div>';
 }
 return html+'<div class="sectionHead"><h2>Pendientes</h2><span class="subtle">Añadidos recientemente</span></div><div class="watchlistRows">'+visible.map(watchlistRow).join('')+'</div>';
}
function toolLink(target,title,subtitle){
 const icon=target==='stats'?'<path d="M4 20V4m0 16h16M8 16v-5m5 5V7m5 9v-8"/>':'<path d="M3 7h3c4 0 5 10 9 10h6m-4-4 4 4-4 4M3 17h3c1.7 0 2.8-1.6 3.8-3.5M14 7h7m-4-4 4 4-4 4"/>';
 return '<button class="toolLink" data-action="nav" data-page="'+target+'"><span class="toolIcon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icon+'</svg></span><span><strong>'+esc(title)+'</strong><span class="subtle">'+esc(subtitle)+'</span></span><span class="chevron">›</span></button>';
}
function statTile(label,value,sub){
 return '<div class="statTile"><span class="subtle">'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
}
function minutesText(n){return Math.floor(n/60)+' h '+(n%60)+' min'}
function needsMetadata(list){return list.some(m=>!m.metadataChecked&&(!m.genres?.length||(detailType(m)==='movie'&&!m.runtimeMinutes)))}
function renderStats(){
 const seen=movies('watched'), films=seen.filter(m=>detailType(m)==='movie'), series=seen.filter(m=>detailType(m)==='tv'), scored=seen.filter(m=>validScore(m.personalRating)), timed=films.filter(m=>Number.isFinite(m.runtimeMinutes)&&m.runtimeMinutes>0);
 const total=timed.reduce((n,m)=>n+m.runtimeMinutes,0), avg=scored.length?(scored.reduce((n,m)=>n+m.personalRating,0)/scored.length).toFixed(1).replace('.',',')+'/10':'—';
 let html='<button class="backPage" data-action="nav" data-page="watchlist">‹ Mi lista</button><div class="pageIntro"><h2>Mis estadísticas</h2><p>Tu historial personal de cine y series.</p></div>';
 if(state.watchlistError)return html+'<div class="notice">'+esc(state.watchlistError)+'</div>';
 html+='<div class="statsGrid">'+statTile('Películas vistas',films.length,'Marcadas como vistas')+statTile('Series vistas',series.length,'Marcadas como vistas')+statTile('Tiempo de cine',timed.length?minutesText(total):'—',timed.length+' de '+films.length+' películas con duración')+statTile('Tu nota media',avg,scored.length+' títulos puntuados')+'</div>';
 if(!seen.length)return html+'<div class="watchlistEmpty"><h3>Aún no tienes historial</h3><p>Marca títulos como vistos para empezar a generar estadísticas.</p><button class="primary" data-action="openSearch">Buscar películas y series</button></div>';
 const counts=new Map();
 for(const m of seen)for(const g of new Set(m.genres||[]))counts.set(g,(counts.get(g)||0)+1);
 const genres=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'es')).slice(0,6), coverage=seen.filter(m=>m.genres?.length).length;
 html+='<div class="statsPanel"><h3>Géneros más vistos</h3>'+(genres.length?genres.map(g=>'<div class="genreStat"><div class="genreLabel"><span>'+esc(g[0])+'</span><strong>'+g[1]+'</strong></div><div class="genreTrack"><div class="genreFill" style="width:'+Math.round(g[1]/coverage*100)+'%"></div></div></div>').join(''):'<p class="statsNote">Todavía no hay géneros registrados.</p>')+'<p class="statsNote">Datos de '+coverage+' de '+seen.length+' títulos. Un título puede pertenecer a varios géneros.</p></div>';
 html+='<div class="statsPanel"><h3>Mis mejores valoraciones</h3>'+(scored.length?scored.slice().sort((a,b)=>b.personalRating-a.personalRating||(b.watchedAt||0)-(a.watchedAt||0)).slice(0,5).map(watchedRow).join(''):'<p class="statsNote">Aún no has puntuado ningún título.</p>')+'</div>';
 html+='<p class="statsNote">El tiempo de cine suma la duración conocida de tus películas vistas una vez. No incluye series ni repeticiones.</p>';
 if(needsMetadata(seen))html+='<button class="secondaryButton" data-action="completeMetadata" data-section="watched" '+(busy?'disabled':'')+'>'+(busy?'Consultando datos…':'Completar datos del historial')+'</button><p class="statsNote">Consulta hasta cuatro fichas pendientes de TMDB por pulsación sin cambiar tus notas.</p>';
 return html;
}
function clearRecommendation(){recRecord=null;recPick=null;recUsed=new Set()}
function pickRecommendation(){
 const eligible=(recRecord?.titles||[]).filter(m=>!watchedRecord(m));
 let remaining=eligible.filter(m=>!recUsed.has(detailKey(m)));
 if(!remaining.length){recUsed=new Set(recPick?[detailKey(recPick)]:[]);remaining=eligible.filter(m=>!recUsed.has(detailKey(m)));if(!remaining.length)remaining=eligible;}
 recPick=remaining.length?remaining[Math.floor(Math.random()*remaining.length)]:null;
 if(recPick)recUsed.add(detailKey(recPick));
}
function recSelect(id,label,options,value,disabled=false){
 return '<div class="recField"><label for="'+id+'">'+label+'</label><select id="'+id+'" '+(disabled?'disabled':'')+'>'+options.map(o=>'<option value="'+esc(o[0])+'" '+(o[0]===value?'selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select></div>';
}
function renderRecommend(){
 const f=recFilters, pending=f.source==='pending', providers=recProviderRecords[f.mediaType], loading=pendingRequest?.action==='recommendTitles';
 let html='<button class="backPage" data-action="nav" data-page="home">‹ Inicio</button><div class="pageIntro"><h2>¿Qué vemos hoy?</h2><p>Una sugerencia para tu próxima sesión.</p></div><div class="recPanel">';
 html+='<div class="segment"><button data-action="recSource" data-value="pending" class="'+(pending?'on':'')+'" '+(busy?'disabled':'')+'>Mi lista</button><button data-action="recSource" data-value="discover" class="'+(!pending?'on':'')+'" '+(busy?'disabled':'')+'>Descubrir</button></div>';
 html+='<div class="segment"><button data-action="recType" data-value="movie" class="'+(f.mediaType==='movie'?'on':'')+'" '+(busy?'disabled':'')+'>Películas</button><button data-action="recType" data-value="tv" class="'+(f.mediaType==='tv'?'on':'')+'" '+(busy?'disabled':'')+'>Series</button></div>';
 html+=recSelect('recGenre','Género',[['all','Cualquier género'],...genreFilters.filter(g=>g[f.mediaType==='tv'?3:2]&&(f.mediaType!=='tv'||!['adventure','fantasy'].includes(g[0]))).map(g=>[g[0],f.mediaType==='tv'?({action:'Acción y aventura',scifi:'Ciencia ficción y fantasía',war:'Guerra y política'}[g[0]]||g[1]):g[1]])],f.genre,busy);
 if(!pending){
  html+=recSelect('recProvider','Plataforma',[['all','Cualquier suscripción'],...(providers?.data||[]).map(p=>[p.id,p.name])],f.provider,busy);
  if(providers?.error)html+='<p class="statsNote">'+esc(providers.error)+' <button class="backPage" data-action="retryRecProviders">Reintentar</button></p>';
 }
 html+='<div class="recGrid">'+recSelect('recScore','Nota mínima TMDB',[['all','Cualquiera'],...['5','6','7','8','9'].map(n=>[n,n+'/10'])],f.score,busy)+(f.mediaType==='movie'?recSelect('recDuration','Tiempo disponible',[['all','Sin límite'],['90','90 min'],['120','2 horas'],['150','2 h 30 min'],['180','3 horas']],f.duration,busy):'')+'</div>';
 html+='<button class="primary" data-action="findRecommendation" '+(busy?'disabled':'')+'>'+(loading?'Buscando…':'Recomiéndame algo')+'</button></div>';
 if(state.watchlistError)return html+'<div class="notice">'+esc(state.watchlistError)+'</div>';
 if(!pending)html+='<p class="statsNote">Sugerencias entre títulos populares por suscripción en España, según JustWatch y TMDB. La disponibilidad puede cambiar.</p>';
 if(pending&&needsMetadata(movies('watchlist').filter(m=>detailType(m)===f.mediaType)))html+='<button class="secondaryButton" data-action="completeMetadata" data-section="pending" '+(busy?'disabled':'')+'>Completar datos de Mi lista</button><p class="statsNote">Los títulos sin género o duración conocidos se excluyen al usar esos filtros.</p>';
 if(recRecord){
  if(recRecord.error)html+='<div class="notice">'+esc((recRecord.stale?'Datos guardados. ':'')+recRecord.error)+'</div>';
  if(recPick&&watchedRecord(recPick))pickRecommendation();
  const m=recPick;
  if(m)html+='<div class="statsPanel"><h3>Tu sugerencia</h3><div class="recResult">'+displayPoster(m)+'<div><h3>'+esc(m.title)+'</h3><p>'+esc((detailType(m)==='tv'?'Serie':'Película')+(m.year?' · '+m.year:''))+'</p><div class="score">'+esc(m.rating||'Sin nota')+'</div>'+(m.runtimeMinutes?'<p>'+esc(minutesText(m.runtimeMinutes))+'</p>':'')+'<p>'+esc((m.overview||'Sin sinopsis disponible.').slice(0,150))+(m.overview?.length>150?'…':'')+'</p></div></div><div class="recButtons"><button class="primary" data-action="detail"'+key(m)+'>Ver ficha</button><button class="secondaryButton" data-action="anotherRecommendation" '+(busy?'disabled':'')+'>Otra sugerencia</button></div></div>';
  else if(!recRecord.error)html+='<div class="empty">No se han encontrado títulos con estos filtros. Prueba a ampliarlos.</div>';
  if(recRecord.missing)html+='<p class="statsNote">'+recRecord.missing+' títulos omitidos porque faltan datos de género o duración.</p>';
 }
 return html;
}
function maybeRecProviders(force){
 if(page!=='recommend'||recFilters.source!=='discover'||busy||(!force&&recProviderRecords[recFilters.mediaType]))return;
 send('recommendProviders',{mediaType:recFilters.mediaType,force:!!force});render();
}
function requestRecommendation(){
 if(busy||state.watchlistError)return;
 clearRecommendation();send('recommendTitles',{...recFilters});render();
}
function renderStreaming(){
 const record=currentStreaming();
 const providers=streamProviders[streamType]||[];
 const selected=providers.find(p=>p.id===streamProvider);
 let html='<div class="pageIntro"><h2>Streaming</h2><p>Descubre qué ver en España.</p></div><div class="streamFilters">';
 html+='<div class="segment"><button data-action="streamType" data-type="movie" class="'+(streamType==='movie'?'on':'')+'">Películas</button><button data-action="streamType" data-type="tv" class="'+(streamType==='tv'?'on':'')+'">Series</button></div>';
 html+='<label class="streamLabel" for="streamProvider">Plataforma</label><div class="streamField"><select class="streamSelect" id="streamProvider" '+(!providers.length?'disabled':'')+'><option value="all" '+(streamProvider==='all'?'selected':'')+'>Todas las plataformas</option>'+providers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===streamProvider?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>';
 if(selected)html+='<div class="streamProviderTop">'+(imagesEnabled&&selected.logo?'<img loading="lazy" src="'+esc(selected.logo)+'" alt="" onerror="this.style.display=\'none\'">':'')+esc(selected.name)+'</div>';
 html+='<div class="streamLabel">Modalidad</div><div class="streamOffers">'+Object.keys(offerLabels).map(offer=>'<button data-action="streamOffer" data-offer="'+offer+'" class="'+(streamOffer===offer?'on':'')+'">'+offerLabels[offer]+'</button>').join('')+'</div></div>';
 const loading=pendingRequest&&pendingRequest.action==='streamingCatalog'&&streamKey(pendingRequest.mediaType,pendingRequest.provider,pendingRequest.offer)===streamKey();
 if(!record||loading)html+='<div class="detailLoading" role="status"><i></i><span>Consultando el catálogo…</span></div>';
 if(record&&record.error)html+='<div class="notice">'+esc((record.stale?'Mostrando datos guardados. ':'')+record.error)+'<button class="streamRetry" data-action="retryStreaming" '+(busy?'disabled':'')+'>Reintentar</button></div>';
 const titles=record?.titles||[];
 if(titles.length){
  html+='<div class="sectionHead"><h2>Populares</h2><span class="subtle">'+titles.length+' títulos</span></div><div class="movieGrid streamGrid">'+titles.map(movieCard).join('')+'</div>';
 }else if(record&&!loading&&!record.titlesError&&!record.error)html+='<div class="empty">No se han encontrado títulos para esta selección.</div>';
 html+='<p class="streamCredit">Disponibilidad facilitada por JustWatch a través de TMDB. Los catálogos y modalidades pueden cambiar.</p>';
 return html;
}
function maybeLoadStreaming(force){
 if(page!=='streaming'||busy||(!force&&currentStreaming()))return;
 send('streamingCatalog',{mediaType:streamType,provider:streamProvider,offer:streamOffer,force:!!force});
 render();
}
function searchIcon(){
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg>';
}
function searchKey(query=searchQuery,filter=searchFilter){return filter+':'+query}
function currentSearch(){return searchQuery?searchRecords[searchKey()]||null:null}
function searchRow(m){
 const kind=detailType(m)==='tv'?'Serie':'Película';
 const seen=watchedRecord(m), saved=isSaved(m);
 return '<button class="searchRow" data-action="detail"'+key(m)+'>'+poster(m)+'<div class="searchMeta"><h3>'+esc(m.title)+'</h3>'+(m.original_title&&m.original_title!==m.title?'<div class="subtle">'+esc(m.original_title)+'</div>':'')+'<div class="subtle">'+kind+(m.year?' · '+esc(m.year):'')+'</div><div class="score">'+esc(m.rating||'Sin nota')+' · TMDB</div>'+(seen?'<div class="subtle" style="color:#a6e2bb;margin-top:4px">'+(validScore(seen.personalRating)?'Tu nota '+seen.personalRating+'/10':'Vista')+'</div>':saved?'<div class="subtle" style="color:var(--gold);margin-top:4px">En Pendientes</div>':'')+'</div><span class="chevron">›</span></button>';
}
function renderSearchResults(){
 if(!searchQuery)return '<div class="searchEmpty">'+searchIcon()+'Busca por título para encontrar una película o serie.</div>';
 const result=currentSearch();
 const loading=pendingRequest&&pendingRequest.action==='searchTitles'&&searchKey(pendingRequest.query,pendingRequest.filter)===searchKey();
 let html='<div class="searchResultTitle">Resultados para «'+esc(searchQuery)+'»</div>';
 if(result&&result.error&&!loading)html+='<div class="notice searchNotice">'+esc(result.error)+'<button class="streamRetry" data-action="retrySearch" '+(busy?'disabled':'')+'>Reintentar</button></div>';
 const titles=result?.titles||[];
 if(titles.length)html+='<div class="searchResults">'+titles.map(searchRow).join('')+'</div>';
 else if(result&&!result.error&&!loading){
  html+='<div class="searchEmpty">'+(result.totalPages>result.page?'No hay títulos en esta página. Puedes seguir buscando.':'No se han encontrado películas o series. Prueba otro título o filtro.')+'</div>';
 }
 if(loading||!result)html+='<div class="detailLoading" role="status"><i></i><span>Buscando títulos…</span></div>';
 if(result&&result.page<result.totalPages&&!loading&&!result.error)html+='<button class="searchMore" data-action="searchMore" '+(busy?'disabled':'')+'>Cargar más resultados</button>';
 return html;
}
function renderSearch(){
 return '<div class="pageIntro"><h2>Buscar</h2><p>Películas y series del catálogo de TMDB.</p></div><form id="searchForm" class="searchForm"><div class="searchField">'+searchIcon()+'<input id="searchInput" class="searchInput" type="search" enterkeyhint="search" autocorrect="off" autocomplete="off" maxlength="120" placeholder="Película o serie" aria-label="Título de película o serie" value="'+esc(searchText)+'"><button class="searchClear" id="searchClear" type="button" data-action="clearSearch" aria-label="Borrar búsqueda" '+(!searchText?'hidden':'')+'>×</button></div><button class="searchSubmit" type="submit">Buscar</button></form><div class="segment searchFilters">'+[['all','Todo'],['movie','Películas'],['tv','Series']].map(pair=>'<button data-action="searchFilter" data-filter="'+pair[0]+'" class="'+(searchFilter===pair[0]?'on':'')+'">'+pair[1]+'</button>').join('')+'</div><div id="searchResults">'+renderSearchResults()+'</div>';
}
function patchSearch(){
 const input=document.getElementById('searchInput'), results=document.getElementById('searchResults');
 if(!input||!results)return false;
 // No recrear el campo al recibir resultados: mantiene el texto y el foco del teclado.
 if(input.value!==searchText)input.value=searchText;
 const clear=document.getElementById('searchClear');if(clear)clear.hidden=!searchText;
 document.querySelectorAll('[data-action="searchFilter"]').forEach(x=>x.classList.toggle('on',x.dataset.filter===searchFilter));
 results.innerHTML=renderSearchResults();
 return true;
}
function requestSearchPage(pageNumber){
 if(page!=='search'||busy||!searchQuery)return;
 send('searchTitles',{query:searchQuery,filter:searchFilter,pageNumber:pageNumber});
 render();
}
function maybeLoadSearch(force){
 if(page!=='search'||busy||!searchQuery)return;
 if(!force&&currentSearch())return;
 requestSearchPage(1);
}
function submitSearch(retryExisting){
 searchText=String(searchText||'').trim().slice(0,120);
 searchQuery=searchText;
 const input=document.getElementById('searchInput');if(input&&typeof input.blur==='function')input.blur();
 render();
 if(searchQuery)maybeLoadSearch(!!retryExisting&&!!currentSearch()?.error);
}
function storeSearchResult(action,result,error){
 const key=searchKey(action.query,action.filter);
 const previous=searchRecords[key]||{titles:[],page:0,totalPages:0};
 if(error||!result||result.query!==action.query||result.filter!==action.filter||result.page!==action.pageNumber){
  searchRecords[key]={...previous,error:error||'No se pudo completar la búsqueda.',failedPage:action.pageNumber};
  return;
 }
 const list=action.pageNumber===1?[]:previous.titles.slice(), keys=new Set(list.map(detailKey));
 for(const m of result.titles||[]){const id=detailKey(m);if(!keys.has(id)){keys.add(id);list.push(m)}}
 searchRecords[key]={titles:list,page:result.page,totalPages:result.totalPages,error:null,failedPage:null};
 // Conservar un máximo de 16 búsquedas recientes en memoria de esta sesión.
 const keysOfSearch=Object.keys(searchRecords);
 if(keysOfSearch.length>16){for(const k of keysOfSearch){if(Object.keys(searchRecords).length<=16)break;if(k!==key&&k!==searchKey())delete searchRecords[k]}}
}
function renderSettings(){
 let html='<div class="pageIntro"><h2>Ajustes</h2><p>Personaliza Cinema y los widgets de inicio.</p></div><div class="sectionHead"><h2>Widgets</h2></div><div class="settingsCard">';
 for(const size of Object.keys(sizeLabels)){
   const dim=sizeDimensions[size];html+='<button class="settingRow" data-action="preview" data-size="'+size+'"><span class="sizeIcon"><i style="width:'+dim[0]+'px;height:'+dim[1]+'px"></i></span><div class="settingText"><h3>'+sizeLabels[size]+'</h3><p>'+modeName(state.views[size])+'</p></div><span class="chevron">›</span></button>';
 }
 html+='</div><p class="subtle" style="padding:10px 3px 0">La selección se aplica a todos los widgets del mismo tamaño. Tras guardar, pulsa ↻ en el widget para aplicar el cambio.</p><section class="section"><div class="sectionHead"><h2>Conexión</h2></div><div class="settingsCard"><button class="settingRow" data-action="token"><span class="statusDot '+(state.connected?'':'off')+'"></span><div class="settingText"><h3>TMDB</h3><p>'+(state.connected?'Token configurado · Cambiar token':'Configurar token')+'</p></div><span class="chevron">›</span></button><button class="settingRow" data-action="refresh"><div class="settingText"><h3>Actualizar datos</h3><p>Cartelera, estrenos y ranking</p></div><span class="chevron">↻</span></button></div></section>';
 html+='<section class="section"><div class="sectionHead"><h2>Créditos</h2></div><div class="settingsCard credit">'+(imagesEnabled?'<img loading="lazy" src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg" alt="TMDB" onerror="this.style.display=\'none\'">':'')+'<p>Datos y carteles: The Movie Database (TMDB). Disponibilidad de streaming: JustWatch.</p><p style="margin-top:8px">This product uses the TMDB API but is not endorsed or certified by TMDB.</p><button data-action="tmdb">Visitar TMDB ›</button></div></section>';
 return html;
}
function render(){
 document.querySelectorAll('.tabbar button').forEach(x=>x.classList.toggle('active',x.dataset.page===(['upcoming','topRated','recommend'].includes(page)?'home':page==='stats'?'watchlist':page)));
 const refresh=document.querySelector('header [data-action="refresh"]');if(refresh)refresh.disabled=busy;
 const searchToggle=document.getElementById('searchToggle');if(searchToggle)searchToggle.classList.toggle('active',page==='search');
 if(page==='search'&&patchSearch())return;
 content.innerHTML=page==='home'?renderHome():page==='settings'?renderSettings():page==='streaming'?renderStreaming():page==='watchlist'?renderWatchlist():page==='search'?renderSearch():page==='stats'?renderStats():page==='recommend'?renderRecommend():renderList(page);
}
function showToast(message){if(!message)return;let el=document.getElementById('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),4500)}
function resetSheetDrag(){
 const g=sheetDrag;sheetDrag=null;
 if(g?.active){
  sheet.classList.remove('dragging');
  g.body.style.removeProperty('transform');
  sheet.style.removeProperty('--sheet-dim');
 }
}
function closeSheet(){
 preview=null;detail=null;ratingDraft=null;
 if(!sheet.classList.contains('show')||sheetClosing)return;
 const body=sheet.querySelector('.sheetBody');
 sheetClosing=true;sheetDrag=null;clearTimeout(sheetCloseTimer);
 sheet.classList.remove('opening','dragging');if(body)body.classList.remove('enter');
 sheet.classList.add('closing');
 if(body)body.style.removeProperty('transform');sheet.style.removeProperty('--sheet-dim');
 sheetCloseTimer=setTimeout(()=>{
  if(!sheetClosing)return;
  sheet.classList.remove('show','closing');sheet.innerHTML='';sheetTitle='';sheetClosing=false;
  document.body?.classList.remove('sheetOpen');
 },310);
}
function shell(title,body){
 const opening=!sheet.classList.contains('show')||sheetClosing;
 const previous=sheet.querySelector('.sheetContent');
 const scroll=!opening&&sheetTitle===title&&previous?previous.scrollTop:0;
 clearTimeout(sheetCloseTimer);sheetClosing=false;resetSheetDrag();
 sheet.classList.remove('closing','opening');sheet.style.removeProperty('--sheet-dim');
 sheetTitle=title;
 sheet.innerHTML='<div class="sheetBody'+(opening?' enter':'')+'"><div class="sheetTop"><div class="sheetGrab" aria-hidden="true"></div><div class="sheetHead"><h2 id="sheetTitle">'+esc(title)+'</h2><button class="close" data-action="close" aria-label="Cerrar">×</button></div></div><div class="sheetContent">'+body+'</div></div>';
 sheet.setAttribute('aria-labelledby','sheetTitle');
 if(opening)sheet.classList.add('opening');
 sheet.classList.add('show');document.body?.classList.add('sheetOpen');
 const scroller=sheet.querySelector('.sheetContent');if(scroller&&scroll)scroller.scrollTop=scroll;
}
// Deslizar para cerrar: desde el tirador siempre, o desde el contenido solo cuando está arriba.
document.addEventListener('touchstart',function(e){
 if(sheetClosing||!sheet.classList.contains('show')||e.touches.length!==1)return;
 const body=sheet.querySelector('.sheetBody'), scroller=sheet.querySelector('.sheetContent');
 const target=e.target;
 if(!body||!target||!body.contains(target)||target.closest('button,input,select,textarea,a,[contenteditable="true"]'))return;
 const fromHeader=!!target.closest('.sheetTop');
 if(!fromHeader&&scroller&&scroller.scrollTop>1)return;
 const t=e.touches[0];
 sheetDrag={body,scroller,fromHeader,x:t.clientX,y:t.clientY,start:Date.now(),offset:0,active:false,id:t.identifier};
},{passive:true});
document.addEventListener('touchmove',function(e){
 const g=sheetDrag;if(!g||sheetClosing)return;
 if(e.touches.length!==1){resetSheetDrag();return}
 const t=e.touches[0];if(t.identifier!==g.id){resetSheetDrag();return}
 const dy=t.clientY-g.y, dx=t.clientX-g.x;
 if(!g.active){
  if(dy<-5||Math.abs(dx)>Math.max(7,Math.abs(dy))||(!g.fromHeader&&g.scroller&&g.scroller.scrollTop>1)){resetSheetDrag();return}
  if(dy<6)return;
  if(!e.cancelable){resetSheetDrag();return}
  g.active=true;sheet.classList.remove('opening');g.body.classList.remove('enter');sheet.classList.add('dragging');
 }
 if(e.cancelable)e.preventDefault();
 g.offset=Math.max(0,dy);
 g.body.style.transform='translateY('+g.offset+'px)';
 sheet.style.setProperty('--sheet-dim',String(Math.max(0,.6*(1-g.offset/Math.max(1,g.body.offsetHeight)))));
},{passive:false});
document.addEventListener('touchend',function(e){
 const g=sheetDrag;if(!g)return;
 if(!g.active){sheetDrag=null;return}
 if(e.cancelable)e.preventDefault();
 const threshold=Math.min(120,Math.max(76,g.body.offsetHeight*.23));
 const velocity=g.offset/Math.max(1,Date.now()-g.start);
 if(g.offset>=threshold||(g.offset>45&&velocity>.65))closeSheet();
 else resetSheetDrag();
},{passive:false});
document.addEventListener('touchcancel',resetSheetDrag,{passive:true});

function castCard(person){
 const initials=String(person.name||'').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
 return '<div class="castCard"><div class="castPhoto"><span>'+esc(initials)+'</span>'+(imagesEnabled&&person.photo?'<img loading="lazy" src="'+esc(person.photo)+'" alt="" onerror="this.style.display=\'none\'">':'')+'</div><b>'+esc(person.name)+'</b>'+(person.character?'<small>'+esc(person.character)+'</small>':'')+'</div>';
}
function fact(label,value,full){
 return '<div class="detailFact'+(full?' full':'')+'"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';
}
function watchProviderCard(p){
 const initials=String(p.name||'').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
 return '<div class="watchProvider"><div class="watchLogo"><span>'+esc(initials)+'</span>'+(imagesEnabled&&p.logo?'<img loading="lazy" src="'+esc(p.logo)+'" alt="" onerror="this.style.display=\'none\'">':'')+'</div><span>'+esc(p.name)+'</span></div>';
}
function renderWatch(info,m,record){
 const watch=info&&info.watch;
 let html='<section class="detailSection"><h3>Dónde ver · España</h3>';
 if(!watch||!watch.known){
  return html+'<p class="subtle">No se ha podido confirmar la disponibilidad en este momento.</p>'+(busy?'':'<button class="detailRetry" data-action="retryDetail">Consultar de nuevo</button>')+'<p class="streamCredit">Disponibilidad: JustWatch · TMDB</p></section>';
 }
 let count=0;
 for(const offer of Object.keys(offerLabels)){
  const providers=watch.groups[offer]||[];
  if(!providers.length)continue;
  count+=providers.length;
  html+='<div class="watchGroup"><h4>'+offerLabels[offer]+'</h4><div class="watchGrid">'+providers.map(watchProviderCard).join('')+'</div></div>';
 }
 if(!count)html+='<p class="subtle">No hay plataformas registradas para este título en España.</p>';
 if(watch.stale||(record&&record.stale))html+='<p class="subtle" style="margin-top:9px">Datos guardados: la disponibilidad puede haber cambiado.</p>';
 if(count)html+='<button class="watchButton" data-action="openWatch" data-id="'+esc(m.id)+'" data-type="'+detailType(m)+'" data-link="'+esc(watch.link)+'" '+(busy?'disabled':'')+'>Consultar opciones en TMDB ›</button>';
 return html+'<p class="streamCredit">Disponibilidad: JustWatch · TMDB</p></section>';
}
function openRatingEditor(){
 if(!detail||busy||state.watchlistError)return;
 const seen=watchedRecord(detail);
 ratingDraft={key:detailKey(detail),score:seen&&validScore(seen.personalRating)?seen.personalRating:null};
 renderRatingEditor();
}
function renderRatingEditor(){
 if(!detail||!ratingDraft)return;
 const m=detail, record=watchedRecord(m), score=ratingDraft.score;
 const disabled=busy||state.watchlistError?'disabled':'';
 let body='<div class="ratingIntro">'+poster(m)+'<div><h3>'+esc(m.title)+'</h3><p class="subtle">Tu valoración personal · no modifica TMDB.</p></div></div>';
 body+='<div class="ratingPanel"><p class="subtle">¿Qué nota le das?</p><div class="ratingValue'+(validScore(score)?'':' unrated')+'">'+(validScore(score)?score+'<small>/10</small>':'Sin puntuar')+'</div><div class="ratingChoices">';
 for(let n=1;n<=10;n++)body+='<button data-action="rateScore" data-score="'+n+'" class="'+(score===n?'on':'')+'" aria-pressed="'+(score===n?'true':'false')+'" '+disabled+'>'+n+'</button>';
 body+='</div><button class="clearRating" data-action="clearScore" '+disabled+'>Dejar sin puntuar</button></div>';
 body+='<button class="primary" data-action="saveRating" '+disabled+'>'+(busy?'Guardando…':record?'Guardar valoración':'Marcar como vista')+'</button><button class="ratingBack" data-action="cancelRating">Volver a la ficha</button>';
 if(record)body+='<div class="ratingManage"><p class="subtle">Al volver a Pendientes o quitar de Vistas se elimina tu valoración.</p><button data-action="moveToPending" '+disabled+'>Volver a Pendientes</button><button class="danger" data-action="removeWatched" '+disabled+'>Quitar de Vistas</button></div>';
 shell(record?'Editar mi valoración':'Marcar como vista',body);
}
function requestWatched(intent){
 if(!detail||!ratingDraft||busy||state.watchlistError)return;
 send('watchedSet',{id:String(detail.id),mediaType:detailType(detail),intent:intent,score:ratingDraft.score,entry:intent==='save'?watchlistEntry(detail):null});
 render();renderRatingEditor();
}
function renderDetail(){
 if(!detail)return;
 if(ratingDraft&&ratingDraft.key===detailKey(detail)){renderRatingEditor();return}
 const m=detail, id=String(m.id), kind=detailType(m), isTV=kind==='tv', record=detailRecords[detailKey(m)], info=record&&record.data;
 const loading=pendingRequest&&pendingRequest.action==='movieDetails'&&String(pendingRequest.movieId)===id&&(pendingRequest.mediaType||'movie')===kind;
 const original=(info&&info.originalTitle)||m.original_title||'';
 const title=(info&&info.title)||m.title;
 const score=(info&&info.rating)||m.rating||'Sin nota';
 const portrait=Object.assign({},m,{poster:(info&&info.poster)||m.poster});
 let body='<div class="detailHero">'+poster(portrait)+'<div><div class="eyebrow" style="color:var(--gold);font-size:11px;margin-bottom:6px">'+(m.mode==='upcoming'?'PRÓXIMO ESTRENO':m.mode==='now'?'EN CINES':(isTV?'SERIE':'PELÍCULA'))+'</div><h2>'+esc(title)+'</h2>'+(original&&original!==title?'<p class="detailOriginal">'+esc(original)+'</p>':'')+(info?'':'<p class="subtle">'+esc(m.date||m.year||'Fecha sin confirmar')+'</p>')+'<div class="score">'+esc(score)+' <span class="subtle">TMDB</span></div>'+(info&&info.voteCount?'<p class="subtle">'+esc(info.voteCount.toLocaleString('es-ES'))+' valoraciones</p>':'')+(m.mode==='upcoming'&&m.countdown?'<div style="font-size:13px;color:var(--gold);margin-top:7px">'+esc(m.countdown)+'</div>':'')+'</div></div>';
 const saved=isSaved(m), seen=watchedRecord(m), disabled=busy||state.watchlistError?'disabled':'';
 if(seen){
  const rated=validScore(seen.personalRating);
  body+='<div class="personalRated"><div><h3>Vista · '+(rated?'Tu nota '+seen.personalRating+'/10':'Sin puntuar')+'</h3><p>'+esc(viewedDate(seen.watchedAt)||'Historial personal')+'</p></div><button data-action="openRating" '+disabled+'>'+(rated?'Editar nota':'Puntuar')+'</button></div>';
 }else{
  body+='<div class="personalActions"><button class="watchlistAction'+(saved?' saved':'')+'" data-action="toggleWatchlist" '+disabled+'>'+bookmarkIcon(saved)+(saved?'En Mi lista · Quitar':'Añadir a mi lista')+'</button><button class="markWatched" data-action="openRating" '+disabled+'>'+checkIcon()+'Marcar como vista</button></div>';
 }
 if(state.watchlistError)body+='<div class="notice">'+esc(state.watchlistError)+'</div>';
 if(info){
  body+='<div class="detailFacts">'+(isTV?fact('Temporadas',info.seasons||'Sin confirmar')+fact('Episodios',info.episodes||'Sin confirmar')+fact('Duración por episodio',info.runtime||'Variable')+fact('Primera emisión',m.date||'Sin confirmar'):fact('Duración',info.runtime||'Sin confirmar')+fact('Fecha de estreno',m.date||'Sin confirmar'))+fact(isTV?'Creación':'Dirección',info.directors.length?info.directors.join(' · '):'Sin confirmar',true)+'</div>';
  if(info.genres.length)body+='<div class="detailGenres">'+info.genres.map(genre=>'<span>'+esc(genre)+'</span>').join('')+'</div>';
 }
 body+='<section class="detailSection"><h3>Sinopsis</h3><p class="description">'+esc((info&&info.overview)||m.overview||'No hay sinopsis disponible en este momento.')+'</p></section>';
 if(info)body+=renderWatch(info,m,record);
 if(info)body+='<section class="detailSection"><h3>Reparto principal</h3>'+(info.cast.length?'<div class="castStrip">'+info.cast.map(castCard).join('')+'</div>':'<p class="subtle">Reparto todavía no disponible.</p>')+'</section>';
 if(!loading&&record&&record.error)body+='<div class="notice">'+esc((record.stale?'Ficha guardada. ':'')+record.error)+'<button class="detailRetry" data-action="retryDetail" '+(busy?'disabled':'')+'>Reintentar</button></div>';
 else if(loading||!record)body+='<div class="detailLoading" role="status"><i></i><span>Cargando ficha…</span></div>';
 body+='<button class="primary" data-action="openMovie" data-id="'+esc(m.id)+'" data-type="'+kind+'" '+(busy?'disabled':'')+'>Ver ficha en TMDB</button>';
 shell(isTV?'Serie':'Película',body);
}
function maybeLoadDetail(force){
 if(!detail||busy)return;
 const id=String(detail.id);
 if(!force&&detailRecords[detailKey(detail)])return;
 send('movieDetails',{movieId:id,mediaType:detailType(detail),force:!!force});
 renderDetail();
}
function openDetail(mode,id,kind='movie'){
 const m=movies(mode).find(x=>String(x.id)===String(id)&&detailType(x)===kind);if(!m){showToast('No se encontró el título en el listado actual.');return}
 preview=null;ratingDraft=null;detail=m;
 renderDetail();
 maybeLoadDetail(false);
}
function previewSubtitle(m,mode){return mode==='upcoming'?m.countdown+' · '+m.dateShort:mode==='watchlist'?(detailType(m)==='tv'?'Serie':'Película')+(m.rating==='Sin nota'?'':' · '+m.rating):m.rating}
function previewFeatured(m,mode){
 return '<div class="previewSmall">'+poster(m)+'<div class="previewInfo"><p>'+esc(m.title)+'</p><b>'+esc(mode==='upcoming'?m.countdown:m.rating)+'</b>'+(mode==='watchlist'?'<p class="subtle" style="font-size:9px;margin-top:3px">'+esc((detailType(m)==='tv'?'Serie':'Película')+(m.year?' · '+m.year:''))+'</p>':'')+'</div></div>';
}
function previewMarkup(size,mode){
 const list=movies(mode).slice(0,sizeCounts[size]), count=list.length;
 let html='<div class="previewWrap"><div class="previewWidget '+size+'"><div class="previewHeader"><span>'+esc(size==='small'&&mode==='upcoming'?'Estrenos':modeName(mode))+'</span><small>TMDB</small></div>';
 if(!count)html+='<div class="empty">'+(mode==='watchlist'?'Aún no tienes pendientes':'Sin datos para esta vista')+'</div>';
 else if(size==='small'||(size==='medium'&&count===1))html+=previewFeatured(list[0],mode);
 else if(size==='xl'&&count>=2&&count<=3)html+='<div class="previewGrid featuredList '+(count===3?'three':'')+'">'+list.map(m=>previewFeatured(m,mode)).join('')+'</div>';
 else{
  const columns=count===1?1:(count===2||size==='xl'&&count===4)?2:3;
  const rows=Math.ceil(count/columns), base=Math.floor(count/rows), extra=count%rows;
  let offset=0;
  html+='<div class="previewGrid'+(count===1?' solo':'')+'">';
  for(let i=0;i<rows;i++){
   const n=base+(i<extra?1:0);
   html+='<div class="previewRow'+(n===2?' two':'')+'">'+list.slice(offset,offset+n).map(m=>'<div class="previewMovie">'+poster(m)+'<p>'+esc(m.title)+'</p><b>'+esc(previewSubtitle(m,mode))+'</b></div>').join('')+'</div>';
   offset+=n;
  }
  html+='</div>';
 }
 return html+'</div></div>';
}
function renderPreview(){
 if(!preview)return;
 const size=preview.size,mode=preview.mode,applied=mode===state.views[size];
 const options=[['now','Cartelera'],['upcoming','Estrenos'],['watchlist','Mi lista']];
 let body='<div class="segment">'+options.map(o=>'<button data-action="draft" data-mode="'+o[0]+'" class="'+(o[0]===mode?'on':'')+'" aria-pressed="'+(o[0]===mode?'true':'false')+'" '+(busy?'disabled':'')+'>'+o[1]+'</button>').join('')+'</div>'+previewMarkup(size,mode);
 if(applied)body+='<div class="currentView" role="status">'+checkIcon()+'Vista actual</div>';
 else body+='<p class="subtle" style="margin-bottom:14px">Guarda la vista y pulsa ↻ en el widget de inicio para recargarlo.</p><button class="primary" data-action="save" '+(busy?'disabled':'')+'>'+(busy?'Guardando…':'Usar esta vista')+'</button>';
 shell('Widget '+sizeLabels[size],body);
}
function openPreview(size){detail=null;ratingDraft=null;preview={size:size,mode:state.views[size]};renderPreview()}
function tryInitialDetail(){
 if(!initialMovieId||!['now','upcoming','topRated','watchlist'].includes(page)||preview||detail)return;
 const m=movies(page).find(x=>String(x.id)===String(initialMovieId)&&detailType(x)===initialMediaType);
 if(m){openDetail(page,initialMovieId,initialMediaType);initialMovieId=null}
 else if(page==='watchlist'||!state.needsRefresh){initialMovieId=null;showToast(page==='watchlist'?'El título ya no está en Mi lista.':'No se encontró la película en el listado actual.')}
}
function maybeInitialRefresh(){
 if(!dashboardStarted||initialRefreshRequested||!state.needsRefresh||busy||['watchlist','search','stats','recommend'].includes(page))return;
 initialRefreshRequested=true;send('initialRefresh');render();
 if(detail)renderDetail();
}
window.cinemaReply=function(result){
 if(!pendingRequest||result.bridgeId!==pendingRequest.bridgeId)return;
 const action=pendingRequest;
 pendingRequest=null;clearTimeout(bridgeTimer);busy=false;state=result.state;
 if(action.action==='movieDetails'){
  const id=String(action.movieId), kind=action.mediaType||'movie', key=kind+':'+id;
  detailRecords[key]=result.movieDetail&&String(result.movieDetail.id)===id&&(!result.movieDetail.mediaType||result.movieDetail.mediaType===kind)?result.movieDetail:{id:id,data:null,stale:false,error:result.message||'No se pudo consultar la ficha.'};
 }else if(action.action==='streamingCatalog'){
  const key=streamKey(action.mediaType,action.provider,action.offer), data=result.streaming;
  if(data&&data.key===key){
   streamRecords[key]=data;
   if(!data.providersError||data.providers.length)streamProviders[action.mediaType]=data.providers;
  }else{
   const previous=streamRecords[key];
   streamRecords[key]={key:key,titles:previous?.titles||[],stale:!!previous,error:result.message||'No se pudo consultar el catálogo.',titlesError:true};
  }
 }
 if(action.action==='recommendProviders')recProviderRecords[action.mediaType]=result.recProviders||{data:[],error:result.message||'No se pudieron consultar las plataformas.'};
 if(action.action==='recommendTitles'){
  recRecord=result.recommendations||{titles:[],error:result.message||'No se pudieron consultar sugerencias.'};pickRecommendation();
 }
 if(action.action==='completeMetadata'&&action.section==='pending')clearRecommendation();
 if(action.action==='searchTitles')storeSearchResult(action,result.searched,result.searched?null:(result.message||'No se pudo completar la búsqueda.'));
 if(action.action==='watchedSet'&&result.watchedSaved&&ratingDraft&&ratingDraft.key===action.mediaType+':'+String(action.id))ratingDraft=null;
 render();if(result.saved&&preview&&preview.size===action.size&&preview.mode===action.mode)closeSheet();else if(preview)renderPreview();else if(detail)renderDetail();
 tryInitialDetail();maybeLoadDetail(false);maybeLoadStreaming(false);maybeLoadSearch(false);maybeRecProviders(false);maybeInitialRefresh();showToast(result.message)
};
window.cinemaBridgeError=function(id){
 if(!pendingRequest||pendingRequest.bridgeId!==id)return;
 const action=pendingRequest;
 pendingRequest=null;clearTimeout(bridgeTimer);busy=false;
 if(action.action==='movieDetails'){
  const movieId=String(action.movieId), key=(action.mediaType||'movie')+':'+movieId;
  const previous=detailRecords[key];
  detailRecords[key]={id:movieId,data:previous&&previous.data||null,stale:!!(previous&&previous.data),error:'No se pudo consultar la ficha. Inténtalo de nuevo.'};
 }else if(action.action==='streamingCatalog'){
  const key=streamKey(action.mediaType,action.provider,action.offer),previous=streamRecords[key];
  streamRecords[key]={key:key,titles:previous?.titles||[],stale:!!previous,error:'No se pudo consultar el catálogo. Inténtalo de nuevo.',titlesError:true};
 }else if(action.action==='recommendProviders')recProviderRecords[action.mediaType]={data:[],error:'No se pudieron consultar las plataformas. Inténtalo de nuevo.'};
 else if(action.action==='recommendTitles'){recRecord={titles:[],error:'No se pudieron consultar sugerencias. Inténtalo de nuevo.'};recPick=null}
 else if(action.action==='searchTitles')storeSearchResult(action,null,'No se pudo completar la búsqueda. Inténtalo de nuevo.');
 else state.needsRefresh=false;
 render();if(preview)renderPreview();else if(detail)renderDetail();
 maybeLoadDetail(false);maybeLoadStreaming(false);maybeLoadSearch(false);maybeRecProviders(false);
 if(action.action==='watchlistSet'||action.action==='watchedSet')showToast('No se pudo confirmar el cambio. Pulsa Actualizar para comprobar Mi lista.');else if(!['movieDetails','streamingCatalog','searchTitles'].includes(action.action))showToast('No se pudo completar la acción. Pulsa Actualizar para reintentar.')
};
document.addEventListener('click',function(e){
 const action=e.target.closest('[data-action]');if(!action){if(e.target===sheet)closeSheet();return}
 const a=action.dataset.action;
 if(a==='nav'){closeSheet();initialMovieId=null;page=action.dataset.page;render();window.scrollTo(0,0);maybeLoadStreaming(false);maybeLoadSearch(false);maybeRecProviders(false);maybeInitialRefresh()}
 else if(a==='recSource'&&!busy&&['pending','discover'].includes(action.dataset.value)){recFilters.source=action.dataset.value;recFilters.provider='all';clearRecommendation();render();maybeRecProviders(false)}
 else if(a==='recType'&&!busy&&['movie','tv'].includes(action.dataset.value)){recFilters.mediaType=action.dataset.value;recFilters.genre='all';recFilters.provider='all';recFilters.duration='all';clearRecommendation();render();maybeRecProviders(false)}
 else if(a==='findRecommendation')requestRecommendation();
 else if(a==='anotherRecommendation'&&!busy&&recRecord){pickRecommendation();render()}
 else if(a==='retryRecProviders'&&!busy)maybeRecProviders(true);
 else if(a==='completeMetadata'&&!busy){send('completeMetadata',{section:action.dataset.section});render()}
 else if(a==='detail')openDetail(action.dataset.mode,action.dataset.id,action.dataset.type||'movie');
 else if(a==='openSearch'){
  closeSheet();initialMovieId=null;page='search';render();window.scrollTo(0,0);maybeLoadSearch(false);
  const input=document.getElementById('searchInput');if(input&&typeof input.focus==='function')input.focus();
 }
 else if(a==='clearSearch'){searchText='';searchQuery='';render();const input=document.getElementById('searchInput');if(input&&typeof input.focus==='function')input.focus()}
 else if(a==='searchFilter'&&['all','movie','tv'].includes(action.dataset.filter)){searchFilter=action.dataset.filter;submitSearch(false)}
 else if(a==='searchMore'&&!busy){const record=currentSearch();if(record&&record.page<record.totalPages)requestSearchPage(record.page+1)}
 else if(a==='retrySearch'&&!busy){const record=currentSearch();requestSearchPage(record?.failedPage||1)}
 else if(a==='watchlistSection'&&['pending','watched'].includes(action.dataset.section)){watchlistSection=action.dataset.section;watchlistFilter='all';render()}
 else if(a==='watchlistFilter'&&['all','movie','tv'].includes(action.dataset.filter)){watchlistFilter=action.dataset.filter;render()}
 else if(a==='watchedSort'&&['recent','rating'].includes(action.dataset.sort)){watchedSort=action.dataset.sort;render()}
 else if(a==='openRating')openRatingEditor();
 else if(a==='rateScore'&&ratingDraft&&!busy){const score=Number(action.dataset.score);if(validScore(score)){ratingDraft.score=score;renderRatingEditor()}}
 else if(a==='clearScore'&&ratingDraft&&!busy){ratingDraft.score=null;renderRatingEditor()}
 else if(a==='cancelRating'&&ratingDraft){ratingDraft=null;renderDetail()}
 else if(a==='saveRating')requestWatched('save');
 else if(a==='moveToPending')requestWatched('pending');
 else if(a==='removeWatched')requestWatched('remove');
 else if(a==='toggleWatchlist'&&!busy&&detail)requestWatchlist(detail,!isSaved(detail));
 else if(a==='removeWatchlist'&&!busy){const m=movies('watchlist').find(x=>String(x.id)===String(action.dataset.id)&&detailType(x)===action.dataset.type);if(m)requestWatchlist(m,false)}
 else if(a==='streamType'&&['movie','tv'].includes(action.dataset.type)){if(streamType!==action.dataset.type){streamType=action.dataset.type;streamProvider='all';render();maybeLoadStreaming(false)}}
 else if(a==='streamOffer'&&Object.prototype.hasOwnProperty.call(offerLabels,action.dataset.offer)){streamOffer=action.dataset.offer;render();maybeLoadStreaming(false)}
 else if(a==='retryStreaming'&&!busy)maybeLoadStreaming(true);
 else if(a==='retryDetail'&&!busy)maybeLoadDetail(true);
 else if(a==='preview')openPreview(action.dataset.size);
 else if(a==='draft'&&preview&&!busy&&['now','upcoming','watchlist'].includes(action.dataset.mode)){preview.mode=action.dataset.mode;renderPreview()}
 else if(a==='close')closeSheet();
 else if(a==='save'&&preview&&!busy&&preview.mode!==state.views[preview.size]){busy=true;renderPreview();send('saveView',{size:preview.size,mode:preview.mode})}
 else if(a==='refresh'&&!busy){if(page==='streaming')maybeLoadStreaming(true);else if(page==='search')maybeLoadSearch(true);else if(page==='watchlist'||page==='stats'){send('refreshWatchlist');render()}else if(page==='recommend'){clearRecommendation();render();if(recFilters.source==='discover')maybeRecProviders(true)}else{busy=true;render();showToast('Actualizando datos…');send('refresh')}}
 else if(a==='token'&&!busy){busy=true;render();send('token')}
 else if(a==='openMovie'&&!busy)send('openMovie',{id:action.dataset.id,mediaType:action.dataset.type||'movie'});
 else if(a==='openWatch'&&!busy)send('openWatch',{id:action.dataset.id,mediaType:action.dataset.type||'movie',link:action.dataset.link});
 else if(a==='tmdb'&&!busy)send('openTMDB')
});
document.addEventListener('input',function(e){
 if(!e.target||e.target.id!=='searchInput')return;
 searchText=String(e.target.value||'').slice(0,120);
 const clear=document.getElementById('searchClear');if(clear)clear.hidden=!searchText;
 if(!searchText){searchQuery='';render()}
});
document.addEventListener('submit',function(e){
 if(e.target&&e.target.id==='searchForm'){
  e.preventDefault();
  const input=document.getElementById('searchInput');if(input)searchText=input.value;
  submitSearch(true);
 }
});
document.addEventListener('change',function(e){
 if(e.target&&e.target.id==='streamProvider'){streamProvider=e.target.value;render();maybeLoadStreaming(false)}
 if(e.target&&!busy){const field={recGenre:'genre',recProvider:'provider',recScore:'score',recDuration:'duration'}[e.target.id];if(field){recFilters[field]=e.target.value;clearRecommendation();render()}}
});
render();
setTimeout(function(){
 imagesEnabled=true;dashboardStarted=true;render();
 maybeInitialRefresh();
 if(detail)renderDetail();
 tryInitialDetail();
 maybeLoadStreaming(false);
 maybeLoadSearch(false);
 maybeRecProviders(false);
},700);
</script>
</body>
</html>
`;

async function main() {
  if (config.runsInWidget) {
    const family = config.widgetFamily || "medium";
    const mode = widgetMode(family);
    if (mode === "watchlist") {
      prepareCache();
      Script.setWidget(await makeWidget({ mode, movies: readWatchlist(), stale: false }, family));
      return;
    }
    const token = storedToken();
    if (!token) {
      const widget = emptyWidget("Configura TMDB", "Abre Cinema e introduce tu token.", mode);
      Script.setWidget(widget);
      return;
    }
    const data = await loadMovies(token, mode);
    Script.setWidget(await makeWidget(data, family));
    return;
  }

  // Si falta token, la app sigue abriendo y permite configurarlo en Ajustes.
  const query = args.queryParameters || {};
  await showDashboard(query.section || "home", query.movieId || null, query.mediaType || "movie");
}

try {
  await main();
} catch (error) {
  if (config.runsInWidget) {
    const mode = widgetMode();
    const widget = emptyWidget("No se pudo actualizar", error.message || "Abre Cinema para revisar la conexión.", mode);
    Script.setWidget(widget);
  } else {
    await showMessage("❌ Error", error.message || "Error desconocido.");
  }
}

Script.complete();
