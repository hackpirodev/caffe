# Fioritura — guida V60

Web app mobile per preparare il caffè filtro con l'Hario V60, guidata passo per passo con una scena 3D animata.

- Ricette: **Ultimate V60** (James Hoffmann) e **4:6** (Tetsu Kasuya), con dose, tostatura, gusto e corpo regolabili
- 4 passi: Ricetta → Prepara → Versa → Assaggia
- Timer con peso target in tempo reale, avvisi sonori, vibrazione e guida vocale in italiano
- Diagnosi del gusto a fine tazza (macinatura, temperatura, dose)

Stack: [Astro](https://astro.build), [three.js](https://threejs.org) (modelli procedurali in `src/lib/models`), [anime.js](https://animejs.com) v5.

## Sviluppo

```sh
pnpm install
pnpm dev            # http://localhost:4321
pnpm build          # output in dist/
```

Anteprime dei singoli modelli in sviluppo: `/preview/v60`, `/preview/scale`, `/preview/kettle`.
Salto diretto a una fase (solo dev): `/#go=brew&t=60`.
