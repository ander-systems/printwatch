// Bambu Cloud: Anmeldung (Passwort → E-Mail-Code oder 2FA), Geräteliste, Zugang zum Cloud-MQTT.
// Inoffizielle Schnittstelle, so wie sie Bambu Studio und Home-Assistant-Integrationen nutzen.
// Das Passwort wird nie gespeichert – nur das Token (gilt ca. 3 Monate).

const HOSTS = {
  global: { api: 'https://api.bambulab.com', web: 'https://bambulab.com', mqtt: 'us.mqtt.bambulab.com' },
  china: { api: 'https://api.bambulab.cn', web: 'https://bambulab.cn', mqtt: 'cn.mqtt.bambulab.com' },
};
export const regionOf = (r) => (r === 'china' ? 'china' : 'global');
export const mqttHost = (region) => HOSTS[regionOf(region)].mqtt;

export class CloudError extends Error {}

/** u_<id> aus dem Token (JWT) lesen */
export function usernameFromToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    const name = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).username;
    return typeof name === 'string' && /^u_\d+$/.test(name) ? name : null;
  } catch { return null; }
}

export function cloudApi({ region = 'global', fetchFn = fetch, version = '0' } = {}) {
  const h = HOSTS[regionOf(region)];
  const headers = {
    'User-Agent': `printwatch/${version}`,
    'X-BBL-Client-Name': 'printwatch',
    'X-BBL-Client-Type': 'homeautomation',
    'X-BBL-Client-Version': '01.00.00.00',
    'X-BBL-Language': 'en-US',
    accept: 'application/json',
    'Content-Type': 'application/json',
  };

  async function call(url, { body, token, extra = {} } = {}) {
    let r;
    try {
      r = await fetchFn(url, {
        method: body ? 'POST' : 'GET',
        headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new CloudError('Bambu Cloud not reachable – is the server online?');
    }
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
    if ((r.status === 403 || r.status === 429) && /cloudflare/i.test(text)) throw new CloudError('Bambu Cloud blocked the request (Cloudflare). Try again in a few minutes.');
    if (r.status === 401) throw new CloudError('Bambu login expired – sign in again.');
    return { r, json, text };
  }

  return {
    region: regionOf(region),

    /** → { token } oder { next: 'code' } (Code per E-Mail verschickt) oder { next: 'tfa', tfaKey } */
    async login(account, password) {
      const { r, json, text } = await call(`${h.api}/v1/user-service/user/login`, { body: { account, password, apiError: '' } });
      if (json?.accessToken) return { token: json.accessToken };
      if (json?.loginType === 'verifyCode') { await this.sendCode(account); return { next: 'code' }; }
      if (json?.loginType === 'tfa' && json.tfaKey) return { next: 'tfa', tfaKey: json.tfaKey };
      if (r.status === 400 || /incorrect password/i.test(text)) throw new CloudError('Wrong email or password.');
      throw new CloudError(`Bambu Cloud answered with ${r.status}.`);
    },

    async sendCode(account) {
      const { r } = await call(`${h.api}/v1/user-service/user/sendemail/code`, { body: { email: account, type: 'codeLogin' } });
      if (!r.ok) throw new CloudError('Bambu Cloud could not send the code – try again.');
    },

    async verifyCode(account, code) {
      const { r, json } = await call(`${h.api}/v1/user-service/user/login`, { body: { account, code: String(code).trim() } });
      if (r.ok && json?.accessToken) return { token: json.accessToken };
      if (json?.code === 1) { await this.sendCode(account).catch(() => {}); throw new CloudError('Code expired – a new one is on its way.'); }
      if (json?.code === 2 || r.status === 400) throw new CloudError('Wrong code.');
      throw new CloudError(`Bambu Cloud answered with ${r.status}.`);
    },

    async verifyTfa(tfaKey, code) {
      const csrf = await call(`${h.web}/api/csrf`);
      const csrfToken = cookie(csrf.r, 'bbl_csrf_token');
      if (!csrfToken) throw new CloudError('Bambu Cloud did not start the 2FA step – try again.');
      const { r } = await call(`${h.web}/api/sign-in/tfa`, {
        body: { tfaKey, tfaCode: String(code).trim() },
        extra: { 'x-bbl-csrf-token': csrfToken, Cookie: `bbl_csrf_token=${csrfToken}` },
      });
      const token = cookie(r, 'token');
      if (token) return { token };
      throw new CloudError(r.status === 400 ? 'Wrong code.' : `Bambu Cloud answered with ${r.status}.`);
    },

    async username(token) {
      const fromJwt = usernameFromToken(token);
      if (fromJwt) return fromJwt;
      const { json } = await call(`${h.api}/v1/design-user-service/my/preference`, { token });
      if (json?.uid == null) throw new CloudError('Could not read the Bambu user id.');
      return `u_${json.uid}`;
    },

    /** gebundene Drucker des Kontos */
    async devices(token) {
      const { r, json } = await call(`${h.api}/v1/iot-service/api/user/bind`, { token });
      if (!r.ok || !Array.isArray(json?.devices)) throw new CloudError(`Could not load printers (${r.status}).`);
      return json.devices.map((d) => ({
        serial: String(d.dev_id ?? ''),
        name: String(d.name ?? d.dev_id ?? ''),
        model: String(d.dev_product_name ?? d.dev_model_name ?? ''),
        online: Boolean(d.online),
        status: d.print_status ?? null,
        accessCode: typeof d.dev_access_code === 'string' ? d.dev_access_code : null,
      })).filter((d) => d.serial);
    },
  };
}

function cookie(res, name) {
  const all = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') ?? ''];
  for (const line of all) {
    const m = new RegExp(`(?:^|[;,]\\s*)${name}=([^;]+)`).exec(line);
    if (m) return m[1];
  }
  return null;
}
