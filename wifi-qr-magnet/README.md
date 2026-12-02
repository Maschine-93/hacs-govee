# WLAN-QR-Magnet Generator

Parametrischer Generator für WLAN-QR-Magnete – läuft komplett im Browser, ohne Server.

```bash
npm install
node build.mjs        # erzeugt dist/index.html (eine einzige Datei)
```

`dist/index.html` kann man irgendwo hosten (GitHub Pages, NAS, Webserver) oder lokal öffnen.

- Formen: Rechteck (Radius global oder pro Ecke, 0 = eckig), Oval, Kreis, Superellipse
- QR wird automatisch maximal groß in die Form eingepasst (inkl. Randabstand)
- Magnettasche auf der Rückseite (1/2/4 Stück, Durchmesser, Spiel, Tiefe)
- Export: 3MF (Basis + QR als getrennte Körper mit Farben) oder STL

## Lizenz

MIT, siehe [LICENSE](LICENSE). Verwendete Bibliotheken und Schriften: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
