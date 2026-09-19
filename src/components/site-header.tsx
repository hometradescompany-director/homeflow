import { Link } from "@tanstack/react-router";

export function SiteHeader() {
  return (
    <header className="border-b border-border/60 bg-background/80 backdrop-blur sticky top-0 z-40">
      <div className="mx-auto max-w-6xl px-6 h-16 flex items-center justify-between">
        <Link to="/" className="font-serif text-2xl tracking-tight text-foreground">
          Hometradesco
        </Link>
        <nav className="hidden md:flex items-center gap-8 text-sm text-muted-foreground">
          <Link to="/how-it-works" className="hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>
            How it works
          </Link>
          <a href="/#trade-partners" className="hover:text-foreground transition-colors">
            For trades
          </a>
          <Link to="/about" className="hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>
            About
          </Link>
          <Link to="/home" className="hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>
            Home twin
          </Link>
          <Link
            to="/start"
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Start a project
          </Link>
        </nav>
        <Link to="/start" className="md:hidden inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
          Start
        </Link>
      </div>
    </header>
  );
}
