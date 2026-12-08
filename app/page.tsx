"use client";
import Link from "next/link";
import {useMemo,useState} from "react";
import {ArrowRight,ArrowUpRight,Clock3,Search,ChevronDown,Newspaper} from "lucide-react";
import {stories,categories,formatDate} from "@/lib/editorial";
export default function Home(){
 const [category,setCategory]=useState("All");const [query,setQuery]=useState("");const [country,setCountry]=useState("All countries");const [month,setMonth]=useState("December");const [year,setYear]=useState("2026");
 const featured=stories.find(s=>s.featured)!;
 const filtered=useMemo(()=>stories.filter(s=>!s.featured&&(category==="All"||s.category===category)&&(country==="All countries"||s.country===country)&&(!query||[s.title,s.excerpt,s.category].join(" ").toLowerCase().includes(query.toLowerCase()))&&(month==="All months"||new Date(s.date+"T00:00:00Z").toLocaleString("en-US",{month:"long",timeZone:"UTC"})===month)&&(year==="All years"||s.date.startsWith(year))),[category,query,month,year,country]);
 return <main>
  <section className="border-b masthead-border bg-[#0d0b12]"><div className="shell py-8 sm:py-11">
   <div className="flex flex-wrap items-center justify-between gap-3"><p className="eyebrow">The daily edition · December 08, 2026</p><p className="text-[11px] font-semibold uppercase tracking-[.13em] muted">Independent perspectives</p></div>
   <div className="mt-4 flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><h1 className="news-title serif text-[clamp(43px,8vw,82px)] font-bold">The world,<br/><span className="text-[#d66a9b]">in perspective.</span></h1><p className="mt-4 max-w-xl text-sm leading-6 muted sm:text-base">News, ideas and analysis across the stories shaping our world.</p></div><div className="flex items-center gap-2 text-xs font-semibold text-[#64716b]"><span className="h-2 w-2 rounded-full bg-[#d66a9b]"/> A clearer view of what matters</div></div>
  </div></section>
  <section className="shell pt-5"><div className="rounded-lg border border-[#513044] bg-[#21121d] px-4 py-3 text-xs leading-5 text-[#d8bdca]"><strong>Preview edition:</strong> The stories below are illustrative editorial samples. A verified live reporting feed is not connected yet.</div></section>
  <section className="shell py-7">
   <div className="flex flex-col gap-3 lg:flex-row">
    <form className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-[#44303c] bg-[#141019] px-4 py-3" onSubmit={e=>e.preventDefault()}><Search size={19} className="shrink-0 text-[#b69aa9]"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search news and articles..." aria-label="Search news and articles" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#9d8995]"/></form>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:w-[470px]">
     <select aria-label="Country" value={country} onChange={e=>setCountry(e.target.value)} className="rounded-xl border border-[#44303c] bg-[#141019] px-3 py-3 text-xs text-[#d9cbd3]"><option>All countries</option><option>Global</option></select>
     <select aria-label="Month" value={month} onChange={e=>setMonth(e.target.value)} className="rounded-xl border border-[#44303c] bg-[#141019] px-3 py-3 text-xs text-[#d9cbd3]">{["All months","December","November","October"].map(v=><option key={v}>{v}</option>)}</select>
     <select aria-label="Year" value={year} onChange={e=>setYear(e.target.value)} className="col-span-2 rounded-xl border border-[#44303c] bg-[#141019] px-3 py-3 text-xs text-[#d9cbd3] sm:col-span-1">{["All years","2026","2025"].map(v=><option key={v}>{v}</option>)}</select>
    </div>
   </div>
   <div className="mt-5 flex gap-2 overflow-x-auto pb-2">{categories.map(c=><button key={c} type="button" aria-pressed={category===c} onClick={()=>setCategory(c)} className="topic-pill">{c}</button>)}</div>
  </section>
  <section className="shell pb-10">
   <div className="mb-4 flex items-center justify-between"><h2 className="serif text-2xl font-bold tracking-tight">Top story</h2><span className="eyebrow">Editor&apos;s pick</span></div>
   <article className="overflow-hidden rounded-2xl border border-[#44303c] bg-[#141019] md:grid md:grid-cols-[1.05fr_.95fr]">
    <div className="flex min-h-[245px] flex-col justify-between bg-gradient-to-br from-[#17121d] via-[#291523] to-[#100d15] p-6 text-white sm:p-9"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-[#f0a8c7]"><span className="h-2 w-2 rounded-full bg-[#f29bc0]"/> {featured.category} / Featured</div><div><p className="serif text-5xl font-bold leading-none tracking-[-.06em] sm:text-7xl">ORRYLO<br/><span className="text-[#ed8fb6]">BRIEFING</span></p><p className="mt-4 max-w-sm text-xs leading-5 text-[#d8b8c8]">A considered look at the ideas and changes shaping the next chapter.</p></div><div className="text-[10px] uppercase tracking-[.16em] text-[#c78ca8]">The daily edition</div></div>
    <div className="flex flex-col justify-center p-6 sm:p-9"><div className="flex flex-wrap items-center gap-2 text-xs muted"><span>{featured.source}</span><span>·</span><time dateTime={featured.date}>{formatDate(featured.date)}</time><span>·</span><span>{featured.readTime}</span></div><h2 className="article-title mt-4 text-3xl font-bold sm:text-[38px]">{featured.title}</h2><p className="mt-4 text-sm leading-7 muted">{featured.excerpt}</p><Link href={"/article/"+featured.slug} className="mt-7 inline-flex items-center gap-2 self-start rounded-full bg-[#d66a9b] px-5 py-3 text-xs font-bold text-white hover:bg-[#ef9fc0]">Read the story <ArrowUpRight size={15}/></Link></div>
   </article>
  </section>
  <section className="shell pb-10">
   <div className="mb-5 flex items-end justify-between gap-4"><div><p className="eyebrow">Latest coverage</p><h2 className="serif mt-2 text-3xl font-bold tracking-[-.04em]">The latest stories</h2></div><span className="text-xs muted">{filtered.length} articles</span></div>
   {filtered.length? <div className="grid gap-3 md:grid-cols-2">{filtered.map((s,i)=><article key={s.slug} className="article-card flex min-h-[230px] flex-col p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><span className="eyebrow">{s.category}</span><span className="text-[11px] muted">{formatDate(s.date)}</span></div><h3 className="article-title mt-5 text-[25px] font-bold">{s.title}</h3><p className="mt-3 flex-1 text-sm leading-6 muted">{s.excerpt}</p><div className="mt-5 flex items-center justify-between border-t border-[#3a2934] pt-4"><span className="text-[11px] muted">{s.source} · {s.readTime}</span><Link href={"/article/"+s.slug} aria-label={"Read "+s.title} className="inline-flex items-center gap-1 text-xs font-bold text-[#ef9fc0]">Read <ArrowRight size={14}/></Link></div></article>)}</div>:<div className="rounded-2xl border border-dashed border-[#6c4a5d] bg-[#141019] p-10 text-center"><Newspaper className="mx-auto text-[#d58bab]" size={28}/><p className="mt-3 font-semibold">No stories match these filters.</p><button onClick={()=>{setCategory("All");setQuery("");setMonth("December");setYear("2026");setCountry("All countries")}} className="mt-3 text-xs font-bold text-[#ef9fc0]">Clear filters</button></div>}
  </section>
  <section className="shell pb-14"><div className="rounded-2xl bg-[#21121d] p-6 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-8"><div><p className="eyebrow">Stay curious</p><h2 className="serif mt-2 text-2xl font-bold">More context. Less noise.</h2><p className="mt-2 text-sm muted">Explore stories by topic or search the full editorial archive.</p></div><Link href="/search" className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#130d15] px-5 py-3 text-xs font-bold text-white sm:mt-0">Explore the archive <ArrowRight size={15}/></Link></div></section>
 </main>
}
