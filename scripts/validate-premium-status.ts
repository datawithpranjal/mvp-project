import assert from "node:assert/strict";
import { clearCurrentUser, saveAuthSession } from "../frontend/lib/auth";
import { getPremiumAccess, refreshPremiumAccessFromServer as refresh, savePremiumAccess } from "../frontend/lib/premium-access";

const storage = new Map<string, string>();
const events = new EventTarget();
Object.defineProperty(globalThis, "window", { value: {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  },
  dispatchEvent: events.dispatchEvent.bind(events)
} });

const now = new Date().toISOString();
const later = new Date(Date.now() + 3600000).toISOString();
function login(id: string) {
  return saveAuthSession({
    token: id, token_type: "bearer", expires_at: later,
    user: { id, email: id + "@example.invalid", full_name: "Fixture", role: "Engineer",
      experience_level: "Senior", created_at: now, updated_at: now }
  });
}

const requests: Array<(body: unknown, status?: number) => void> = [];
globalThis.fetch = async (_url, init) => {
  assert.equal(init?.cache, "no-store");
  return new Promise<Response>((resolve) => {
    requests.push((body, status = 200) => resolve(Response.json(body, { status })));
  });
};

async function main() {
  const { email } = login("alpha");
  const inactive = { email, unlocked_premium: false };
  const active = { email, unlocked_premium: true, plan_label: "Monthly", billing_interval: "monthly",
    granted_at: now, expires_at: later, payment_reference: "pay_fixture", amount_inr: 199 };
  const a = refresh("alpha");
  const b = refresh("alpha");
  assert.equal(a, b);
  assert.equal(requests.length, 1);
  requests.shift()!(inactive);
  assert.deepEqual(await Promise.all([a, b]), [null, null]);

  const next = refresh("alpha");
  assert.notEqual(a, next);
  requests.shift()!(active);
  const grant = await next;
  assert.ok(grant);
  assert.deepEqual(getPremiumAccess(), grant);
  for (const [response, code] of [[{}, 503], [{}, 401], [{ email }, 200],
    [{ ...active, expires_at: "invalid" }, 200], [{ ...inactive, email: "other@example.invalid" }, 200]] as const) {
    const retry = refresh("alpha");
    requests.shift()!(response, code);
    await assert.rejects(retry);
    assert.deepEqual(getPremiumAccess(), grant);
  }

  const prePayment = refresh("alpha");
  savePremiumAccess({ ...grant, payment_reference: "pay_verified" });
  const postPayment = refresh("alpha");
  assert.equal(requests.length, 2);
  requests.shift()!(inactive);
  await assert.rejects(prePayment);
  assert.equal(getPremiumAccess()?.payment_reference, "pay_verified");
  assert.equal(refresh("alpha"), postPayment);
  requests.shift()!({ ...active, payment_reference: "pay_verified" });
  await postPayment;

  const old = refresh("alpha");
  const beta = login("beta");
  const current = refresh("beta");
  await assert.rejects(refresh("alpha"));
  requests.pop()!({ ...active, email: beta.email, billing_interval: "yearly", amount_inr: 999 });
  assert.equal((await current)?.amount_inr, 999);
  requests.shift()!(inactive);
  await assert.rejects(old);
  assert.equal(getPremiumAccess()?.email, beta.email);

  const revoked = refresh("beta");
  requests.shift()!({ ...inactive, email: beta.email });
  assert.equal(await revoked, null);
  assert.equal(getPremiumAccess(), null);
  const pending = refresh("beta");
  clearCurrentUser();
  requests.shift()!({ ...active, email: beta.email });
  await assert.rejects(pending);
  login("beta");
  assert.equal(getPremiumAccess(), null);
  assert.equal(requests.length, 0);
  console.log("Premium status passed: shared pending read, fresh checks, failures, grant changes, payment race, switch, revocation and logout.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
