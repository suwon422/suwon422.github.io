// Colours of the car, the same as in ../../../MECH_PRERUNNER_01/web.
// colour, metal, roughness, wear: Arm Steel Rubber Alu Spring Iron Caliper Bolt Mount Patina PaintFender PaintHood BlackMetal Plastic Letter DarkSteel Skid Chrome Interior Fabric Glass Lens TailLamp WheelMetal GrilleCard, as in ../unreal
export const MATS = [[.026, .026, .027, .5, .44, .5], [.34, .33, .31, 1, .38, .5], [.018, .017, .016, 0, .82, .6], [.34, .33, .31, 1, .38, .5], [.34, .33, .31, 1, .38, .5], [.34, .33, .31, 1, .38, .5], [.026, .026, .027, .5, .44, .5], [.34, .33, .31, 1, .38, .5], [.026, .026, .027, .5, .44, .5], [.2, .15, .1, .25, .5, 0], [.2, .15, .1, .25, .5, 0], [.2, .15, .1, .25, .5, 0], [.026, .026, .027, .5, .44, .5], [.015, .015, .016, 0, .62, .3], [.62, .6, .56, 0, .7, .4], [.1, .1, .1, .8, .5, .5], [.27, .26, .24, 1, .48, .6], [.75, .75, .75, 1, .12, .1], [.034, .033, .032, 0, .8, .4], [.03, .03, .032, 0, .95, 0], [.02, .026, .027, 0, .04, 0], [.8, .84, .88, 0, .06, 0], [.45, .01, .008, 0, .2, .1], [.02, .02, .021, .7, .38, .4], [.012, .012, .013, .5, .45, 0]];
// old paint and rust, the M_Paint of the Unreal version: yellow in front of `split` with a chipped edge. Then grille holes and glass
export const PAINT = `
vec3 dir(ivec3 p) { uvec3 v = uvec3(p) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3(v & 65535u) / 32767.5 - 1.; }
float grad3(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.); vec2 e = vec2(0., 1.);
  #define D(o) dot(dir(i + ivec3(o)), f - o)
  return mix(mix(mix(D(e.xxx), D(e.yxx), u.x), mix(D(e.xyx), D(e.yyx), u.x), u.y), mix(mix(D(e.xxy), D(e.yxy), u.x), mix(D(e.xyy), D(e.yyy), u.x), u.y), u.z) * 1.1;
}
float fbm(vec3 p, int n, float g) { float s = 0., a = 1., t = 0.; for (int i = 0; i < n; ++i) { s += a * grad3(p); t += a; a *= g; p = p * 2.03 + 17.3; } return .5 + .62 * s / t; }
void dress(int k, vec3 o, inout vec4 c, inout float r, inout float alpha) {
  if (k >= 9 && k < 12) {
    float split = k == 9 ? 99. : k == 10 ? 1.50 : 1.12, near = clamp(1.6 - length(fwidth(o)) * 90., 0., 1.);
    float big = fbm(o * 1.7, 4, .6), mid = fbm(o * 6.5 + 5., 4, .6), fine = near > 0. ? mix(.5, fbm(o * 60. + 9., 3, .7), near) : .5, streak = fbm(o * vec3(2.25, 2.25, 19.8), 3, .6);
    float y = smoothstep(split - .008, split + .008, o.x + (mid - .5) * .30) * (1. - smoothstep(.71, .735, fine));
    vec3 q = mix(vec3(.100, .083, .070), vec3(.165, .135, .112), smoothstep(.38, .62, big)); q = mix(q, vec3(.25, .225, .195), smoothstep(.52, .66, mid) * .55);
    q = mix(q, vec3(.215, .062, .018), smoothstep(.635, .74, mid + .13 * smoothstep(.50, .78, o.z)) * .7); q = mix(q, vec3(.21, .085, .035), smoothstep(.60, .72, streak) * .35);
    q = mix(q, vec3(.075, .055, .042), smoothstep(.56, .70, fine) * .45); q = mix(q, vec3(.27, .215, .155), (1. - smoothstep(-.02, .34, o.z)) * .62 * smoothstep(.25, .6, fine));
    c = vec4(mix(q * .85, mix(vec3(.60, .27, .003), vec3(.70, .335, .005), smoothstep(.35, .65, big)), y), k == 9 ? .25 : 0.); r = k == 9 ? .40 + .3 * fine : .52 + .2 * fine - .20 * y;
  }
  if (k == 24) { float z = o.z / .016, y = o.y / .024; if (min(abs(fract(y + z) - .5), abs(fract(y - z) - .5)) > .115) discard; }
  if (k == 20) alpha = .20; if (k == 21) alpha = .16;
}`;
