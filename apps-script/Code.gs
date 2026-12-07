/**
 * Club WOD — lectura de la planificación desde Google Drive.
 * La app (Admin → Borrador → "Actualizar desde Drive") llama a esta aplicación web y recibe
 * el contenido de los documentos de la carpeta (y sus subcarpetas), en orden: párrafos, listas y tablas.
 *
 * Lee Documentos de Google y también archivos Word (.docx): los .docx se convierten a un
 * Documento de Google temporal, se leen y se borran enseguida (no quedan copias en tu Drive).
 * Para eso hay que activar el servicio avanzado "Drive API" (ver la guía).
 *
 * QUÉ EDITAR: solo las 3 constantes de abajo.
 */

// ID de la carpeta principal de Drive (lo que sigue a /folders/ en la URL). Se leen también sus subcarpetas (2024, 2025, 2026...)
const FOLDER_ID = 'PEGAR_ID_DE_CARPETA';
// Clave secreta: inventá una y pegá la misma en la app (Conexión con Drive)
const TOKEN = 'PEGAR_CLAVE';
// Solo se leen los archivos modificados en los últimos N días
const DIAS_ATRAS = 60;

// Tipos de archivo que se leen
const TIPO_DOC = 'application/vnd.google-apps.document';
const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Lo leído se guarda 6 horas por archivo (si el archivo no cambió, no se vuelve a convertir)
const CACHE_SEGUNDOS = 6 * 60 * 60;
// Esperas entre intentos al abrir un documento recién convertido (Google tarda unos segundos en dejarlo listo)
const ESPERAS_MS = [1500, 3000, 5000];

// La app llama acá: .../exec?token=CLAVE
function doGet(e) {
  const token = e && e.parameter ? e.parameter.token : '';
  if (token !== TOKEN) return responder({ ok: false, error: 'token' });
  try {
    const r = leerCarpeta();
    return responder({ ok: true, generatedAt: new Date().toISOString(), docs: r.docs, errores: r.errores });
  } catch (err) {
    return responder({ ok: false, error: String(err && err.message || err) });
  }
}

// Devuelve JSON
function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Busca en la carpeta principal y en todas sus subcarpetas
function buscarArchivos() {
  const desde = new Date(Date.now() - DIAS_ATRAS * 24 * 60 * 60 * 1000);
  const encontrados = [];
  function recorrer(carpeta, ruta) {
    const archivos = carpeta.getFiles();
    while (archivos.hasNext()) {
      const f = archivos.next();
      const tipo = f.getMimeType();
      if (tipo !== TIPO_DOC && tipo !== TIPO_DOCX) continue; // otros tipos: se ignoran
      if (f.getLastUpdated() < desde) continue;               // archivo viejo: se saltea
      encontrados.push({ archivo: f, tipo: tipo === TIPO_DOC ? 'Doc' : 'docx', carpeta: ruta });
    }
    const sub = carpeta.getFolders();
    while (sub.hasNext()) {
      const s = sub.next();
      recorrer(s, ruta ? ruta + '/' + s.getName() : s.getName());
    }
  }
  recorrer(DriveApp.getFolderById(FOLDER_ID), '');
  return encontrados;
}

// Lee todos los archivos. Si uno falla, se anota en "errores" y se sigue con los demás.
function leerCarpeta() {
  const docs = [], errores = [];
  buscarArchivos().forEach(function (x) {
    const f = x.archivo;
    try {
      const r = leerConCache(f, x.tipo);
      docs.push({
        id: f.getId(),
        name: f.getName(),
        updated: f.getLastUpdated().toISOString(),
        url: f.getUrl(),
        type: x.tipo,
        folder: x.carpeta,
        method: r.metodo,
        blocks: r.blocks
      });
    } catch (err) {
      errores.push({ nombre: f.getName(), mensaje: String(err && err.message || err) });
    }
  });
  docs.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  return { docs: docs, errores: errores };
}

