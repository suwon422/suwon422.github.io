// Look of the car, shared by projects/prerunner and projects/desert-run (which loads it from ../prerunner/). Made in MECH_PRERUNNER_02/web.
// colour, metal, roughness, wear: Arm Steel Rubber Alu Spring Iron Caliper Bolt Mount, then Body Trim Parts Wheel (pictures) Glass Lens TailLamp Reflector Shield GrilleCard, as in ../unreal
const K = [.013, .013, .0135, 0, .44, 0], M = [.24, .23, .215, 1, .42, 0], P = [1, 1, 1, 0, 1, 0];
export const MATS = [K, M, [.016, .015, .0145, 0, .82, 0], M, K, [.10, .095, .09, .8, .5, 0], K, M, K, P, P, P, P, [.02, .026, .027, 0, .04, 0], [.8, .8, .76, 0, .08, 0], [.2, .004, .003, 0, .16, 0], [.8, .79, .76, 1, .22, 0], [.8, .79, .76, 1, .22, 0], [.02, .019, .018, .3, .6, 0]];
export const SKINS = ['body', 'trim', 'parts', 'wheel'], LENS = 14;
// pictures: layer 2k colour + occlusion, layer 2k+1 normal.xy, roughness, metal. The rest is worked out in car space (metres, x forward, y left)
export const PAINT = `
uniform mediump sampler2DArray skin; in vec2 uv;
float h3(ivec3 p) { uvec3 v = uvec3(p) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return float(v.x & 65535u) / 65535.; }
float blob(vec3 p) { ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * (3. - 2. * f); ivec2 e = ivec2(0, 1);
  return mix(mix(mix(h3(i), h3(i + e.yxx), f.x), mix(h3(i + e.xyx), h3(i + e.yyx), f.x), f.y), mix(mix(h3(i + e.xxy), h3(i + e.yxy), f.x), mix(h3(i + e.xyy), h3(i + e.yyy), f.x), f.y), f.z); }
float mottle(vec3 p) { return blob(p) * .55 + blob(p * 2.7 + 9.) * .3 + blob(p * 7.1 + 3.) * .15; }
const vec3 DUST = vec3(.30, .235, .165);
void dress(int k, vec3 o, inout vec4 c, inout float r, inout float alpha, inout vec3 n, inout float ao) {
  vec3 px = dFdx(rel), py = dFdy(rel); vec2 ux = dFdx(uv), uy = dFdy(uv);
  if (k > 8 && k < 13) {
    float L = float(k - 9) * 2.; vec2 q = vec2(uv.x, 1. - uv.y); vec4 a = textureGrad(skin, vec3(q, L), vec2(ux.x, -ux.y), vec2(uy.x, -uy.y)), b = textureGrad(skin, vec3(q, L + 1.), vec2(ux.x, -ux.y), vec2(uy.x, -uy.y));
    vec3 t1 = cross(py, n), t2 = cross(n, px), T = t1 * ux.x + t2 * uy.x, B = t1 * ux.y + t2 * uy.y; float s = max(dot(T, T), dot(B, B)); vec2 d = b.xy * 2. - 1.;
    if (s > 0.) n = normalize(n * sqrt(max(0., 1. - dot(d, d))) + (T * d.x + B * d.y) / sqrt(s));
    c = vec4(pow(a.rgb, vec3(2.2)), b.a); r = max(b.b, .12); ao = a.a; return;
  }
  if (k < 9) {                                                                   // suspension: rust in patches, dust on what faces up
    float m = mottle(o * 34.), g = mottle(o * 13. + 5.), x = k == 2 ? 0. : smoothstep(.56, .64, m * .5 + g * .5), d = .5 * clamp(smoothstep(.1, .9, n.z) * .8 + .25, 0., 1.) * smoothstep(.3, .7, g);
    c.rgb = mix(mix(c.rgb * (.7 + .6 * m), mix(vec3(.045, .018, .009), vec3(.14, .055, .021), m), x), DUST, d); c.a *= (1. - x) * (1. - d); r = mix(mix(r, .87, x), .94, d); return;
  }
  float g = smoothstep(.35, .75, mottle(o * 6.)), d = 0.;
  if (k == 13) {                                                                 // a thin film with fine runs, thicker at the bottom, gone in the two arcs of the wipers
    float z = (o.z - .73) * 1.35, w = max(smoothstep(.478, .460, length(vec2(o.y - .40, z))), smoothstep(.478, .460, length(vec2(o.y + .20, z)))) * step(-.02, o.x);
    float e = blob(o * vec3(60., 60., 7.)) * .6 + blob(o * vec3(150., 150., 30.)) * .4, z0 = smoothstep(.95, .70, o.z);
    d = (.05 + .10 * e + .07 * z0) * (1. - .8 * w); alpha = .30 + d; d = min(1., d * 2.); r = mix(.04, .5, d);
  } else if (k == 14) {                                                          // pressed flutes in rows, a plain window in the middle
    float u = abs(o.y) - .672, v = o.z - .522, q = length(vec2(u, v)), f = fract((u + sin(floor(v / .0235) * 12.9898) * .0031) / .0062), s = smoothstep(.0165, .0185, q) * smoothstep(.0775, .0745, q) * clamp(1.4 - fwidth(u) / .0031, 0., 1.);
    vec3 side = normalize(px * dFdy(o.z) - py * dFdx(o.z) + 1e-9) * sign(dFdx(o.y) * dFdy(o.z) - dFdy(o.y) * dFdx(o.z) + 1e-12) * sign(o.y); n = normalize(n - side * cos(f * 3.14159) * .5 * s);
    c.rgb *= mix(1., .5 + .7 * abs(sin(f * 3.14159)), s); d = .07 + .12 * g + .45 * smoothstep(.066, .083, q); alpha = .20 + d; d = min(1., .2 + d * 1.6); r = mix(r, .6, d);
  } else if (k == 15) {                                                          // ribbed red plastic
    float f = fract(o.z / .0058), s = clamp(1.4 - fwidth(o.z) / .0029, 0., 1.); c.rgb *= mix(1., .45 + .9 * sin(f * 3.14159), s); d = .04 + .12 * g + .3 * smoothstep(.535, .505, o.z);
  } else if (k == 18) {                                                          // expanded-metal grille
    float z = o.z / .016, y = o.y / .024; if (min(abs(fract(y + z) - .5), abs(fract(y - z) - .5)) > .115) discard; d = .12 + .4 * g * smoothstep(.60, .42, o.z);
  }
  c.rgb = mix(c.rgb, DUST, d);
}`;
