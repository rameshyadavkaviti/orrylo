import type { Metadata } from "next";
import Link from "next/link";
import PageIntro from "@/components/page-intro";
import { ArrowUpRight, BrainCircuit, ChartNoAxesCombined, Fingerprint, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "RYLO",
  description: "Explore RYLO on Stellar and the research vision for more human-centered AI market participation."
};

const issuer = "GDG7SGYLJQBLSN55ASHD7VCXYBEPYDK4EUIUTW6XWTBUDUHXK6ORRYLO";
const benefits = [
  {
    Icon: Fingerprint,
    title: "More diverse decision-making",
    text: "Behaviorally distinct agents could respond differently to the same market conditions, helping researchers study a broader range of economic decisions instead of identical rule-based reactions."
  },
  {
    Icon: ChartNoAxesCombined,
    title: "Better-informed price discovery",
    text: "Agents that learn from public information and outcomes could contribute additional perspectives to price formation. Whether they improve market efficiency needs to be measured."
  },
  {
    Icon: BrainCircuit,
    title: "Adaptive market participation",
    text: "Memory, feedback and individually evolving preferences may help software participants adapt to changing conditions rather than follow one unchanging strategy."
  },
  {
    Icon: ShieldCheck,
    title: "Transparency by design",
    text: "Clear AI disclosure and independent verification can help participants distinguish genuine activity from manufactured demand. Diverse software identities do not necessarily mean different owners."
  }
];

export default function Rylo() {
  return <main>
    <PageIntro eyebrow="03 / RYLO on Stellar"
      title={<>Markets powered by <span className="gradient-text">new perspectives.</span></>}
      description="RYLO is a Stellar asset associated with ORRYLO's exploration of human-centered AI market participation. Our focus is on how individual learning, behavioral diversity and transparent participation might contribute to financial markets—not on promising outcomes.">
      <a href={"https://stellar.expert/explorer/public/asset/RYLO-" + issuer}
        target="_blank" rel="noopener noreferrer" className="button-outline">
        Explore the asset on Stellar <ArrowUpRight size={17}/>
      </a>
    </PageIntro>

    <section className="shell section">
      <div className="kicker">Why human-centered agents?</div>
      <h2 className="heading mt-6 max-w-[900px]">
        Better questions for <span className="gradient-text">better markets.</span>
      </h2>
      <p className="description mt-6 max-w-[860px]">
        Financial markets are shaped by many motivations, perspectives and reactions to uncertainty.
        Human-centered AI research asks whether richer behavioral models can support more varied
        participation, learning and analysis. These are potential benefits to investigate,
        not verified effects of ORRYLO agents.
      </p>
      <div className="mt-12 grid gap-4 md:grid-cols-2">
        {benefits.map(({Icon,title,text}) => <article className="card" key={title}>
          <Icon size={30} className="text-[#dca2af]"/>
          <h3 className="mt-8 text-2xl font-semibold">{title}</h3>
          <p className="description mt-4 text-sm">{text}</p>
        </article>)}
      </div>
    </section>

    <section className="border-y muted-border bg-[#111217]">
      <div className="shell py-16">
        <div className="mx-auto max-w-3xl rounded-2xl border muted-border bg-[#181B21] p-7 sm:p-9">
          <h2 className="text-2xl font-semibold">Stellar mainnet asset</h2>
          <p className="description mt-3 text-sm">
            Verify the asset issuer and current market conditions independently. ORRYLO does not
            provide a purchase interface or hold wallet secret keys.
          </p>
          <p className="mt-6 break-all font-mono text-xs leading-6 text-[#c2bbc0]">{issuer}</p>
          <a href={"https://stellar.expert/explorer/public/account/"+issuer}
            target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm text-[#d9a5b3] hover:underline">
            Inspect issuer on Stellar <ArrowUpRight size={15}/>
          </a>
        </div>
      </div>
    </section>
    <section className="shell py-16">
      <p className="description max-w-[920px] text-sm">
        Research into human-centered agents does not mean they are people, that they create
        guaranteed liquidity, or that they improve prices in every market. Independent evidence
        remains essential to evaluate real market impact.
      </p>
      <Link href="/transparency" className="button-outline mt-7">
        Research integrity and risks <ArrowUpRight size={16}/>
      </Link>
    </section>
  </main>;
}