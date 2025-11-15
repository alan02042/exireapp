import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl p-6 text-center">
      <h1 className="text-xl font-medium">Venture not found</h1>
      <p className="text-muted-foreground mt-2">
        The link may be broken, or this venture was removed.
      </p>
      <Link href="/ventures" className="mt-4 inline-block underline">
        Back to Ventures
      </Link>
    </main>
  );
}
