# Vendored files

The game has no build step, so these are checked in ready to serve.

- `three.min.js`: three.js r188 (MIT, see `three.LICENSE`), tree-shaken to the names listed in `three.entry.js`. The 3D table in `src/table/` imports it. To add a name, edit `three.entry.js` and rebuild in an empty folder outside the project:

  ```bash
  npm install three@0.188 esbuild
  ```

  ```bash
  npx esbuild three.entry.js --bundle --format=esm --minify --legal-comments=none --outfile=three.min.js
  ```

  Put the licence banner back on the first line, and raise the cache number in `sw.js`.

- `fonts/`: Marcellus and Alegreya Sans, Latin subsets (SIL Open Font License, licences beside them).
