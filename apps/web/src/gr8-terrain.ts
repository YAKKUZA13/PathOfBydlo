// GR-IDEA-8 probe for the scalability arena's 12 x 4 x 12 patches only.
// Both controls keep the shipped greedy mesher, including AO and diagonal selection.
import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Geometry } from '@babylonjs/core/Meshes/geometry.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { buildVoxelMeshGreedy, computeGreedyGeometry, type Voxel } from '@voxkera/voxel-babylon';

const vertex = `#version 300 es
layout(location=0) in float corner;
layout(location=1) in vec3 lo;
layout(location=2) in vec3 hi;
layout(location=3) in vec3 normal;
layout(location=4) in vec3 c0;
layout(location=5) in vec3 c1;
layout(location=6) in vec3 c2;
layout(location=7) in vec3 c3;
out vec3 positionOut;
out vec3 normalOut;
out vec4 colorOut;
void main(){
  vec3 u = abs(normal.zxy);
  vec3 v = abs(normal.yzx);
  vec3 mask = (corner == 1. || corner == 2. ? u : vec3(0.))
            + (corner >= 2. ? v : vec3(0.));
  positionOut = (mix(lo,hi,mask)-vec3(5.5,1.5,5.5))*.25;
  normalOut = normal;
  colorOut = vec4(corner==0.?c0:corner==1.?c1:corner==2.?c2:c3,1.);
  gl_Position = vec4(positionOut,1.);
}`;

type Data = ReturnType<typeof computeGreedyGeometry>;

function expanded({ positions, normals, colors }: Data) {
  const out = new Float32Array((positions.length / 3) * 10);
  for (let i = 0; i < positions.length / 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i * 10 + j] = (positions[i * 3 + j]! - (j === 1 ? 1.5 : 5.5)) * 0.25;
      out[i * 10 + 3 + j] = normals[i * 3 + j]!;
    }
    for (let j = 0; j < 4; j++) out[i * 10 + 6 + j] = colors[i * 4 + j]!;
  }
  return out;
}

function descriptors({ positions, normals, colors }: Data) {
  const input = new Float32Array((positions.length / 12) * 21);
  for (let q = 0; q < positions.length / 12; q++) {
    for (let j = 0; j < 3; j++) {
      input[q * 21 + j] = positions[q * 12 + j]!;
      input[q * 21 + 3 + j] = positions[q * 12 + 6 + j]!;
      input[q * 21 + 6 + j] = normals[q * 12 + j]!;
      for (let k = 0; k < 4; k++) input[q * 21 + 9 + k * 3 + j] = colors[q * 16 + k * 4 + j]!;
    }
  }
  return input;
}

function feedback(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!;
  function attach(type: number, source: string) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? 'GR8 shader');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, vertex);
  attach(
    gl.FRAGMENT_SHADER,
    '#version 300 es\nprecision highp float; out vec4 color; void main(){color=vec4(0.);}',
  );
  gl.transformFeedbackVaryings(
    program,
    ['positionOut', 'normalOut', 'colorOut'],
    gl.INTERLEAVED_ATTRIBS,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'GR8 link');
  const vao = gl.createVertexArray()!,
    corners = gl.createBuffer()!,
    input = gl.createBuffer()!;
  const oldVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING),
    oldArray = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 2, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, input);
  for (let i = 1; i <= 7; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 84, (i - 1) * 12);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(oldVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, oldArray);
  return {
    draw(data: Data, output: WebGLBuffer) {
      const records = descriptors(data);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, input);
      gl.bufferData(gl.ARRAY_BUFFER, records, gl.STREAM_DRAW);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArraysInstanced(gl.POINTS, 0, 4, records.length / 21);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    },
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(input);
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

