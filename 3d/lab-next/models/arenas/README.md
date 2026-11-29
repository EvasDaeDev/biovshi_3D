# Arena visual assets

Place the authored ring model here as `eccepry_ring_9m.glb`. The stage script generates the catalog automatically. No source changes are necessary to replace this file.

Contract: glTF 2.0, metres, Y-up, floor top Y=0, centered X/Z, diameter 9 m; named meshes `arena_floor` and `arena_wall`. Preserve the authored wall height (5.314 m); physics stays at 3.1 m. Static meshes with positive transforms, one material per primitive; embedded textures. Do not export functional cameras/lights or physics. Decorative elements have no colliders. Without the file the native visual is used.


Surveillance camera fixtures should use `camera_XX_*` names (housing, hood, lens, bracket etc.). The loader derives each game camera's radial limit from their actual world-space vertices in the corresponding quadrant, with an additional 0.18 m clearance; game camera height remains 3 m. Do not rely on Blender numbering for in-game corner ordering.


`eccepry_crossed_loc.glb`: separate cross arena; `nav_mesh` must have upward flat floor and inward vertical walls on a single orthogonal 12-edge cross perimeter. Four `camera_XX_*` fixtures define end mounts. Do not mark as visual-only CI asset: the mesh defines physics/navigation.

For Cross Blender preview materials, procedural Color Ramp nodes are not exported by standard glTF. Use constant Principled Base Color for GLB export (generator MATERIAL_MODE='EXPORT', or its --export-glb path). Stage recovers missing known Cross_*_Gradient palette colors only, preserving explicit colors/textures and all binary geometry. This is a fallback to the generator defaults, not recovery of later custom Blender edits.


`biolab_square_9m_v3.glb`: Biolab, separate square arena. Active scene must contain arena_floor (9×9 m centered at Y=0), arena_wall, central_column (centered Ø0.5 m, full height ~3.8 m), perimeter_rail and four camera_0X_housing/lens pairs. Embedded raster Base Color with UV; JPEG recommended for RGB. Optional nav_mesh is excluded from visuals; native square physics contract is authoritative, with full-height column and 3.1 m perimeter. Do not export cameras/lights. Do not classify as visual-only without a full CI baseline.
