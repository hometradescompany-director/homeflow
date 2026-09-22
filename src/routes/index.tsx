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
    <section className="mx-auto max-w-6xl px-6 pt-14 pb-24 grid lg:grid-cols-[0.9fr_1.1fr] gap-12 lg:gap-16 items-center">
      <div>
        <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs uppercase tracking-widest text-muted-foreground">
          Residential design, reimagined
        </span>
        <h1 className="mt-6 font-serif text-5xl md:text-6xl lg:text-7xl leading-[0.98] tracking-[-0.035em] text-foreground">
          See the home before you spend on the build.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground max-w-xl leading-relaxed">
          HomeFlow turns a real room into an evidence-bounded design journey: observations,
          renovation pathways, concept direction, preliminary scope, and a handoff your trades
          can actually discuss.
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
        <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-muted-foreground">
          <span>✓ Start from the room you actually have</span>
          <span>✓ Keep assumptions visible</span>
          <span>✓ Move toward quote-ready clarity</span>
        </div>
      </div>
      <div className="relative">
        <div className="aspect-[4/3] overflow-hidden rounded-[2rem] border border-border shadow-2xl shadow-primary/10">
          <img
            src={heroRoom}
            alt="Sunlit modern living room with warm sand tones"
            width={1600}
            height={1120}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-foreground/35 via-transparent to-transparent" />
          <div className="absolute left-5 top-5 rounded-full border border-white/30 bg-black/20 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white backdrop-blur">
            Room context
          </div>
          <div className="absolute bottom-5 left-5 right-5 rounded-2xl border border-white/20 bg-black/25 p-4 text-white backdrop-blur-md">
            <div className="text-[10px] uppercase tracking-[0.16em] text-white/65">Design thread</div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {["Observe", "Explore", "Scope", "Share"].map((stage, index) => (
                <div key={stage} className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">
                  <div className="text-[9px] text-white/50">{String(index + 1).padStart(2, "0")}</div>
                  <div className="mt-1 text-xs font-medium">{stage}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="absolute -bottom-6 -left-6 hidden md:block bg-card border border-border rounded-xl p-4 shadow-lg max-w-[235px]">
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Evidence before fantasy</div>
          <div className="mt-1 text-sm font-medium text-foreground">The visual is one stage in a longer decision trail.</div>
        </div>
      </div>
    </section>
  );
}

function ValueProps() {
  const items = [
    {
      n: "01",
      title: "Start with evidence",
      body: "The room, the constraints, and the uncertainties stay visible. HomeFlow does not need to pretend every observation is a fact.",
    },
    {
      n: "02",
      title: "Explore before committing",
      body: "Compare renovation pathways and concept directions before money or demolition locks the project into one interpretation.",
    },
    {
      n: "03",
      title: "Hand trades something useful",
      body: "Turn visual intent into a preliminary scope and shareable project view that can support the real quoting conversation.",
    },
  ];
  return (
    <section className="border-t border-border/60 bg-card/40">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <div className="grid md:grid-cols-3 gap-10">
          {items.map((it) => (
            <div key={it.title} className="rounded-2xl border border-border/70 bg-background/70 p-6">
              <div className="text-[10px] uppercase tracking-[0.18em] text-primary">{it.n}</div>
              <h3 className="mt-3 font-serif text-2xl text-foreground">{it.title}</h3>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">{it.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorksPreview() {
  const steps = [
    { n: "01", title: "Share the room", body: "Upload the actual space and explain what is not working." },
    { n: "02", title: "Build the design thread", body: "Separate observations, assumptions, pathways and concept direction so the project stays explainable." },
    { n: "03", title: "Carry intent forward", body: "Move from visual direction into preliminary scope, sharing, and the trades conversation." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="flex items-end justify-between flex-wrap gap-4 mb-10">
        <h2 className="font-serif text-4xl md:text-5xl text-foreground max-w-2xl">
          The render is not the product. The decision trail is.
        </h2>
        <Link to="/how-it-works" className="text-sm text-primary hover:underline">
          Read the full process →
        </Link>
      </div>
      <div className="grid md:grid-cols-3 gap-6">
        {steps.map((s) => (
          <div key={s.n} className="group rounded-2xl border border-border bg-card p-8 transition-transform hover:-translate-y-1">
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
    <section className="mx-auto max-w-5xl px-6 py-24">
      <div className="rounded-[2rem] border border-border bg-foreground px-7 py-12 text-center text-background shadow-2xl md:px-14">
        <div className="text-[10px] uppercase tracking-[0.18em] text-background/55">A clearer renovation before the expensive part begins</div>
        <h2 className="mx-auto mt-4 max-w-3xl font-serif text-4xl md:text-5xl">
          Give the idea enough structure that everyone can see the same project.
        </h2>
        <p className="mt-4 text-background/65 max-w-2xl mx-auto">
          Start with the room, preserve the reasoning, and carry the design intent forward into the work.
        </p>
        <Link
          to="/start"
          className="mt-8 inline-flex items-center rounded-md bg-background px-6 py-3 text-sm font-medium text-foreground hover:bg-background/90 transition-colors"
        >
          Start with your room
        </Link>
      </div>
    </section>
  );
}
