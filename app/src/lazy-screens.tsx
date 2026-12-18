/**
 * Screens most people don't open on every visit, loaded only when needed, so the first
 * download is smaller (the PRD's low-data users). Home, the assistant, Activity, offline
 * drafts and onboarding stay in the first download, so they work without a connection.
 *
 * After the first screen is shown, the rest are fetched quietly in the background, unless
 * low-data mode is on: then each screen is fetched only when it's opened.
 */

import { Component, createElement, lazy, type ComponentType, type ReactNode } from "react";

type Loader = () => Promise<unknown>;
const loaders: Loader[] = [];
const resets: (() => void)[] = [];

/**
 * React.lazy for a named export. The loader is remembered so it can be fetched ahead, and the
 * lazy component can be made afresh: React keeps a failed download forever, so "Try again"
 * after a dropped connection needs a new one.
 */
function screen<P extends object>(load: () => Promise<Record<string, unknown>>, name: string): ComponentType<P> {
  const make = () => lazy(() => load().then((m) => ({ default: m[name] as ComponentType<P> })));
  let current = make();
  loaders.push(load);
  resets.push(() => {
    current = make();
  });
  const Screen = (props: P) => createElement(current, props);
  Screen.displayName = name;
  return Screen;
}

type Of<T> = T extends ComponentType<infer P> ? P : never;
type M = typeof import("./components/automation/AutomationScreen") &
  typeof import("./components/NotificationsScreen") &
  typeof import("./components/insights/InsightsScreen") &
  typeof import("./components/safety/SafetyScreen") &
  typeof import("./components/agent/AgentScreen") &
  typeof import("./components/business/BusinessScreen") &
  typeof import("./components/scan/ScanScreen") &
  typeof import("./components/TransactionDetailScreen") &
  typeof import("./components/recipients/RecipientsScreen") &
  typeof import("./components/accounts/AccountsScreen") &
  typeof import("./components/bills/BillsScreen") &
  typeof import("./components/cash/CashScreen") &
  typeof import("./components/activity/PaymentDetailScreen") &
  typeof import("./components/profile/ProfileScreen");

export const AutomationScreen = screen<Of<M["AutomationScreen"]>>(() => import("./components/automation/AutomationScreen"), "AutomationScreen");
export const NotificationsScreen = screen<Of<M["NotificationsScreen"]>>(() => import("./components/NotificationsScreen"), "NotificationsScreen");
export const InsightsScreen = screen<Of<M["InsightsScreen"]>>(() => import("./components/insights/InsightsScreen"), "InsightsScreen");
export const SafetyScreen = screen<Of<M["SafetyScreen"]>>(() => import("./components/safety/SafetyScreen"), "SafetyScreen");
export const AgentScreen = screen<Of<M["AgentScreen"]>>(() => import("./components/agent/AgentScreen"), "AgentScreen");
export const BusinessScreen = screen<Of<M["BusinessScreen"]>>(() => import("./components/business/BusinessScreen"), "BusinessScreen");
export const ScanScreen = screen<Of<M["ScanScreen"]>>(() => import("./components/scan/ScanScreen"), "ScanScreen");
export const TransactionDetailScreen = screen<Of<M["TransactionDetailScreen"]>>(() => import("./components/TransactionDetailScreen"), "TransactionDetailScreen");
export const RecipientsScreen = screen<Of<M["RecipientsScreen"]>>(() => import("./components/recipients/RecipientsScreen"), "RecipientsScreen");
export const AccountsScreen = screen<Of<M["AccountsScreen"]>>(() => import("./components/accounts/AccountsScreen"), "AccountsScreen");
export const BillsScreen = screen<Of<M["BillsScreen"]>>(() => import("./components/bills/BillsScreen"), "BillsScreen");
export const CashScreen = screen<Of<M["CashScreen"]>>(() => import("./components/cash/CashScreen"), "CashScreen");
export const PaymentDetailScreen = screen<Of<M["PaymentDetailScreen"]>>(() => import("./components/activity/PaymentDetailScreen"), "PaymentDetailScreen");
export const ProfileScreen = screen<Of<M["ProfileScreen"]>>(() => import("./components/profile/ProfileScreen"), "ProfileScreen");

/** Fetch every screen in the background, one after another. Failures are ignored (offline). */
export async function prefetchScreens(): Promise<void> {
  for (const load of loaders) await load().catch(() => undefined);
}

/** Shown for a moment while a screen downloads. */
export function ScreenLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-muted">
      {label}
    </div>
  );
}

/**
 * If a screen can't be downloaded (no connection the first time it's opened), say so plainly
 * and offer to try again, instead of a blank page.
 */
export class ScreenLoadBoundary extends Component<
  { message: string; retry: string; onBack: () => void; back: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-base">{this.props.message}</p>
        <div className="flex gap-3">
          <button type="button" className="min-h-12 rounded-2xl border border-line px-5 text-base font-medium" onClick={this.props.onBack}>
            {this.props.back}
          </button>
          <button
            type="button"
            className="min-h-12 rounded-2xl bg-brand px-5 text-base font-medium text-hero-text hover:opacity-90 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
            onClick={() => {
              resets.forEach((reset) => reset());
              this.setState({ failed: false });
            }}
          >
            {this.props.retry}
          </button>
        </div>
      </div>
    );
  }
}
