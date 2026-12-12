// Address map for the booking and quote forms.
// Suggestions come from Photon (OpenStreetMap), the exact spot from the US Census address
// lookup, and the photos from USDA NAIP, with USGS photos underneath as a backup.
// Everything here is optional: if any service is down, the form still works as plain text.
(function () {
  var STATES = { Michigan: 'MI', Ohio: 'OH', Illinois: 'IL', Iowa: 'IA' };
  var AREA = { w: -96.7, s: 36.9, e: -80.4, n: 48.4 };
  var HOME = { lat: 41.9, lng: -84.03 };
  var leafletReady;

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletReady) return leafletReady;
    leafletReady = new Promise(function (ok, fail) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'assets/vendor/leaflet.css';
      document.head.appendChild(css);
      var js = document.createElement('script');
      js.src = 'assets/vendor/leaflet.js';
      js.onload = ok;
      js.onerror = function () { leafletReady = null; fail(new Error('map')); };
      document.head.appendChild(js);
    });
    return leafletReady;
  }

  function getJson(url, opts) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    opts = opts || {};
    if (ctl) opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error('lookup');
      return r.json();
    }).finally(function () { clearTimeout(timer); });
  }

  function inArea(lat, lng) { return lat > AREA.s && lat < AREA.n && lng > AREA.w && lng < AREA.e; }

  function photon(q, layer, limit) {
    return getJson('https://photon.komoot.io/api/?lang=en&limit=' + limit + '&layer=' + layer +
      '&lat=' + HOME.lat + '&lon=' + HOME.lng + '&zoom=9&location_bias_scale=0.2' +
      '&bbox=' + [AREA.w, AREA.s, AREA.e, AREA.n].join(',') + '&q=' + encodeURIComponent(q))
      .then(function (d) {
        return (d.features || []).map(function (f) {
          var p = f.properties, c = f.geometry.coordinates;
          return { number: p.housenumber || '', street: p.street || (layer === 'street' ? p.name : '') || '', city: p.city || p.town || p.village || p.district || '',
            zip: String(p.postcode || '').slice(0, 5), state: STATES[p.state] || String(p.state || ''), lat: c[1], lng: c[0] };
        }).filter(function (a) { return Object.keys(STATES).some(function (k) { return STATES[k] === a.state; }); });
      });
  }

  // The Census lookup has no cross-origin headers, so it is loaded as a script with a callback.
  var jsonpId = 0;
  function census(text) {
    return new Promise(function (ok, fail) {
      var name = 'kwCensus' + (++jsonpId);
      var s = document.createElement('script');
      var timer = setTimeout(function () { end(); fail(new Error('timeout')); }, 9000);
      function end() {
        clearTimeout(timer);
        s.remove();
        window[name] = function () {};
      }
      window[name] = function (d) {
        end();
        ok(((d.result && d.result.addressMatches) || []).map(function (m) {
          var a = m.addressComponents;
          return { lat: m.coordinates.y, lng: m.coordinates.x, state: a.state, zip: a.zip, city: a.city };
        }));
      };
      s.onerror = function () { end(); fail(new Error('census')); };
      s.src = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=jsonp&callback=' + name +
        '&address=' + encodeURIComponent(text);
      document.head.appendChild(s);
    });
  }

  // Newest sharp photo that covers the spot. Prefers the 1 foot photos when they are recent.
  function photoFor(lat, lng) {
    return getJson('https://planetarycomputer.microsoft.com/api/stac/v1/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collections: ['naip'], intersects: { type: 'Point', coordinates: [lng, lat] }, limit: 4,
        sortby: [{ field: 'datetime', direction: 'desc' }] })
    }).then(function (d) {
      var f = d.features || [];
      if (!f.length) return null;
      var newest = new Date(f[0].properties.datetime).getTime();
      var sharp = f.filter(function (i) { return i.properties.gsd < 0.5 && newest - new Date(i.properties.datetime).getTime() < 4 * 365 * 86400000; })[0];
      return (sharp || f[0]).id;
    });
  }

  function norm(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '')
      .replace(/\b(north|south|east|west)\b/g, function (w) { return w.charAt(0); })
      .replace(/\b(street|st|road|rd|avenue|ave|highway|hwy|drive|dr|lane|ln|court|ct|boulevard|blvd|place|pl|circle|cir|parkway|pkwy|way|trail|trl)\b/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  function attach(form) {
    var input = form.address, grid = form.querySelector('.grid');
    var id = form.id;

    // ---- Markup ----
    var list = document.createElement('ul');
    list.className = 'addr-list';
    list.id = id + '-addresses';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    var holder = document.createElement('div');
    holder.className = 'addr-holder';
    input.parentNode.insertBefore(holder, input);
    holder.appendChild(input);
    holder.appendChild(list);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', list.id);
    input.placeholder = 'Start typing your address';

    var box = document.createElement('div');
    box.className = 'full house';
    box.innerHTML = '<div class="house-map" role="application" aria-label="Map of your address"></div>' +
      '<div class="house-bar"><p class="house-msg" role="status"></p>' +
      '<div class="house-btns" hidden><button type="button" class="btn house-yes">Yes, this is my house</button>' +
      '<button type="button" class="link house-skip">Skip the map</button></div></div>';
    grid.insertBefore(box, form.zip.closest('label').nextSibling);
    var mapEl = box.querySelector('.house-map'), msg = box.querySelector('.house-msg');
    var btns = box.querySelector('.house-btns'), yes = box.querySelector('.house-yes'), skip = box.querySelector('.house-skip');

    // ---- State ----
    var map = null, pin = null, photo = null, outline = null;
    var spot = null, state = '', status = 'idle'; // idle, looking, ask, yes, skipped, missing
    var run = 0, lastKey = '';

    function say(text, tone) { msg.textContent = text; box.setAttribute('data-tone', tone || ''); }
    function setStatus(s) {
      status = s;
      btns.hidden = s !== 'ask' && s !== 'missing';
      yes.hidden = s !== 'ask';
    }

    function start() {
      if (map) return Promise.resolve();
      return loadLeaflet().then(function () {
        if (map) return;
        map = L.map(mapEl, { scrollWheelZoom: false, maxZoom: 20, minZoom: 4, zoomSnap: 0.25, zoomDelta: 1 });
        map.attributionControl.setPrefix(false);
        L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', {
          maxNativeZoom: 16, maxZoom: 20, attribution: 'Photos: USDA, USGS. Addresses: US Census, &copy; OpenStreetMap'
        }).addTo(map);
        area(false);
        map.on('click', function (e) { if (status !== 'idle' && status !== 'looking') place(e.latlng.lat, e.latlng.lng, true); });
        getJson('assets/states.json').then(function (d) {
          outline = L.geoJSON(d, { interactive: false, style: { color: '#eef0f2', weight: 1.5, fillOpacity: 0.06 } }).addTo(map);
          if (spot) outline.remove();
        }).catch(function () {});
        if (status === 'idle') say('Enter your address and we\'ll zoom in on your house.');
      });
    }

    function area(fly) {
      var b = [[37.2, -96.4], [47.8, -80.7]];
      if (fly) map.flyToBounds(b, { duration: 0.8 }); else map.fitBounds(b);
    }

    function place(lat, lng, moved) {
      spot = { lat: lat, lng: lng };
      if (!pin) {
        pin = L.marker([lat, lng], {
          draggable: true, keyboard: true, title: 'Your house', alt: 'Your house',
          icon: L.divIcon({ className: 'house-pin', iconSize: [34, 44], iconAnchor: [17, 43],
            html: '<svg viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43S2 27 2 16.5a15 15 0 0 1 30 0C32 27 17 43 17 43Z"/><circle cx="17" cy="16.5" r="5.5"/></svg>' })
        }).addTo(map);
        pin.on('dragend', function () { var p = pin.getLatLng(); place(p.lat, p.lng, true); });
      } else pin.setLatLng([lat, lng]);
      if (outline) outline.remove();
      setStatus('ask');
      if (moved) say('Pin moved. Is it on your house now?', 'ask');
    }

    function sharpen(lat, lng, mine) {
      photoFor(lat, lng).then(function (item) {
        if (!item || mine !== run) return;
        if (photo) photo.remove();
        photo = L.tileLayer('https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@2x.png?collection=naip&item=' +
          encodeURIComponent(item) + '&assets=image&asset_bidx=image%7C1%2C2%2C3', { minZoom: 16, maxNativeZoom: 19, maxZoom: 20 }).addTo(map);
      }).catch(function () {});
    }

    function forget() {
      spot = null;
      state = '';
      if (pin) { pin.remove(); pin = null; }
      if (photo) { photo.remove(); photo = null; }
    }

    function key() { return [input.value, form.city.value, form.zip.value].map(function (v) { return v.trim().toLowerCase(); }).join('|'); }

    // Finds the typed or picked address and zooms to it. rough: street position to fall back on.
    function locate(rough) {
      var addr = input.value.trim(), city = form.city.value.trim(), zip = form.zip.value.trim().slice(0, 5);
      if (!/^\d+\w*\s+\S/.test(addr) || !city || !/^\d{5}$/.test(zip)) return;
      if (key() === lastKey) return;
      lastKey = key();
      var mine = ++run;
      forget();
      if (rough) state = rough.state;
      setStatus('looking');
      say('Finding your house...');
      var num = addr.match(/^\d+/)[0], street = norm(addr.replace(/^\d+\w*\s+/, ''));
      var house = photon(addr + ', ' + city + ' ' + zip, 'house', 5).then(function (r) {
        return r.filter(function (a) { return a.number === num && a.zip === zip && norm(a.street) === street; })[0] || null;
      }).catch(function () { return null; });
      var block = census(addr + ', ' + city + ', ' + (state ? state + ' ' : '') + zip).then(function (r) {
        return r.filter(function (a) { return inArea(a.lat, a.lng) && /^(MI|OH|IL|IA)$/.test(a.state); })[0] || null;
      }).catch(function () { return null; });
      Promise.all([start(), house, block]).then(function (r) {
        if (mine !== run) return;
        // A mapped building beats the Census spot, which sits on the street out front.
        var hit = r[1] || r[2];
        if (hit) {
          state = hit.state;
          place(hit.lat, hit.lng);
          map.flyTo([hit.lat, hit.lng], mapEl.clientWidth < 500 ? 18 : 19, { duration: 1.6 });
          sharpen(hit.lat, hit.lng, mine);
          say(r[1] ? 'Is the pin on your house? If not, tap your roof to move it.' : 'Almost there. Tap your roof to put the pin right on your house.', 'ask');
          return;
        }
        setStatus('missing');
        var near = rough ? Promise.resolve([rough]) : photon(city + ' ' + zip, 'city', 1).catch(function () { return []; });
        return near.then(function (n) {
          if (mine !== run) return;
          if (n[0]) {
            map.flyTo([n[0].lat, n[0].lng], rough ? 17 : 14, { duration: 1.2 });
            sharpen(n[0].lat, n[0].lng, mine);
            if (!state) state = n[0].state;
            say('We couldn\'t find that exact house. Check the address, or tap your house on the map.', 'ask');
          } else {
            setStatus('skipped');
            area(true);
            say('We couldn\'t find that address on the map. Check it for typos. You can still send the form.');
          }
        });
      }).catch(function () {
        if (mine !== run) return;
        setStatus('skipped');
        box.hidden = true;
      });
    }

    yes.addEventListener('click', function () {
      setStatus('yes');
      say('Got it. We have your exact house.', 'good');
    });
    skip.addEventListener('click', function () {
      var st = state;
      forget();
      state = st;
      setStatus('skipped');
      say('No problem. We\'ll go by the address you typed.');
    });

    // ---- Suggestions ----
    var items = [], active = -1, timer = null, asked = 0;
    function closeList() { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    function show(found) {
      items = found;
      list.innerHTML = '';
      found.forEach(function (a, i) {
        var li = document.createElement('li');
        li.id = list.id + '-' + i;
        li.setAttribute('role', 'option');
        var b = document.createElement('b'), s = document.createElement('span');
        b.textContent = a.line;
        s.textContent = a.city + ', ' + a.state + ' ' + a.zip;
        li.appendChild(b);
        li.appendChild(s);
        li.addEventListener('mousedown', function (e) { e.preventDefault(); });
        li.addEventListener('click', function (e) { e.preventDefault(); choose(i); });
        list.appendChild(li);
      });
      active = -1;
      list.hidden = !found.length;
      input.setAttribute('aria-expanded', found.length ? 'true' : 'false');
    }
    function choose(i) {
      var a = items[i];
      clearTimeout(timer);
      asked++;
      input.value = a.line;
      form.city.value = a.city;
      if (a.zip) form.zip.value = a.zip;
      closeList();
      if (!a.zip) { form.zip.value = ''; form.zip.focus(); return; }
      locate(a);
    }
    function suggest() {
      var m = input.value.trim().match(/^(\d+\w*)\s+(.{3,})$/);
      if (!m) { closeList(); return; }
      var mine = ++asked;
      photon(m[2], 'street', 10).then(function (found) {
        if (mine !== asked || document.activeElement !== input) return;
        var seen = {};
        show(found.filter(function (a) {
          var k = [a.street, a.city, a.zip].join('|');
          if (!a.street || !a.city || seen[k]) return false;
          seen[k] = 1;
          a.line = m[1] + ' ' + a.street;
          return true;
        }).slice(0, 5));
      }).catch(closeList);
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(suggest, 250); });
    input.addEventListener('keydown', function (e) {
      if (list.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        [].forEach.call(list.children, function (li, i) { li.setAttribute('aria-selected', i === active ? 'true' : 'false'); });
        input.setAttribute('aria-activedescendant', list.id + '-' + active);
      } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeList(); }
    });
    input.addEventListener('blur', function () { asked++; clearTimeout(timer); closeList(); });

    ['address', 'city', 'zip'].forEach(function (k) {
      form[k].addEventListener('input', function () {
        // A pin for the old address must never go out with a new one.
        if (status !== 'idle' && key() !== lastKey) {
          run++;
          lastKey = '';
          forget();
          setStatus('idle');
          say('Enter your address and we\'ll zoom in on your house.');
        }
      });
      form[k].addEventListener('change', function () { locate(); });
    });

    // Only load the map once the form is actually on screen.
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (en) {
        if (!en.some(function (x) { return x.isIntersecting; })) return;
        io.disconnect();
        start().then(function () { map.invalidateSize(); locate(); }).catch(function () { box.hidden = true; });
      }, { rootMargin: '200px' });
      io.observe(box);
    }

    form.addEventListener('reset', function () {
      run++; lastKey = ''; forget(); setStatus('idle');
      if (map) { map.stop(); area(false); if (outline) outline.addTo(map); }
      say('Enter your address and we\'ll zoom in on your house.');
    });

    return {
      // Text to show when the customer still has to answer the map, or ''.
      problem: function () {
        if (status !== 'ask') return '';
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return 'Check the map: tap "Yes, this is my house", or skip the map.';
      },
      // Adds what we know to the request. The position only goes out once confirmed.
      fill: function (body) {
        if (state) body.state = state;
        if (status === 'yes' && spot) { body.lat = spot.lat.toFixed(6); body.lng = spot.lng.toFixed(6); }
      }
    };
  }

  window.KleerAddressMap = { attach: attach };
})();
