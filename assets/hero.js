(function () {
  // Hype reel cut from free Pexels footage (Pexels license, commercial use OK): window cleaning videos
  // 29476413, 29830196, 40886152, 40906300, 6196256, 6196265, 6196266; playground video 856731;
  // window photo 13137129 (glass cut out so the camera pushes through to the playground).
  var SRC_LARGE = 'assets/media/hero-hype-720.mp4';
  var SRC_SMALL = 'assets/media/hero-hype-540.mp4';

  var video = document.getElementById('hero-video');
  var toggle = document.getElementById('video-toggle');
  var saveData = navigator.connection && navigator.connection.saveData;

  // The footage is a slow ambient loop, so it plays even with reduced motion on.
  // The pause button covers anyone who wants it still.
  if (video && !saveData) {
    video.src = window.innerWidth > 900 ? SRC_LARGE : SRC_SMALL;
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
    if (toggle) {
      toggle.hidden = false;
      toggle.addEventListener('click', function () {
        if (video.paused) video.play(); else video.pause();
      });
      video.addEventListener('play', function () { toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-label', 'Pause background video'); });
      video.addEventListener('pause', function () { toggle.setAttribute('aria-pressed', 'true'); toggle.setAttribute('aria-label', 'Play background video'); });
    }
  }

  // Privacy-friendly visit count: one ping per browser session, referring site name only, no cookies.
  try {
    if (window.KLEER_BOOKING_URL && !sessionStorage.getItem('kw-v')) {
      sessionStorage.setItem('kw-v', '1');
      var ref = '';
      try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
      if (ref === location.hostname) ref = '';
      var payload = JSON.stringify({ type: 'visit', ref: ref });
      if (!navigator.sendBeacon || !navigator.sendBeacon(window.KLEER_BOOKING_URL, new Blob([payload], { type: 'text/plain' }))) {
        fetch(window.KLEER_BOOKING_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload, keepalive: true }).catch(function () {});
      }
    }
  } catch (e) {}

  // Section titles get wiped into view by a squeegee pass as they scroll in.
  if ('IntersectionObserver' in window) {
    document.documentElement.classList.add('js-swipe');
    var titles = document.querySelectorAll('.swipe-in');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var t = e.target.querySelector('.swipe-in');
        if (t) t.classList.add('in');
        io.unobserve(e.target);
      });
    }, { threshold: 0.6 });
    titles.forEach(function (el) { io.observe(el.parentElement); });
  }

  // Solid nav once the hero is scrolled past.
  var nav = document.getElementById('nav');
  var hero = document.querySelector('.hero');
  if (nav && hero && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      nav.classList.toggle('solid', !entries[0].isIntersecting);
    }, { rootMargin: '-64px 0px 0px 0px' }).observe(hero);
  }
})();
