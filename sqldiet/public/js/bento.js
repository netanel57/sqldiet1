// Bento grid effects, a vanilla port of the MagicBento component:
// cursor spotlight, border glow, click wave, press spring and a staggered intro.
//
// Markup:  <div class="bento" data-autohide>
//            <div class="bento__cell" data-c="2" data-r="2">      (data-c / data-r = column / row span)
//              <div class="bento__card"> <div class="bento__content">...</div> </div>
//            </div>
//          </div>
// Call Bento.mount(rootElement) after the cards are filled in.
const Bento = (() => {
  const STAGGER = 80;
  const SPOTLIGHT = 300;
  // Finite animations that replay when a card is clicked
  const REPLAY = new Set([
    'bento-draw', 'bento-ring', 'bento-fade', 'bento-grow', 'bento-grow-x', 'bento-pop',
    'bento-switch-track', 'bento-switch-knob',
  ]);

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const finite = (a) => {
    const t = a.effect && a.effect.getTiming && a.effect.getTiming();
    return t ? t.iterations !== Infinity : false;
  };

  function mount(root) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motion = !reduced;
    if (motion) {
      root.dataset.motion = '';
      root.dataset.intro = '';
    }

    const cells = [...root.querySelectorAll('.bento__cell')];
    const cards = cells.map((cell) => cell.querySelector('.bento__card'));

    // Decorative layers, added here so the HTML stays about content only
    cards.forEach((card) => {
      const light = document.createElement('span');
      light.className = 'bento__light';
      card.prepend(light);
      for (const name of ['bento__rim', 'bento__border']) {
        const layer = document.createElement('span');
        layer.className = name;
        card.append(layer);
      }
    });

    const pointer = { x: -1e5, y: -1e5, inside: false, down: -1 };
    const light = { x: -1e5, y: -1e5, near: 0, ready: false };
    const wave = { x: 0, y: 0, t: -1, duration: 1.1, reach: 800 };
    const states = cards.map(() => ({ hot: 0, press: 1, vpress: 0, active: false, written: {} }));
    let rects = [];
    let bounds = null;
    let dirty = true;
    let raf = 0;
    let last = 0;
    let visible = true;
    let entered = !motion;

    const write = (el, state, name, value) => {
      if (state.written[name] === value) return;
      state.written[name] = value;
      el.style.setProperty(name, value);
    };

    const measure = () => {
      dirty = false;
      bounds = root.getBoundingClientRect();
      rects = cells.map((cell) => cell.getBoundingClientRect());
    };

    const replay = (card) => {
      if (!motion || !card.getAnimations) return;
      for (const a of card.getAnimations({ subtree: true })) {
        if (!REPLAY.has(a.animationName) || !finite(a)) continue;
        a.currentTime = 0;
        a.play();
      }
    };

    const startWave = (x, y, duration) => {
      if (!motion || !bounds) return;
      Object.assign(wave, { x, y, t: 0, duration });
      wave.reach = Math.max(
        Math.hypot(x - bounds.left, y - bounds.top),
        Math.hypot(x - bounds.right, y - bounds.top),
        Math.hypot(x - bounds.left, y - bounds.bottom),
        Math.hypot(x - bounds.right, y - bounds.bottom),
      ) + 140;
    };

    const frame = (now) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      if (dirty) measure();
      let busy = false;

      // The light follows the pointer with a little lag, and fades in near the grid
      const margin = SPOTLIGHT * 0.5;
      const near = pointer.inside && bounds
        && pointer.x > bounds.left - margin && pointer.x < bounds.right + margin
        && pointer.y > bounds.top - margin && pointer.y < bounds.bottom + margin ? 1 : 0;
      if (!light.ready && near) {
        light.x = pointer.x;
        light.y = pointer.y;
        light.ready = true;
      }
      const follow = 1 - Math.exp(-dt / 0.05);
      light.x += (pointer.x - light.x) * follow;
      light.y += (pointer.y - light.y) * follow;
      light.near += (near - light.near) * (1 - Math.exp(-dt / (near > light.near ? 0.12 : 0.4)));
      if (Math.abs(near - light.near) < 0.002) light.near = near;
      else busy = true;
      if (Math.abs(pointer.x - light.x) + Math.abs(pointer.y - light.y) > 0.3) busy = true;

      let waveRadius = 0;
      let waveAlpha = 0;
      if (wave.t >= 0) {
        wave.t += dt;
        const progress = Math.min(1, wave.t / wave.duration);
        waveRadius = wave.reach * (1 - Math.pow(1 - progress, 2.2));
        waveAlpha = Math.pow(1 - progress, 1.3);
        if (progress >= 1) {
          wave.t = -1;
          waveAlpha = 0;
        } else busy = true;
      }

      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / steps;

      cards.forEach((card, i) => {
        const rect = rects[i];
        if (!card || !rect) return;
        const state = states[i];
        const lx = light.x - rect.left;
        const ly = light.y - rect.top;
        const px = pointer.x - rect.left;
        const py = pointer.y - rect.top;
        const inside = pointer.inside && entered && px >= 0 && py >= 0 && px <= rect.width && py <= rect.height;

        if (inside !== state.active) {
          state.active = inside;
          if (inside) card.dataset.active = '';
          else delete card.dataset.active;
        }

        const hotTarget = inside ? 1 : 0;
        state.hot += (hotTarget - state.hot) * (1 - Math.exp(-dt / (hotTarget > state.hot ? 0.14 : 0.32)));
        if (Math.abs(hotTarget - state.hot) < 0.002) state.hot = hotTarget;
        else busy = true;

        // Press spring: the card sinks a little while the pointer is down on it
        const pressTarget = pointer.down === i && motion ? 0.985 : 1;
        for (let s = 0; s < steps; s++) {
          state.vpress += (420 * (pressTarget - state.press) - 28 * state.vpress) * h;
          state.press += state.vpress * h;
        }
        if (Math.abs(pressTarget - state.press) < 0.0002 && Math.abs(state.vpress) < 0.001) {
          state.press = pressTarget;
          state.vpress = 0;
        } else busy = true;

        write(card, state, '--mb-x', `${lx.toFixed(1)}px`);
        write(card, state, '--mb-y', `${ly.toFixed(1)}px`);
        write(card, state, '--mb-near', light.near.toFixed(3));
        write(card, state, '--mb-hot', state.hot.toFixed(3));
        write(card, state, '--mb-press', state.press.toFixed(4));
        write(card, state, '--mb-wx', `${(wave.x - rect.left).toFixed(1)}px`);
        write(card, state, '--mb-wy', `${(wave.y - rect.top).toFixed(1)}px`);
        write(card, state, '--mb-wr', `${waveRadius.toFixed(1)}px`);
        write(card, state, '--mb-wa', waveAlpha.toFixed(3));
      });

      if (busy && visible) raf = requestAnimationFrame(frame);
    };

    const wake = () => {
      if (raf || !visible) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const cardIndex = (target) => {
      const card = target instanceof Element ? target.closest('.bento__card') : null;
      return card ? cards.indexOf(card) : -1;
    };

    window.addEventListener('pointermove', (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.inside = true;
      wake();
    }, { passive: true });
    window.addEventListener('pointerdown', (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.inside = true;
      pointer.down = cardIndex(e.target);
      wake();
    }, { passive: true });
    const release = () => {
      if (pointer.down < 0) return;
      pointer.down = -1;
      wake();
    };
    window.addEventListener('pointerup', release, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    document.addEventListener('pointerout', (e) => {
      if (e.relatedTarget) return;
      pointer.inside = false;
      pointer.down = -1;
      wake();
    });
    const onScroll = () => {
      dirty = true;
      wake();
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll, { passive: true });

    // Click: a wave of light from the click point, and the card's animations play again
    root.addEventListener('click', (e) => {
      const i = cardIndex(e.target);
      if (i < 0) return;
      if (dirty) measure();
      if (e.detail === 0) {
        const r = cards[i].getBoundingClientRect();
        startWave(r.left + r.width / 2, r.top + r.height / 2, 1.1);
      } else startWave(e.clientX, e.clientY, 1.1);
      // Controls inside a card (switches, buttons, inputs) keep the wave but do not replay the animations
      if (!(e.target instanceof Element && e.target.closest('button, input, a, label'))) replay(cards[i]);
      wake();
    });

    const enter = () => {
      entered = true;
      cells.forEach((cell, order) => {
        cell.style.setProperty('--mb-delay', `${order * STAGGER}ms`);
        cell.dataset.state = 'in';
      });
      if (dirty) measure();
      setTimeout(() => {
        if (bounds) startWave(bounds.left, bounds.top, 1.7);
        wake();
      }, 260);
      // After the intro, later replays should not wait for the stagger delay
      setTimeout(() => cells.forEach((cell) => cell.style.setProperty('--mb-delay', '0ms')),
        cells.length * STAGGER + 2600);
      wake();
    };

    if (motion && 'IntersectionObserver' in window) {
      const gate = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        gate.disconnect();
        enter();
      }, { threshold: 0.15 });
      gate.observe(root);
    } else {
      cells.forEach((cell) => { cell.dataset.state = 'in'; });
    }

    new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) onScroll();
    }).observe(root);

    new ResizeObserver(onScroll).observe(root);
  }

  return { mount, clamp };
})();
