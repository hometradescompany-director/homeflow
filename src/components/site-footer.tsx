import { Link } from "@tanstack/react-router";

const tradePilotMailto =
  "mailto:hello@hometradesco.com?subject=Founding%20Trade%20Partner%20Pilot&body=Business%3A%0ATrade%3A%0ATeam%20size%3A%0AWhere%20the%20quote%20process%20gets%20stuck%3A%0A";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60 mt-24">
      <div className="mx-auto max-w-6xl px-6 py-12 grid gap-8 md:grid-cols-3">
        <div>
          <div className="font-serif text-2xl text-foreground">Hometradesco</div>
          <p className="mt-2 text-sm text-muted-foreground max-w-xs">
            Designing homes that finally feel right. Better flow. Better living.
          </p>
        </div>
        <div className="text-sm">
          <div className="font-medium text-foreground mb-3">Explore</div>
          <ul className="space-y-2 text-muted-foreground">
            <li><Link to="/how-it-works" className="hover:text-foreground">How it works</Link></li>
            <li><a href="/#trade-partners" className="hover:text-foreground">For trades</a></li>
            <li><Link to="/about" className="hover:text-foreground">About</Link></li>
            <li><Link to="/start" className="hover:text-foreground">Start a project</Link></li>
          </ul>
        </div>
        <div className="text-sm">
          <div className="font-medium text-foreground mb-3">Contact</div>
          <ul className="space-y-2 text-muted-foreground">
            <li><a href="mailto:hello@hometradesco.com" className="hover:text-foreground">hello@hometradesco.com</a></li>
            <li><a href={tradePilotMailto} className="hover:text-foreground">Founding trade partner pilot</a></li>
            <li>Residential design &amp; renovation</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border/60">
        <div className="mx-auto max-w-6xl px-6 py-4 text-xs text-muted-foreground">
          © {new Date().getFullYear()} Hometradesco. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
