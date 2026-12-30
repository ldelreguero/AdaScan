# Documento de Requerimientos de Software (SRS)
## Escáner de Documentos Web — PWA en GitHub Pages

> **Estado de implementación (30/12/2026):** los requisitos ~~tachados~~ no están implementados. Los marcados como *(parcial)* o *(con fallas)* existen en el código con las limitaciones indicadas.

---

## 1. Introducción

### 1.1 Objetivo
Desarrollar una aplicación web de escaneo de documentos que replique el máximo conjunto de funciones de CamScanner, accesible directamente desde el navegador Chrome en un Samsung Galaxy A14 (Android 13+) o desde una PC, sin instalación previa, alojada en GitHub Pages.

### 1.2 Público objetivo
Usuarios que necesitan escanear, editar, convertir y exportar documentos (recibos, facturas, notas, certificados, pizarras, PDFs) sin instalar una app ni pagar suscripción. Funciona desde el celular (cámara + galería) y desde la PC (archivos locales + drag & drop).

### 1.3 Definiciones

| Término | Definición |
|---|---|
| **PWA** | Progressive Web App, instalable en home screen, funciona offline |
| **OCR** | Optical Character Recognition (reconocimiento óptico de caracteres) |
| **WASM** | WebAssembly, bytecode que corre a velocidad cercana a nativa en el navegador |
| **Dexie.js** | Wrapper tipado de IndexedDB |
| **Homografía** | Transformación geométrica para corregir perspectiva de un documento fotografiado |
| **PDF searchable** | PDF con imagen + capa de texto invisible que permite búsqueda (Ctrl+F) |

---

## 2. Alcance

### 2.1 Dentro del alcance
- Escaneo de documentos desde la cámara del dispositivo (N imágenes → 1 PDF)
- Importación de imágenes desde la galería del celular o disco de la PC
- Importación de documentos existentes (PDF, DOCX, XLSX)
- OCR on-device de imágenes y PDFs escaneados
- Procesamiento 100% client-side (sin backend propio)
- Herramientas de manipulación de PDF (unir, dividir, extraer, rotar, ~~comprimir~~)
- Exportación a PDF, ~~JPG, PNG, TXT~~, DOCX, ~~XLSX~~
- Compartir por WhatsApp y otras apps
- Hosting estático en GitHub Pages
- Funciona offline tras la primera carga (PWA + Service Worker)

### 2.2 Fuera del alcance
- Backend con sincronización en la nube
- Colaboración multiusuario
- IA generativa (chatbot, solver, restauración de fotos)
- Conversión a Word/Excel con layout pixel-perfect
- Funciones que requieren permisos nativos (flash, autofocus manual, resolución >1080p)

---

## 3. Restricciones técnicas

| ID | Restricción |
|---|---|
| R-01 | Hosting: **GitHub Pages** (estático, HTTPS, sin backend) |
| R-02 | Navegador objetivo: **Chrome para Android** (últimas 2 versiones) + **Chrome/Edge/Firefox en PC** |
| R-03 | Dispositivo de referencia: **Samsung Galaxy A14** (Helio G80 / Exynos 850, 4-6 GB RAM, 1080p) |
| R-04 | Procesamiento: **100% client-side** (WASM, Web Workers, IndexedDB) |
| R-05 | No requiere registro ni cuenta del usuario |
| R-06 | Sin cookies de tracking ni terceros |
| R-07 | Peso total del sitio: **< 50 MB** (incluyendo modelos OCR) |
| R-08 | Carga inicial (LCP): **< 5 s** en 4G |
| R-09 | **Todas las dependencias deben ser open source** (licencia MIT, Apache-2.0, BSD u otra OSI-approved). Quedan excluidas: librerías con licencia comercial, "open core" con features pagas, y CDNs de terceros que no sean el propio repo. |
| R-10 | **Versiones lo más actualizadas posible**: al iniciar el proyecto, instalar siempre la última versión estable de cada dependencia. Se recomienda Renovate para mantenerlas actualizadas. |

---

## 4. Requisitos Funcionales

### 4.1 Captura e importación de imágenes

