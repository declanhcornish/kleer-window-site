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

  // Headline county. Google never tells a site what someone searched, so the county comes from
  // (1) a link like ?county=monroe (ads, posts), else (2) the visitor's rough location from their
  // connection. Service area: RADIUS_MI miles around Tecumseh, MI (about an hour's drive: Novi to
  // Toledo, Detroit included). Outside it the HTML default stays (Lenawee County).
  var HOME = [42.0039, -83.9449], RADIUS_MI = 55;
  // County centers from the US Census 2024 Gazetteer: Michigan, plus northern Ohio and Indiana.
  var COUNTIES = [["Allen","IN",41.092,-85.072],["DeKalb","IN",41.397,-85.003],["Elkhart","IN",41.601,-85.864],["Fulton","IN",41.050,-86.265],["Jasper","IN",41.018,-87.119],["Kosciusko","IN",41.244,-85.862],["LaGrange","IN",41.642,-85.428],["Lake","IN",41.472,-87.374],["LaPorte","IN",41.549,-86.745],["Marshall","IN",41.325,-86.269],["Newton","IN",40.962,-87.402],["Noble","IN",41.405,-85.417],["Porter","IN",41.510,-87.071],["Pulaski","IN",41.045,-86.693],["St. Joseph","IN",41.618,-86.288],["Starke","IN",41.284,-86.645],["Steuben","IN",41.643,-85.002],["Whitley","IN",41.136,-85.502],["Alcona","MI",44.658,-83.295],["Alger","MI",46.522,-86.657],["Allegan","MI",42.421,-86.261],["Alpena","MI",44.895,-83.427],["Antrim","MI",45.005,-85.176],["Arenac","MI",44.037,-83.741],["Baraga","MI",46.696,-88.362],["Barry","MI",42.583,-85.315],["Bay","MI",43.700,-83.979],["Benzie","MI",44.637,-86.232],["Berrien","MI",41.791,-86.743],["Branch","MI",41.918,-85.067],["Calhoun","MI",42.243,-85.012],["Cass","MI",41.917,-86.000],["Charlevoix","MI",45.619,-85.544],["Cheboygan","MI",45.476,-84.495],["Chippewa","MI",46.322,-84.521],["Clare","MI",43.991,-84.838],["Clinton","MI",42.950,-84.592],["Crawford","MI",44.680,-84.611],["Delta","MI",45.805,-86.902],["Dickinson","MI",46.013,-87.866],["Eaton","MI",42.590,-84.846],["Emmet","MI",45.590,-84.987],["Genesee","MI",43.021,-83.706],["Gladwin","MI",43.990,-84.390],["Gogebic","MI",46.488,-89.788],["Grand Traverse","MI",44.719,-85.554],["Gratiot","MI",43.292,-84.605],["Hillsdale","MI",41.927,-84.637],["Houghton","MI",46.998,-88.652],["Huron","MI",43.908,-82.857],["Ingham","MI",42.604,-84.374],["Ionia","MI",42.945,-85.074],["Iosco","MI",44.387,-83.380],["Iron","MI",46.170,-88.541],["Isabella","MI",43.645,-84.839],["Jackson","MI",42.248,-84.421],["Kalamazoo","MI",42.246,-85.533],["Kalkaska","MI",44.679,-85.089],["Kent","MI",43.032,-85.547],["Keweenaw","MI",47.367,-88.351],["Lake","MI",43.995,-85.811],["Lapeer","MI",43.089,-83.224],["Leelanau","MI",45.146,-86.052],["Lenawee","MI",41.896,-84.074],["Livingston","MI",42.603,-83.912],["Luce","MI",46.511,-85.518],["Mackinac","MI",46.168,-85.304],["Macomb","MI",42.672,-82.911],["Manistee","MI",44.245,-86.328],["Marquette","MI",46.657,-87.584],["Mason","MI",43.957,-86.443],["Mecosta","MI",43.635,-85.333],["Menominee","MI",45.536,-87.501],["Midland","MI",43.648,-84.379],["Missaukee","MI",44.325,-85.085],["Monroe","MI",41.916,-83.487],["Montcalm","MI",43.313,-85.149],["Montmorency","MI",45.024,-84.130],["Muskegon","MI",43.429,-86.421],["Newaygo","MI",43.563,-85.791],["Oakland","MI",42.660,-83.384],["Oceana","MI",43.604,-86.467],["Ogemaw","MI",44.333,-84.128],["Ontonagon","MI",46.835,-89.277],["Osceola","MI",43.998,-85.322],["Oscoda","MI",44.687,-84.127],["Otsego","MI",45.022,-84.577],["Ottawa","MI",43.055,-86.219],["Presque Isle","MI",45.252,-83.432],["Roscommon","MI",44.340,-84.611],["Saginaw","MI",43.328,-84.055],["St. Clair","MI",42.929,-82.669],["St. Joseph","MI",41.911,-85.523],["Sanilac","MI",43.449,-82.643],["Schoolcraft","MI",46.021,-86.197],["Shiawassee","MI",42.952,-84.146],["Tuscola","MI",43.488,-83.437],["Van Buren","MI",42.282,-86.306],["Washtenaw","MI",42.252,-83.843],["Wayne","MI",42.285,-83.262],["Wexford","MI",44.331,-85.570],["Ashtabula","OH",41.907,-80.746],["Cuyahoga","OH",41.555,-81.605],["Defiance","OH",41.322,-84.486],["Erie","OH",41.394,-82.587],["Fulton","OH",41.597,-84.124],["Geauga","OH",41.499,-81.174],["Hancock","OH",41.000,-83.666],["Henry","OH",41.332,-84.069],["Huron","OH",41.145,-82.595],["Lake","OH",41.778,-81.197],["Lorain","OH",41.439,-82.180],["Lucas","OH",41.682,-83.469],["Mahoning","OH",41.011,-80.770],["Medina","OH",41.116,-81.900],["Ottawa","OH",41.545,-83.013],["Paulding","OH",41.119,-84.582],["Portage","OH",41.169,-81.197],["Putnam","OH",41.025,-84.130],["Sandusky","OH",41.355,-83.143],["Seneca","OH",41.120,-83.128],["Summit","OH",41.122,-81.535],["Trumbull","OH",41.306,-80.770],["Williams","OH",41.565,-84.584],["Wood","OH",41.360,-83.623],["Ashland","WI",46.544,-90.680],["Barron","WI",45.437,-91.853],["Bayfield","WI",46.634,-91.177],["Burnett","WI",45.867,-92.376],["Chippewa","WI",45.069,-91.284],["Door","WI",45.093,-87.049],["Douglas","WI",46.463,-91.892],["Dunn","WI",44.948,-91.898],["Florence","WI",45.872,-88.407],["Forest","WI",45.667,-88.773],["Iron","WI",46.327,-90.261],["Langlade","WI",45.255,-89.067],["Lincoln","WI",45.333,-89.732],["Marathon","WI",44.898,-89.758],["Marinette","WI",45.347,-87.991],["Menominee","WI",44.991,-88.669],["Oconto","WI",44.997,-88.207],["Oneida","WI",45.716,-89.535],["Polk","WI",45.462,-92.447],["Price","WI",45.679,-90.360],["Rusk","WI",45.473,-91.137],["St. Croix","WI",45.029,-92.447],["Sawyer","WI",45.865,-91.147],["Taylor","WI",45.212,-90.505],["Vilas","WI",46.050,-89.501],["Washburn","WI",45.892,-91.796]];
  var countyEl = document.querySelector('.hero-county');
  function miles(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 7917.5 * Math.asin(Math.sqrt(h));
  }
  function showCounty(c) { if (c && countyEl) countyEl.textContent = c[0] + ' County'; }
  function nearestCounty(lat, lon) {
    var best = null, bestMi = Infinity;
    COUNTIES.forEach(function (c) { var m = miles(lat, lon, c[2], c[3]); if (m < bestMi) { bestMi = m; best = c; } });
    return best;
  }
  function countyByName(name) {
    var n = String(name).toLowerCase().replace(/\s*county\s*$/, '').replace(/^st\.?\s+/, 'st. ').trim();
    var hits = COUNTIES.filter(function (c) { return c[0].toLowerCase() === n && miles(HOME[0], HOME[1], c[2], c[3]) <= RADIUS_MI + 5; });
    return hits[0] || null;
  }
  if (countyEl) {
    var fromLink = null;
    try {
      var q = new URLSearchParams(location.search).get('county');
      if (q) { fromLink = q; sessionStorage.setItem('kw-county', q); }
      else fromLink = sessionStorage.getItem('kw-county');
    } catch (e) {}
    var linked = fromLink && countyByName(fromLink);
    if (linked) {
      showCounty(linked);
    } else if (window.fetch) {
      var ctl = window.AbortController ? new AbortController() : null;
      if (ctl) setTimeout(function () { ctl.abort(); }, 2500);
      fetch('https://get.geojs.io/v1/ip/geo.json', ctl ? { signal: ctl.signal } : {})
        .then(function (r) { return r.json(); })
        .then(function (g) {
          var lat = parseFloat(g.latitude), lon = parseFloat(g.longitude);
          if (isNaN(lat) || isNaN(lon) || miles(HOME[0], HOME[1], lat, lon) > RADIUS_MI) return;
          showCounty(nearestCounty(lat, lon));
        })
        .catch(function () {});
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
