# Ada Scan

PWA de escaneo documental totalmente client-side. Captura desde cámara, importa imágenes, ejecuta OCR on-device y guarda documentos en IndexedDB.

## Desarrollo

- Node.js 22+ o 24+
- npm 10+

```bash
npm install
npm run dev
```

## Calidad

```bash
npm run lint
npm test
npm run build
npm audit
```

## Despliegue

El proyecto está configurado con rutas relativas para GitHub Pages. GitHub Actions construye y despliega `dist/` al pushear a `main`.

## Privacidad

- Las imágenes y documentos se procesan en el dispositivo.
- El almacenamiento principal usa IndexedDB mediante Dexie.
- No se incluyen analytics, cookies de seguimiento ni API keys.

## Interfaz Ada Scan

- Identidad: Ada Scan.
- Tipografía local: IBM Plex Sans, licencia OFL.
- Personalidad: discreta, precisa, honesta y serena.
- Paleta: tinta `#1E2340`, violeta Ada `#5B3E96`, lila `#ECE7F6`, papel `#F7F6F2`, salvia `#2F6B55`, ámbar `#855500` y rojo sello `#A3342B`.
- Navegación: Inicio, Documentos, Herramientas y Ajustes.

## Limitaciones

- PDF/DOCX/XLSX e OCR de PDF están disponibles progresivamente según integración de librerías.
- El OCR requiere que los modelos locales estén cacheados o descargados.
- El PDF generado puede contener imagen por página; la capa OCR searchable se completa en una iteración posterior.
- Compartir archivos depende de soporte de `navigator.share()` y `showSaveFilePicker()`.
- La protección AES-256 usa `pdf-lib-encrypt` MIT y `crypto.subtle`; solo funciona en HTTPS o localhost seguro.
- La detección de bordes usa una estimación segura y recorte manual; la homografía OpenCV exacta puede requerir otra iteración de calibración.
