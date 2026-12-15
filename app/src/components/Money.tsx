import { formatCedis, type Pesewas } from "../../../src/money.js";

/** A GH₵ amount with fixed-width digits; masked when balances are hidden. */
export function Money({
  amount,
  hidden = false,
  signed = false,
  className = "",
}: {
  amount: Pesewas;
  hidden?: boolean;
  /** Show "+" on money coming in. */
  signed?: boolean;
  className?: string;
}) {
  if (hidden) {
    return (
      <span className={`money ${className}`} aria-label="Amount hidden">
        GH₵ ••••••
      </span>
    );
  }
  const text = formatCedis(amount);
  return <span className={`money ${className}`}>{signed && amount > 0 ? `+${text}` : text}</span>;
}
