/** The payment rails: catalog, routers and adapters (docs/RAILS.md). */
export * from "./types.js";
export * from "./catalog.js";
export { routeExecution, apiCovers } from "./router.js";
export { routeBank, activeConsent } from "./bank-router.js";
export * from "./reconcile.js";
export * from "./rules.js";
export * from "./ai-tool.js";
export * from "./adapters/api-push.js";
export * from "./adapters/android-ussd.js";
export * from "./adapters/guided-handoff.js";
export * from "./adapters/open-banking.js";