// Usa lo guardado si el archivo no cambió (clave = id + fecha de modificación). Devuelve {blocks, metodo}
function leerConCache(f, tipo) {
  const clave = 'wod_' + f.getId() + '_' + f.getLastUpdated().getTime();
  const guardado = cacheLeer(clave);
  if (guardado) return { blocks: guardado, metodo: 'caché' };
  const r = tipo === 'Doc' ? { blocks: leerDocumento(f.getId()), metodo: 'DocumentApp' } : leerDocx(f);
  cacheGuardar(clave, r.blocks);
  return r;
}

// .docx: copia temporal como Documento de Google → se lee → se borra (siempre, aunque haya error)
function leerDocx(f) {
  let tempId = null;
  try {
    const copia = Drive.Files.copy({ name: '[temporal WOD] ' + f.getName(), mimeType: TIPO_DOC }, f.getId());
    tempId = copia.id;
    // 1) DocumentApp, con reintentos: un documento recién convertido a veces no se puede abrir enseguida
    let ultimoError = null;
    for (let intento = 0; intento <= ESPERAS_MS.length; intento++) {
      if (intento > 0) Utilities.sleep(ESPERAS_MS[intento - 1]);
      try {
        return { blocks: leerDocumento(tempId), metodo: 'DocumentApp' + (intento ? ' (intento ' + (intento + 1) + ')' : '') };
      } catch (e) { ultimoError = e; }
    }
    // 2) Plan B: exportar el temporal a HTML y leerlo sin DocumentApp
    try {
      return { blocks: leerComoHtml(tempId), metodo: 'HTML' };
    } catch (e2) {
      throw new Error('DocumentApp: ' + (ultimoError && ultimoError.message || ultimoError) + ' | HTML: ' + (e2 && e2.message || e2));
    }
  } finally {
    if (tempId) {
      try { Drive.Files.remove(tempId); } catch (e) { Logger.log('No se pudo borrar el temporal ' + tempId + ': ' + e); }
    }
  }
}

// Contenido del documento en orden: párrafos (p), ítems de lista (li) y tablas (table)
function leerDocumento(id) {
  const body = DocumentApp.openById(id).getBody();
  const blocks = [];
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i);
    const tipo = el.getType();
    if (tipo === DocumentApp.ElementType.PARAGRAPH) {
      const p = el.asParagraph();
      const text = p.getText();
      if (!text.trim()) continue; // párrafo vacío: se omite
      blocks.push({ t: 'p', text: limpiar(text), heading: String(p.getHeading()), bold: todoEnNegrita(p) });
    } else if (tipo === DocumentApp.ElementType.LIST_ITEM) {
      const li = el.asListItem();
      blocks.push({ t: 'li', text: limpiar(li.getText()), level: li.getNestingLevel() });
    } else if (tipo === DocumentApp.ElementType.TABLE) {
      blocks.push({ t: 'table', rows: leerTabla(el.asTable()) });
    }
  }
  return blocks;
}

// Filas y celdas de una tabla. Cada celda va con sus saltos de línea como \n (puede tener listas adentro)
function leerTabla(tabla) {
  const filas = [];
  for (let r = 0; r < tabla.getNumRows(); r++) {
    const fila = tabla.getRow(r);
    const celdas = [];
    for (let c = 0; c < fila.getNumCells(); c++) {
      const celda = fila.getCell(c);
      const lineas = [];
      for (let k = 0; k < celda.getNumChildren(); k++) {
        const hijo = celda.getChild(k);
        const t = hijo.getType();
        if (t === DocumentApp.ElementType.PARAGRAPH) lineas.push(hijo.asParagraph().getText());
        else if (t === DocumentApp.ElementType.LIST_ITEM) lineas.push(hijo.asListItem().getText());
      }
      celdas.push(limpiar(lineas.join('\n')).trim());
    }
    filas.push(celdas);
  }
  return filas;
}

