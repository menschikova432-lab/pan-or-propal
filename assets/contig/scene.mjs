const desktop = {width: 1536, height: 1024, fires: [[.215, .49], [.783, .489]]};
const portrait = {fires: [[.137, .619], [.867, .618]]};

function makeFighter(root, portraitElement, assets) {
  const {name, portrait: photo, animations, sourceFacing = 'right', scale = 1, contact} = assets;
  root.replaceChildren();
  if (photo) portraitElement.src = photo;
  else portraitElement.removeAttribute('src');
  portraitElement.alt = name ?? '';
  portraitElement.hidden = !photo;

  const desired = root.classList.contains('contig-fighter--right') ? 'left' : 'right';
  root.style.setProperty('--facing', sourceFacing === desired ? 1 : -1);
  root.style.setProperty('--fighter-scale', scale);
  const [rear, front] = contact ?? [.23, .78];
  const flip = sourceFacing !== desired;
  root.style.setProperty('--rear-contact', `${(flip ? 1 - rear : rear) * 100}%`);
  root.style.setProperty('--front-contact', `${(flip ? 1 - front : front) * 100}%`);

  let current;
  let startTime;
  let shown;
  const sprite = document.createElement('span');
  const reflection = document.createElement('span');
  sprite.className = 'contig-sprite';
  reflection.className = 'contig-reflection';
  root.append(reflection, sprite);

  function play(action) {
    const animation = animations[action];
    if (!animation) return;
    const {columns, width, height, anchor = [.5, 1]} = animation;
    const frames = Array.isArray(animation.frames) ? animation.frames :
      Array.from({length: animation.frames}, (_, index) => ({
        column: index % columns,
        row: Math.floor(index / columns),
        duration: 1000 / (animation.fps ?? 12),
      }));
    const rowCount = animation.rows ?? Math.ceil(frames.length / columns);
    let elapsed = 0;
    const timeline = frames.map(({column, row, duration}) => ({
      column, row, until: elapsed += duration,
    }));
    current = {timeline, elapsed, columns, rowCount, loop: animation.loop};
    startTime = performance.now();
    shown = undefined;
    root.style.setProperty('--sprite', `url("${animation.src}")`);
    root.style.setProperty('--sprite-size', `${columns * 100}% ${rowCount * 100}%`);
    root.style.setProperty('--frame-ratio', width / height);
    root.style.setProperty('--anchor-x', anchor[0]);
    root.style.setProperty('--anchor-y', anchor[1]);
    root.dataset.action = action;
    tick(startTime);
  }

  function tick(now) {
    if (!current) return;
    const {timeline, elapsed, columns, rowCount, loop} = current;
    const time = Math.max(0, now - startTime);
    const cursor = loop ? time % elapsed : time;
    const frame = timeline.find(({until}) => cursor < until) ?? timeline.at(-1);
    if (frame === shown) return;
    shown = frame;
    const x = columns > 1 ? frame.column / (columns - 1) : 0;
    const y = rowCount > 1 ? frame.row / (rowCount - 1) : 0;
    root.style.setProperty('--sprite-position', `${x * 100}% ${y * 100}%`);
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const order = reduced ? ['stance', 'idle', 'breathing'] : ['idle', 'breathing', 'stance'];
  play(order.find(action => animations[action]));
  return {play, tick};
}

function drawFlame(context, x, y, size, seconds) {
  context.save();
  context.translate(x, y);
  context.scale(size, size);

  const halo = context.createRadialGradient(0, -9, 0, 0, -9, 38);
  halo.addColorStop(0, '#ffb46f68');
  halo.addColorStop(.4, '#fa793b2d');
  halo.addColorStop(1, '#fd702200');
  context.fillStyle = halo;
  context.fillRect(-38, -47, 76, 76);

  const flame = context.createLinearGradient(0, -45, 0, 3);
  flame.addColorStop(0, '#f76c2800');
  flame.addColorStop(.44, '#fa7e35aa');
  flame.addColorStop(.72, '#ffe393ef');
  flame.addColorStop(.93, '#fff3c8');
  flame.addColorStop(1, '#f88b4a68');
  context.fillStyle = flame;
  context.globalCompositeOperation = 'screen';

  for (let tongue = -2; tongue <= 2; tongue++) {
    const offset = tongue * 4;
    const phase = seconds * (8 + tongue * .4) + tongue * 1.7 + x * .014;
    const tip = -19 - (2 - Math.abs(tongue)) * 7 - Math.sin(phase * 1.9) * 5;
    const bend = Math.sin(phase) * 7;
    context.beginPath();
    context.moveTo(offset - 4, 2);
    context.bezierCurveTo(offset - 10, -10, offset + bend + 4, tip + 7, offset + bend, tip);
    context.bezierCurveTo(offset + bend + 2, tip + 13, offset + 8, -8, offset + 4, 2);
    context.closePath();
    context.fill();
  }
  context.restore();
}

export function startScene(arena, cast) {
  const stage = arena.querySelector('.contig-stage');
  const canvas = arena.querySelector('.contig-weather');
  const panel = arena.querySelector('.contig-panel');
  const context = canvas.getContext('2d');
  const fighterLayers = [...arena.querySelectorAll('.contig-fighter')];
  const portraitLayers = [...arena.querySelectorAll('.contig-portrait')];
  const portraitMedia = matchMedia('(max-aspect-ratio: 4/5)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fighters = [];
  let width = 0;
  let height = 0;
  let previousTime = 0;
  const flakes = Array.from({length: 92}, () => ({
    x: Math.random(), y: Math.random(), pace: .015 + Math.random() * .035,
    radius: .55 + Math.random() * 1.3, opacity: .14 + Math.random() * .52,
  }));

  const resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) {
      if (entry.target === panel) {
        const clearance = panel.hidden ? 0 : panel.offsetHeight + parseFloat(getComputedStyle(panel).marginBottom) + 8;
        stage.style.setProperty('--panel-clearance', `${clearance}px`);
        continue;
      }
      ({width, height} = entry.contentRect);
      const dpi = Math.min(window.devicePixelRatio || 1, 1.6);
      canvas.width = Math.round(width * dpi);
      canvas.height = Math.round(height * dpi);
      context?.setTransform(dpi, 0, 0, dpi, 0, 0);
    }
  });
  resizeObserver.observe(stage);
  resizeObserver.observe(panel);

  function render(now) {
    requestAnimationFrame(render);
    if (!width || !height || !context || !arena.classList.contains('active')) return;
    const distance = Math.min((now - previousTime) / 1000, .05);
    previousTime = now;
    const seconds = reduced.matches ? 0 : now / 1000;
    context.clearRect(0, 0, width, height);

    if (portraitMedia.matches) {
      for (const [x, y] of portrait.fires) drawFlame(context, x * width, y * height, width / 690, seconds);
    } else {
      const scale = Math.max(width / desktop.width, height / desktop.height);
      const fullWidth = desktop.width * scale;
      const fullHeight = desktop.height * scale;
      for (const [x, y] of desktop.fires) {
        drawFlame(context, width / 2 + (x - .5) * fullWidth, height / 2 + (y - .5) * fullHeight, fullWidth / 1380, seconds);
      }
    }

    if (!reduced.matches) {
      for (const fighter of fighters) fighter?.tick(now);
      for (const flake of flakes) {
        flake.x = (flake.x + distance * .009) % 1;
        flake.y = (flake.y + distance * flake.pace) % 1;
        const x = flake.x * width + Math.sin(flake.y * 19) * 8;
        context.fillStyle = `rgba(246, 252, 255, ${flake.opacity})`;
        context.beginPath();
        context.arc(x, flake.y * height, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function setFighter(side, assets) {
    if (!fighterLayers[side]) return;
    fighters[side] = makeFighter(fighterLayers[side], portraitLayers[side], assets);
    return fighters[side].play;
  }

  cast.forEach((assets, side) => setFighter(side, assets));
  requestAnimationFrame(render);
  return {setFighter};
}
