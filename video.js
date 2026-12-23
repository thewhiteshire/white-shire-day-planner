// 12 Dec 2026 (V28c): "Watch how it works" video in a popup, same as the Quick Finder. The video only downloads when tapped
// and is never stored offline (sw.js leaves /assets/videos/ alone).
(function () {
  var btn = document.getElementById('howVideoBtn'), pop = document.getElementById('videoPop'),
      player = document.getElementById('videoPlayer'), close = document.getElementById('videoClose');
  if (!btn || !pop || !player || !close) return;
  // V41 (23 Dec 2026): reserve the button's space from first paint
  // (visibility, not display) so unhiding it cannot move the hero photo
  // and shift the page. It stays unfocusable until the video exists.
  fetch('/assets/videos/how-it-works.mp4', { method: 'HEAD', cache: 'no-store' })
    .then(function (r) { if (r.ok && /video/.test(r.headers.get('content-type') || '')) { btn.classList.remove('is-reserved'); btn.removeAttribute('aria-hidden'); btn.removeAttribute('tabindex'); } })
    .catch(function () {});
  function open() {
    if (!player.getAttribute('src')) player.src = '/assets/videos/how-it-works.mp4';
    pop.hidden = false; close.focus();
    var p = player.play(); if (p && p.catch) p.catch(function () {});
  }
  function shut() { player.pause(); pop.hidden = true; btn.focus(); }
  btn.addEventListener('click', open);
  close.addEventListener('click', shut);
  pop.addEventListener('click', function (e) { if (e.target === pop) shut(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !pop.hidden) shut(); });
})();
