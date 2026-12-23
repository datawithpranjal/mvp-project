"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AUTH_UPDATED_EVENT, getAuthToken, getCurrentUser, type AuthUser } from "../lib/auth";
import {
  captureEmail,
  createRazorpayOrder,
  submitManualPremiumPayment,
  validatePremiumCoupon,
  verifyRazorpayPayment
} from "../lib/api";
import type { PremiumCouponQuote } from "../lib/types";
import {
  PREMIUM_ACCESS_UPDATED_EVENT,
  getPremiumAccess,
  isAccessStorageChange,
  refreshPremiumAccessFromServer,
  savePremiumAccess,
  type BillingInterval,
  type PremiumAccessRecord
} from "../lib/premium-access";
import { trackEvent } from "../lib/analytics";
import { sendUsageEvent } from "../lib/usage";
import { AuthForm } from "./auth-form";

interface PremiumUpgradePanelProps {
  title: string;
  description: string;
  onUnlocked?: () => void;
  billingInterval?: BillingInterval;
  onBillingIntervalChange?: (plan: BillingInterval) => void;
}

interface PricingPlan {
  id: BillingInterval;
  label: string;
  amountInr: number;
  cadenceLabel: string;
  compareAtInr?: number;
  badge?: string;
  summary: string;
}

const PRICING_PLANS: PricingPlan[] = [
  {
    id: "yearly",
    label: "Premium Annual",
    amountInr: 999,
    cadenceLabel: "per year",
    compareAtInr: 2499,
    badge: "Best value",
    summary: "Unlock the full scenario library for a full year at the strongest effective price."
  },
  {
    id: "monthly",
    label: "Premium Monthly",
    amountInr: 199,
    cadenceLabel: "per month",
    compareAtInr: 499,
    summary: "A lighter entry point if you want short-term interview prep access."
  }
];

interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailureResponse {
  error?: {
    description?: string;
    reason?: string;
  };
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
  };
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
  handler: (response: RazorpaySuccessResponse) => void;
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: "payment.failed", handler: (response: RazorpayFailureResponse) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

let razorpayScriptPromise: Promise<void> | null = null;

function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Checkout is unavailable in this session. Please refresh and try again."));
  }

  if (window.Razorpay) {
    return Promise.resolve();
  }

  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      razorpayScriptPromise = null;
      reject(new Error("Unable to load Razorpay checkout. Please try again."));
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

// Payment verification belongs to the original session. Its receipt must never
// overwrite another account's local access, even if the user switches tabs.
function isCheckoutOwner(token: string, email: string) {
  return token === getAuthToken() &&
    getCurrentUser()?.email.trim().toLowerCase() === email.trim().toLowerCase();
}

