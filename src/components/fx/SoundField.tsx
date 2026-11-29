import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "../../lib/fx";

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
// Faint standing-wave lines across the page; amplitude and brightness follow
// the live voice level. Calm when idle.
const FRAG = `precision mediump float;
uniform vec2 r;uniform float t;uniform float lv;
void main(){
  vec2 uv=gl_FragCoord.xy/r;
  float asp=r.x/r.y;
  vec2 q=vec2(uv.x*asp,uv.y);
  float acc=0.;
  for(int i=0;i<6;i++){
    float fi=float(i);
    float y0=.18+fi*.13;
    float amp=(.012+.05*lv)*(1.-abs(fi-2.5)/4.);
    float w=sin(q.x*(3.+fi*.9)+t*(.35+fi*.07))*amp+sin(q.x*(7.1-fi*.6)-t*.6)*amp*.5;
    float d=abs(uv.y-y0-w);
    acc+=smoothstep(.0035+.002*lv,0.,d)*(.35+.65*lv);
  }
  float vig=smoothstep(1.2,.2,length(uv-vec2(.5,.35)));
  vec3 col=vec3(.145,.76,.63)*acc*.42*vig;
  gl_FragColor=vec4(col,acc*.42*vig);
}`;

/**
 * The page's ambient "sound field" (counterpart of Password Validator's
 * honeycomb). Desktop only; pauses on hidden tabs; skipped entirely for
 * reduced motion, small screens and no WebGL (the CSS grid shows instead).
 */
export function SoundField({ getLevel }: { getLevel: () => number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const getRef = useRef(getLevel);
  getRef.current = getLevel;

  useEffect(() => {
    const c = ref.current;
    if (!c || prefersReducedMotion() || window.innerWidth < 997) return undefined;
    const gl = c.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) return undefined;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return undefined;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uR = gl.getUniformLocation(prog, "r");
    const uT = gl.getUniformLocation(prog, "t");
    const uL = gl.getUniformLocation(prog, "lv");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      c.width = Math.round(window.innerWidth * dpr * 0.6);
      c.height = Math.round(window.innerHeight * dpr * 0.6);
      gl.viewport(0, 0, c.width, c.height);
    };
    resize();
    window.addEventListener("resize", resize);
    let raf = 0;
    let lv = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const target = getRef.current();
      lv += (target - lv) * (target > lv ? 0.2 : 0.04);
      gl.uniform2f(uR, c.width, c.height);
      gl.uniform1f(uT, (now - t0) / 1000);
      gl.uniform1f(uL, lv);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      raf = requestAnimationFrame(frame);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", onVis);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVis);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pv-soundfield" />;
}
