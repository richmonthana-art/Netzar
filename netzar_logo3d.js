/* NETZAR 3D logo: loads netzar_logo.obj, colours it blue on a yellow disc (like the flat logo), spins it. */
window.NetzarLogo3D = {
  mount: function (canvas, opts) {
    opts = opts || {};
    var ok = opts.onReady || function () {}, fail = opts.onFail || function () {};
    if (!window.THREE) { fail(); return; }
    fetch(opts.src || "netzar_logo.obj").then(function (r) {
      if (!r.ok) throw new Error("obj");
      return r.text();
    }).then(function (text) {
      var verts = [], pos = [], front = [], lines = text.split("\n");
      for (var n = 0; n < lines.length; n++) {
        var line = lines[n], c0 = line.charCodeAt(0), c1 = line.charCodeAt(1);
        if (c0 === 118 && c1 === 32) {
          var p = line.trim().split(/\s+/);
          var x = +p[1], y = +p[2], z = +p[3];
          verts.push(x, y, z);
          if (z > 0) front.push([x, y]);
        } else if (c0 === 102 && c1 === 32) {
          var idx = line.trim().split(/\s+/).slice(1).map(function (t) { return parseInt(t, 10) - 1; });
          for (var i = 1; i < idx.length - 1; i++) {
            var tri = [idx[0], idx[i], idx[i + 1]];
            for (var k = 0; k < 3; k++) pos.push(verts[tri[k] * 3], verts[tri[k] * 3 + 1], verts[tri[k] * 3 + 2]);
          }
        }
      }
      var blue = new THREE.BufferGeometry();
      blue.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      blue.computeVertexNormals();

      // convex hull of the outer ellipse -> yellow fill
      front.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      function cross(o, a, b) { return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0]); }
      var lo = [], up = [], q;
      for (q = 0; q < front.length; q++) { while (lo.length > 1 && cross(lo[lo.length-2], lo[lo.length-1], front[q]) <= 0) lo.pop(); lo.push(front[q]); }
      for (q = front.length - 1; q >= 0; q--) { while (up.length > 1 && cross(up[up.length-2], up[up.length-1], front[q]) <= 0) up.pop(); up.push(front[q]); }
      var hull = lo.slice(0, -1).concat(up.slice(0, -1));
      function slab(scale, depth) {
        var s = new THREE.Shape();
        hull.forEach(function (h, i) { i ? s.lineTo(h[0]*scale, h[1]*scale) : s.moveTo(h[0]*scale, h[1]*scale); });
        var g = new THREE.ExtrudeGeometry(s, { depth: depth, bevelEnabled: false });
        g.translate(0, 0, -depth / 2);
        return g;
      }

      var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
      camera.position.set(0, 0, 19);
      var group = new THREE.Group();
      group.add(new THREE.Mesh(slab(0.985, 0.6), new THREE.MeshPhongMaterial({ color: 0xffee00, shininess: 40 })));
      group.add(new THREE.Mesh(blue, new THREE.MeshPhongMaterial({ color: opts.blue || 0x0a14d6, specular: 0x6666ff, shininess: 70, side: THREE.DoubleSide })));
      if (opts.halo) group.add(new THREE.Mesh(slab(1.035, 0.3), new THREE.MeshPhongMaterial({ color: 0xffffff })));
      scene.add(group);
      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      var key = new THREE.DirectionalLight(0xffffff, 0.85);
      key.position.set(5, 8, 12);
      scene.add(key);

      function resize() {
        var w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      resize();
      window.addEventListener("resize", resize);
      var t0 = performance.now(), reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      (function loop() {
        var t = (performance.now() - t0) / 1000;
        group.rotation.y = reduce ? 0.4 : t * 1.1;
        group.rotation.x = reduce ? 0 : Math.sin(t * 0.8) * 0.12;
        renderer.render(scene, camera);
        requestAnimationFrame(loop);
      })();
      ok();
    }).catch(fail);
  }
};
