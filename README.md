# Sky Dominator 2.0

A browser-based 3D air combat game. Pick one of seven aircraft and a weather mode in the hangar, then launch into the open world. The Controls button lists the keyboard and touchscreen inputs.

## Run locally

Requirements: Node.js 20.19+ or 22.12+ and a browser with WebGL 2.

```bash
npm ci
npm run dev
```

## Publish on Netlify

The checked-in `netlify.toml` runs `npm run build` and publishes the Vite output in `dist`. No backend or environment variables are required.

## Notes

- Landscape is recommended on touchscreens for a wider flight view.
- Flight score resets on exit. All aircraft are available from the hangar.
- The site uses Vite, TypeScript, and Three.js.