export function terrainProbe(
  scene: Scene,
  canvas: HTMLCanvasElement,
  mode: 'cpu' | 'gpu' | 'verify',
) {
  const gl = canvas.getContext('webgl2');
  if (!gl) throw Error('GR8 requires WebGL 2');
  const engine = scene.getEngine();
  const gpu = mode === 'cpu' ? null : feedback(gl);
  scene.onDisposeObservable.addOnce(() => gpu?.dispose());
  let checked = 0;
  return {
    get checked() {
      return checked;
    },
    build(voxels: Voxel[], name: string) {
      const data = computeGreedyGeometry(voxels, false);
      const count = data.positions.length / 3;
      let readback: Float32Array | undefined;
      const output = gl.createBuffer()!;
      const oldArray = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      const oldVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      const oldProgram = gl.getParameter(gl.CURRENT_PROGRAM);
      try {
        gl.bindBuffer(gl.ARRAY_BUFFER, output);
        if (gpu) {
          gl.bufferData(gl.ARRAY_BUFFER, count * 40, gl.STATIC_DRAW);
          gpu.draw(data, output);
          if (mode === 'verify') {
            const expected = expanded(data),
              actual = new Float32Array(expected.length);
            gl.bindBuffer(gl.ARRAY_BUFFER, output);
            gl.getBufferSubData(gl.ARRAY_BUFFER, 0, actual);
            if (gl.getError() !== gl.NO_ERROR || actual.some((v, i) => v !== expected[i]))
              throw Error('GR8 vertex mismatch: ' + name);
            readback = actual;
          }
        } else gl.bufferData(gl.ARRAY_BUFFER, expanded(data), gl.STATIC_DRAW);
      } finally {
        gl.bindVertexArray(oldVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, oldArray);
        gl.useProgram(oldProgram);
      }
      // The transform feedback output becomes Babylon's vertex buffer without a CPU copy.
      const raw = new WebGLDataBuffer(output);
      raw.references = 1;
      raw.capacity = count * 40;
      const buffer = new Buffer(engine, raw, false, 10);
      const mesh = new Mesh(name, scene);
      const geo = Geometry.CreateGeometryForMesh(mesh);
      geo.useBoundingInfoFromGeometry = true;
      geo._boundingInfo = new BoundingInfo(
        new Vector3(-1.5, -0.5, -1.5),
        new Vector3(1.5, 0.5, 1.5),
      );
      for (const [kind, offset, size] of [
        ['position', 0, 3],
        ['normal', 3, 3],
        ['color', 6, 4],
      ] as const) {
        geo.setVerticesBuffer(
          new VertexBuffer(engine, buffer, kind, {
            stride: 10,
            offset,
            size,
            takeBufferOwnership: true,
            type: VertexBuffer.FLOAT,
          }),
          count,
        );
      }
      const indices = data.indices;
      for (let i = 0; i < indices.length; i += 3) {
        const tmp = indices[i + 1]!;
        indices[i + 1] = indices[i + 2]!;
        indices[i + 2] = tmp;
      }
      mesh.setIndices(indices, count);
      const material = new StandardMaterial(name + '-mat', scene);
      material.specularColor.set(0.04, 0.04, 0.04);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.useVertexColors = true;
      mesh.hasVertexAlpha = false;
      if (readback) {
        const stock = buildVoxelMeshGreedy(scene, voxels, { name: name + '-reference' });
        try {
          const ref = stock.getIndices()!;
          if (indices.length !== ref.length || indices.some((v, i) => v !== ref[i]))
            throw Error('GR8 index mismatch');
          for (const [kind, offset, width] of [
            ['position', 0, 3],
            ['normal', 3, 3],
            ['color', 6, 4],
          ] as const) {
            const values = stock.getVerticesData(kind)!;
            if (values.length !== count * width) throw Error('GR8 count mismatch');
            for (let i = 0; i < values.length; i++) {
              if (
                Math.fround(values[i]!) !==
                readback[Math.floor(i / width) * 10 + offset + (i % width)]
              )
                throw Error('GR8 stock mismatch: ' + kind + ' ' + i);
            }
          }
          checked++;
        } finally {
          stock.dispose(false, true);
        }
      }
      return mesh;
    },
  };
}
