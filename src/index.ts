/**
 * Core library entry point.
 *
 * Core principle: voice replaces navigation, not authentication.
 * This codebase never requests, stores or transmits financial PINs, passwords or OTPs.
 */
export const CORE_PRINCIPLE = "Voice replaces navigation, not authentication.";

export * from "./money.js";
export * from "./phone.js";
export * from "./lifecycle.js";
export * from "./intent.js";
export * from "./provider/types.js";
export * from "./provider/mock.js";
export * from "./provider/demo-data.js";
export * from "./balances.js";
export * from "./routing.js";
export * from "./risk.js";
export * from "./dispute.js";
export * from "./automation.js";
export * from "./agent.js";
