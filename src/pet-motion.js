// Keep the body and limbs on one continuous texture. Only the planted paw regions
// move during a stride; the face stays rigid while the back arches.
function createPetMotion(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return () => {};
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  attach(gl.VERTEX_SHADER, `
    attribute vec2 position;
    varying vec2 uv;
    void main() { uv = vec2(position.x + 1., 1. - position.y) * .5; gl_Position = vec4(position, 0., 1.); }
  `);
  attach(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec2 uv;
    uniform sampler2D fur;
    uniform float phase, stride, arch, scratch, breath, siamese;
    float bell(float x) { return exp(-x*x); }
    float paw(float x, float center, float offset) {
      return bell((x-center)/.080) * sin(phase + offset);
    }
    void main() {
      vec2 p = uv;
      float legs = smoothstep(.65, .92, uv.y) * stride;
      float step = paw(p.x,.22,0.) + paw(p.x,.37,3.14) + paw(p.x,.68,3.7) + paw(p.x,.84,.8);
      p.x += .021 * legs * step;
      p.y += .029 * legs * max(0., step);
      float back = bell((p.x-.60)/.19) * bell((p.y-.43)/.28);
      p.y += (.037 * arch + .006 * breath) * back;
      float foot = bell((p.x-.54)/.09) * bell((p.y-.46)/.14);
      p.y += .025 * scratch * sin(phase) * foot;
      // The Siamese cheek extends behind the forelegs. Move it as one piece.
      float body = max(smoothstep(.50, .65, uv.x), smoothstep(.66, .80, uv.y));
      p = mix(p, uv + (p - uv) * body, siamese * stride);
      gl_FragColor = texture2D(fur, p);
    }
  `);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return () => {};
  gl.useProgram(program);
  const vertices = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const names = ['phase', 'stride', 'arch', 'scratch', 'breath', 'siamese'];
  const locations = names.map(n => gl.getUniformLocation(program, n));
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  let loaded = '';
  canvas.addEventListener('webglcontextlost', () => canvas.hidden = true);
  return (image, values) => {
    if (!image.complete || !image.naturalWidth || gl.isContextLost()) { canvas.hidden = true; return; }
    if (loaded !== image.src) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      loaded = image.src;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    locations.forEach((location, i) => gl.uniform1f(location, values[i]));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    canvas.hidden = false;
  };
}
