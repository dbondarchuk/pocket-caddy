import Link from "next/link";

export default function NotFound() {
  return (
    <main className="not-found">
      <p className="eyebrow">404</p>
      <h1>That page is not in the guides.</h1>
      <p>The link may be out of date. Start from Getting started instead.</p>
      <Link className="button button-primary" href="/docs/getting-started">
        Open the guides
      </Link>
    </main>
  );
}