export function PremiumUpgradePanel({
  title,
  description,
  onUnlocked,
  billingInterval,
  onBillingIntervalChange
}: PremiumUpgradePanelProps) {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [premiumAccess, setPremiumAccessState] = useState<PremiumAccessRecord | null>(null);
  const [localPlan, setLocalPlan] = useState<BillingInterval>("yearly");
  const selectedPlan = billingInterval ?? localPlan;
  const [couponCode, setCouponCode] = useState("");
  const [couponQuote, setCouponQuote] = useState<PremiumCouponQuote | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<string | null>(null);
  const [isRazorpayLoading, setIsRazorpayLoading] = useState(false);
  const [accessCheck, setAccessCheck] = useState<"checking" | "ready" | "failed">("checking");
  const [retry, setRetry] = useState(0);
  const checkedSession = useRef<string | null>(null);
  const couponRequest = useRef<symbol | null>(null);
  const orderRequest = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    setCouponCode("");
  }, [currentUser?.id]);

  useLayoutEffect(() => {
    setCouponQuote(null);
    setCouponError(null);
    setIsApplyingCoupon(false);
    setCheckoutError(null);
    setCheckoutSuccess(null);
    return () => {
      couponRequest.current = null;
      orderRequest.current = null;
    };
  }, [selectedPlan, currentUser?.id]);

  useEffect(() => {
    let isActive = true;
    let revision = 0;

    function syncLocalState() {
      if (!isActive) return;
      setCurrentUser(getCurrentUser());
      setPremiumAccessState(getPremiumAccess());
    }

    function syncStateFromServer() {
      const user = getCurrentUser();
      const cachedPremiumAccess = getPremiumAccess();

      if (!isActive) return;
      setCurrentUser(user);
      setPremiumAccessState(cachedPremiumAccess);

      const token = getAuthToken();
      const check = ++revision;
      checkedSession.current = null;
      if (!user || !token) {
        setAccessCheck("ready");
        return;
      }

      setAccessCheck("checking");
      refreshPremiumAccessFromServer(token)
        .then((serverAccess) => {
          if (!isActive || revision !== check || token !== getAuthToken()) return;
          checkedSession.current = token;
          setPremiumAccessState(serverAccess);
          setAccessCheck("ready");
        })
        .catch(() => {
          if (!isActive || revision !== check) return;
          syncLocalState();
          setAccessCheck("failed");
        });
    }

    function onStorage(event: StorageEvent) {
      if (isAccessStorageChange(event)) syncStateFromServer();
    }

    syncStateFromServer();
    window.addEventListener("storage", onStorage);
    window.addEventListener(AUTH_UPDATED_EVENT, syncStateFromServer);
    window.addEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncLocalState);

    return () => {
      isActive = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUTH_UPDATED_EVENT, syncStateFromServer);
      window.removeEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncLocalState);
    };
  }, [retry]);

  function canStartCheckout() {
    return accessCheck === "ready" && !premiumAccess &&
      checkedSession.current !== null && checkedSession.current === getAuthToken();
  }

  const activePlan = useMemo(
    () => PRICING_PLANS.find((plan) => plan.id === selectedPlan) ?? PRICING_PLANS[0],
    [selectedPlan]
  );
  const payableAmount = couponQuote?.final_amount_inr ?? activePlan.amountInr;

  function choosePlan(plan: BillingInterval) {
    if (plan === selectedPlan) return;
    if (onBillingIntervalChange) onBillingIntervalChange(plan);
    else setLocalPlan(plan);
    couponRequest.current = null;
    orderRequest.current = null;
    setIsApplyingCoupon(false);
    setCouponQuote(null);
    setCouponError(null);
    setCheckoutError(null);
    setCheckoutSuccess(null);
  }

  async function applyCoupon() {
    if (!canStartCheckout() || isRazorpayLoading || orderRequest.current) return;
    const token = getAuthToken();
    const normalizedCode = couponCode.trim();
    if (!token) {
      setCouponError("Please sign in again before applying a coupon.");
      return;
    }
    if (!normalizedCode) {
      setCouponError("Enter a coupon code first.");
      return;
    }

    const request = Symbol();
    couponRequest.current = request;
    try {
      setIsApplyingCoupon(true);
      setCouponError(null);
      const quote = await validatePremiumCoupon(token, {
        billing_interval: activePlan.id,
        coupon_code: normalizedCode
      });
      if (couponRequest.current === request) setCouponQuote(quote);
    } catch (error) {
      if (couponRequest.current !== request) return;
      setCouponQuote(null);
      setCouponError(
        error instanceof Error ? error.message : "Unable to apply this coupon."
      );
    } finally {
      if (couponRequest.current === request) {
        couponRequest.current = null;
        setIsApplyingCoupon(false);
      }
    }
  }

  function removeCoupon() {
    if (isRazorpayLoading || orderRequest.current) return;
    setCouponCode("");
    setCouponQuote(null);
    setCouponError(null);
  }

  async function handleRazorpayCheckout() {
    if (!canStartCheckout()) return;
    if (!currentUser || isRazorpayLoading || orderRequest.current || couponRequest.current) {
      return;
    }

    const token = getAuthToken();
    if (!token) {
      setCheckoutError("Please sign in again before unlocking premium access.");
      return;
    }

    if (couponCode.trim() && !couponQuote) {
      setCheckoutError("Apply the coupon before starting checkout.");
      return;
    }

    const request = Symbol();
    orderRequest.current = request;
    try {
      setIsRazorpayLoading(true);
      setCheckoutError(null);
      setCheckoutSuccess(null);

      await captureEmail({
        email: currentUser.email,
        source: `premium-razorpay-${activePlan.id}`,
      });
      if (orderRequest.current !== request || !isCheckoutOwner(token, currentUser.email)) return;

      const order = await createRazorpayOrder(token, {
        billing_interval: activePlan.id,
        coupon_code: couponQuote?.coupon_code ?? undefined
      });

      if (!order.key_id) {
        throw new Error("Razorpay checkout is not configured. Please contact support.");
      }

      await loadRazorpayCheckout();
      if (orderRequest.current !== request || !isCheckoutOwner(token, currentUser.email)) return;

      trackEvent("payment_started", {
        plan: activePlan.id,
        amount_inr: order.final_amount_inr,
        coupon_code: order.coupon_code ?? undefined,
        payment_method: "razorpay"
      });
      sendUsageEvent("checkout_started", {
        metadata: {
          plan: activePlan.id,
          amount_inr: order.final_amount_inr,
          coupon_applied: Boolean(order.coupon_code),
          payment_method: "razorpay"
        }
      });

      await new Promise<void>((resolve, reject) => {
        const checkout = new window.Razorpay!({
          key: order.key_id,
          amount: order.amount,
          currency: order.currency,
          name: "The Data Foundry",
          description: `${order.plan_label} access`,
          order_id: order.order_id,
          prefill: {
            name: currentUser.full_name || currentUser.name,
            email: currentUser.email
          },
          theme: {
            color: "#0f766e"
          },
          modal: {
            ondismiss: () => {
              reject(new Error("Payment cancelled. No charge was completed."));
            }
          },
          handler: async (response) => {
            try {
              const verification = await verifyRazorpayPayment(token, {
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
                billing_interval: activePlan.id,
                amount_inr: order.final_amount_inr,
                coupon_code: order.coupon_code ?? undefined
              });

              const premiumRecord: PremiumAccessRecord = {
                email: verification.email,
                unlockedAt: verification.granted_at,
                expiresAt: verification.expires_at,
                billing_interval: verification.billing_interval,
                amount_inr: verification.final_amount_inr,
                payment_reference: response.razorpay_payment_id,
                plan_label: verification.plan_label,
                payment_method: "razorpay"
              };
              if (!isCheckoutOwner(token, premiumRecord.email)) return resolve();
              savePremiumAccess(premiumRecord);
              let confirmedAccess = premiumRecord;
              try {
                confirmedAccess =
                  (await refreshPremiumAccessFromServer(token)) ?? premiumRecord;
              } catch {
                // The verification response already confirms the grant. The next page load retries status.
              }
              if (!isCheckoutOwner(token, confirmedAccess.email)) return resolve();
              setPremiumAccessState(confirmedAccess);
              setCheckoutSuccess(
                "Payment verified. Premium access is now active on your account."
              );
              onUnlocked?.();
              resolve();
            } catch (error) {
              reject(error);
            }
          }
        });

        checkout.on("payment.failed", (response) => {
          reject(
            new Error(
              response.error?.description ||
                response.error?.reason ||
                "Payment failed. Please try again."
            )
          );
        });

        checkout.open();
      });
    } catch (error) {
      if (orderRequest.current === request) {
        setCheckoutError(
          error instanceof Error
            ? error.message
            : "Unable to complete Razorpay checkout. Please try again."
        );
      }
    } finally {
      if (orderRequest.current === request) orderRequest.current = null;
      setIsRazorpayLoading(false);
    }
  }

  async function handleFreeCouponUnlock() {
    if (!canStartCheckout()) return;
    if (!currentUser || isRazorpayLoading || couponRequest.current) {
      return;
    }

    const token = getAuthToken();
    if (!token) {
      setCheckoutError("Please sign in again before unlocking premium access.");
      return;
    }

    if (!couponQuote || couponQuote.final_amount_inr !== 0) {
      setCheckoutError("Apply a valid 100% coupon before unlocking premium access.");
      return;
    }

    try {
      setIsRazorpayLoading(true);
      setCheckoutError(null);
      setCheckoutSuccess(null);

      const response = await submitManualPremiumPayment(token, {
        plan_label: couponQuote.plan_label,
        billing_interval: activePlan.id,
        amount_inr: 0,
        payment_reference: `COUPON-${couponQuote.coupon_code}-${Date.now()}`,
        coupon_code: couponQuote.coupon_code ?? undefined
      });

      if (!isCheckoutOwner(token, currentUser.email)) return;
      if (!response.unlocked_premium) {
        throw new Error("Coupon unlock is pending review. Please contact support.");
      }

      const premiumRecord: PremiumAccessRecord = {
        email: response.email,
        unlockedAt: response.granted_at ?? new Date().toISOString(),
        expiresAt: response.expires_at ?? new Date().toISOString(),
        billing_interval: response.billing_interval,
        amount_inr: response.final_amount_inr,
        payment_reference: response.coupon_code ?? "COUPON",
        plan_label: response.plan_label,
        payment_method: "coupon"
      };
      if (!isCheckoutOwner(token, premiumRecord.email)) return;
      savePremiumAccess(premiumRecord);
      let confirmedAccess = premiumRecord;
      try {
        confirmedAccess = (await refreshPremiumAccessFromServer(token)) ?? premiumRecord;
      } catch {
        // The coupon response already confirms the grant. The next page load retries status.
      }
      if (!isCheckoutOwner(token, confirmedAccess.email)) return;
      setPremiumAccessState(confirmedAccess);
      setCheckoutSuccess("Coupon applied. Premium access is active.");
      onUnlocked?.();
    } catch (error) {
      if (!isCheckoutOwner(token, currentUser.email)) return;
      setCheckoutError(
        error instanceof Error
          ? error.message
          : "Unable to unlock premium with this coupon. Please try again."
      );
    } finally {
      setIsRazorpayLoading(false);
    }
  }

  if (!currentUser && accessCheck === "checking") {
    return <p role="status">{activePlan.label} · ₹{activePlan.amountInr}</p>;
  }

  if (!currentUser) {
    return (
      <AuthForm
        title="Continue to Premium"
        description={billingInterval
          ? `${activePlan.label} costs ₹${activePlan.amountInr} ${activePlan.cadenceLabel}. Sign in or create your account to continue. Existing members keep their access.`
          : "Sign in or create your account, then choose your plan. Existing members keep their access."}
      />
    );
  }

  if (premiumAccess && accessCheck !== "checking") {
    const isFreshActivation = Boolean(checkoutSuccess);

    return (
      <div
        className={`relative overflow-hidden rounded-[2rem] border p-6 sm:p-8 ${
          isFreshActivation
            ? "border-amber-300/40 bg-gradient-to-br from-amber-300/15 via-slate-950/70 to-teal-300/10 shadow-[0_0_42px_rgba(251,191,36,0.12)]"
            : "border-amber-300/25 bg-gradient-to-br from-amber-300/10 via-slate-950/60 to-slate-950/30"
        }`}
        role={isFreshActivation ? "status" : undefined}
        aria-live={isFreshActivation ? "polite" : undefined}
      >
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-amber-300/10 blur-3xl" />

        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-amber-200/40 bg-amber-300/15 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.15)]">
                <PremiumSuccessIcon />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-200">
                  Premium active
                </p>
                <h3 className="mt-2 text-2xl font-semibold text-slate-50 sm:text-3xl">
                  {isFreshActivation
                    ? "Payment successful — everything is unlocked."
                    : "Your Premium access is active."}
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
                  {checkoutSuccess ??
                    `Welcome back. Your ${premiumAccess.plan_label} access is linked to ${currentUser.email} and follows your account across devices.`}
                </p>
              </div>
            </div>
            <span className="rounded-full border border-amber-200/35 bg-amber-300/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-amber-100">
              {premiumAccess.billing_interval} member
            </span>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <PremiumDetail label="Plan" value={premiumAccess.plan_label} />
            <PremiumDetail label="Valid until" value={formatTimestamp(premiumAccess.expiresAt)} />
            <PremiumDetail label="Account" value={currentUser.email} />
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/roadmap"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-amber-200"
            >
              Start the Core Practice Path
              <span aria-hidden="true">→</span>
            </Link>
            <Link
              href="/labs"
              className="inline-flex items-center justify-center rounded-full border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-amber-300/40 hover:text-amber-100"
            >
              Explore all practice
            </Link>
          </div>

          <p className="mt-5 text-xs leading-5 text-slate-500">
            Payment reference: {premiumAccess.payment_reference}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="panel rounded-3xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold text-slate-50" aria-live="polite">
            {billingInterval ? <>{activePlan.label} · ₹{activePlan.amountInr}</> : title}
          </h3>
          {!billingInterval && <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">{description}</p>}
          {accessCheck === "checking" && (
            <p className="mt-2 text-sm text-slate-300" role="status">
              Checking existing access. You can switch plans while you wait.
            </p>
          )}
          {accessCheck === "failed" && (
            <div className="mt-2 text-sm">
              <p role="alert">We couldn’t confirm your access. Checkout is paused.</p>
              <button
                type="button"
                className="mt-2 py-2 font-semibold text-teal-200 underline"
                onClick={() => {
                  setAccessCheck("checking");
                  setRetry((attempt) => attempt + 1);
                }}
              >
                Retry access check
              </button>
            </div>
          )}
        </div>
        <div className="min-w-0 break-words rounded-2xl border border-slate-700 bg-slate-950/40 px-4 py-3 text-sm text-slate-300">
          Signed in as <span className="font-semibold text-slate-50">{currentUser.email}</span>
        </div>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-4">
          <div className={billingInterval ? "grid grid-cols-2 gap-2" : "grid gap-4 md:grid-cols-2"}>
            {PRICING_PLANS.map((plan) => (
              <button
                key={plan.id}
                type="button"
                onClick={() => choosePlan(plan.id)}
                aria-pressed={selectedPlan === plan.id}
                className={`rounded-3xl border text-left transition ${billingInterval ? "p-3" : "p-5"} ${
                  selectedPlan === plan.id
                    ? "border-amber-300/50 bg-amber-300/10 shadow-glow"
                    : "border-slate-700 bg-slate-950/30 hover:border-amber-300/30"
                }`}
              >
                {billingInterval ? (
                  <span className="block text-center text-sm font-semibold text-slate-50">
                    {plan.id === "monthly" ? "Monthly" : "Yearly"}
                    <span className="block text-lg">₹{plan.amountInr}</span>
                  </span>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">
                          {plan.label}
                        </p>
                        <div className="mt-3 flex flex-wrap items-end gap-3">
                          <span className="text-3xl font-semibold text-slate-50">
                            Rs {plan.amountInr}
                          </span>
                          <span className="pb-1 text-sm text-slate-400">{plan.cadenceLabel}</span>
                        </div>
                        {plan.compareAtInr ? (
                          <p className="mt-2 text-sm text-slate-500">
                            <span className="line-through">Rs {plan.compareAtInr}</span> before launch
                          </p>
                        ) : null}
                      </div>
                      {plan.badge ? (
                        <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-100">
                          {plan.badge}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-4 text-sm leading-6 text-slate-300">{plan.summary}</p>
                  </>
                )}
              </button>
            ))}
          </div>

          <div className={`rounded-3xl border border-slate-700 bg-slate-950/35 p-5 ${billingInterval ? "hidden lg:block" : ""}`}>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              What happens next
            </p>
            <div className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
              <p>1. Pick a plan.</p>
              <p>2. Pay securely with Razorpay using UPI, cards, wallets, or net banking.</p>
              <p>3. Premium access unlocks after payment signature verification.</p>
            </div>
          </div>
        </div>

        {accessCheck === "ready" && (
          <div className="min-w-0 rounded-[2rem] border border-slate-700 bg-slate-950/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Secure Checkout
                </p>
                <h4 className="mt-2 text-2xl font-semibold text-slate-50">{activePlan.label}</h4>
              </div>
              <span className="rounded-full border border-sky-300/20 bg-sky-300/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-100">
                Razorpay + UPI
              </span>
            </div>

            <div className="mt-5 rounded-3xl border border-slate-700 bg-slate-950/35 p-4">
              <label
                htmlFor="premium-coupon-code"
                className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400"
              >
                Have a coupon?
              </label>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                <input
                  id="premium-coupon-code"
                  type="text"
                  value={couponCode}
                  disabled={isRazorpayLoading}
                  onChange={(event) => {
                    if (isRazorpayLoading || orderRequest.current) return;
                    couponRequest.current = null;
                    setIsApplyingCoupon(false);
                    setCouponCode(event.target.value);
                    setCouponQuote(null);
                    setCouponError(null);
                  }}
                  placeholder="Enter coupon code"
                  autoComplete="off"
                  className="min-w-0 flex-1 rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm uppercase text-slate-100 outline-none transition focus:border-amber-300/40 disabled:opacity-60"
                />
                {couponQuote ? (
                  <button
                    type="button"
                    onClick={removeCoupon}
                    disabled={isRazorpayLoading}
                    className="rounded-full border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-rose-300/40 disabled:opacity-60"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={applyCoupon}
                    disabled={isApplyingCoupon || isRazorpayLoading}
                    className="rounded-full border border-amber-300/35 bg-amber-300/10 px-5 py-3 text-sm font-semibold text-amber-100 transition hover:bg-amber-300/20 disabled:cursor-wait disabled:opacity-60"
                  >
                    {isApplyingCoupon ? "Applying..." : "Apply coupon"}
                  </button>
                )}
              </div>
              {couponQuote ? (
                <div className="mt-3 rounded-2xl border border-teal-300/20 bg-teal-300/10 px-4 py-3">
                  <p className="text-sm font-semibold text-teal-100">
                    {couponQuote.discount_label} applied
                  </p>
                  <p className="mt-1 text-xs leading-5 text-teal-100/80">
                    {couponQuote.coupon_description}
                  </p>
                </div>
              ) : null}
              {couponError ? (
                <p className="mt-3 text-sm text-rose-200">{couponError}</p>
              ) : null}
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-700 bg-slate-950/50 px-4 py-4">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Payable</p>
                <div className="mt-2 flex flex-wrap items-baseline gap-2">
                  <p className="text-xl font-semibold text-slate-50">Rs {payableAmount}</p>
                  {couponQuote ? (
                    <p className="text-sm text-slate-500 line-through">
                      Rs {couponQuote.original_amount_inr}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-700 bg-slate-950/50 px-4 py-4">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Activation</p>
                <p className="mt-2 text-sm font-semibold text-slate-50">Instant after verification</p>
              </div>
            </div>

            <button
              type="button"
              onClick={payableAmount === 0 ? handleFreeCouponUnlock : handleRazorpayCheckout}
              disabled={isRazorpayLoading || isApplyingCoupon}
              className="mt-5 w-full rounded-full bg-teal-300 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-teal-200 disabled:cursor-not-allowed disabled:bg-teal-100"
            >
              {isRazorpayLoading
                ? payableAmount === 0
                  ? "Unlocking access..."
                  : "Opening Razorpay..."
                : payableAmount === 0
                  ? "Unlock premium with coupon"
                  : `Pay Rs ${payableAmount} securely`}
            </button>

            <p className="mt-3 text-center text-xs leading-5 text-slate-500">
              Razorpay supports UPI, cards, wallets, and net banking. Premium access unlocks only
              after the payment signature and amount are verified.
            </p>

            {checkoutError ? (
              <div className="mt-4 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                {checkoutError}
              </div>
            ) : null}

            {checkoutSuccess ? (
              <div className="mt-4 rounded-2xl border border-teal-300/20 bg-teal-300/10 px-4 py-3 text-sm text-teal-100">
                {checkoutSuccess}
              </div>
            ) : null}

          </div>
        )}
      </div>
    </div>
  );
}

function PremiumDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-amber-200/15 bg-slate-950/35 px-4 py-4">
      <p className="text-xs uppercase tracking-[0.18em] text-amber-200/65">{label}</p>
      <p className="mt-2 break-words text-sm font-semibold text-slate-100">{value}</p>
    </div>
  );
}

function PremiumSuccessIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true">
      <path
        d="m7 12.5 3.1 3.1L17.5 8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
