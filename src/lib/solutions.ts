import raw from "./solutions.json";

/**
 * The public solution pages, in one place.
 *
 * Each entry is a page a shop owner might land on from a search: inventory,
 * the till, sales, expenses, customer credit and reports. The copy in
 * `solutions.json` is written per page — a different argument, different
 * examples and a different "what it does not do" line — because six pages that
 * repeat the same paragraph with a swapped noun are doorway pages, and Google
 * treats them as such.
 *
 * The same file is read by `scripts/prerender-solutions.mjs` at build time, so
 * the static HTML a crawler receives and the page React renders cannot drift.
 */

export type SolutionSection = {
  heading: string;
  body: string;
  points: string[];
};

export type Solution = {
  slug: string;
  navLabel: string;
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  h1: string;
  lead: string;
  keywords: string[];
  sections: SolutionSection[];
  honest: string;
  related: string[];
};

export const SOLUTIONS: readonly Solution[] = (raw as { pages: Solution[] }).pages;

export function findSolution(slug: string | undefined): Solution | undefined {
  if (!slug) return undefined;
  return SOLUTIONS.find((solution) => solution.slug === slug);
}

export function solutionPath(slug: string): string {
  return `/solutions/${slug}`;
}
