import { NoBlending, ShaderMaterial, Vector2 } from 'three'

/*
 * Stretches a picture drawn small to the screen's own pixels, keeping edges crisp where the browser's
 * stretching would make them soft. It finds which way an edge runs through the 12 nearest pixels and
 * blends along it rather than across.
 *
 * This is the upscaling half of AMD FidelityFX Super Resolution 1.0 (EASU), rewritten for WebGL.
 * Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved. MIT License: permission is
 * granted, free of charge, to use, copy, modify, merge, publish, distribute, sublicense and sell
 * copies of the software, provided this notice is included; it is provided "as is", without warranty
 * of any kind.
 */

export const createUpscale = () =>
  new ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uFrom: { value: new Vector2(1, 1) } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uFrom;
      varying vec2 vUv;

      vec3 at(ivec2 p) {
        return texelFetch(tDiffuse, clamp(p, ivec2(0), ivec2(uFrom) - 1), 0).rgb;
      }
      float lightOf(vec3 c) {
        return c.g + 0.5 * (c.r + c.b);
      }
      // One of the four nearest pixels (c), and its neighbours: which way light changes there, and
      // how much like an edge it is.
      void look(inout vec2 dir, inout float len, float w, float up, float left, float c, float right, float down) {
        vec2 whole = vec2(right - left, down - up);
        vec2 most = max(abs(vec2(right - c, down - c)), abs(vec2(c - left, c - up)));
        dir += whole * w;
        vec2 sure = clamp(abs(whole) / max(most, vec2(1e-5)), 0.0, 1.0);
        len += dot(sure * sure, vec2(w));
      }
      void tap(inout vec3 sum, inout float total, vec2 off, vec2 dir, vec2 stretch, float lobe, float clip, vec3 c) {
        vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * stretch;
        float d2 = min(dot(v, v), clip);
        float b = 0.4 * d2 - 1.0;
        float a = lobe * d2 - 1.0;
        float w = (1.5625 * b * b - 0.5625) * a * a;
        sum += c * w;
        total += w;
      }
      void main() {
        vec2 pp = vUv * uFrom - 0.5;
        vec2 corner = floor(pp);
        pp -= corner;
        ivec2 o = ivec2(corner);
        //     b c
        //   e f g h
        //   i j k l
        //     n m
        vec3 b = at(o + ivec2(0, -1)), c = at(o + ivec2(1, -1));
        vec3 e = at(o + ivec2(-1, 0)), f = at(o), g = at(o + ivec2(1, 0)), h = at(o + ivec2(2, 0));
        vec3 i = at(o + ivec2(-1, 1)), j = at(o + ivec2(0, 1)), k = at(o + ivec2(1, 1)), l = at(o + ivec2(2, 1));
        vec3 n = at(o + ivec2(0, 2)), m = at(o + ivec2(1, 2));
        float bL = lightOf(b), cL = lightOf(c), eL = lightOf(e), fL = lightOf(f), gL = lightOf(g), hL = lightOf(h);
        float iL = lightOf(i), jL = lightOf(j), kL = lightOf(k), lL = lightOf(l), nL = lightOf(n), mL = lightOf(m);

        vec2 dir = vec2(0.0);
        float len = 0.0;
        look(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
        look(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
        look(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
        look(dir, len, pp.x * pp.y, gL, jL, kL, lL, mL);
        float size = dot(dir, dir);
        dir = size < 1.0 / 32768.0 ? vec2(1.0, 0.0) : dir / sqrt(size);
        len = 0.25 * len * len;
        // Longer along the edge (more so on a slant), narrower across it.
        float slant = 1.0 / max(abs(dir.x), abs(dir.y));
        vec2 stretch = vec2(1.0 + (slant - 1.0) * len, 1.0 - 0.5 * len);
        float lobe = 0.5 - 0.29 * len;
        float clip = 1.0 / lobe;

        vec3 sum = vec3(0.0);
        float total = 0.0;
        tap(sum, total, vec2(0.0, -1.0) - pp, dir, stretch, lobe, clip, b);
        tap(sum, total, vec2(1.0, -1.0) - pp, dir, stretch, lobe, clip, c);
        tap(sum, total, vec2(-1.0, 0.0) - pp, dir, stretch, lobe, clip, e);
        tap(sum, total, -pp, dir, stretch, lobe, clip, f);
        tap(sum, total, vec2(1.0, 0.0) - pp, dir, stretch, lobe, clip, g);
        tap(sum, total, vec2(2.0, 0.0) - pp, dir, stretch, lobe, clip, h);
        tap(sum, total, vec2(-1.0, 1.0) - pp, dir, stretch, lobe, clip, i);
        tap(sum, total, vec2(0.0, 1.0) - pp, dir, stretch, lobe, clip, j);
        tap(sum, total, vec2(1.0, 1.0) - pp, dir, stretch, lobe, clip, k);
        tap(sum, total, vec2(2.0, 1.0) - pp, dir, stretch, lobe, clip, l);
        tap(sum, total, vec2(0.0, 2.0) - pp, dir, stretch, lobe, clip, n);
        tap(sum, total, vec2(1.0, 2.0) - pp, dir, stretch, lobe, clip, m);
        // Never lighter or darker than the pixels round it, so edges get no halos.
        vec3 least = min(min(f, g), min(j, k));
        vec3 most = max(max(f, g), max(j, k));
        gl_FragColor = vec4(clamp(sum / total, least, most), 1.0);
      }
    `,
  })
