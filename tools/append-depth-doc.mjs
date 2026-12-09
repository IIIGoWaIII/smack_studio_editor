import { appendFileSync } from 'node:fs';

const path = 'docs/features/02-depth-3d-pipeline.md';
const text = `

## How a depth map becomes 3D (observed names, 2026-12-08)

The question "how does the shipped editor turn a painted depth map into something that can be
rotated and still look like pixel art" is answered by the reflection names, which describe a
**displaced plane per rig layer**, not a voxel or slice stack:

| Role | Observed names |
| --- | --- |
| Per-layer mesh | \`AnimationRigMeshData\`, \`bRenderMeshDataInWireframe\`, \`bGenerateCollisionForMeshData\` |
| Mesh materials | \`BaseMeshMaterial\`, \`MeshMaterial\`, \`MeshMaterialInstance\`, \`MeshMaterialInstances\`, \`PlaneMeshMaterialInstance\` |
| Displacement | \`WorldPositionOffset\`, \`WorldDisplacement\`, \`MaxDisplacement\`, \`bLimitDisplacement\`, \`MP_WorldDisplacement\`, \`TC_Displacementmap\` |
| Runtime maps | \`DynamicSpriteHeightTextures(_array)\`, \`DynamicSpriteNormalTextures(_array)\`, \`DynamicSpriteInitialTextures(_array)\`, \`DynamicSpriteScaledUpTextures(_array)\`, \`DynamicSpriteBoneWeightTextures(_array)\` |
| Per-side inputs | \`AnimationRigLayer{Front,Back}{Texture,ScaledUpTexture,DepthTexture,BoneWeightTexture}{Keys,Values}\` |

Reading: the depth cell is converted into a **height texture** at runtime, the layer is a
**plane mesh** whose material offsets it along the normal by that height (\`WorldPositionOffset\`
/ \`WorldDisplacement\`, bounded by \`MaxDisplacement\`), and the matching **normal texture**
performs the shading. The albedo and normals are sampled nearest, so the surface stays pixel
art. Front and back are separate texture sets, giving the two shells of a slab. Bone weights
are the third map, so the displaced surface deforms with the skeleton instead of rotating
rigidly.

The voxel/slice names in the binary (\`NumSlices\`, \`SliceMaterial\`,
\`SliceProceduralMesh\`, \`ConvertMeshToVoxels\`, …) belong to the bundled Voxel plugin used by
stage terrain, not to the character rig. There is no depth-slice stack in the sprite path.

### Framing correction

Relief must be sampled through the plain-to-scaledUp bbox mapping. The depth cell shares the
\`_scaledUp_\` framing (support IoU 0.948..0.979) while the drawn geometry uses the plain cell
(0.000..0.055); \`tools/depth-support-frame.ts\`. Sampling depth directly in cell space puts the
displacement in the wrong place, which is why the first extrusion pass looked flat and
misaligned.

### What our editor does now

\`packages/app/src/viewport/sprites.ts\` builds, per layer, a 128x128 grid surface for the front
(\`_depth_0\`, +\`maxDepthFront\`) and one for the back (\`_depth_1\`, -\`maxDepthBack\`), remaps each
vertex through the plain→scaledUp bbox, samples nearest, and lights the result. A relief
multiplier (0..4, default 1.5) scales the physical depth so the volume is visible at the
current zoom. The shipped physical scale is \`maxDepth * 26/256\`, i.e. 0.4..1.8 rig units.
`;

appendFileSync(path, text);
console.log('doc appended');
