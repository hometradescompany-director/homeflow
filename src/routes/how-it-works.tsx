import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const Route = createFileRoute("/how-it-works")({
  head: () => ({
    meta: [
      { title: "How it works — Hometradesco" },
      {
        name: "description",
        content:
          "From a single room photo to a quoted renovation plan. See how Hometradesco combines AI-assisted concept renders with experienced trades thinking.",
      },
      { property: "og:title", content: "How Hometradesco works" },
      {
        property: "og:description",
        content: "AI concept renders, lifestyle-focused design, and trades-backed planning.",
      },
    ],
  }),
  component: HowItWorks,
});

function HowItWorks() {
  const steps = [
    {
      n: "01",
      title: "Share your space",
      body: "Upload one photo of the room you want to change. Tell us what isn't working — flow, light, storage, the feeling when you walk in.",
    },
    {
      n: "02",
      title: "Receive concept renders",
      body: "Our AI workflow generates concept visuals tuned to your lifestyle, budget range, and the way the room is actually used.",
    },
    {
      n: "03",
      title: "Refine with our team",
      body: "Tell us what to push further. We iterate on the renders and translate the direction into something trades can quote and build.",
    },
    {
      n: "04",
      title: "Plan, quote, build",
      body: "Once the concept feels right, we hand you a structured renovation plan and connect you with vetted trades — backed by our SOPs.",
    },
  ];
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-6 pt-20 pb-12">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">The process</span>
          <h1 className="mt-4 font-serif text-5xl md:text-6xl text-foreground leading-tight">
            From photo to plan, without the overwhelm.
          </h1>
          <p className="mt-6 text-lg text-muted-foreground leading-relaxed">
            Most renovation journeys stall in the gap between &ldquo;I want it to feel different&rdquo; and
            &ldquo;here is what I&apos;m actually building.&rdquo; Hometradesco closes that gap.
          </p>
        </section>
        <section className="mx-auto max-w-4xl px-6 pb-20 space-y-10">
          {steps.map((s) => (
            <div key={s.n} className="grid md:grid-cols-[120px_1fr] gap-6 items-start border-t border-border pt-10">
              <div className="font-serif text-5xl text-primary">{s.n}</div>
              <div>
                <h2 className="font-serif text-3xl text-foreground">{s.title}</h2>
                <p className="mt-3 text-muted-foreground leading-relaxed">{s.body}</p>
              </div>
            </div>
          ))}
        </section>
        <section className="mx-auto max-w-4xl px-6 pb-20 text-center">
          <Link
            to="/start"
            className="inline-flex items-center rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Start your project
          </Link>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
