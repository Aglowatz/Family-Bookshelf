/* The fun things around the bookshelf: sky, friends on the bookcase, a parade on the grass.
   Everything is drawn with emoji, so there are no picture files to load. */
(function () {
  'use strict';
  const el = (cls, emoji, style) => {
    const d = document.createElement('div');
    d.className = 'emo ' + cls;
    d.innerHTML = '<span>' + emoji + '</span>';
    if (style) d.style.cssText = style;
    return d;
  };

  /* Sky: stars, moon, rainbow, clouds, balloons, a rocket and a butterfly. */
  const sky = document.getElementById('sky');
  sky.innerHTML = '<div class="stars a"></div><div class="stars b"></div>';
  sky.appendChild(el('floater moon', '🌙'));
  [[7, 95, -20], [21, 130, -75], [36, 110, -50]].forEach(([top, secs, delay]) =>
    sky.appendChild(el('floater cloud', '☁️', 'top:' + top + '%;animation-duration:' + secs + 's;animation-delay:' + delay + 's')));
  sky.appendChild(el('floater balloon', '🎈'));
  sky.appendChild(el('floater balloon two', '🪁'));
  sky.appendChild(el('floater rocket', '🚀'));
  sky.appendChild(el('floater butterfly', '🦋'));
  [[14, 30, 0], [28, 72, -1], [9, 55, -1.7], [44, 8, -.6], [40, 93, -2.2], [60, 3, -1.2], [66, 96, -.3]].forEach(([top, left, delay]) =>
    sky.appendChild(el('floater spark', '✨', 'top:' + top + '%;left:' + left + '%;animation-delay:' + delay + 's')));

  /* Friends on and around the bookcase. Tap one and it hops. */
  const bookcase = document.getElementById('bookcase');
  const wrap = document.getElementById('case-wrap');
  const sitters = [el('sitter s1', '🦕'), el('sitter s2', '🦄'), el('sitter s3', '📚'), el('sitter s4', '🧸')];
  const peekers = [el('peeker left', '🦖'), el('peeker right', '🦒')];
  sitters.forEach((f) => bookcase.appendChild(f));
  peekers.forEach((f) => wrap.insertBefore(f, bookcase));     // behind the bookcase, so they can hide
  const friends = sitters.concat(peekers);

  /* Parade along the grass. */
  const ground = document.getElementById('ground');
  ground.innerHTML = '<div class="rainbow-arc"></div><div class="hills"></div>';
  const parade = [['🐘', 62, -8], ['🐢', 95, -40], ['🐇', 38, -21], ['🦆', 54, -47], ['🐕', 46, -3], ['🦔', 80, -66]];
  const walkers = parade.map(([emoji, secs, delay]) =>
    el('walker', emoji, 'animation-duration:' + secs + 's;animation-delay:' + delay + 's'));
  [['🌷', 6], ['🍄', 31], ['🌻', 58], ['🌼', 83]].forEach(([emoji, left]) =>
    ground.appendChild(el('walker plant', emoji, 'left:' + left + '%;font-size:clamp(22px,3.4vw,38px)')));
  walkers.forEach((w) => ground.appendChild(w));

  friends.concat(walkers).forEach((f) => {
    f.addEventListener('click', () => {
      const target = f.classList.contains('sitter') ? f : f.firstChild;
      target.classList.remove('hop'); void target.offsetWidth; target.classList.add('hop');
      if (window.Sound) Sound.boing();
      setTimeout(() => target.classList.remove('hop'), 650);
    });
  });
})();
