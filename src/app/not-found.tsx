import Link from "next/link";

export const metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-4 py-24 text-center">
      <p className="text-sm font-semibold text-primary">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-3 text-muted-foreground">The page may have moved or no longer exists.</p>
      <form action="/search" className="mt-6 flex w-full max-w-sm gap-2">
        <label htmlFor="nf-q" className="sr-only">
          Search
        </label>
        <input id="nf-q" name="q" placeholder="Search products and guides" className="h-10 flex-1 rounded-lg border px-3 text-sm" />
        <button className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">Search</button>
      </form>
      <div className="mt-6 flex gap-4 text-sm">
        <Link href="/" className="text-primary hover:underline">
          Home
        </Link>
        <Link href="/categories" className="text-primary hover:underline">
          Categories
        </Link>
        <Link href="/guides" className="text-primary hover:underline">
          Buying guides
        </Link>
      </div>
    </div>
  );
}
