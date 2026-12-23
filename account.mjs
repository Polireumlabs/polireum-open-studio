// The private Node process owns the session. OTP codes and refresh tokens never enter project files.
const bridge = "https://polireum.dev/api/public/desktop";
function problem(message, status = 400) {
  return Object.assign(Error(message), { status });
}
export function accountClient({
  request = fetch,
  vault,
  offline = false,
} = {}) {
  let config,
    session,
    pendingEmail,
    remembered = false;
  let serial = Promise.resolve();
  async function json(url, headers = {}, body) {
    if (offline) throw problem("Offline preview", 503);
    let res, data;
    try {
      res = await request(url, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(60000),
      });
      const raw = await res.text();
      if (raw.length > 3000000) throw Error();
      data = raw ? JSON.parse(raw) : {};
    } catch {
      throw problem("Connection lost. Check your internet connection.", 502);
    }
    if (!res.ok) {
      if (res.status === 429)
        throw problem("Too many attempts. Wait a minute and try again.", 429);
      if (res.status >= 500)
        throw problem("Polireum is unavailable. Try again shortly.", 502);
      if (url === bridge && res.status === 401)
        throw problem("Please sign in again.", 401);
      if (url === bridge)
        throw problem(
          typeof data.error === "string" ? data.error : "Check your request.",
          res.status,
        );
      throw problem(
        url.endsWith("/otp")
          ? "Could not send a code. Check your email address."
          : "Invalid or expired code. Request another one.",
        400,
      );
    }
    return data;
  }
  async function auth(path, body, access) {
    const headers = { apikey: config.publishableKey };
    if (access) headers.Authorization = "Bearer " + access;
    return json(
      config.authUrl.replace(/\/+$/, "") + "/auth/v1/" + path,
      headers,
      body,
    );
  }
  async function accept(next, remember) {
    if (!next.access_token || !next.refresh_token || !next.user?.email)
      throw problem("Sign-in was not completed.");
    session = {
      access: next.access_token,
      refresh: next.refresh_token,
      email: next.user.email,
      expires: Date.now() + (Number(next.expires_in) || 3600) * 1000,
    };
    remembered = false;
    if (vault) {
      try {
        if (remember) {
          await vault.write(session.refresh);
          remembered = true;
        } else await vault.clear();
      } catch {
        await vault.clear().catch(() => {});
      }
    }
  }
  async function renew(token) {
    try {
      await accept(
        await auth("token?grant_type=refresh_token", { refresh_token: token }),
        remembered,
      );
    } catch (e) {
      if (e.status === 400) {
        session = null;
        remembered = false;
        await vault?.clear();
        throw problem("Please sign in again.", 401);
      }
      throw e;
    }
  }
  const summary = () => ({
    email: session?.email || "",
    remembered,
    canSave: !!vault,
  });
  async function route(data) {
    if (!data || typeof data !== "object") throw problem("Invalid input.");
    if (data.action === "logout") {
      const old = session;
      session = null;
      remembered = false;
      pendingEmail = null;
      await vault?.clear();
      if (old) await auth("logout?scope=local", {}, old.access).catch(() => {});
      return summary();
    }
    if (!config) {
      const c = await json(bridge);
      if (
        c.version !== 1 ||
        !Array.isArray(c.models) ||
        !c.models.length ||
        !/^https:\/\/[a-z0-9.-]+\/?$/i.test(c.authUrl) ||
        !c.publishableKey
      )
        throw problem("Account service unavailable.", 503);
      config = c;
      if (vault) {
        const saved = await vault.read().catch(() => null);
        if (saved) {
          remembered = true;
          try {
            await renew(saved);
          } catch (e) {
            if (e.status !== 401) {
              config = null;
              throw e;
            }
          }
        }
      }
    }
    if (data.action === "init") return { ...summary(), models: config.models };
    if (data.action === "send" && !session) {
      const email = String(data.email || "")
        .trim()
        .toLowerCase();
      if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
        throw problem("Enter a valid email address.");
      await auth("otp", { email, create_user: true });
      pendingEmail = email;
      return { sent: true };
    }
    if (data.action === "verify" && !session) {
      if (!pendingEmail || !/^\d{6,8}$/.test(data.code))
        throw problem("Enter the verification code from your email.");
      const next = await auth("verify", {
        type: "email",
        email: pendingEmail,
        token: String(data.code),
      });
      pendingEmail = null;
      await accept(next, data.remember === true);
      return summary();
    }
    if (!["overview", "start", "quote", "poll"].includes(data.action))
      throw problem("Unknown request.");
    if (!session) throw problem("Sign in to use your credits.", 401);
    if (session.expires < Date.now() + 90000) await renew(session.refresh);
    try {
      return await json(
        bridge,
        { Authorization: "Bearer " + session.access },
        data,
      );
    } catch (e) {
      if (e.status === 401) {
        session = null;
        remembered = false;
        await vault?.clear();
      }
      throw e;
    }
  }
  // In particular, don't race two rotations of a single-use refresh token.
  return (data) => {
    const op = serial.then(() => route(data));
    serial = op.catch(() => {});
    return op;
  };
}
