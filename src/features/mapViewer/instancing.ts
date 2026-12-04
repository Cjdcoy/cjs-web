import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Sphere,
  Vector3,
  type Material,
  type Mesh,
  type Object3D,
} from "three";
import { METRES_PER_COD_UNIT } from "./codSpace";
import { PROBE_ATTRIBUTE } from "./legacySurface";

// Debug overlays: collision is raycast per mesh by the ground probe, entities are markers.
const UNINSTANCED_ROOTS = new Set(["collision", "entities"]);
// The frustum culls whole objects, so placements and big meshes are grouped by grid cell: a view
// then submits the cells it can see instead of the whole map. 1024 CoD units a side.
const CELL_SIZE = 1024 * METRES_PER_COD_UNIT;
/** Meshes with fewer indices than this (1,000 triangles) are not worth more draw calls. */
const SPLIT_MIN_INDICES = 3000;

/**
 * An indexed geometry's triangles by the grid cell (`size` a side, in its own units) of their
 * centroid: one geometry per cell with its own index and bounds, all sharing the vertex buffers.
 * The geometry itself comes back when it has no index, has groups or fits one cell.
 */
export function splitGeometry(geometry: BufferGeometry, size: number): BufferGeometry[] {
  const { index } = geometry;
  const position = geometry.getAttribute("position");
  if (!index || geometry.groups.length > 0) return [geometry];
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const cell = [0, 1, 2]
      .map((axis) =>
        Math.floor(
          (position.getComponent(a, axis) +
            position.getComponent(b, axis) +
            position.getComponent(c, axis)) /
            3 /
            size,
        ),
      )
      .join();
    let bucket = buckets.get(cell);
    if (!bucket) buckets.set(cell, (bucket = []));
    bucket.push(a, b, c);
  }
  if (buckets.size < 2) return [geometry];
  const point = new Vector3();
  return [...buckets.values()].map((indices) => {
    const box = new Box3();
    for (const vertex of indices) box.expandByPoint(point.fromBufferAttribute(position, vertex));
    const Indices = index.array.constructor as Uint32ArrayConstructor;
    return Object.assign(new BufferGeometry(), {
      index: new BufferAttribute(new Indices(indices), 1),
      attributes: geometry.attributes,
      boundingBox: box,
      boundingSphere: box.getBoundingSphere(new Sphere()),
    });
  });
}

/**
 * Draws the rendered map's meshes as one InstancedMesh per layer, geometry, render material and
 * grid cell; a mesh of 1,000 triangles or more is first split into one piece per cell.
 * glTF shares one geometry per primitive across model placements and render materials are shared
 * per source material and light kind, so each model's placements collapse into one draw call. Run
 * it after render materials are assigned. Instances are placed relative to their layer and added
 * to it, so toggling `layers` still shows and hides them, and each carries its placement's probe
 * palette entry (probe materials read it from there, so every mesh becomes an InstancedMesh). A
 * transparent mesh gets one of its own in its own place, which three.js still sorts back to front.
 */
export function instanceMeshes(
  root: Object3D,
  layers: ReadonlySet<Object3D>,
  probeIndex: (mesh: Mesh) => number,
): void {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { layer: Object3D; meshes: Mesh<BufferGeometry, Material>[] }>();
  const collect = (object: Object3D, layer: Object3D) => {
    if (!object.visible || object.userData.hidden) return;
    if (layers.has(object)) layer = object;
    else if (isInstanceable(object)) {
      const { geometry, material } = object;
      // A transparent mesh stays whole: three.js sorts it back to front as one object.
      if (!material.transparent && (geometry.index?.count ?? 0) >= SPLIT_MIN_INDICES) {
        const parts = splitGeometry(geometry, CELL_SIZE / object.matrixWorld.getMaxScaleOnAxis());
        if (parts.length > 1) {
          for (const part of parts) {
            const key = `${object.uuid}|${part.uuid}`;
            const piece = object.clone() as Mesh<BufferGeometry, Material>;
            piece.geometry = part;
            object.parent?.add(piece);
            piece.updateMatrixWorld(true);
            groups.set(key, { layer, meshes: [piece] });
          }
          object.removeFromParent();
          return;
        }
      }
      const { elements } = object.matrixWorld;
      const cell = [12, 13, 14].map((axis) => Math.floor(elements[axis] / CELL_SIZE)).join();
      const key = material.transparent
        ? object.uuid
        : `${layer.id}|${geometry.uuid}|${material.uuid}|${cell}`;
      const group = groups.get(key) ?? { layer, meshes: [] };
      group.meshes.push(object);
      groups.set(key, group);
    }
    [...object.children].forEach((child) => collect(child, layer));
  };
  for (const node of root.children) {
    if (!UNINSTANCED_ROOTS.has(nameOf(node))) collect(node, node);
  }

  const toLayer = new Matrix4();
  for (const { layer, meshes } of groups.values()) {
    const [{ geometry, material }] = meshes;
    // A geometry of its own for the per-instance attribute; the vertex buffers stay shared, so
    // disposing one frees them for all (fine at teardown, where all go together).
    const instanceGeometry = Object.assign(new BufferGeometry(), {
      index: geometry.index,
      attributes: {
        ...geometry.attributes,
        [PROBE_ATTRIBUTE]: new InstancedBufferAttribute(
          new Float32Array(meshes.map(probeIndex)),
          1,
        ),
      },
      boundingBox: geometry.boundingBox,
      boundingSphere: geometry.boundingSphere,
    });
    const instanced = new InstancedMesh(instanceGeometry, material, meshes.length);
    if (meshes.length === 1) {
      // A lone mesh keeps its place and an identity instance, so it draws bit for bit as before.
      const [mesh] = meshes;
      instanced.matrixAutoUpdate = false;
      instanced.matrix.copy(mesh.matrix);
      mesh.parent?.add(instanced);
      mesh.removeFromParent();
      continue;
    }
    const inverse = new Matrix4().copy(layer.matrixWorld).invert();
    meshes.forEach((mesh, index) => {
      instanced.setMatrixAt(index, toLayer.multiplyMatrices(inverse, mesh.matrixWorld));
      mesh.removeFromParent();
    });
    layer.add(instanced);
  }
}

function isInstanceable(object: Object3D): object is Mesh<BufferGeometry, Material> {
  const { material, geometry } = object as Mesh;
  return (
    // Not SkinnedMesh, InstancedMesh, lines or points.
    object.type === "Mesh" &&
    // Removing a parent would drop its children.
    object.children.length === 0 &&
    !Array.isArray(material) &&
    Object.keys(geometry.morphAttributes).length === 0
  );
}

function nameOf(object: Object3D): string {
  const original: unknown = object.userData.name;
  return typeof original === "string" ? original : object.name;
}
