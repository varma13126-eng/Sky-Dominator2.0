# Sky Dominator – Ultimate Air Combat 2.0

Premium boot screen, custom Sky Dominator insignia/favicon, and the existing 3D hangar and flight gameplay are included. The original aircraft, flight engine, progression, and controls are preserved.

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

## Build for Netlify

```bash
npm install
npm run build
```

In Netlify, deploy the generated `dist` folder (not the project root). For a manual update, open **Deploys** and drag the new `dist` folder into the manual deploy area.

## Notes

- The game is designed for landscape play. On supported mobile browsers, use the in-game fullscreen control; orientation locking is browser/device dependent.
- Player progress is stored locally in the browser.
- This project uses Vite + React + TypeScript + Three.js.
