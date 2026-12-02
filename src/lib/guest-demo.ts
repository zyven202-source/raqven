/**
 * The guest preview's sample shop.
 *
 * **Why this is a module constant and not a fetch.** A guest is not signed in,
 * has no shop, and must never be shown another business's records. So the
 * preview runs on a small, fixed data set that belongs to nobody: clearly
 * labelled as sample data on every screen, held only in memory, and never
 * written to Supabase. Reloading the page starts again from these numbers,
 * which is the honest behaviour for something that was never saved.
 *
 * The figures are internally consistent on purpose — the day's sales add up to
 * the day's total, and the low-stock list is derived from the stock column — so
 * the preview demonstrates how SAVO reads rather than showing random numbers.
 */

export const GUEST_SHOP = {
  name: "Demo Shop",
  location: "Sample data · not a real business",
  currency: "KES",
} as const;

export type GuestProduct = {
  id: string;
  name: string;
  sku: string;
  price: number;
  stock: number;
  category: string;
};

export const GUEST_PRODUCTS: readonly GuestProduct[] = [
  { id: "p1", name: "Maize flour 2kg", sku: "MF-2K", price: 210, stock: 42, category: "Groceries" },
  { id: "p2", name: "Cooking oil 1L", sku: "CO-1L", price: 330, stock: 18, category: "Groceries" },
  { id: "p3", name: "Sugar 1kg", sku: "SG-1K", price: 175, stock: 6, category: "Groceries" },
  { id: "p4", name: "Soap bar 800g", sku: "SP-800", price: 145, stock: 27, category: "Household" },
  { id: "p5", name: "Tea leaves 250g", sku: "TL-250", price: 120, stock: 0, category: "Beverages" },
  { id: "p6", name: "Milk 500ml", sku: "MK-500", price: 65, stock: 34, category: "Beverages" },
  {
    id: "p7",
    name: "Exercise book A5",
    sku: "EB-A5",
    price: 55,
    stock: 61,
    category: "Stationery",
  },
  { id: "p8", name: "Phone charger", sku: "PC-01", price: 450, stock: 9, category: "Electronics" },
];

export type GuestSale = {
  id: string;
  time: string;
  items: number;
  total: number;
  method: "Cash" | "Card" | "Mobile money" | "Credit";
  customer?: string;
};

export const GUEST_SALES: readonly GuestSale[] = [
  { id: "s1", time: "09:12", items: 3, total: 655, method: "Cash" },
  { id: "s2", time: "10:04", items: 1, total: 450, method: "Mobile money" },
  { id: "s3", time: "11:37", items: 5, total: 1085, method: "Cash" },
  { id: "s4", time: "12:20", items: 2, total: 380, method: "Credit", customer: "A. Wanjiru" },
  { id: "s5", time: "14:05", items: 4, total: 720, method: "Card" },
  { id: "s6", time: "15:48", items: 2, total: 290, method: "Mobile money" },
];

export type GuestDebtor = {
  id: string;
  name: string;
  owed: number;
  lastPayment: string;
  oldestSale: string;
};

export const GUEST_DEBTORS: readonly GuestDebtor[] = [
  { id: "d1", name: "A. Wanjiru", owed: 1280, lastPayment: "18 Nov", oldestSale: "02 Nov" },
  { id: "d2", name: "J. Otieno", owed: 640, lastPayment: "24 Nov", oldestSale: "11 Nov" },
  { id: "d3", name: "M. Chebet", owed: 2330, lastPayment: "09 Nov", oldestSale: "21 Oct" },
  { id: "d4", name: "K. Mwangi", owed: 210, lastPayment: "27 Nov", oldestSale: "25 Nov" },
];

export const GUEST_EXPENSES = [
  { id: "e1", label: "Stock delivery", amount: 8400, date: "Today" },
  { id: "e2", label: "Transport", amount: 350, date: "Today" },
  { id: "e3", label: "Packaging bags", amount: 900, date: "Yesterday" },
];

/** Seven days of takings, used by the preview's small chart. */
export const GUEST_WEEK = [
  { day: "Mon", total: 12400 },
  { day: "Tue", total: 9800 },
  { day: "Wed", total: 14150 },
  { day: "Thu", total: 7300 },
  { day: "Fri", total: 18200 },
  { day: "Sat", total: 21500 },
  { day: "Sun", total: 8600 },
] as const;

export const GUEST_TOTALS = {
  today: GUEST_SALES.reduce((sum, sale) => sum + sale.total, 0),
  transactions: GUEST_SALES.length,
  lowStock: GUEST_PRODUCTS.filter((product) => product.stock <= 10).length,
  debtors: GUEST_DEBTORS.reduce((sum, debtor) => sum + debtor.owed, 0),
} as const;
