# 3D Model Viewer

A small, no-fuss 3D model viewer for Linux, shipped as a single AppImage.
Open a model, click an animation in the list, watch it play.

![screenshot](docs/screenshot.png)

## Features

- **Formats:** `.glb`, `.gltf`, `.fbx`, `.obj` (+ `.mtl`), `.dae`, `.stl`, `.ply`,
  `.3ds`, `.3mf`, `.amf`, `.wrl`/`.vrml`, `.lwo`, `.md2`, `.vox`, `.kmz`
- **Game models:**
  - **Warcraft III** `.mdx` and text `.mdl` (incl. Reforged skin weights): `.blp`
    textures, every sequence as an animation, team color shown as red.
  - **Half-Life / Counter-Strike 1.6** `.mdl` (GoldSrc): embedded textures, or the
    `<name>T.mdl` texture file next to it, and all sequences, including ones in
    `<name>01.mdl`… sequence-group files.
  - **GTA III / Vice City / San Andreas** `.dff`: textures from the `.txd` with the
    same name next to it, skinned peds, vehicle damage and low-detail parts
    hidden. Animations come from `.ifp` files: drop one onto the window (or open it
    with Ctrl+O) while a `.dff` is loaded, or drop the `.dff` and `.ifp` together.
  - Not supported: Source engine (`.mdl` + `.vvd`/`.vtx`) and Quake 1 `.mdl`.
- **Animations:** every clip in the file is listed with its length; click to play,
  or use ↑/↓. Play/pause, scrub timeline, speed, loop, and "keep in place" to
  ignore root motion.
- **Display toggles:** texture colors, vertex colors, flat lighting (no shading),
  shiny materials (off by default, so models look matte), wireframe, skeleton,
  floor grid.
- **Missing textures:** if a model points at a texture path that doesn't exist
  (e.g. the author's `C:\` drive), the viewer looks for a file with the same name
  next to the model, in `textures/`, `../textures/` and `*.fbm` folders. Anything
  still missing is shown untextured instead of black.
- No near-plane clipping when zooming in close.
- Drag and drop files onto the window, or open them from your file manager.

## Controls

| Action | Input |
| --- | --- |
| Rotate | Left-drag |
| Pan | Middle-drag or right-drag |
| Zoom | Mouse wheel |
| Play / pause | Space |
| Previous / next animation | ↑ / ↓ |
| Reframe the model | F |
| Open file | Ctrl+O |
| New window | Ctrl+N |
| Fullscreen | F11 |

## Install

Download `3D-Model-Viewer-<version>.AppImage` from
[Releases](https://github.com/elevchyt/3d-model-viewer/releases), then either run it
directly:

```bash
chmod +x 3D-Model-Viewer-*.AppImage
./3D-Model-Viewer-*.AppImage model.glb
```

or install it for your user (start-menu entry, icon, and default app for most of
the supported model formats) with the script in this repo:

```bash
./packaging/install.sh 3D-Model-Viewer-*.AppImage
```

AppImages need FUSE 2 (`libfuse2`), which most desktop distros ship.

## Build

Requires Node.js 18+.

```bash
npm install
npm start      # run from source
npm run dist   # build dist/3D-Model-Viewer-<version>.AppImage
```

Built with [Electron](https://www.electronjs.org/) and
[three.js](https://threejs.org/) (MIT).

## License

MIT