| ID | Requisito | Prioridad |
|---|---|---|
| RF-01 | Acceso a cámara trasera vía `getUserMedia()` con `facingMode: "environment"` | Alta |
| RF-02 | Vista previa en tiempo real sin un contorno inestable; la detección se ejecuta al capturar o importar | Alta |
| RF-03 | Detección automática de cuatro bordes: eliminar el texto con cierre morfológico, separar el papel del fondo por brillo y color, y validar ángulos, proporciones y diferencia de tono en cada lado; tolerar esquinas levemente fuera del cuadro; conservar la foto durante la edición para reajustar las esquinas | Alta |
| RF-04 | Captura manual (botón) | Alta |
| RF-05 | Modo multi-página: agregar N páginas (N ≥ 1) secuencialmente a un mismo documento | Alta |
| RF-06 | Retirado del alcance | — |
| RF-07 | Retirado del alcance | — |
| RF-08 | **Agregar desde galería**: `input type="file" accept="image/*" multiple` → funciona en Android (galería/archivos) y PC (explorador) | Alta |
| RF-09 | **Drag & drop** de imágenes en PC (zona de drop con `ondragover`/`ondrop`) *(parcial: solo en la pantalla de edición)* | Media |
| RF-10 | Si no hay bordes con contraste/confianza suficiente, conservar la foto sin filtro, ofrecer el ajuste manual de esquinas y continuar la importación; informar si una imagen no pudo procesarse | Media |
| RF-11 | ~~Mostrar miniaturas de las imágenes importadas antes de procesar, con opción de eliminar/reordenar~~ | Alta |
| RF-12 | Permitir mezclar fuentes: páginas de cámara + páginas de galería en el mismo documento | Alta |

### 4.2 Procesamiento y filtros

| ID | Requisito | Prioridad |
|---|---|---|
| RF-13 | Corrección automática de perspectiva (homografía) al capturar o importar imágenes, con remuestreo interpolado | Alta |
| RF-14 | Filtro "Auto" (detección de tipo de documento + mejor filtro) *(parcial: aclara el papel y mejora contraste y nitidez conservando el color)* | Alta |
| RF-15 | Filtro "B/N" (binarización adaptativa) | Alta |
| RF-16 | Filtro "Grayscale" | Alta |
| RF-17 | Filtro "Color" (mejora de contraste y nitidez) | Alta |
| RF-18 | Filtro "Eliminación de sombras" | Alta |
| RF-19 | Ajuste manual: brillo, contraste, saturación, nitidez | Media |
| RF-20 | Recorte manual (drag handles sobre la imagen) y ajuste manual de las cuatro esquinas para corregir la perspectiva | Alta |
| RF-21 | Rotación en 90° (CW/CCW) | Alta |
| RF-22 | Reordenar páginas (drag & drop) | Alta |
| RF-23 | Eliminar / duplicar páginas | Alta |

### 4.3 OCR

| ID | Requisito | Prioridad |
|---|---|---|
| RF-24 | OCR on-device con Tesseract.js (WASM) | Alta |
| RF-25 | Soporte mínimo: **español, inglés, portugués** (modelos `tessdata_fast`) | Alta |
| RF-26 | Selección de idioma antes del OCR (dropdown) | Alta |
| RF-27 | Generación de **PDF searchable** (texto invisible bajo la imagen) | Alta |
| RF-28 | ~~Exportar texto plano (.txt)~~ | Alta |
| RF-29 | Búsqueda full-text en documentos ya escaneados (índice local) | Media |
| RF-30 | ~~OCR incremental: re-ejecutar solo páginas modificadas~~ | Media |
| RF-31 | **Indexación diferida**: al iniciar la app, procesar documentos pendientes de OCR sin bloquear la UI | Media |

### 4.4 Edición y anotaciones

| ID | Requisito | Prioridad |
|---|---|---|
| RF-32 | ~~Anotaciones: texto libre, flechas, rectángulos, círculos~~ | Media |
| RF-33 | ~~Firma electrónica (canvas de dibujo → incrustar en PDF)~~ | Media |
| RF-34 | ~~Marca de agua (texto + fecha, configurable en posición/opacity)~~ | Media |
| RF-35 | ~~Incrustar timestamp + GPS en metadatos del PDF~~ | Baja |
| RF-36 | ~~Borrado de objetos no deseados (inpainting básico con OpenCV.js)~~ | Baja |

### 4.5 Importación de documentos existentes

| ID | Requisito | Prioridad |
|---|---|---|
| RF-37 | Aceptar `.pdf` → extraer texto por página con `pdfjs-dist` 6.x *(con fallas: falta configurar el worker de pdf.js)* | Media |
| RF-38 | Aceptar `.docx` → extraer texto con `mammoth` 1.13+ | Media |
| RF-39 | Aceptar `.xlsx` / `.xls` → extraer tablas con SheetJS 0.20+ | Baja |
| RF-40 | Dispatch por **extensión de nombre**, no por `content_type` | Media |
| RF-41 | Si el documento importado es una imagen escaneada (PDF sin capa de texto), ofrecer re-OCR *(con fallas: depende de RF-37)* | Alta |