// Texto limpio (la app lo vuelve a limpiar como red de seguridad): entidades HTML decodificadas,
// saltos de línea suaves como \n, sin caracteres invisibles ni de control, espacios raros como espacio común
function limpiar(t) {
  t = String(t == null ? '' : t).replace(/\u000b/g, '\n');
  if (t.indexOf('&') >= 0) t = textoHtml(t);
  try { t = t.normalize('NFC'); } catch (e) {}
  return t.replace(/[\u200B-\u200D\uFEFF\u2060\u00AD]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u0000-\u0008\u000C\u000E-\u001F\u007F\uFFFD]/g, '');
}

// true solo si todo el texto del párrafo está en negrita
function todoEnNegrita(p) {
  const t = p.editAsText();
  const texto = t.getText();
  for (let i = 0; i < texto.length; i++) {
    if (texto[i].trim() && !t.isBold(i)) return false;
  }
  return texto.trim().length > 0;
}

// ---- Plan B: leer el documento exportado como HTML (no usa DocumentApp) ----
function leerComoHtml(id) {
  const url = 'https://docs.google.com/feeds/download/documents/export/Export?id=' + encodeURIComponent(id) + '&exportFormat=html';
  const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('la exportación a HTML respondió ' + res.getResponseCode());
  return htmlABloques(res.getContentText('UTF-8'));
}

// Convierte el HTML que exporta Google Docs a los mismos bloques (p, li, table)
function htmlABloques(html) {
  // clases de CSS que ponen negrita (Google exporta los estilos como clases: .c3{font-weight:700})
  const negritas = {};
  const estilos = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/i) || [])[1] || '';
  estilos.replace(/\.([\w-]+)\{([^}]*)\}/g, function (m, clase, reglas) {
    if (/font-weight:\s*(700|bold)/.test(reglas)) negritas[clase] = true;
    return m;
  });
  let cuerpo = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || html;
  cuerpo = cuerpo.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

  const blocks = [];
  const re = /<(table|p|li|h[1-6])\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(cuerpo))) {
    const tag = m[1].toLowerCase();
    const hasta = cierre(cuerpo, tag, re.lastIndex);
    const interior = cuerpo.slice(re.lastIndex, hasta);
    re.lastIndex = hasta + tag.length + 3; // saltear "</tag>"
    if (tag === 'table') { blocks.push({ t: 'table', rows: filasHtml(interior) }); continue; }
    const texto = limpiar(textoHtml(interior));
    if (!texto.trim()) continue;
    if (tag === 'li') {
      const nivel = /lst-kix_[\w]+-(\d+)/.exec(m[2] || '');
      blocks.push({ t: 'li', text: texto, level: nivel ? Number(nivel[1]) : 0 });
    } else {
      blocks.push({ t: 'p', text: texto, heading: tag === 'p' ? 'NORMAL' : 'HEADING' + tag.charAt(1), bold: todoNegritaHtml(interior, negritas) });
    }
  }
  return blocks;
}

// Posición del cierre de una etiqueta, contando las que se abren adentro (tablas dentro de tablas)
function cierre(html, tag, desde) {
  const re = new RegExp('<(/?)' + tag + '\\b[^>]*>', 'gi');
  re.lastIndex = desde;
  let nivel = 1, m;
  while ((m = re.exec(html))) {
    nivel += m[1] ? -1 : 1;
    if (nivel === 0) return m.index;
  }
  return html.length;
}

