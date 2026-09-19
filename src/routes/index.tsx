import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import heroRoom from "@/assets/hero-room.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Hometradesco — Designing homes that finally feel right" },
      {
        name: "description",
        content:
          "AI-assisted residential design and renovation planning. Upload a photo of your space and see thoughtful concept renders built around the way you actually live.",
      },
      { property: "og:title", content: "Hometradesco — Designing homes that finally feel right" },
      {
        property: "og:description",
        content:
          "Upload a photo of your space and see AI-assisted concept renders built around the way you actually live.",
      },
      { property: "og:image", content: heroRoom },
    ],
  }),
  component: Index,
});

const tradePilotMailto =
  "mailto:hello@hometradesco.com?subject=Founding%20Trade%20Partner%20Pilot&body=Business%3A%0ATrade%3A%0ATeam%20size%3A%0AWhere%20the%20quote%20process%20gets%20stuck%3A%0A";

function Index() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Hero />
        <ValueProps />
        <HowItWorksPreview />
        <TradePartnerPilot />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}

function Hero() {
  return (
    <section className="mx-auto max-w-6xl px-6 pt-16 pb-24 grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
      <div>
        <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs uppercase tracking-widest text-muted-foreground">
          Residential design, reimagined
        </span>
        <h1 className="mt-6 font-serif text-5xl md:text-6xl lg:text-7xl leading-[1.05] text-foreground">
          Designing homes that finally feel right.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground max-w-xl leading-relaxed">
          Better flow. Better living. Hometradesco pairs AI-assisted concept renders with
          experienced trades thinking — so you can see your renovation before you spend on it.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/start"
            className="inline-flex items-center rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Start a project
          </Link>
          <Link
            to="/how-it-works"
            className="inline-flex items-center rounded-md border border-border bg-background px-6 py-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            See how it works
          </Link>
        </div>
        <p className="mt-6 text-xs text-muted-foreground">
          No commitment. Concept render in minutes, not weeks.
        </p>
      </div>
      <div className="relative">
        <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-border shadow-2xl shadow-primary/10">
          <img
            src={heroRoom}
            alt="Sunlit modern living room with warm sand tones"
            width={1600}
            height={1120}
            className="h-full w-full object-cover"
          />
        </div>
        <div className="absolute -bottom-6 -left-6 hidden md:block bg-card border border-border rounded-xl p-4 shadow-lg max-w-[220px]">
          <div className="text-xs uppercase tracking-widest text-muted-foreground">Concept render</div>
          <div className="mt-1 text-sm font-medium text-foreground">Generated in ~90 seconds</div>
        </div>
      </div>
    </section>
  );
}

function ValueProps() {
  const items = [
    {
      title: "See it before you build it",
      body: "AI-assisted concept renders translate your ideas into real visuals — fast, editable, and easy to share with your trades team.",
    },
    {
      title: "Designed around how you live",
      body: "We focus on flow, function, and feel — not just finishes. Every space is shaped around your routines, light, and lifestyle.",
    },
    {
      title: "Backed by trades thinking",
      body: "Renders are guided by what trades can actually build. No fantasy moodboards — concepts you can quote, plan, and execute.",
    },
  ];
  return (
    <section className="border-t border-border/60 bg-card/40">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <div className="grid md:grid-cols-3 gap-10">
          {items.map((it) => (
            <div key={it.title}>
              <h3 className="font-serif text-2xl text-foreground">{it.title}</h3>
              <p className="mt-3 text-muted-foreground leading-relaxed">{it.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorksPreview() {
  const steps = [
    { n: "01", title: "Share your space", body: "Upload a photo and describe what isn't working." },
    { n: "02", title: "See concepts", body: "Receive AI-generated renders shaped around your lifestyle." },
    { n: "03", title: "Plan & quote", body: "Refine with our team and move toward an executable plan." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="flex items-end justify-between flex-wrap gap-4 mb-10">
        <h2 className="font-serif text-4xl md:text-5xl text-foreground max-w-xl">
          From photo to plan, in three steps.
        </h2>
        <Link to="/how-it-works" className="text-sm text-primary hover:underline">
          Read the full process →
        </Link>
      </div>
      <div className="grid md:grid-cols-3 gap-6">
        {steps.map((s) => (
          <div key={s.n} className="rounded-xl border border-border bg-card p-8">
            <div className="font-serif text-3xl text-primary">{s.n}</div>
            <div className="mt-4 font-medium text-foreground">{s.title}</div>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{s.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function TradePartnerPilot() {
  const steps = [
    "Show us where enquiry-to-quote work currently burns time.",
    "Run one real room through the HomeFlow journey together.",
    "Fit the handoff to your existing quoting process instead of replacing it.",
    "Measure whether clarity, time, or paid work actually moved.",
  ];

  return (
    <section id="trade-partners" className="border-y border-border/60 bg-card/40 scroll-mt-24">
      <div className="mx-auto max-w-6xl px-6 py-20 grid gap-12 lg:grid-cols-[1.15fr_0.85fr] items-start">
        <div>
          <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs uppercase tracking-widest text-muted-foreground">
            Founding trade partners
          </span>
          <h2 className="mt-5 font-serif text-4xl md:text-5xl text-foreground leading-tight">
            Turn “what do you want?” into something a customer can see and a tradie can discuss.
          </h2>
          <p className="mt-5 text-lg text-muted-foreground leading-relaxed max-w-2xl">
            We are opening a small number of guided trade pilots around the working HomeFlow journey:
            room context, evidence-bounded observations, renovation pathways, concept direction,
            preliminary scope, and a shareable page.
          </p>
          <ol className="mt-8 space-y-4">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-4">
                <span className="font-serif text-2xl text-primary">{String(index + 1).padStart(2, "0")}</span>
                <span className="pt-1 text-sm leading-relaxed text-muted-foreground">{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <aside className="rounded-2xl border border-border bg-background p-7 shadow-lg shadow-primary/5">
          <div className="text-xs uppercase tracking-widest text-muted-foreground">Early-adopter frame</div>
          <div className="mt-3 font-serif text-4xl text-foreground">AUD 2,500</div>
          <div className="mt-1 text-sm text-muted-foreground">per participating tradie</div>
          <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
            A bounded, human-guided implementation around one real trade workflow. Broader multi-staff
            or multi-service implementations are scoped separately, with premium onboarding starting
            at AUD 10,000.
          </p>
          <div className="mt-6 rounded-lg border border-border bg-muted/40 p-4">
            <div className="text-sm font-medium text-foreground">The commercial test</div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              We do not promise magical ROI. We baseline the current friction, run the pilot, and
              measure what changed.
            </p>
          </div>
          <div className="mt-6 flex flex-col gap-3">
            <a
              href={tradePilotMailto}
              className="inline-flex justify-center rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Apply for a founding pilot
            </a>
            <Link
              to="/start"
              className="inline-flex justify-center rounded-md border border-border px-5 py-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            >
              Run the customer walkthrough first
            </Link>
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
            Concept outputs are planning aids, not engineering, architectural, statutory, or final
            construction approval.
          </p>
        </aside>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-4xl px-6 py-20 text-center">
      <h2 className="font-serif text-4xl md:text-5xl text-foreground">
        Where thoughtful design meets everyday living.
      </h2>
      <p className="mt-4 text-muted-foreground max-w-2xl mx-auto">
        Renovation guided by flow, function, and feel — built for the way people actually live.
      </p>
      <Link
        to="/start"
        className="mt-8 inline-flex items-center rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
      >
        Start your concept render
      </Link>
    </section>
  );
}