### 4.6 Exportación

| ID | Requisito | Prioridad |
|---|---|---|
| RF-42 | Exportar a **PDF** (con o sin capa de texto OCR) | Alta |
| RF-43 | ~~Exportar a **JPG / PNG** (por página o todo el documento)~~ | Alta |
| RF-44 | ~~Exportar a **TXT** (texto OCR)~~ | Alta |
| RF-45 | Exportar a **DOCX** con contenido de los escaneos, **respetando el formato lo más posible** (párrafos, negritas, tamaños relativos) *(parcial: texto OCR sin formato)* | Media |
| RF-46 | Si el documento es imagen escaneada (sin texto): el DOCX contiene el texto OCR (sin formato) | Media |
| RF-47 | Casilla "Exportar como texto" en la exportación DOCX: desactivada incluye solo las imágenes; activada incluye solo el texto OCR | Baja |
| RF-48 | ~~Exportar a **XLSX** (extracción tabular básica)~~ | Baja |
| RF-49 | ~~Compresión de PDF (re-encode con calidad configurable)~~ | Media |
| RF-50 | ~~Protección del PDF con contraseña (AES-256)~~ | Media |
| RF-51 | **Compartir vía `navigator.share()`** con `files: [Blob]` → en Android abre share sheet (WhatsApp, Email, Drive, etc.) | Alta |
| RF-52 | Fallback: si `navigator.share()` no soporta `files`, ofrecer `<a download>` + instrucción manual | Media |
| RF-53 | **Descargar el PDF** (o cualquier export) al almacenamiento local del dispositivo | Alta |
| RF-54 | **`showSaveFilePicker()`** con `startIn: "desktop"` como método primario de guardado. Fallback: `<a download>` | Media |
| RF-55 | Opción de **renombrar el archivo** antes de descargar/compartir (input con nombre sugerido: `documento-YYYY-MM-DD.pdf`) | Media |

### 4.7 PDF Tools (manipulación de PDFs)

| ID | Requisito | Prioridad |
|---|---|---|
| RF-56 | **Unir PDFs**: seleccionar 2+ PDFs (biblioteca local o dispositivo) → combinar en un solo PDF en el orden elegido | Alta |
| RF-57 | **Dividir PDF**: seleccionar un PDF → elegir rango de páginas → generar N PDFs separados | Alta |
| RF-58 | **Extraer páginas**: seleccionar un PDF → elegir páginas individuales → generar nuevo PDF solo con esas páginas | Alta |
| RF-59 | **Rotar páginas**: seleccionar un PDF → rotar páginas específicas (90° CW, 90° CCW, 180°) → guardar | Alta |
| RF-60 | ~~**Comprimir PDF**: re-encode imágenes internas con calidad menor~~ | Media |
| RF-61 | **Eliminar páginas**: seleccionar un PDF → marcar páginas para eliminar → guardar | Media |

### 4.8 OCR de PDFs escaneados

> *(Con fallas: esta sección depende de la importación de PDF de RF-37.)*

| ID | Requisito | Prioridad |
|---|---|---|
| RF-62 | Detectar si un PDF importado es **escaneado** (sin capa de texto: `getTextContent()` devuelve vacío o casi vacío) | Alta |
| RF-63 | Ofrecer al usuario: "Este PDF parece escaneado. ¿Desea aplicar OCR?" | Alta |
| RF-64 | **Flujo OCR de PDF**: `pdfjs-dist` renderiza cada página a canvas → Tesseract.js (Worker) → genera texto por página → crea **PDF searchable** | Alta |
| RF-65 | Permitir elegir idioma de OCR antes de procesar | Alta |
| RF-66 | Mostrar progreso: "Procesando página 3 de 12..." con barra de progreso | Media |
| RF-67 | El PDF resultante debe ser **searchable** (Ctrl+F funciona en cualquier lector) | Alta |
| RF-68 | ~~Opción: exportar solo el texto extraído como .txt (sin imagen)~~ | Media |

### 4.9 Gestión de documentos

