// src/components/layout/Footer.tsx
export function Footer() {
  return (
    <footer className="border-t">
      <div
        className="
          container mx-auto max-w-7xl px-4
          h-10 sm:h-auto            /* compact height on mobile */
          py-0 sm:py-6              /* remove mobile padding */
          flex items-center
          justify-center sm:justify-between
          gap-2
        "
      >
        <p className="text-xs sm:text-sm text-muted-foreground text-center sm:text-left leading-none">
          &copy; {new Date().getFullYear()} Exire. All rights reserved.
        </p>

        {/* keep legal links for >= sm so the line stays centered on mobile */}
        <nav aria-label="Legal" className="hidden sm:flex items-center gap-3 text-sm text-muted-foreground">
          <a href="/terms" className="hover:text-primary transition-colors">Terms of Service</a>
          <span className="opacity-50">|</span>
          <a href="/privacy" className="hover:text-primary transition-colors">Privacy Policy</a>
        </nav>
      </div>
    </footer>
  );
}
