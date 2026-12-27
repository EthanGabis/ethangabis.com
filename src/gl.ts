// The few WebGL2 steps that every shader on the site needs.

// draws the full-screen triangle; the fragment shader does the rest
export const FULL_SCREEN_VERTEX = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader) || (gl.isContextLost() ? 'WebGL context lost' : 'shader'))
  return shader
}

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!
  const shaders = [compile(gl, gl.VERTEX_SHADER, vertex), compile(gl, gl.FRAGMENT_SHADER, fragment)]
  for (const shader of shaders) gl.attachShader(program, shader)
  gl.linkProgram(program)
  // marked now, freed together with the program
  for (const shader of shaders) gl.deleteShader(shader)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) || 'link')
  return program
}

export type Uniforms = Record<string, WebGLUniformLocation | null>
export const uniformsOf = (gl: WebGL2RenderingContext, program: WebGLProgram, names: string[]): Uniforms =>
  Object.fromEntries(names.map(name => [name, gl.getUniformLocation(program, name)]))

// one triangle that covers the screen, bound to attribute 0
export function bindFullScreenTriangle(gl: WebGL2RenderingContext): WebGLBuffer {
  const buffer = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  return buffer
}