| ID | Requisito | Prioridad |
|---|---|---|
| RF-69 | Biblioteca local de documentos (IndexedDB vía Dexie.js) | Alta |
| RF-70 | ~~Organización en carpetas (local)~~ | Media |
| RF-71 | ~~Tags / etiquetas (local)~~ | Media |
| RF-72 | Vista previa en miniatura | Alta |
| RF-73 | Renombrar / eliminar documentos | Alta |
| RF-74 | Búsqueda por nombre, tag o contenido OCR | Media |
| RF-75 | **Normalización de acentos en búsqueda**: `normalize('NFD').replace(/[\u0300-\u036f]/g, '')` antes de comparar | Media |

### 4.10 Backup y restauración (retirado del alcance)

| ID | Requisito | Prioridad |
|---|---|---|
| RF-76 | Retirado del alcance | — |
| RF-77 | Retirado del alcance | — |
| RF-78 | Retirado del alcance | — |
| RF-79 | Retirado del alcance | — |

### 4.11 PWA

| ID | Requisito | Prioridad |
|---|---|---|
| RF-80 | `manifest.json` con icono, nombre, `display: standalone` | Alta |
| RF-81 | Service Worker con cache de assets (funciona offline tras 1ª carga) | Alta |
| RF-82 | Instalable en home screen ~~(prompt de instalación)~~ | Alta |
| RF-83 | Funciona sin conexión (cámara, filtros, OCR, exportar, PDF tools) | Alta |
| RF-84 | Actualización automática de assets al reconectar | Media |

---

## 5. Requisitos No Funcionales

### 5.1 Rendimiento

| ID | Requisito | Métrica |
|---|---|---|
| RNF-01 | Carga inicial (LCP) | < 5 s en 4G, < 3 s en WiFi |
| RNF-02 | ~~Detección de bordes (tiempo real)~~ | ≥ 25 fps en A14 |
| RNF-03 | Corrección de perspectiva + filtro | < 3 s por página en A14 |
| RNF-04 | OCR (página A4, texto limpio, 1 idioma) | < 8 s en A14 |
| RNF-05 | Generación de PDF (10 páginas) | < 2 s |
| RNF-06 | Unir 3 PDFs (≤50 páginas total) | < 3 s |
| RNF-07 | Tamaño del bundle inicial (JS + CSS) | < 1 MB (sin WASM) |
| RNF-08 | Tamaño total del sitio (con WASM + 3 modelos OCR) | < 50 MB |
| RNF-09 | OCR: usar `tessdata_fast` (modelos ~2 MB) para reducir CPU y RAM | — |
| RNF-10 | ~~Downscale imagen a ~1500 px antes del OCR~~ | — |
| RNF-10a | Reducir cada foto una sola vez al cargarla, antes de detectar, corregir o filtrar | Lado máximo de 2000 px |
| RNF-11 | Detección geométrica, corrección de perspectiva y filtros en un único **Web Worker** reutilizable; Tesseract.js en su propio worker (UI no se congela) | — |
| RNF-12 | ~~**Lazy load**: no cargar el motor OCR hasta que el usuario pulse "Reconocer texto"~~ | — |
| RNF-13 | Unir PDFs: limitar a 50 páginas por operación (evitar crash en 4 GB RAM) | — |

### 5.2 Compatibilidad

| ID | Requisito |
|---|---|
| RNF-14 | Chrome para Android 120+ (últimas 2 versiones) |
| RNF-15 | Chrome / Edge / Firefox en PC (últimas 2 versiones) |
| RNF-16 | Resolución mínima: 720p |
| RNF-17 | RAM mínima: 4 GB |
| RNF-18 | Responsive: funciona en modo landscape y portrait (celular) y desktop |
| RNF-19 | *(Stretch)* Safari iOS: funcionalidad básica |

### 5.3 Accesibilidad

| ID | Requisito |
|---|---|
| RNF-20 | Contraste mínimo WCAG AA (4.5:1) |
| RNF-21 | Navegable con teclado (tab, enter, escape) |
| RNF-22 | `aria-labels` en todos los controles interactivos |
| RNF-23 | Tamaño de fuente mínimo: 14 px |

### 5.4 Privacidad y seguridad

| ID | Requisito |
|---|---|
| RNF-24 | **Cero datos** salen del dispositivo (sin analytics, sin API keys, sin CDN de terceros para datos) |
| RNF-25 | Los documentos se almacenan **solo** en IndexedDB local |
| RNF-26 | ~~Opción de "modo privado": no persistir en IndexedDB (session-only)~~ |
| RNF-27 | No usar cookies de terceros |
| RNF-28 | CSP (Content Security Policy) estricta en el HTML |
| RNF-29 | No usar PaddleOCR (requiere >5 min en 4 GB RAM) |

