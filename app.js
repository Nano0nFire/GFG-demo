(function () {
  "use strict";

  const scene = document.getElementById("scene");
  const sphereEl = document.getElementById("sphere");
  const smokeEl = document.getElementById("smoke");
  const modal = document.getElementById("modal");
  const modalImg = modal.querySelector(".modal-img");
  const modalTitle = modal.querySelector(".modal-title");
  const modalDesc = modal.querySelector(".modal-desc");
  const modalClose = modal.querySelector(".modal-close");

  let CONFIG = {
    sphereRadius: 320,
    perspective: 1000,
    autoRotateSpeed: 0.0016,
    clusterSpread: 0.42,
    itemSize: 120,
  };

  let elements = []; // {dir:[x,y,z], category, title, node, titleNode}

  // --- 球面上にカテゴリごとのクラスタを配置 -------------------------------

  // 単位ベクトルに直交する接線基底を作る
  function tangentBasis(c) {
    const ref = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    // u = normalize(ref x c)
    let u = [
      ref[1] * c[2] - ref[2] * c[1],
      ref[2] * c[0] - ref[0] * c[2],
      ref[0] * c[1] - ref[1] * c[0],
    ];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    // v = c x u
    const v = [
      c[1] * u[2] - c[2] * u[1],
      c[2] * u[0] - c[0] * u[2],
      c[0] * u[1] - c[1] * u[0],
    ];
    return [u, v];
  }

  // カテゴリ中心方向を球面に広く散らす（正二十面体的に12方向→必要数を使用）
  function categoryCenters(n) {
    const pts = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) * (2 / n);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      pts.push([Math.cos(theta) * r, y, Math.sin(theta) * r]);
    }
    return pts;
  }

  function clusterDirections(center, count, spread) {
    const [u, v] = tangentBasis(center);
    const dirs = [];
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + 0.4;
      const rad = spread; // 中心からの角距離
      const tx = Math.cos(ang) * Math.sin(rad);
      const ty = Math.sin(ang) * Math.sin(rad);
      const cz = Math.cos(rad);
      const d = [
        center[0] * cz + (u[0] * tx + v[0] * ty),
        center[1] * cz + (u[1] * tx + v[1] * ty),
        center[2] * cz + (u[2] * tx + v[2] * ty),
      ];
      const dl = Math.hypot(d[0], d[1], d[2]) || 1;
      dirs.push([d[0] / dl, d[1] / dl, d[2] / dl]);
    }
    return dirs;
  }

  // --- DOM 構築 ----------------------------------------------------------

  function buildSphere(data) {
    const cats = data.categories;
    const centers = categoryCenters(cats.length);

    cats.forEach((cat, ci) => {
      const dirs = clusterDirections(centers[ci], cat.items.length, CONFIG.clusterSpread);
      cat.items.forEach((item, ii) => {
        const node = document.createElement("div");
        node.className = "item";
        node.style.width = CONFIG.itemSize + "px";
        node.style.marginLeft = -CONFIG.itemSize / 2 + "px";
        node.style.marginTop = -CONFIG.itemSize / 2 + "px";

        const imgWrap = document.createElement("div");
        imgWrap.className = "item-img-wrap";
        const img = document.createElement("img");
        img.src = cat.image;
        img.alt = cat.label + " " + item;
        imgWrap.appendChild(img);

        const titleNode = document.createElement("div");
        titleNode.className = "item-title";
        titleNode.textContent = cat.name + " " + item;

        node.appendChild(imgWrap);
        node.appendChild(titleNode);
        sphereEl.appendChild(node);

        const record = {
          dir: dirs[ii],
          category: cat,
          title: cat.name + " " + item,
          node: node,
          titleNode: titleNode,
        };

        node.addEventListener("click", function (e) {
          if (dragMoved) return; // ドラッグ中の誤タップ抑止
          openModal(record);
        });

        elements.push(record);
      });
    });
  }

  // --- 回転・描画 --------------------------------------------------------

  let rotX = -0.2;
  let rotY = 0;
  let R = CONFIG.sphereRadius;
  let P = CONFIG.perspective;
  let zoom = 1;
  let zoomMin = 0.5;
  let zoomMax = 2.5;

  function setZoom(z) {
    zoom = Math.max(zoomMin, Math.min(zoomMax, z));
  }

  function rotate(p, ax, ay) {
    // Y軸回転
    const cy = Math.cos(ay), sy = Math.sin(ay);
    let x = p[0] * cy + p[2] * sy;
    let z = -p[0] * sy + p[2] * cy;
    let y = p[1];
    // X軸回転
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const y2 = y * cx - z * sx;
    const z2 = y * sx + z * cx;
    return [x, y2, z2];
  }

  function render() {
    let best = null;
    let bestScore = -Infinity;

    for (const el of elements) {
      const r = rotate(el.dir, rotX, rotY);
      const front = r[2]; // -1..1（+で手前）

      // 反対側（奥）は完全に非表示
      if (front <= 0.02) {
        el.node.style.opacity = "0";
        el.node.style.pointerEvents = "none";
        el.node.classList.remove("centered");
        el.node.style.transform = "translate3d(-9999px,-9999px,0)";
        continue;
      }

      // 配置の広がりは R（=球の大きさ）とズーム倍率に依存。
      // 要素自体の見た目サイズは R に依存させず、奥行きとズームのみで決める。
      const x = r[0] * R * zoom;
      const y = r[1] * R * zoom;
      const depthScale = (0.6 + 0.4 * front) * zoom; // 球の大きさ R に非依存
      el.node.style.transform =
        "translate3d(" + x + "px," + y + "px,0) scale(" + depthScale + ")";
      el.node.style.zIndex = String(Math.round(1000 + front * 1000));
      el.node.style.pointerEvents = "auto";

      // 画面中心からの距離（正規化, ズーム非依存）
      const centerDist = Math.hypot(r[0], r[1]); // 0(中心)..1
      // タイトル: 中心に近いほど濃く、離れるほど薄く
      const titleOp = Math.max(0.06, Math.min(1, (1 - centerDist) * front));
      el.titleNode.style.opacity = titleOp.toFixed(3);
      el.node.style.opacity = Math.min(1, 0.25 + front * 0.9).toFixed(3);

      // 中央判定スコア（手前かつ中心）
      const score = front * (1 - centerDist);
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }

    // 中央の要素のみ画像表示 + スモーク
    for (const el of elements) {
      if (el === best && bestScore > 0.62) {
        el.node.classList.add("centered");
      } else {
        el.node.classList.remove("centered");
      }
    }

    updateSmoke(best, bestScore);

    rotY += autoSpin ? CONFIG.autoRotateSpeed * spinDir : 0;
    requestAnimationFrame(render);
  }
  // --- スモーク ----------------------------------------------------------

  function buildSmokeBackground(colors) {
    if (colors.length === 1) {
      return "radial-gradient(circle at 50% 50%, " + colors[0] + " 0%, transparent 65%)";
    }
    // 複数色は少しずつ位置をずらして重ねる（Dramatic の赤・青・黄など）
    const positions = [
      [42, 42],
      [60, 52],
      [50, 64],
      [40, 60],
    ];
    return colors
      .map(function (c, i) {
        const p = positions[i % positions.length];
        return "radial-gradient(circle at " + p[0] + "% " + p[1] + "%, " + c + " 0%, transparent 55%)";
      })
      .join(",");
  }

  let currentSmokeCat = null;
  function updateSmoke(best, score) {
    if (best && score > 0.62) {
      if (currentSmokeCat !== best.category.name) {
        currentSmokeCat = best.category.name;
        smokeEl.style.backgroundImage = buildSmokeBackground(best.category.colors);
      }
      // 中央に近いほど濃く
      const intensity = Math.max(0, Math.min(1, (score - 0.62) / 0.3));
      smokeEl.style.opacity = (0.45 + intensity * 0.45).toFixed(2);
      smokeEl.style.transform = "translate(-50%, -50%) scale(" + zoom + ")";
    } else {
      smokeEl.style.opacity = "0";
      currentSmokeCat = null;
    }
  }

  // --- モーダル ----------------------------------------------------------

  function openModal(record) {
    modalImg.src = record.category.image;
    modalImg.alt = record.title;
    modalTitle.textContent = record.title;
    modalDesc.textContent = record.category.description;
    modal.classList.remove("hidden");
    autoSpin = false;
  }

  function closeModal() {
    modal.classList.add("hidden");
  }

  modalClose.addEventListener("click", closeModal);
  modal.addEventListener("click", function (e) {
    if (e.target === modal) closeModal();
  });

  // --- ドラッグ操作 ------------------------------------------------------

  let dragging = false;
  let dragMoved = false;
  let lastX = 0,
    lastY = 0;
  let autoSpin = false;
  let spinDir = 1;
  let pinching = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  function onDown(e) {
    // 2本指はピンチズーム
    if (e.touches && e.touches.length === 2) {
      pinching = true;
      dragging = false;
      pinchStartDist = touchDist(e);
      pinchStartZoom = zoom;
      return;
    }
    dragging = true;
    dragMoved = false;
    autoSpin = false;
    scene.classList.add("dragging");
    const p = pointer(e);
    lastX = p.x;
    lastY = p.y;
  }

  function onMove(e) {
    if (pinching && e.touches && e.touches.length === 2) {
      if (e.cancelable) e.preventDefault();
      const d = touchDist(e);
      if (pinchStartDist > 0) setZoom(pinchStartZoom * (d / pinchStartDist));
      return;
    }
    if (!dragging) return;
    const p = pointer(e);
    const dx = p.x - lastX;
    const dy = p.y - lastY;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
    lastX = p.x;
    lastY = p.y;
    rotY += dx * 0.005;
    rotX -= dy * 0.005;
    rotX = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, rotX));
  }

  function onUp(e) {
    pinching = false;
    if (!dragging) return;
    dragging = false;
    scene.classList.remove("dragging");
  }

  function touchDist(e) {
    const a = e.touches[0];
    const b = e.touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function pointer(e) {
    if (e.touches && e.touches.length) {
      return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
    return { x: e.clientX, y: e.clientY };
  }

  scene.addEventListener("mousedown", onDown);
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
  scene.addEventListener("touchstart", onDown, { passive: true });
  window.addEventListener("touchmove", onMove, { passive: false });
  window.addEventListener("touchend", onUp);

  // ホイールでズーム
  scene.addEventListener(
    "wheel",
    function (e) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      setZoom(zoom * factor);
    },
    { passive: false }
  );

  // ズームボタン
  const zoomInBtn = document.getElementById("zoom-in");
  const zoomOutBtn = document.getElementById("zoom-out");
  if (zoomInBtn) zoomInBtn.addEventListener("click", function () { setZoom(zoom * 1.2); });
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", function () { setZoom(zoom / 1.2); });

  // --- テーマ切替 --------------------------------------------------------
  const themeToggle = document.getElementById("theme-toggle");

  function applyTheme(theme) {
    const isLight = theme === "light";
    document.body.classList.toggle("light", isLight);
    document.body.classList.toggle("dark", !isLight);
    if (themeToggle) themeToggle.textContent = isLight ? "🌙 ダーク" : "☀ ライト";
    try {
      localStorage.setItem("bouquet-theme", theme);
    } catch (e) {}
  }

  let savedTheme = "dark";
  try {
    savedTheme = localStorage.getItem("bouquet-theme") || "dark";
  } catch (e) {}
  applyTheme(savedTheme);

  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      const next = document.body.classList.contains("light") ? "dark" : "light";
      applyTheme(next);
    });
  }

  // --- レスポンシブ ------------------------------------------------------

  function applyScale() {
    const minSide = Math.min(window.innerWidth, window.innerHeight);
    R = Math.max(220, Math.min(CONFIG.sphereRadius, minSide * 0.52));
  }
  window.addEventListener("resize", applyScale);

  // --- 起動 --------------------------------------------------------------

  fetch("data.json")
    .then(function (res) {
      return res.json();
    })
    .then(function (data) {
      CONFIG = Object.assign(CONFIG, data.config || {});
      R = CONFIG.sphereRadius;
      P = CONFIG.perspective;
      if (CONFIG.zoomMin != null) zoomMin = CONFIG.zoomMin;
      if (CONFIG.zoomMax != null) zoomMax = CONFIG.zoomMax;
      if (CONFIG.zoom != null) zoom = CONFIG.zoom;
      scene.style.perspective = P + "px";
      applyScale();
      buildSphere(data);
      requestAnimationFrame(render);
    })
    .catch(function (err) {
      console.error("data.json の読み込みに失敗しました:", err);
      document.getElementById("hint").textContent =
        "data.json の読み込みに失敗しました（ローカルサーバー経由で開いてください）";
    });
})();