// Filas y celdas de una tabla HTML. Una celda combinada (colspan) deja celdas vacías, como en Docs
function filasHtml(html) {
  const filas = [];
  const reFila = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let f;
  while ((f = reFila.exec(html))) {
    const celdas = [];
    const reCelda = /<t([dh])\b([^>]*)>([\s\S]*?)<\/t\1>/gi;
    let c;
    while ((c = reCelda.exec(f[1]))) {
      const lineas = c[3]
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|h[1-6])>/gi, '\n')
        .split('\n').map(function (l) { return textoHtml(l).trim(); }).filter(function (l) { return l; });
      celdas.push(limpiar(lineas.join('\n')));
      const span = /colspan="?(\d+)/i.exec(c[2]);
      for (let k = 1; k < (span ? Number(span[1]) : 1); k++) celdas.push('');
    }
    filas.push(celdas);
  }
  return filas;
}

// Texto sin etiquetas y con los caracteres especiales decodificados
function textoHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&(rsquo|lsquo|rdquo|ldquo|ndash|mdash|hellip|aacute|eacute|iacute|oacute|uacute|ntilde|Aacute|Eacute|Iacute|Oacute|Uacute|Ntilde|uuml|ordm|deg|prime|Prime);/g, function (m, e) {
      return { rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', ordm: 'º', deg: '°', prime: '′', Prime: '″' }[e];
    })
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n');
}

// true solo si todos los pedazos de texto del párrafo están en negrita
function todoNegritaHtml(html, negritas) {
  const reSpan = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  let s, hay = false;
  while ((s = reSpan.exec(html))) {
    if (!textoHtml(s[2]).trim()) continue;
    hay = true;
    const attrs = s[1];
    const clases = ((/class="([^"]*)"/.exec(attrs) || [])[1] || '').split(/\s+/);
    const enLinea = /font-weight:\s*(700|bold)/.test((/style="([^"]*)"/.exec(attrs) || [])[1] || '');
    if (!enLinea && !clases.some(function (c) { return negritas[c]; })) return false;
  }
  return hay;
}

// ---- Caché (cada valor guardado puede tener hasta 100 KB: si es más grande se parte en pedazos) ----
function cacheGuardar(clave, datos) {
  try {
    const texto = JSON.stringify(datos);
    const TAM = 90000;
    const partes = {};
    let n = 0;
    for (let i = 0; i < texto.length; i += TAM) { partes[clave + '_' + n] = texto.slice(i, i + TAM); n++; }
    partes[clave] = String(n);
    CacheService.getScriptCache().putAll(partes, CACHE_SEGUNDOS);
  } catch (e) { Logger.log('No se pudo guardar en caché: ' + e); }
}
function cacheLeer(clave) {
  try {
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get(clave));
    if (!n) return null;
    const claves = [];
    for (let i = 0; i < n; i++) claves.push(clave + '_' + i);
    const partes = cache.getAll(claves);
    let texto = '';
    for (let i = 0; i < n; i++) {
      if (partes[clave + '_' + i] == null) return null; // falta un pedazo: se vuelve a leer
      texto += partes[clave + '_' + i];
    }
    return JSON.parse(texto);
  } catch (e) { return null; }
}

// Ejecutá esta función desde el editor para dar los permisos y ver qué encuentra.
// Por archivo muestra: tipo, carpeta, cómo se leyó (DocumentApp / HTML / caché) y cuántos bloques, o el error.
function probar() {
  const encontrados = buscarArchivos();
  Logger.log('Archivos encontrados (últimos ' + DIAS_ATRAS + ' días): ' + encontrados.length);
  let total = 0, conError = 0;
  encontrados.forEach(function (x) {
    const base = '• ' + x.archivo.getName() + ' | tipo: ' + x.tipo + ' | carpeta: ' + (x.carpeta || '(principal)');
    try {
      const r = leerConCache(x.archivo, x.tipo);
      total += r.blocks.length;
      Logger.log(base + ' | método: ' + r.metodo + ' | bloques: ' + r.blocks.length);
    } catch (err) {
      conError++;
      Logger.log(base + ' | ERROR: ' + (err && err.message || err));
    }
  });
  Logger.log('Bloques en total: ' + total + (conError ? ' · archivos con error: ' + conError : ''));
}