### 5.5 Mantenibilidad

| ID | Requisito |
|---|---|
| RNF-30 | Código en **TypeScript** (`strict: true`) |
| RNF-31 | Lint: ESLint 9 (flat config) + Prettier 3 |
| RNF-32 | Tests unitarios: Vitest (mínimo 60% coverage en lógica de procesamiento) |
| RNF-33 | CI/CD: GitHub Actions (lint → test → build → deploy a Pages) |
| RNF-34 | Documentación: README con setup, arquitectura y contribución |
| RNF-35 | Licencia: **MIT** o **GPL-3.0** |
| RNF-36 | **Renovate** (GitHub App) para auto-update de dependencias |
| RNF-37 | Al actualizar cualquier librería, mantener versiones y licencias consistentes en el repo |

---

## 6. Stack Tecnológico

| Capa | Tecnología | Versión | Licencia | Notas |
|---|---|---|---|---|
| Lenguaje | **TypeScript** | 5.9+ | Apache-2.0 | `strict: true` |
| Framework UI | **React** | 19.3.1 | MIT | Último stable |
| Build tool | **Vite** | 8.4.6 | MIT | Rolldown (Rust) |
| Estilos | **Tailwind CSS** | 4.3.5 | MIT | Config en CSS (`@theme`) |
| Cámara | `getUserMedia()` (MediaDevices API) | — | W3C Standard | `facingMode: "environment"` |
| Procesamiento imagen | **@techstark/opencv-js** | 5.0.0-release.1 | Apache-2.0 | Sin uso: reemplazado por un detector propio en TypeScript |
| OCR | **Tesseract.js** | 7.0.0 | Apache-2.0 | WASM, 100+ idiomas |
| Generar/editar PDF | **@pdfme/pdf-lib** | 6.1.13 | MIT | Fork mantenido (original abandonado) |
| Leer/renderizar PDF | **pdfjs-dist** | 6.5.438 | Apache-2.0 | Importar PDFs, extraer texto, render a canvas |
| Leer DOCX | **mammoth** | 1.13.1 | MIT | ≥1.12.3 (CVE-2026-105219) |
| Leer XLSX | **xlsx** (SheetJS) | 0.20.3 | Apache-2.0 | Desde `cdn.sheetjs.com` (npm abandonado) |
| Exportar DOCX | **docx** | 9.x | MIT | `Document`, `Paragraph`, `TextRun`, `ImageRun` |
| Almacenamiento | **Dexie.js** | 4.x | Apache-2.0 | Wrapper de IndexedDB, tipado |
| PWA | **vite-plugin-pwa** (Workbox) | 1.x | MIT | Service Worker + manifest |
| Estado | **Zustand** | 5.x | MIT | Sin uso: el estado se maneja en React |
| Lint | **ESLint** + **Prettier** | ESLint 9.x, Prettier 3.x | MIT | Flat config |
| Tests | **Vitest** | 3.x | MIT | Unit + integration |
| CI/CD | **GitHub Actions** | — | — | Deploy automático a Pages |
| Dependabot | **Renovate** (GitHub App) | — | — | Auto-update de dependencias |
| Hosting | **GitHub Pages** | — | — | Gratis, HTTPS, CDN |

### Notas sobre dependencias críticas

| Paquete | Problema | Solución |
|---|---|---|
| `pdf-lib` (original) | Abandonado desde nov 2021 (1.17.1) | Usar `@pdfme/pdf-lib` 6.1.13 |
| `xlsx` en npm | Abandonado (0.18.5, mar 2022). CVE-2023-30533 + CVE-2024-22363 | Instalar desde `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` |
| `mammoth` < 1.12.3 | CVE-2026-105219 (ReDoS, CVSS 7.5) | Usar ≥ 1.13.1 |
| `pdfjs-dist` < 5.x | API obsoleta (no ESM, worker legacy) | Usar 6.5.438 |

### `package.json` (dependencias)

