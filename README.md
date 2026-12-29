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

Sitio publicado: https://ldelreguero.github.io/AdaScan/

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
- La protección AES-256 requiere HTTPS o localhost seguro.
- La detección real depende de la claridad del borde y puede requerir recorte manual.
- Safari iOS puede no admitir compartir archivos o `showSaveFilePicker`; se usa descarga como fallback.
- DOCX/XLSX son exportaciones funcionales, pero no preservan el layout completo de documentos complejos.
