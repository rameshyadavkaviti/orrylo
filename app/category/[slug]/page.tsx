import type {Metadata} from "next";
import Link from "next/link";
import {notFound} from "next/navigation";
import {stories,formatDate} from "@/lib/editorial";
const names:Record<string,string>={world:"World",technology:"Technology",business:"Business",science:"Science",culture:"Culture"};
export function generateStaticParams(){return Object.keys(names).map(slug=>({slug}));}
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;return names[slug]?{title:names[slug],description:"Latest ORRYLO stories and analysis in "+names[slug]}:{};}
export default async function CategoryPage({params}:{params:Promise<{slug:string}>}){const {slug}=await params;const name=names[slug];if(!name)notFound();const items=stories.filter(s=>s.category===name);return <main className="shell min-h-[65vh] py-10 sm:py-14"><p className="eyebrow">Topic / {name}</p><h1 className="news-title mt-3 text-5xl font-bold sm:text-7xl">{name}.</h1><p className="mt-4 max-w-xl text-sm leading-6 muted">Reporting, ideas and perspectives from across {name.toLowerCase()}.</p><div className="mt-9 grid gap-3 md:grid-cols-2">{items.map(s=><article key={s.slug} className="article-card p-6"><p className="eyebrow">{formatDate(s.date)} · {s.readTime}</p><h2 className="article-title mt-4 text-2xl font-bold">{s.title}</h2><p className="mt-3 text-sm leading-6 muted">{s.excerpt}</p><Link href={"/article/"+s.slug} className="mt-5 inline-flex items-center gap-2 text-xs font-bold text-[#ef9fc0]">Read story →</Link></article>)}</div></main>}
