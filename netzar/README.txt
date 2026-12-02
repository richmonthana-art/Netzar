NETZAR SHARE - updated scanner/contact build

Open index.html in a modern browser. For best results, serve this folder over HTTPS or localhost:
  python -m http.server 8000
then visit http://localhost:8000

Included:
- Image import and Tesseract OCR reference extraction
- Image preview and extracted-reference preview
- Entry code field directly beneath the extracted reference
- SAVE and IMPORT controls
- Saved contacts popup with search, WhatsApp sharing, deletion
- Local browser storage for saved contacts
- Import of supported JSON/VCF contact files through IMPORT

Removed in this revision at your request:
- Device connection section and its PeerJS/QR/file-transfer UI
- Contact Files section

Note: This is based on the starter build generated earlier, not the original application source. The original app(4).js scanner was not supplied, so this uses the included generic Tesseract.js OCR flow. Tesseract.js is loaded from a CDN and requires internet access.