```json
{
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "@techstark/opencv-js": "^5.0.0-release.1",
    "tesseract.js": "^7.0.0",
    "@pdfme/pdf-lib": "^6.1.13",
    "pdfjs-dist": "^6.5.438",
    "mammoth": "^1.13.1",
    "xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz",
    "docx": "^9.0.0",
    "dexie": "^4.0.0",
    "zustand": "^5.0.0"
  },
  "devDependencies": {
    "typescript": "^5.9.0",
    "vite": "^8.4.6",
    "@vitejs/plugin-react": "^5.0.0",
    "tailwindcss": "^4.3.5",
    "@tailwindcss/vite": "^4.3.5",
    "vite-plugin-pwa": "^1.0.0",
    "vitest": "^3.0.0",
    "eslint": "^9.0.0",
    "prettier": "^3.0.0"
  }
}
```

---

## 7. Arquitectura

```text
┌─────────────────────────────────────────────────────────────────────┐
│                   Navegador Chrome (A14 / PC)                       │
│                                                                     │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────┐  ┌───────────┐  │
│  │  React UI │  │  Web Worker  │  │  Web Worker   │  │   Worker  │  │
│  │  (Vite)   │  │ (Detector CV)│  │  (Tesseract)  │  │ (PDF.js)  │  │
│  └─────┬─────┘  └──────┬───────┘  └───────┬───────┘  └─────┬─────┘  │
│        │               │                   │                │       │
│  ┌─────▼───────────────▼───────────────────▼────────────────▼─────┐ │
│  │              IndexedDB (Dexie.js)                              │ │
│  │  documentos | paginas | archivos | config                      │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │         Service Worker (Workbox / vite-plugin-pwa)             │ │
│  │   cache de assets, WASM, modelos OCR, CMaps                    │ │
│  └────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
         │
         ▼  (solo para assets estáticos)
┌─────────────────────────────────────────────────────────────────────┐
│              GitHub Pages (CDN)                                     │
│   /index.html  /assets/  /wasm/  /tessdata/  /cmaps/               │
└─────────────────────────────────────────────────────────────────────┘
```

Principio clave: los datos del usuario (imágenes, OCR, documentos) nunca salen del dispositivo. Solo se descargan los assets estáticos (JS, WASM, modelos, CMaps) del CDN de GitHub Pages.

### Estructura de stores en IndexedDB

| Store | Clave | Contenido |
|---|---|---|
| documentos | id (autoincremental) | Metadatos + markdown/OCR + filtros aplicados |
| paginas | id (autoincremental) | Blob de cada página (imagen procesada) |
| archivos | id (autoincremental) | Blob del archivo original importado (PDF, DOCX, etc.) |
| config | k (string) | Prefs: idioma OCR, tema, lista de carpetas, tags |

---

## 8. Flujos principales

### 8.1 Escaneo multi-imagen → PDF único

```text
1. Usuario abre la URL → PWA carga (SW sirve assets cacheados si está offline)
2. Al iniciar: indexarPendientes() → procesar OCR de documentos sin completar
3. Usuario pulsa "Escanear" → getUserMedia() → vista previa
4. Captura manual → modal de mejora → detección de cuatro esquinas + homografía automática; si falla, conservar la foto y abrir el ajuste manual de esquinas
5. Usuario repite (N páginas) o agrega desde galería (input file / drag & drop)
6. Usuario reordena / elimina / edita páginas
7. (Opcional) Usuario pulsa "Reconocer texto" → Tesseract.js (Worker) → OCR
8. [No implementado] Usuario anota, firma, marca de agua
9. Usuario pulsa "Exportar" → showSaveFilePicker() → PDF / JPG / TXT / DOCX
10. (Opcional) Usuario pulsa "Compartir" → navigator.share() → WhatsApp / Email / etc.
```

### 8.2 Importación de documentos existentes

```text
1. Usuario pulsa "Importar" → input type="file" accept=".pdf,.docx,.xlsx"
2. Dispatch por extensión:
   - .pdf  → pdfjs-dist → getTextContent() por página
   - .docx → mammoth → extractRawText()
   - .xlsx → SheetJS → leer hojas → serializar celdas
3. Si el PDF no tiene capa de texto → ofrecer re-OCR (flujo 8.3)
4. Se crea un documento en la biblioteca con las páginas extraídas
```

### 8.3 OCR de PDF escaneado

```text
1. PDF importado → pdfjs-dist: getTextContent() por página
2. Si el texto extraído es < 50 chars/página → "PDF escaneado detectado"
3. Usuario confirma → elegir idioma
4. Para cada página:
   a. pdfjs-dist: page.render({ canvasContext, viewport })
   b. Tesseract.js (Worker): worker.recognize(canvas)
   c. Generar PDF searchable: imagen + texto invisible (pdf-lib)
5. Progreso: "Página 3 de 12..."
6. Resultado: PDF searchable en la biblioteca
```

