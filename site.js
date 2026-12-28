const $ = (selector) => document.querySelector(selector)

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value)
  node.append(...children)
  return node
}

const pageOf = (project) => `project.html?id=${encodeURIComponent(project.id)}`
const meta = (project) => el('p', { class: 'meta' }, `${project.kind} · ${project.date}`)
const button = (label, url) => el('a', { class: 'button', href: url }, label)

function renderHome(main) {
  const title = el('h1', {}, SITE.name)
  main.append(el('section', { class: PROJECTS.length ? 'hero peek' : 'hero' },
    el('canvas', { 'aria-hidden': 'true' }),
    el('div', { class: 'top' }, el('p', {}, SITE.intro), ...SITE.links.map((link) => el('a', { href: link.url }, link.label))),
    title))

  // 이름이 길든 짧든 화면 너비에 꽉 차게 한다.
  const fit = () => {
    title.style.fontSize = '100px'
    const room = main.clientWidth - 2 * parseFloat(getComputedStyle(title).marginLeft)
    title.style.fontSize = `${Math.min((room / title.offsetWidth) * 100, innerHeight * 0.36)}px`
  }
  addEventListener('resize', fit)
  document.fonts.load('800 100px "Pretendard Variable"', SITE.name).then(fit, fit)
  fit()

  for (const topic of TOPICS) {
    const works = PROJECTS.filter((project) => project.topic === topic.name)
    if (works.length === 0) continue
    main.append(el('section', { class: 'topic', style: `--color: ${topic.color}` }, el('h2', {}, el('span', {}, topic.name))),
      ...works.map((project) => work(project, topic)))
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) reveal()
}

// 작품 하나 = 화면 하나. 사진이 화면 가득 커진 다음 제목이 올라온다.
function work(project, topic) {
  const url = project.play ?? pageOf(project)
  return el('section', { class: 'work', style: `--color: ${topic.color}` },
    el('div', { class: 'pin' },
      el('a', { class: 'shot', href: url, tabindex: '-1', 'aria-hidden': 'true' }, el('img', { src: project.thumb, alt: '' })),
      el('div', { class: 'info', style: `--color: ${project.color}` },
        el('div', {}, meta(project), el('h1', {}, project.title)),
        el('div', {}, el('p', {}, project.summary),
          project.play ? el('p', { class: 'meta' }, 'PC의 Chrome이나 Edge에서 열려요.') : '',
          button('들어가기', url)))))
}

// 스크롤한 만큼 조금씩 나타나게 한다. --in: 화면에 들어온 정도, --up: 제목이 올라온 정도 (0~1)
function reveal() {
  const clamp = (x) => Math.min(1, Math.max(0, x))
  const items = [...document.querySelectorAll('.topic, .work')].map((node) => ({ node, now: [0, 0] }))
  let running = false
  const tick = () => {
    running = false
    for (const item of items) {
      const top = item.node.getBoundingClientRect().top / innerHeight
      const goal = item.node.classList.contains('topic') ? [clamp((0.95 - top) / 0.75), 0] : [clamp((0.85 - top) / 1.15), clamp((-top - 0.3) / 0.4)]
      if (goal.every((x, i) => x === item.now[i])) continue
      // 휠이 뚝뚝 끊겨 움직여도 부드럽게 따라간다.
      item.now = item.now.map((x, i) => Math.abs(goal[i] - x) < 0.001 ? goal[i] : x + (goal[i] - x) * 0.16)
      item.node.style.setProperty('--in', item.now[0])
      item.node.style.setProperty('--up', item.now[1])
      running = true
    }
    if (running) requestAnimationFrame(tick)
  }
  const start = () => { if (!running) { running = true; requestAnimationFrame(tick) } }
  document.documentElement.classList.add('motion')
  addEventListener('scroll', start, { passive: true })
  addEventListener('resize', start)
  start()
}

function renderProject(main) {
  const id = new URLSearchParams(location.search).get('id')
  if (!id) {
    location.replace('index.html')
    return
  }
  const project = PROJECTS.find((p) => p.id === id)
  if (!project) {
    main.append(el('div', { class: 'info' }, el('h1', {}, '없는 작품이에요'), el('div', {}, button('목록으로', 'index.html'))))
    return
  }

  document.title = `${project.title} - ${SITE.name}`
  main.style.setProperty('--color', project.color)
  const actions = el('div', { class: 'actions' })

  // html을 더블클릭해서 열면 브라우저가 데모 실행을 막는다.
  if (project.play && location.protocol === 'file:') {
    main.append(el('p', { class: 'notice' }, '이 데모는 폴더에 있는 "사이트 열기"를 더블클릭해서 열어야 실행돼요.'))
  } else if (project.play) {
    const frame = el('iframe', {
      class: 'stage', src: project.play, title: project.title,
      allow: 'autoplay; fullscreen; gamepad',
    })
    // 키보드 입력이 바로 데모로 들어가게 한다.
    frame.addEventListener('load', () => frame.contentWindow.focus())
    main.append(frame)

    const full = el('button', { class: 'button', type: 'button' }, '전체 화면')
    full.addEventListener('click', () => frame.requestFullscreen().then(() => frame.contentWindow.focus()))
    actions.append(full)
  }

  if (project.model) {
    document.head.append(el('script', {
      type: 'module', src: 'https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js',
    }))
    main.append(el('model-viewer', {
      class: 'stage', src: project.model, alt: project.title,
      'camera-controls': '', 'auto-rotate': '', 'shadow-intensity': '1',
    }))
  }

  if (project.video) {
    main.append(el('iframe', {
      class: 'video', src: `https://www.youtube-nocookie.com/embed/${project.video}`,
      title: `${project.title} 영상`, allow: 'fullscreen; encrypted-media; picture-in-picture',
    }))
  }

  for (const link of project.links ?? []) actions.append(button(link.label, link.url))

  main.append(el('div', { class: 'info' },
    el('div', {}, meta(project), el('h1', {}, project.title)),
    el('div', {}, el('p', {}, project.summary), actions)))

  for (const src of project.images ?? []) main.append(el('img', { class: 'image', src, alt: '', loading: 'lazy' }))
}

if ($('#home')) renderHome($('#home'))
if ($('#project')) {
  $('header').append(el('a', { href: 'index.html' }, SITE.name), el('p', {}, SITE.intro))
  $('footer').append(el('span', {}, SITE.name), ...SITE.links.map((link) => el('a', { href: link.url }, link.label)))
  renderProject($('#project'))
}
