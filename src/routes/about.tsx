import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — Hometradesco" },
      {
        name: "description",
        content:
          "Hometradesco is building a residential experience and spatial intelligence platform — combining AI visualization with trades-backed renovation planning.",
      },
      { property: "og:title", content: "About Hometradesco" },
      {
        property: "og:description",
        content:
          "A residential experience and spatial intelligence platform — not just a quoting app or rendering service.",
      },
    ],
  }),
  component: About,
});

function About() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-3xl px-6 pt-20 pb-16">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">About</span>
          <h1 className="mt-4 font-serif text-5xl md:text-6xl text-foreground leading-tight">
            Houses turned into spaces that work with life.
          </h1>
          <div className="mt-10 space-y-6 text-lg text-muted-foreground leading-relaxed">
            <p>
              Hometradesco isn&apos;t a rendering studio. We&apos;re not Pixar, and we&apos;re not a
              traditional CAD visualization shop. We&apos;re building something new: a residential
              experience and spatial intelligence platform for the people who actually live in the
              homes we&apos;re reshaping.
            </p>
            <p>
              We sit at the intersection of AI rendering, modular trades workflows, and the
              everyday reality of homeownership. Renovation should feel less like a leap of faith
              and more like a thoughtful conversation about how you want to live.
            </p>
            <p>
              Long term, the platform combines client intake, AI-assisted visualization,
              educational renovation planning, interactive quoting, SOP-backed trade workflows, and
              property lifecycle management — all under one roof.
            </p>
          </div>
          <div className="mt-12">
            <Link
              to="/start"
              className="inline-flex items-center rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Start a project
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