### 8.4 PDF Tools

```text
1. Usuario selecciona un PDF (de la biblioteca o del dispositivo)
2. Elige herramienta: Unir / Dividir / Extraer / Rotar / Comprimir / Eliminar
3. Operación con @pdfme/pdf-lib (Worker)
4. Resultado se guarda en la biblioteca + opción de exportar/compartir
```

### 8.5 Búsqueda

```text
1. Usuario escribe en el campo de búsqueda
2. Normalizar: toLowerCase() + NFD + strip diacríticos
3. Buscar en: nombre, tags, carpetas, contenido OCR (markdown)
4. Mostrar resultados con snippet
```

---

## 9. Entregables

| # | Entregable | Formato |
|---|---|---|
| 1 | Código fuente | Repo en GitHub (público) |
| 2 | Aplicación desplegada | URL en GitHub Pages (HTTPS) |
| 3 | PWA instalable | Manifest + SW → "Añadir a pantalla de inicio" |
| 4 | README | Setup, arquitectura, contribución |
| 5 | Tests | Suite Vitest con ≥ 60% coverage |
| 6 | CI/CD | Workflow GitHub Actions (lint → test → build → deploy) |
| 7 | Documentación de uso | Guía breve (español) |
| 8 | Renovate config | renovate.json con reglas de auto-merge para patch/minor |

---

## 10. Criterios de Aceptación

| ID | Criterio |
|---|---|
| CA-01 | Al abrir la URL en Chrome del A14, la app carga en < 5 s y la cámara se inicia en < 2 s |
| CA-02 | Al capturar un documento, la detección de cuatro esquinas y la corrección por homografía se ejecutan automáticamente; si no se detecta, se conserva la foto sin filtro y se ofrece ajustar las esquinas a mano |
| CA-03 | Al aplicar un filtro (B/N, Auto, etc.), el resultado se visualiza en < 3 s |
| CA-04 | Al ejecutar OCR en una página A4 con texto impreso en español, el resultado se muestra en < 8 s con > 90% de precisión |
| CA-05 | El PDF exportado es abrible en cualquier lector, tiene la capa de texto OCR ~~y la contraseña (si se configura)~~ |
| CA-06 | Al desconectar de internet, la app sigue funcionando (cámara, filtros, OCR, exportar, PDF tools) |
| CA-07 | Al inspeccionar las network calls, ningún dato del usuario es enviado a un servidor externo |
| CA-08 | El sitio pasa Lighthouse con ≥ 80 en Performance, Accessibility, Best Practices |
| CA-09 | El repo tiene CI verde (lint + tests + build) en cada push a main |
| CA-10 | Importar un PDF de 10 páginas con texto extraíble produce un documento en la biblioteca con texto buscable en < 5 s *(con fallas: depende de RF-37)* |
| CA-11 | Retirado del alcance |
| CA-12 | La búsqueda con acentos ("café") encuentra documentos que contienen "cafe" y viceversa |
| CA-13 | Escanear 5 páginas con la cámara y pulsar "Guardar PDF" produce un PDF de 5 páginas en < 5 s |
| CA-14 | Al pulsar "Compartir", el share sheet de Android muestra WhatsApp como opción y el PDF se entrega correctamente |
| CA-15 | Unir 3 PDFs (2+3+1 páginas) produce un PDF de 6 páginas en el orden seleccionado, en < 3 s |
| CA-16 | Dividir un PDF de 10 páginas en "1-5" y "6-10" produce 2 PDFs correctos |
| CA-17 | Rotar la página 3 de un PDF en 90° CW y guardar: al abrirlo, la página 3 está rotada |
| CA-18 | Aplicar OCR a un PDF escaneado de 5 páginas (español) produce un PDF searchable en < 40 s en A14 *(con fallas: depende de RF-37)* |
| CA-19 | ~~El DOCX generado a partir de un PDF con texto extraíble conserva párrafos y negritas (estructura legible)~~ |
| CA-20 | Seleccionar 3 imágenes de la galería del celular y procesarlas produce un PDF de 3 páginas |
| CA-21 | En PC, arrastrar 2 imágenes a la zona de drop las agrega al documento actual |
| CA-22 | En PC, la app es completamente funcional sin cámara (solo archivos) |

---

