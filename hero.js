// 첫 화면의 3D 도형. 끌어서 돌려 볼 수 있다.
async function startHero(canvas) {
  const THREE = await import('three')
  const { OrbitControls } = await import('three/addons/controls/OrbitControls.js')
  const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js')

  const ground = getComputedStyle(canvas.parentElement).backgroundColor
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.shadowMap.enabled = true
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(ground)
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100)
  camera.position.set(6, 4.6, 13)

  // 바닥에서 튀어 오른 색이 도형 아래쪽에 묻게 한다.
  scene.add(new THREE.HemisphereLight('#ffffff', ground, 2))
  const sun = new THREE.DirectionalLight('#ffffff', 2.4)
  sun.position.set(-5, 9, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.radius = 6
  sun.shadow.normalBias = 0.03
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 })
  scene.add(sun)

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.32 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const clay = new THREE.MeshStandardMaterial({ color: '#f6f3ef', roughness: 0.85 })
  const ink = new THREE.MeshStandardMaterial({ color: '#1b1b1b', roughness: 0.6 })
  const add = (geometry, material, position, rotation = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(...position)
    mesh.rotation.set(...rotation)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  add(new RoundedBoxGeometry(2, 2, 2, 5, 0.12), clay, [0, 1, 0], [0, 0.5, 0])
  add(new THREE.SphereGeometry(0.85, 64, 32), clay, [0.05, 2.85, 0])
  add(new THREE.CylinderGeometry(0.75, 0.75, 1.5, 64), ink, [-2.3, 0.75, 0.5])
  add(new THREE.ConeGeometry(0.95, 2.2, 64), clay, [2.5, 1.1, -0.5])
  add(new THREE.TorusGeometry(0.62, 0.26, 32, 80), clay, [1.5, 0.26, 2.1], [-Math.PI / 2, 0, 0])
  add(new THREE.SphereGeometry(0.42, 48, 24), ink, [-0.9, 0.42, 2.2])

  const controls = new OrbitControls(camera, canvas)
  controls.target.set(0, 1.5, 0)
  controls.enableZoom = controls.enablePan = false
  controls.enableDamping = true
  controls.minPolarAngle = 0.9
  controls.maxPolarAngle = 1.45
  controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches
  controls.autoRotateSpeed = 0.8
  canvas.style.touchAction = 'pan-y' // 휴대폰에서 위아래로 밀면 페이지가 움직이게 한다.

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h)
    camera.aspect = w / h
    // 좁은 화면에서도 양옆 도형이 잘리지 않게 시야를 넓힌다.
    camera.fov = Math.max(28, THREE.MathUtils.radToDeg(2 * Math.atan((0.27 * h) / w)))
    camera.setViewOffset(w, h, 0, h * (w < h ? 0.04 : 0.12), w, h) // 아래쪽 이름 자리를 비운다.
  }
  new ResizeObserver(resize).observe(canvas.parentElement)
  resize()

  renderer.setAnimationLoop(() => {
    if (scrollY > innerHeight) return
    controls.update()
    renderer.render(scene, camera)
  })
}

startHero(document.querySelector('.hero canvas'))
