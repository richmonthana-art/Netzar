/* Turns a transparent PNG into a thick, spinning 3D slab (front + back + stacked edge layers). */
window.NetzarLayers3D = {
  mount: function (canvas, opts) {
    var ok = opts.onReady || function () {}, fail = opts.onFail || function () {};
    if (!window.THREE) { fail(); return; }
    new THREE.TextureLoader().load(opts.src, function (tex) {
      var img = tex.image, aspect = img.width / img.height;
      var H = 2, W = H * aspect, depth = (opts.depth || 0.12) * W;
      tex.anisotropy = 8;
      var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      var scene = new THREE.Scene();
      var fov = 30, camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
      camera.position.z = (H / 2) / Math.tan(fov * Math.PI / 360) * (opts.margin || 1.15);
      var geo = new THREE.PlaneGeometry(W, H), group = new THREE.Group(), n = opts.layers || 36, i;
      var edge = new THREE.MeshBasicMaterial({ map: tex, color: opts.edge || 0x10233f, alphaTest: 0.5, side: THREE.DoubleSide });
      for (i = 0; i < n; i++) {
        var m = new THREE.Mesh(geo, edge);
        m.position.z = -depth / 2 + depth * (i + 0.5) / n;
        group.add(m);
      }
      var faceMat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 });
      var front = new THREE.Mesh(geo, faceMat); front.position.z = depth / 2 + 0.002;
      var back = new THREE.Mesh(geo, faceMat); back.position.z = -depth / 2 - 0.002; back.rotation.y = Math.PI;
      group.add(front, back);
      scene.add(group);
      function resize() {
        var w = canvas.clientWidth, h = canvas.clientHeight;
        if (w && h) renderer.setSize(w, h, false);
      }
      resize();
      window.addEventListener("resize", resize);
      var t0 = performance.now(), reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      (function loop() {
        var t = (performance.now() - t0) / 1000;
        group.rotation.y = reduce ? 0.35 : t * (opts.speed || 1.1);
        group.rotation.x = reduce ? 0 : Math.sin(t * 0.8) * 0.08;
        renderer.render(scene, camera);
        requestAnimationFrame(loop);
      })();
      ok();
    }, undefined, fail);
  }
};
