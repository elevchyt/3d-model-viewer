#!/usr/bin/env bash
# Installs the AppImage for the current user: start-menu entry, icon, and
# makes it the default app for .glb .gltf .fbx .obj .dae .stl .ply files.
# Usage: ./install.sh path/to/3D-Model-Viewer-*.AppImage
set -euo pipefail
APPIMAGE="${1:?usage: $0 path/to/3D-Model-Viewer.AppImage}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Applications/3D-Model-Viewer.AppImage"
mkdir -p "$HOME/Applications" "$HOME/.local/share/applications" \
         "$HOME/.local/share/icons/hicolor/512x512/apps" "$HOME/.local/share/mime/packages"
install -m 755 "$APPIMAGE" "$DEST"
install -m 644 "$HERE/../icon.png" "$HOME/.local/share/icons/hicolor/512x512/apps/model-viewer.png"
install -m 644 "$HERE/model-viewer-3d.xml" "$HOME/.local/share/mime/packages/model-viewer-3d.xml"
cat > "$HOME/.local/share/applications/model-viewer.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=3D Model Viewer
GenericName=3D Model Viewer
Comment=View 3D models and play their animations (glb, gltf, fbx, obj, dae, stl, ply)
Exec=$DEST %f
Icon=model-viewer
Terminal=false
Categories=Graphics;3DGraphics;Viewer;
Keywords=3D;model;glb;gltf;fbx;obj;animation;viewer;
MimeType=model/gltf-binary;model/gltf+json;model/x-fbx;model/obj;model/vnd.collada+xml;model/stl;model/x-ply;
StartupWMClass=model-viewer
DESKTOP
update-mime-database "$HOME/.local/share/mime" >/dev/null
update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
for m in model/gltf-binary model/gltf+json model/x-fbx model/obj model/vnd.collada+xml model/stl model/x-ply; do
  xdg-mime default model-viewer.desktop "$m"
done
echo "Installed to $DEST"
