const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// Formats integer cents for display: 1234 → "$12.34".
export function formatCents(cents: number): string {
  return formatter.format(cents / 100);
}