## 11. Cronograma sugerido (1 desarrollador)

| Fase | Duración | Entregable |
|---|---|---|
| Fase 1: Base | 1 semana | Scaffold (Vite + React + TS + Tailwind), cámara, detección de bordes, captura, galería, drag & drop |
| Fase 2: Procesamiento | 1 semana | Detección geométrica en Worker, filtros, recorte, rotación, multi-página, reordenar |
| Fase 3: OCR + PDF | 1 semana | Tesseract.js, PDF searchable, exportar JPG/PDF/TXT, compartir (WhatsApp) |
| Fase 4: Gestión + Import | 4 días | IndexedDB, biblioteca, carpetas, búsqueda, importar PDF/DOCX/XLSX, OCR de PDFs escaneados |
| Fase 5: PDF Tools + Word | 4 días | Unir/dividir/extraer/rotar/comprimir, export DOCX con formato |
| Fase 6: PWA + Polish | 3 días | Service Worker, manifest, offline, UX polish, accesibilidad, showSaveFilePicker() |
| Fase 7: Tests + CI | 3 días | Vitest, GitHub Actions, Lighthouse, Renovate |
| Total | ~6 semanas | App completa en GitHub Pages |

---

## 12. Riesgos y mitigación

| Riesgo | Impacto | Mitigación |
|---|---|---|
| OpenCV.js lento en A14 (gama baja) | UX degradada | Downscale imágenes, operaciones progresivas (preview → full), Web Worker |
| Tesseract.js consume mucha RAM | Crash en 4 GB | tessdata_fast (2 MB), limitar a 1 idioma activo, liberar worker tras uso |
| getUserMedia bloqueado por permisos | No se puede usar cámara | Mostrar guía de permisos + fallback a input type="file" accept="image/*" |
| SheetJS npm abandonado | Dependencias rotas | Instalar desde cdn.sheetjs.com (tarball directo) |
| pdf-lib original abandonado | Sin parches de seguridad | Usar @pdfme/pdf-lib (fork mantenido) |
| Cambio de API en Chrome | Ruptura | CI con Chrome headless en cada push |
| GitHub Pages no soporta server-side rendering | No aplica (es SPA) | No es un riesgo, todo es client-side |
| CMaps de PDF.js (168 archivos) | Peso del sitio | Lazy load solo cuando se importa un PDF. SW los cachea. |
| Unir PDFs muy grandes (>50 páginas) | Excede RAM del A14 | Limitar a 50 páginas por operación + mensaje de error |
| navigator.share() con files no soportado en Safari iOS | No se puede compartir | Fallback: <a download> + instrucción manual |

---

## 13. Referencias

- drabdo1990/camscanner — escáner web de referencia
- OpenCV.js: https://docs.opencv.org/4.x/d6/0b8/tutorial_js_setup.html
- Tesseract.js: https://github.com/naptha/tesseract.js
- @pdfme/pdf-lib: https://github.com/pdfme/pdf-lib
- pdfjs-dist: https://mozilla.github.io/pdf.js/
- Mammoth.js: https://github.com/mwilliamson/mammoth.js
- SheetJS: https://sheetjs.com/
- docx: https://docx.js.org/
- Dexie.js: https://dexie.org/
- vite-plugin-pwa: https://vite-pwa-org.netlify.app/
- GitHub Pages docs: https://docs.github.com/en/pages
- showSaveFilePicker: https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker
- navigator.share: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share

---

## 14. Limitaciones documentadas (para el README)

| Función | Limitación |
|---|---|
| PDF → Word con formato | No preserva: tablas complejas, columnas múltiples, imágenes posicionadas libremente, headers/footers, bookmarks. Se aproxima por bloques de texto con tamaño relativo y negritas. |
| OCR en A14 | ~5-8 s por página. Un PDF de 20 páginas toma ~2-3 min. |
| navigator.share() con files | No soportado en Safari iOS < 16.4. Fallback: descarga + instrucción manual. |
| Unir PDFs muy grandes (>50 páginas) | Puede exceder la RAM del A14 (4 GB). Limitar a 50 páginas por operación. |
| Cámara en web | Sin flash manual, sin autofocus manual, resolución limitada a ~1080p (vs. nativo del sensor). |
| Inpainting (borrar objetos) | Básico (OpenCV.js cv.inpaint). No llega al nivel de IA generativa. |
| Conversión XLSX | Extracción tabular básica (celdas separadas por `\t`). No preserva fórmulas ni formato. |
