(() => {
  const status = document.getElementById('client-info-status');
  const values = Object.fromEntries([...document.querySelectorAll('[data-field]')].map((el) => [el.dataset.field, el]));
  const copyButtons = document.querySelectorAll('[data-copy]');
  const paneButtons = document.querySelectorAll('[data-client-pane]');
  const networkPane = document.querySelector('.client-info-section-network');
  const devicePane = document.querySelector('.client-info-section-device');
  const compactView = window.matchMedia('(max-width: 780px)');
  let activePane = 'network';

  function updatePanes() {
    if (!compactView.matches) {
      networkPane.hidden = false;
      devicePane.hidden = false;
      return;
    }
    networkPane.hidden = activePane !== 'network';
    devicePane.hidden = activePane !== 'device';
  }

  const present = (value, fallback = 'Not available') => {
    if (value === undefined || value === null || value === '') return fallback;
    return String(value);
  };

  function isCopyable(text) {
    return !['Loading…', 'Not available', 'Unavailable', '—'].includes(text);
  }

  function updateOwnerCopyButton() {
    const button = document.querySelector('[data-copy="owner"]');
    button.hidden = ![values.provider.textContent, values.organization.textContent].some(isCopyable);
  }

  function setValue(key, value) {
    const text = present(value);
    if (values[key].textContent !== text) values[key].textContent = text;
    values[key].classList.remove('loading-value');
    const button = document.querySelector(`[data-copy="${key}"]`);
    if (button) button.hidden = !isCopyable(text);
    if (key === 'provider' || key === 'organization') updateOwnerCopyButton();
  }

  function browserName(agent) {
    if (/Edg\//.test(agent)) return 'Microsoft Edge';
    if (/OPR\//.test(agent)) return 'Opera';
    if (/Firefox\//.test(agent)) return 'Firefox';
    if (/CriOS\//.test(agent)) return 'Chrome on iOS';
    if (/Chrome\//.test(agent)) return 'Google Chrome';
    if (/FxiOS\//.test(agent)) return 'Firefox on iOS';
    if (/Safari\//.test(agent)) return 'Safari';
    return navigator.userAgentData?.brands?.map(({ brand }) => brand).filter((brand) => brand !== 'Not_A Brand').join(', ') || 'Unknown browser';
  }

  function operatingSystem(agent) {
    const platform = navigator.userAgentData?.platform;
    if (platform) return platform;
    if (/Windows NT/.test(agent)) return 'Windows';
    if (/Android/.test(agent)) return 'Android';
    if (/iPhone|iPad|iPod/.test(agent)) return 'iOS / iPadOS';
    if (/Mac OS X/.test(agent)) return 'macOS';
    if (/Linux/.test(agent)) return 'Linux';
    return 'Unknown operating system';
  }

  function loadLocalDetails() {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const connectionDetails = connection
      ? [connection.effectiveType, connection.downlink && `${connection.downlink} Mbps`, connection.rtt && `${connection.rtt} ms RTT`, connection.saveData ? 'data saver on' : ''].filter(Boolean).join('\n')
      : 'Not reported by this browser';

    setValue('browser', browserName(navigator.userAgent));
    setValue('operatingSystem', operatingSystem(navigator.userAgent));
    setValue('languages', (navigator.languages || [navigator.language]).filter(Boolean).join(', '));
    setValue('screen', `${screen.width} × ${screen.height} px${window.devicePixelRatio > 1 ? `\n${window.devicePixelRatio}× pixel ratio` : ''}`);
    setValue('viewport', `${window.innerWidth} × ${window.innerHeight} px`);
    setValue('connection', connectionDetails);
  }

  const CLIENT_INFO_API = '/api/client-info';
  const IPWHO_URL = 'https://ipwho.is/';
  const IPAPI_URL = 'https://ipapi.co/json/';
  const V4_URL = 'https://v4.ident.me/';
  const V6_URL = 'https://v6.ident.me/';
  const REQUEST_TIMEOUT = 4000;
  const JSON_BYTE_LIMIT = 8192;
  const TEXT_BYTE_LIMIT = 64;
  const TEXT_LIMIT = 256;

  const fields = {
    ipv4: null, ipv6: null, ipType: null, asn: null, asdot: null, provider: null,
    organization: null, network: null, location: null, timezone: null
  };

  function text(value, limit) {
    if (typeof value !== 'string') {
      return null;
    }
    const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    return clean ? clean.slice(0, limit || TEXT_LIMIT) : null;
  }

  function joinLocation(parts) {
    const clean = parts.map(part => text(part, 60)).filter(Boolean);
    return clean.length ? clean.join(', ') : null;
  }

  // Compare canonical literals so equivalent IPv6 spellings match.
  function normalizeIp(value) {
    if (typeof value !== 'string' || value.length > 45) return null;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
      return value.split('.').every(part => String(Number(part)) === part && Number(part) <= 255) ? value : null;
    }
    if (!value.includes(':') || !/^[0-9a-f:.]+$/i.test(value)) return null;
    try {
      return new URL('https://[' + value + ']/').hostname.slice(1, -1);
    } catch (error) {
      return null;
    }
  }

  function recordIp(ip, active) {
    const key = ip.includes(':') ? 'ipv6' : 'ipv4';
    if (!fields[key]) {
      fields[key] = ip;
    }
    if (active && !fields.ipType) {
      fields.ipType = key === 'ipv6' ? 'IPv6' : 'IPv4';
    }
  }

  function applyAsn(value) {
    const asn = typeof value === 'string' && /^AS\d{1,10}$/i.test(value)
      ? Number(value.slice(2)) : value;
    if (!Number.isInteger(asn) || asn < 1 || asn > 4294967295) {
      return;
    }
    fields.asn = 'AS' + asn;
    fields.asdot = 'AS' + (asn < 65536
      ? String(asn)
      : Math.floor(asn / 65536) + '.' + (asn % 65536));
  }

  async function readCapped(response, limit) {
    const reader = response.body.getReader();
    const bytes = new Uint8Array(limit);
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.byteLength > limit) throw new Error('Response too large');
        bytes.set(value, size);
        size += value.byteLength;
      }
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
    } finally {
      reader.releaseLock();
    }
  }

  async function fetchGuarded(url, kind) {
    // Only the fixed endpoints above can reach this helper.
    const target = new URL(url, window.location.origin).href;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const response = await fetch(target, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: controller.signal
      });
      const wanted = kind === 'json' ? 'application/json' : 'text/plain';
      const mime = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      const limit = kind === 'json' ? JSON_BYTE_LIMIT : TEXT_BYTE_LIMIT;
      if (response.status !== 200 || response.url !== target || mime !== wanted) {
        throw new Error('rejected');
      }
      const length = response.headers.get('Content-Length');
      if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
        throw new Error('oversize');
      }
      const body = await readCapped(response, limit);
      return kind === 'json' ? JSON.parse(body) : body.trim();
    } catch (error) {
      controller.abort();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchPrimary() {
    const data = await fetchGuarded(CLIENT_INFO_API, 'json');
    if (!data || typeof data !== 'object' || data.error) {
      return null;
    }
    const ip = normalizeIp(data.ip);
    if (!ip || (data.asn !== null && !Number.isInteger(data.asn)) ||
        (data.provider !== null && typeof data.provider !== 'string')) return null;
    return { ip, asn: data.asn, provider: text(data.provider) };
  }

  function applyIpwho(data, observed) {
    if (!data || typeof data !== 'object' || data.success !== true) {
      return false;
    }
    const ip = normalizeIp(data.ip);
    if (!ip || (observed && ip !== observed)) {
      return false;
    }
    const link = data.connection && typeof data.connection === 'object' ? data.connection : {};
    recordIp(ip, true);
    if (!fields.asn) {
      applyAsn(link.asn);
    }
    fields.provider = fields.provider || text(link.isp);
    fields.organization = text(link.org);
    fields.network = text(link.domain, 60);
    fields.location = joinLocation([data.city, data.region, data.country]);
    fields.timezone = text(data.timezone && data.timezone.id, 60);
    return true;
  }

  function applyIpapi(data, observed) {
    if (!data || typeof data !== 'object' || data.error) {
      return false;
    }
    const ip = normalizeIp(data.ip);
    if (!ip || (observed && ip !== observed)) {
      return false;
    }
    recordIp(ip, true);
    if (!fields.asn) {
      applyAsn(data.asn);
    }
    fields.organization = text(data.org);
    fields.provider = fields.provider || fields.organization;
    fields.network = text(data.network, 60);
    fields.location = joinLocation([data.city, data.region, data.country_name]);
    fields.timezone = text(data.timezone, 60);
    return true;
  }

  async function enrich(observed) {
    if (!applyIpwho(await fetchGuarded(IPWHO_URL, 'json'), observed)) {
      applyIpapi(await fetchGuarded(IPAPI_URL, 'json'), observed);
    }
    showAvailable();
  }

  // Address only, so a second connection never contributes operator or location.
  async function fillFamily(url, wantIpv6) {
    const ip = normalizeIp(await fetchGuarded(url, 'text'));
    if (ip && ip.includes(':') === wantIpv6) {
      recordIp(ip, false);
      setValue(wantIpv6 ? 'ipv6' : 'ipv4', ip);
    }
  }

  function fillMissing() {
    const jobs = [];
    if (!fields.ipv4) {
      jobs.push(fillFamily(V4_URL, false));
    }
    if (!fields.ipv6) {
      jobs.push(fillFamily(V6_URL, true));
    }
    return Promise.all(jobs);
  }

  function showAvailable() {
    for (const [key, value] of Object.entries(fields)) {
      if (value !== null) setValue(key, value);
    }
  }

  async function loadNetworkDetails() {
    try {
      const primary = await fetchPrimary();
      if (primary) {
        recordIp(primary.ip, true);
        applyAsn(primary.asn);
        fields.provider = primary.provider;
        showAvailable();
        status.textContent = 'Checking additional details…';
        await Promise.all([enrich(primary.ip), fillMissing()]);
      } else {
        await enrich(null);
        await fillMissing();
      }
    } catch (error) {
      // Keep any addresses that a completed request already confirmed.
    }
    const ready = Boolean(fields.ipv4 || fields.ipv6);
    status.textContent = !ready ? 'Network details are unavailable right now.'
      : fields.asn && fields.provider ? 'Network details loaded.' : 'Some network details are unavailable.';
    status.className = 'client-info-status ' + (ready ? 'ready' : 'error');
    for (const [key, value] of Object.entries(fields)) setValue(key, value);
  }

  copyButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      const parent = button.closest('.client-info-row');
      const text = parent.classList.contains('client-info-asn-row')
        ? values[button.dataset.copy].textContent
        : [...parent.querySelectorAll('.client-info-value')]
            .filter(element => isCopyable(element.textContent))
            .flatMap(element => [element.previousElementSibling.textContent, element.textContent])
            .join('\n');
      try {
        if (!window.isSecureContext || !navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied';
        window.setTimeout(() => { button.textContent = 'Copy'; }, 1200);
      } catch (_) {
        const target = values[button.dataset.copy] || parent;
        const range = document.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        status.textContent = 'Copy blocked. Use the copy shortcut or your device menu.';
      }
    });
  });

  paneButtons.forEach((button) => {
    button.addEventListener('click', () => {
      activePane = button.dataset.clientPane;
      paneButtons.forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
      updatePanes();
    });
  });

  compactView.addEventListener('change', updatePanes);
  // A page restored from history may have been opened on a different network.
  window.addEventListener('pageshow', event => {
    if (event.persisted) window.location.reload();
  });

  updatePanes();
  loadLocalDetails();
  loadNetworkDetails();
})();
